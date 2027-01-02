"""Offline, one-way import from the stopped SQLite authority into an empty Pilot schema.

Run pilot_admin migrate on the destination first. The default is a read-only
preflight. Keep the original database offline until the cutover is verified.
"""
import argparse
from contextlib import closing
from pathlib import Path
import re
import sqlite3

from psycopg import Error as PostgresError, sql

from .config import get_settings
from .errors import ApiError
from .pilot_access import check_roster
from .pilot_accounts import legacy_roster_names
from .pilot_db import PilotDB, SCHEMA_VERSION


_TEMPORARY = {"sessions", "invitations", "wechat_teacher_codes", "wechat_flows", "registration_codes"}


class MigrationError(ValueError):
    """Safe to report without exposing credentials, identities or row contents."""


def _layout(db):
    names = db.execute("""SELECT name FROM sqlite_master WHERE type='table'
                          AND name NOT GLOB 'sqlite_*' AND name!='schema_migrations' ORDER BY rowid""")
    return {name: tuple(r[0] for r in db.execute("SELECT name FROM pragma_table_info(?)", (name,)))
            for (name,) in names}


def _expected_layout(version):
    # Use the packaged schema for identifiers and dependency order. In particular,
    # facts precede assignments, so the activity trigger won't recreate old scopes.
    with closing(sqlite3.connect(":memory:")) as ref:
        for path in sorted(Path(__file__).with_name("migrations").glob("[0-9][0-9][0-9]_*.sql")):
            if int(path.name[:3]) <= version:
                ref.executescript(path.read_text(encoding="utf-8"))
        return _layout(ref)


def _versions(db):
    return [r[0] for r in db.execute("SELECT version FROM schema_migrations ORDER BY version")]


def _validate_source(db, target):
    if db.execute("SELECT 1 FROM sqlite_master WHERE name='pilot_snapshot_seal'").fetchone():
        raise MigrationError("A sealed snapshot must go through verified restore first.")
    versions = _versions(db)
    if len(versions) not in (22, 23, 24, 25, 26) or versions != list(range(1, len(versions) + 1)):
        raise MigrationError("Expected an uninterrupted SQLite migration history through 022, 023, 024, 025 or 026.")
    layout = _expected_layout(versions[-1])
    if _layout(db) != layout:
        raise MigrationError("SQLite tables or columns do not match the recorded version.")
    if (db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]
            or db.execute("PRAGMA foreign_key_check").fetchone()):
        raise MigrationError("SQLite integrity or foreign key check failed.")
    if db.execute("""SELECT 1 FROM data_requests r LEFT JOIN erasure_ledger e
                     ON e.learner_id=r.learner_id WHERE r.kind='erase'
                     AND (r.status!='done' OR e.learner_id IS NULL)
                     UNION ALL SELECT 1 FROM erasure_ledger e JOIN users u
                     ON u.id=e.learner_id WHERE u.active=1 LIMIT 1""").fetchone():
        raise MigrationError("Resolve incomplete erasures in the source before migration.")
    if "password_accounts" in layout and db.execute("""
            SELECT 1 FROM password_accounts a JOIN users u ON a.user_id=u.id
            WHERE u.school_id<>a.school_id OR u.role<>a.role OR a.mode<>?
            OR EXISTS (SELECT 1 FROM erasure_ledger WHERE learner_id=a.user_id)
            LIMIT 1""", (target.settings.pilot_access_mode,)).fetchone():
        raise MigrationError("Account bindings conflict with the destination roster or access mode.")
    if "password_accounts" in layout:
        for salt, verifier in db.execute("SELECT salt,password_hash FROM password_accounts"):
            if (not isinstance(salt, str) or not re.fullmatch(r"[0-9a-f]{32}", salt)
                    or not isinstance(verifier, str) or not re.fullmatch(r"scrypt-v1\$[0-9a-f]{64}", verifier)):
                raise MigrationError("Unrecognized credential format in source accounts.")
    if "roster_usernames" in layout and db.execute("""
            SELECT 1 FROM roster_usernames r JOIN users u ON u.id=r.user_id
            WHERE u.school_id LIKE 'personal:%' OR r.username GLOB '*[^a-z0-9_.-]*'
            OR substr(r.username, 1, 1) NOT GLOB '[a-z0-9]'
            OR EXISTS (SELECT 1 FROM erasure_ledger WHERE learner_id=r.user_id)
            OR EXISTS (SELECT 1 FROM password_accounts a WHERE
                (a.user_id=r.user_id AND a.username<>r.username)
                OR (a.user_id<>r.user_id AND a.username=r.username))
            LIMIT 1""").fetchone():
        raise MigrationError("Inconsistent roster username bindings in source.")
    if target.settings.pilot_access_mode != "legacy":
        try:
            check_roster(target, db)
        except ApiError:
            raise MigrationError("Source roster conflicts with the destination access mode.") from None
    return layout


