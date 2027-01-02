"""Pilot database selection. A configured PostgreSQL URL never falls back to a file."""
from contextlib import closing, contextmanager
from pathlib import Path
import sqlite3

from .retention import DAY_MS, now_ms

SCHEMA_VERSION = 26


class PilotConnection(sqlite3.Connection):
    preview_days: int

    def preview_cutoff(self, now):
        """Online reads and exports must not wait for scheduled expiry cleanup."""
        return now - self.preview_days * DAY_MS


class PilotDB:
    def __init__(self, settings, *, clock=None):
        if settings.profile != "pilot":
            raise ValueError("A pilot profile is required")
        self.settings = settings
        self._database_url = getattr(settings, "pilot_database_url", None)
        self.is_postgres = self._database_url is not None
        self.dialect = "postgresql" if self.is_postgres else "sqlite"
        self.path = Path(settings.data_dir) / "pilot.sqlite3"
        self.now_ms = clock or now_ms

    def connect(self):
        if self.is_postgres:
            from .postgres import PostgresConnection
            return PostgresConnection(self._database_url, min(self.settings.retention_days, 30))
        if self.path.is_symlink():
            raise ValueError("Pilot database cannot be a symlink")
        db = sqlite3.connect(self.path, timeout=5, factory=PilotConnection)
        db.preview_days = min(self.settings.retention_days, 30)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("PRAGMA secure_delete=ON")
        return db

    @contextmanager
    def transaction(self, write=False):
        with closing(self.connect()) as db, db:
            db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield db

    def initialize(self, *, through=None):
        scripts = sorted(Path(__file__).with_name("migrations").glob("[0-9][0-9][0-9]_*.sql"))
        versions = [int(p.name[:3]) for p in scripts]
        if versions != list(range(1, SCHEMA_VERSION + 1)):
            raise RuntimeError("Pilot migrations missing or out of sequence")
        if self.is_postgres:
            from .postgres import initialize
            with self.transaction(write=True) as db:
                old = db.raw.execute("SELECT to_regclass('roster_usernames') IS NULL").fetchone()[0]
                initialize(db.raw, scripts, through, self.now_ms)
                if old and (through is None or through >= 26):
                    self._upgrade_roster(db)
            return
        root = self.path.parent
        root.mkdir(parents=True, exist_ok=True, mode=0o700)
        if (root / "sessions").exists() or (root / "materials").exists():
            raise ValueError("Refusing a non-pilot data directory")
        if not self.path.exists():
            self.path.touch(mode=0o600, exist_ok=False)
        with self.transaction(write=True) as db:
            if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='pilot_snapshot_seal'").fetchone():
                raise RuntimeError("Use the verified restore command before starting a snapshot")
            db.execute("CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL)")
            installed = [r[0] for r in db.execute("SELECT version FROM schema_migrations ORDER BY version")]
            if installed != versions[:len(installed)]:
                raise RuntimeError("Incompatible pilot schema. Use maintenance mode.")
            for version, path in zip(versions, scripts):
                if version in installed or (through is not None and version > through):
                    continue
                # executescript implicitly commits the current transaction. Keep triggers intact.
                sql = ""
                for line in path.read_text(encoding="utf-8").splitlines(keepends=True):
                    sql += line
                    if sqlite3.complete_statement(sql):
                        db.execute(sql)
                        sql = ""
                if sql.strip() and not all(line.lstrip().startswith("--") for line in sql.splitlines() if line.strip()):
                    raise RuntimeError("Incomplete migration: " + path.name)
                db.execute("INSERT INTO schema_migrations VALUES (?,?)", (version, self.now_ms()))
                if version == 26:
                    self._upgrade_roster(db)
            if db.execute("PRAGMA foreign_key_check").fetchone():
                raise RuntimeError("Pilot database failed referential integrity check")

    def _upgrade_roster(self, db):
        from .pilot_accounts import legacy_roster_names
        rows = legacy_roster_names(db, self.settings.pilot_access_mode, 25)
        if rows:
            db.executemany("INSERT INTO roster_usernames VALUES (?,?)", rows)
