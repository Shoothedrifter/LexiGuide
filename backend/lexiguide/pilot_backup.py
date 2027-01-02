"""Offline, synthetic-only maintenance. Never restore directly over a running pilot."""
from __future__ import annotations

import argparse
from contextlib import closing, contextmanager
import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
import sys
from tempfile import TemporaryDirectory

from psycopg import Error as PostgresError

from .config import get_settings
from .retention import DAY_MS


@contextmanager
def _staged_output(pilot, output):
    output = Path(output).absolute()
    roots = [Path("public"), Path("dist")]
    if pilot.settings.static_dir:
        roots.append(Path(pilot.settings.static_dir))
    if any(output.resolve().is_relative_to(root.resolve()) for root in roots):
        raise ValueError("Unsafe output")
    if output.exists() or output.is_symlink():
        raise FileExistsError()
    # Keep partial, unredacted copies inaccessible and publish without overwriting.
    with TemporaryDirectory(dir=output.parent) as directory:
        stage = Path(directory) / "pending.sqlite3"
        stage.touch(mode=0o600)
        yield stage
        os.link(stage, output)


def _digest(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def _verify(db):
    if db.execute("PRAGMA integrity_check").fetchone()[0] != "ok" or db.execute("PRAGMA foreign_key_check").fetchone():
        raise ValueError("Inconsistent database")


def _apply_retention(pilot, stage):
    from .evidence_reading import ReadingStore

    ReadingStore(stage.parent, pilot.settings.retention_days, clock=pilot.now_ms,
                 pilot_path=stage, summary_days=pilot.settings.pilot_summary_days,
                 material_days=pilot.settings.material_retention_days).cleanup()


def snapshot(pilot, output):
    """Register a consistent SQLite backup under the live database's write lock."""
    if pilot.is_postgres:
        raise ValueError("SQLite maintenance is unavailable on PostgreSQL")
    with _staged_output(pilot, output) as stage, pilot.transaction(write=True) as authority:
        if authority.execute("SELECT 1 FROM data_requests WHERE kind='erase' AND status!='done'").fetchone():
            raise ValueError("Unfinished erasure")
        # sqlite3_backup reads on a separate connection from the reserved writer.
        with closing(pilot.connect()) as source, closing(sqlite3.connect(stage)) as copy:
            source.backup(copy)
            copy.execute("PRAGMA journal_mode=DELETE")
            copy.execute("PRAGMA secure_delete=ON")
            with copy:
                # A raw snapshot must not run as an application database.
                copy.execute("CREATE TABLE pilot_snapshot_seal (format_version INTEGER NOT NULL)")
                copy.execute("INSERT INTO pilot_snapshot_seal VALUES (1)")
                copy.execute("DELETE FROM sessions")
                copy.execute("DELETE FROM invitations")
                if copy.execute("SELECT 1 FROM sqlite_master WHERE name='wechat_flows'").fetchone():
                    copy.execute("DELETE FROM wechat_flows")
                    copy.execute("DELETE FROM wechat_teacher_codes")
                    copy.execute("DELETE FROM wechat_teachers")
                if copy.execute("SELECT 1 FROM sqlite_master WHERE name='registration_codes'").fetchone():
                    copy.execute("DELETE FROM registration_codes")
                copy.execute("DELETE FROM data_requests")
            _verify(copy)
        _apply_retention(pilot, stage)
        now = pilot.now_ms()
        expiry = now + pilot.settings.pilot_backup_days * DAY_MS
        authority.execute("DELETE FROM pilot_backups WHERE expires_ms < ?", (now,))
        authority.execute("INSERT INTO pilot_backups VALUES (?, ?, ?)", (_digest(stage), now, expiry))
    return {"expiresMs": expiry}


def _exclude_expired_records(db):
    # Widening a retention setting must never bring back rows already purged.
    # If an event was removed independently, drop the stream to avoid holes.
    db.execute("""DELETE FROM main.attempts AS old WHERE NOT EXISTS (
        SELECT 1 FROM main.attempt_context prior JOIN live.attempt_context current
            ON prior.attempt_id=current.attempt_id AND prior.learner_id=current.learner_id
        WHERE prior.attempt_id=old.id AND current.pack_version=old.pack)
        OR EXISTS (SELECT 1 FROM main.events AS e WHERE e.attempt=old.id AND NOT EXISTS (
            SELECT 1 FROM live.events newer WHERE newer.attempt=e.attempt
                AND newer.seq=e.seq AND newer.request=e.request))""")
    for table, keys in (("learning_facts", ("source", "stream_id", "seq", "learner_id")),
                        ("measurement_allocations", ("learner_id", "wave", "item_version"))):
        match = " AND ".join(f"current.{key}=old.{key}" for key in keys)
        db.execute(f"""DELETE FROM main.{table} AS old WHERE NOT EXISTS (
            SELECT 1 FROM live.{table} AS current WHERE {match})""")
        db.execute(f"""UPDATE main.{table} AS old SET expires_ms=min(expires_ms,
            (SELECT current.expires_ms FROM live.{table} AS current WHERE {match}))""")


def _replay_authority(db, now, pilot):
    from .data_rights import erase_learner

    # An absent, changed or revoked grant is never reactivated from an old copy.
    # Exact row comparison includes school, role, purpose, issuer and validity window.
    for table, key in (("users", "id"), ("consents", "id"),
                       ("memberships", "class_id, user_id"), ("guardians", "guardian_id, learner_id")):
        change = "active=0" if table == "users" else "revoked_ms=coalesce(revoked_ms, ?)"
        db.execute(f"""UPDATE main.{table} SET {change} WHERE ({key}) IN (
                     SELECT {key} FROM (SELECT * FROM main.{table} EXCEPT SELECT * FROM live.{table}))""",
                   () if table == "users" else (now,))
    db.execute("""UPDATE main.attempt_context AS old SET shared_version=NULL
        WHERE NOT EXISTS (SELECT 1 FROM live.attempt_context AS current
            WHERE current.attempt_id=old.attempt_id AND current.learner_id=old.learner_id
            AND current.shared_version>=old.shared_version)""")
    db.execute("""UPDATE main.measurement_allocations AS old SET status='withdrawn'
        WHERE status='assigned' AND NOT EXISTS (SELECT 1 FROM live.measurement_allocations AS current
            WHERE current.learner_id=old.learner_id AND current.wave=old.wave
            AND current.item_version=old.item_version AND current.status='assigned'
            AND current.purpose=old.purpose AND current.expires_ms>=?)""", (now,))
    db.execute("DELETE FROM main.invitations")
    db.execute("DELETE FROM main.sessions")
    if db.execute("SELECT 1 FROM main.sqlite_master WHERE name='password_accounts'").fetchone():
        db.execute("DELETE FROM main.registration_codes")
        # A revoked login, superseded password or changed roster must never
        # regain access through a snapshot. Do not import new accounts either.
        db.execute("""DELETE FROM main.password_accounts WHERE user_id IN (
            SELECT user_id FROM (SELECT * FROM main.password_accounts EXCEPT SELECT * FROM live.password_accounts))
            OR NOT EXISTS (SELECT 1 FROM main.users u WHERE u.id=password_accounts.user_id AND u.active=1
                AND u.role=password_accounts.role AND u.school_id=password_accounts.school_id)""")
    db.execute("DELETE FROM main.data_requests")
    db.execute("INSERT INTO main.data_requests SELECT * FROM live.data_requests WHERE kind='erase'")
    db.execute("""INSERT INTO main.erasure_ledger SELECT * FROM live.erasure_ledger AS entry
        WHERE NOT EXISTS (SELECT 1 FROM main.erasure_ledger AS prior WHERE prior.learner_id=entry.learner_id)""")
    if db.execute("""SELECT 1 FROM main.data_requests AS r LEFT JOIN main.erasure_ledger AS ledger
                       ON ledger.learner_id=r.learner_id WHERE ledger.learner_id IS NULL""").fetchone():
        raise ValueError("Missing erasure authority")
    from .extensions import restore_extensions
    restore_extensions(db, pilot)
    for row in db.execute("SELECT learner_id FROM main.erasure_ledger").fetchall():
        erase_learner(db, row[0])
    db.execute("UPDATE main.data_requests SET status='done', updated_ms=? WHERE status!='done'", (now,))
    from .measurement import restore_probes
    restore_probes(db, now)
    from .activity_log import restore_activities
    restore_activities(db, now)
    from .daily_plan import restore_plan
    restore_plan(db, now)
    from .teacher_reports import restore_teacher_records
    restore_teacher_records(db, now)
    from .family_reports import restore_family_records
    restore_family_records(db, now)
    from .assignments import restore_classwork
    restore_classwork(db, now)
    from .learner_profile import restore_profile
    restore_profile(db, now)
    # Never reinstate a superseded preference or a weaker, historical teacher restriction.
    db.execute("""DELETE FROM main.skill_progress WHERE (learner_id,skill,policy) IN
               (SELECT learner_id,skill,policy FROM (SELECT * FROM main.skill_progress EXCEPT SELECT * FROM live.skill_progress))""")
    db.execute("DELETE FROM main.skill_locks")
    db.execute("""INSERT INTO main.skill_locks SELECT l.* FROM live.skill_locks l
        JOIN main.users u ON l.learner_id=u.id JOIN main.users t ON l.teacher_id=t.id
        WHERE u.active=1 AND t.active=1""")
    db.execute("DELETE FROM main.pilot_backups")
    db.execute("INSERT INTO main.pilot_backups SELECT * FROM live.pilot_backups WHERE expires_ms>=?", (now,))


def restore(pilot, source, output):
    """Require intact live authority and a registered, unmodified, unexpired backup."""
    if pilot.is_postgres:
        raise ValueError("SQLite maintenance is unavailable on PostgreSQL")
    with _staged_output(pilot, output) as stage, pilot.transaction(write=True) as authority:
        now = pilot.now_ms()
        _verify(authority)
        if authority.execute("SELECT 1 FROM sqlite_master WHERE name='pilot_snapshot_seal'").fetchone():
            raise ValueError("Sealed authority")
        shutil.copyfile(source, stage)
        approved = authority.execute(
            "SELECT 1 FROM pilot_backups WHERE digest=? AND created_ms<=? AND expires_ms>=?",
            (_digest(stage), now, now)).fetchone()
        if not approved:
            raise ValueError("Snapshot unavailable")
        with closing(sqlite3.connect(stage, uri=True)) as db:
            db.execute("PRAGMA foreign_keys=ON")
            db.execute("PRAGMA secure_delete=ON")
            if db.execute("SELECT format_version FROM pilot_snapshot_seal").fetchall() != [(1,)]:
                raise ValueError("Unknown snapshot format")
            db.execute("ATTACH DATABASE ? AS live", (pilot.path.resolve().as_uri() + "?mode=ro",))
            if db.execute("SELECT version FROM main.schema_migrations ORDER BY version").fetchall() != db.execute(
                    "SELECT version FROM live.schema_migrations ORDER BY version").fetchall():
                raise ValueError("Migrations differ")
            with db:
                _replay_authority(db, now, pilot)
                _exclude_expired_records(db)
            db.execute("DETACH DATABASE live")
        _apply_retention(pilot, stage)
        with closing(sqlite3.connect(stage)) as db:
            db.execute("DROP TABLE pilot_snapshot_seal")
            db.execute("VACUUM")
            _verify(db)
    return {"restored": True}


def _receipts(pilot, retry, identifier):
    from .data_rights import process_erasure

    with pilot.transaction() as db:
        receipts = db.execute("""SELECT id, status FROM data_requests WHERE kind='erase'
            AND (? IS NULL OR id=?) ORDER BY created_ms""", (identifier, identifier)).fetchall()
    if identifier and not receipts:
        raise ValueError("Unknown receipt")
    return [process_erasure(pilot, row["id"]) if retry and row["status"] != "done" else dict(row)
            for row in receipts]


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True, dest="command")
    commands.add_parser("snapshot").add_argument("--output", type=Path, required=True)
    recover = commands.add_parser("restore")
    recover.add_argument("--snapshot", type=Path, required=True)
    recover.add_argument("--output", type=Path, required=True)
    for name in ("status", "retry"):
        commands.add_parser(name).add_argument("--id")
    args = parser.parse_args(argv)
    try:
        settings = get_settings()
        if settings.profile != "pilot":
            raise ValueError("Pilot only")
        from .pilot_db import PilotDB
        pilot = PilotDB(settings)
        if pilot.is_postgres and args.command in ("snapshot", "restore"):
            print("SQLite snapshots cannot be used with PostgreSQL.", file=sys.stderr)
            return 1
        if not pilot.is_postgres and not pilot.path.is_file():
            raise ValueError("Missing authority")
        if args.command == "snapshot":
            result = snapshot(pilot, args.output)
        elif args.command == "restore":
            result = restore(pilot, args.snapshot, args.output)
        else:
            result = _receipts(pilot, args.command == "retry", args.id)
        print(json.dumps(result))
        return int(isinstance(result, list) and any(r["status"] != "done" for r in result))
    except (OSError, ValueError, RuntimeError, sqlite3.Error, PostgresError):
        print("Pilot maintenance blocked. Verify authority, snapshot, destination and policy.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