def _validate_target(pg, layout, apply):
    columns = {}
    for name, column in pg.execute("""SELECT c.table_name, c.column_name FROM information_schema.columns c
            JOIN information_schema.tables t USING (table_catalog,table_schema,table_name)
            WHERE c.table_schema=current_schema() AND t.table_type='BASE TABLE'
            ORDER BY c.table_name,c.ordinal_position"""):
        columns.setdefault(name, []).append(column)
    if ("schema_migrations" not in columns or
            {t: tuple(cols) for t, cols in columns.items() if t != "schema_migrations"} != layout):
        raise MigrationError("Expected an initialized, dedicated Pilot schema. Run pilot_admin migrate first.")
    if apply:
        names = sql.SQL(", ").join(map(sql.Identifier, columns))
        pg.execute(sql.SQL("LOCK TABLE {} IN SHARE ROW EXCLUSIVE MODE NOWAIT").format(names))
    if _versions(pg) != list(range(1, SCHEMA_VERSION + 1)):
        raise MigrationError("Unexpected PostgreSQL migration history.")
    for table in layout:
        if pg.execute(sql.SQL("SELECT 1 FROM {} LIMIT 1").format(sql.Identifier(table))).fetchone():
            raise MigrationError("Destination contains data. Merging or overwriting is not supported.")


def _copy(source, pg, layout, counts, reservations):
    with pg.cursor() as cursor:
        for name, columns in layout.items():
            if not counts[name]:
                continue
            statement = sql.SQL("COPY {} ({}) FROM STDIN").format(
                sql.Identifier(name), sql.SQL(", ").join(map(sql.Identifier, columns)))
            with cursor.copy(statement) as stream:
                rows = reservations if name == "roster_usernames" and reservations is not None else source.execute(
                    f'SELECT * FROM "{name}"')
                for row in rows:
                    stream.write_row(row)
    pg.execute("SET CONSTRAINTS ALL IMMEDIATE")
    for name, expected in counts.items():
        actual = pg.execute(sql.SQL("SELECT count(*) FROM {}").format(sql.Identifier(name))).fetchone()[0]
        if actual != expected:
            raise MigrationError(f"Row count mismatch for {name}.")
    # AUTOINCREMENT may have advanced past subsequently erased messages.
    # RESTART is transactional, unlike setval().
    high = source.execute("""SELECT max(coalesce((SELECT seq FROM sqlite_sequence
                            WHERE name='em_messages'),0), coalesce(max(id),0)) FROM em_messages""").fetchone()[0]
    pg.execute(sql.SQL('ALTER TABLE em_messages ALTER COLUMN id RESTART WITH {}').format(sql.Literal(high + 1)))


def migrate(path: Path, target: PilotDB, *, apply: bool = False) -> dict[str, int]:
    """Preflight or import. Return expected row counts, never individual records."""
    if not target.is_postgres:
        raise MigrationError("Set PILOT_DATABASE_URL to a dedicated PostgreSQL destination.")
    if path.is_symlink() or not path.is_file():
        raise MigrationError("Expected a regular SQLite authority file.")
    if any(Path(str(path) + suffix).exists() for suffix in ("-wal", "-shm", "-journal")):
        raise MigrationError("Stop SQLite writers and checkpoint the database before importing.")
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as source:
        source.execute("PRAGMA query_only=ON")
        source.execute("PRAGMA trusted_schema=OFF")
        source.execute("BEGIN")
        layout = _validate_source(source, target)
        destination = _expected_layout(SCHEMA_VERSION)
        counts = {name: (source.execute(f'SELECT count(*) FROM "{name}"').fetchone()[0]
                         if name in layout and name not in _TEMPORARY else 0) for name in destination}
        reservations = None
        if "roster_usernames" not in layout:
            reservations = legacy_roster_names(source, target.settings.pilot_access_mode, _versions(source)[-1])
            counts["roster_usernames"] = len(reservations)
        with target.transaction(write=apply) as db:
            _validate_target(db.raw, destination, apply)
            if apply:
                _copy(source, db.raw, destination, counts, reservations)
        return counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Stopped authoritative pilot.sqlite3 file (022–026)")
    parser.add_argument("--apply", action="store_true", help="Import into the empty PostgreSQL schema")
    args = parser.parse_args()
    try:
        counts = migrate(args.source, PilotDB(get_settings()), apply=args.apply)
    except MigrationError as exc:
        parser.error(str(exc))
    except (PostgresError, sqlite3.Error, OSError, ValueError, RuntimeError) as exc:
        # Database exceptions can contain OAuth credentials or the full failing row.
        parser.error(f"Migration failed ({type(exc).__name__}). Verify both databases before retrying.")
    status = "Imported" if args.apply else "Preflight only, no writes"
    print(f"{status}: {sum(counts.values())} rows. Sessions, invitations, activation codes and pending OAuth flows excluded.")


if __name__ == "__main__":
    main()
