"""One private pilot database. Migrations and writes are atomic within a single process."""
from contextlib import closing, contextmanager
from pathlib import Path
import sqlite3

from .retention import DAY_MS, now_ms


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
        self.path = Path(settings.data_dir) / "pilot.sqlite3"
        self.now_ms = clock or now_ms

    def connect(self):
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
        root = self.path.parent
        root.mkdir(parents=True, exist_ok=True, mode=0o700)
        if (root / "sessions").exists() or (root / "materials").exists():
            raise ValueError("Refusing a non-pilot data directory")
        if not self.path.exists():
            self.path.touch(mode=0o600, exist_ok=False)
        scripts = sorted(Path(__file__).with_name("migrations").glob("[0-9][0-9][0-9]_*.sql"))
        versions = [int(p.name[:3]) for p in scripts]
        if len(versions) < 21 or versions != list(range(1, len(scripts) + 1)):
            raise RuntimeError("Pilot migrations missing or out of sequence")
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
            if db.execute("PRAGMA foreign_key_check").fetchone():
                raise RuntimeError("Pilot database failed referential integrity check")
