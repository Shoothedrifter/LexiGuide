"""Offline SQLite import. Integration cases require a disposable PostgreSQL database."""
from contextlib import closing
from dataclasses import replace
import os
import sqlite3
from uuid import uuid4

import psycopg
from psycopg import sql
import pytest

from lexiguide.config import Settings
from lexiguide.data_rights import erase_learner
from lexiguide.pilot_admin import provision_synthetic
from lexiguide.pilot_backup import restore, snapshot
from lexiguide.pilot_db import PilotDB, SCHEMA_VERSION
from lexiguide.pilot_migrate import MigrationError, migrate


PERSONAL_ID = "learner-" + "a" * 32
PERSONAL_SPACE = "personal:" + PERSONAL_ID


def _source(tmp_path, version=22):
    settings = Settings(profile="pilot", mode="development", data_dir=str(tmp_path / "source"),
                        pilot_origin="https://pilot.test", pilot_access_mode="rehearsal")
    source = PilotDB(settings, clock=lambda: 1_800_000_000_000)
    source.initialize(through=version)
    provision_synthetic(source)
    if version >= 24:
        with source.transaction(write=True) as db:
            db.execute("""INSERT OR REPLACE INTO registration_codes
                        VALUES ('student-b','school-one','student',?,999)""", ("e" * 64,))
    return source


def _account(db, user_id, username=None):
    # Synthetic values only. Do not populate an actual password or invitation code.
    db.execute("DELETE FROM registration_codes WHERE user_id=?", (user_id,))
    db.execute("""INSERT INTO password_accounts
        (user_id,school_id,role,mode,username,salt,password_hash,created_ms)
        SELECT id,school_id,role,'rehearsal',?,?,?,123 FROM users WHERE id=?""",
        (username or "test-" + user_id, "a" * 32, "scrypt-v1$" + "b" * 64, user_id))


def _populate(source, version):
    with source.transaction(write=True) as db:
        db.execute("INSERT INTO sessions VALUES ('login','teacher-a',1,2,NULL)")
        db.execute("INSERT INTO invitations VALUES ('invite','teacher-a',2,NULL)")
        db.execute("UPDATE memberships SET revoked_ms=42 WHERE user_id='teacher-b'")
        db.execute("UPDATE guardians SET revoked_ms=43 WHERE guardian_id='guardian-b'")
        db.execute("UPDATE consents SET revoked_ms=44 WHERE learner_id='student-b'")
        db.execute("INSERT INTO attempts VALUES ('a','report','reading','2026-11-07')")
        db.execute("INSERT INTO events VALUES ('a',1,'req',2,'pick','1','matched','2026-11-07')")
        db.execute("INSERT INTO attempt_context VALUES ('a','student-a','reading',NULL,'v1','p1',1)")
        db.execute("""INSERT INTO personal_reading_shares
                      SELECT 'a',guardian_id,granted_ms FROM guardians WHERE learner_id='student-a'""")
        db.execute("INSERT INTO erasure_ledger VALUES ('student-d',1,99)")
        db.execute("INSERT INTO data_requests VALUES ('r','guardian-d','req','student-d','erase','done',1,1)")
        erase_learner(db, "student-d")
        db.execute("""INSERT INTO em_messages VALUES
                      (7,'student-a','t','teacher-a','msg','topic',?,123,NULL),
                      (12,'student-a','t','teacher-a','deleted','topic','removed',123,NULL)""", ("阅读\n\t\\",))
        db.execute("DELETE FROM em_messages WHERE id=12")
        if version >= 24:
            _account(db, "student-a")
            assert db.execute("SELECT 1 FROM registration_codes").fetchone()
        if version >= 26:
            db.execute("UPDATE roster_usernames SET username='test-student-a' WHERE user_id='student-a'")
        if version >= 25:
            db.execute("INSERT INTO schools VALUES (?)", (PERSONAL_SPACE,))
            db.execute("INSERT INTO users(id,school_id,role) VALUES (?,?,'student')", (PERSONAL_ID, PERSONAL_SPACE))
            db.execute("INSERT INTO personal_learners VALUES (?,?)", (PERSONAL_ID, PERSONAL_SPACE))
            _account(db, PERSONAL_ID, "independent.reader")
        if version >= 23:
            db.execute("INSERT INTO wechat_flows VALUES ('pending','state',NULL,999)")
            db.execute("INSERT INTO wechat_teacher_codes VALUES ('invite','school-one')")
            db.execute("""INSERT INTO wechat_teachers VALUES
                          ('subject','app','teacher-a','school-one',1,NULL),
                          ('revoked','app','teacher-b','school-one',2,3)""")


@pytest.mark.parametrize(("mutation", "reason"), [
    ("CREATE TABLE pilot_snapshot_seal (version INTEGER)", "sealed snapshot"),
    ("DELETE FROM schema_migrations WHERE version=12", "migration history"),
    ("ALTER TABLE users ADD COLUMN extra TEXT", "columns"),
    ("INSERT INTO memberships VALUES ('orphan','teacher-a',1,NULL)", "foreign key"),
    ("INSERT INTO erasure_ledger VALUES ('student-a',1,99)", "incomplete erasures"),
    ("INSERT INTO data_requests VALUES ('e','guardian-a','r','student-a','erase','pending',1,1)",
     "incomplete erasures"),
])
def test_rejects_unsafe_sources_before_opening_postgres(tmp_path, mutation, reason):
    source = _source(tmp_path)
    with closing(sqlite3.connect(source.path)) as db, db:
        db.execute("PRAGMA foreign_keys=OFF")
        db.execute(mutation)
    target = PilotDB(replace(source.settings, pilot_database_url="postgresql://unused.invalid/test"))
    before = source.path.read_bytes()
    with pytest.raises(MigrationError, match=reason):
        migrate(source.path, target, apply=True)
    assert source.path.read_bytes() == before


def test_rejects_sqlite_target_missing_input_and_mixed_rosters(tmp_path):
    source = _source(tmp_path)
    with pytest.raises(MigrationError, match="PILOT_DATABASE_URL"):
        migrate(source.path, source, apply=True)
    target = PilotDB(replace(source.settings, pilot_database_url="postgresql://unused.invalid/test",
                             pilot_access_mode="school"))
    with pytest.raises(MigrationError, match="regular SQLite"):
        migrate(tmp_path / "missing", target)
    assert not (tmp_path / "missing").exists()
    with pytest.raises(MigrationError, match="roster"):
        migrate(source.path, target, apply=True)


@pytest.fixture
def pg_target(tmp_path):
    url = os.environ.get("LEXIGUIDE_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("set LEXIGUIDE_TEST_POSTGRES_URL to run the offline migration integration tests")
    schema = "test_migrate_" + uuid4().hex
    with psycopg.connect(url, autocommit=True) as admin:
        admin.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))
        try:
            dsn = psycopg.conninfo.make_conninfo(url, options=f"-c search_path={schema}")
            target = PilotDB(Settings(profile="pilot", data_dir=str(tmp_path / "target"),
                                      pilot_origin="https://pilot.test", pilot_access_mode="rehearsal",
                                      pilot_database_url=dsn))
            with target.transaction() as db:
                assert db.raw.execute("SELECT current_schema()").fetchone()[0] == schema
            target.initialize()
            yield target
        finally:
            admin.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))


@pytest.mark.parametrize("version", [22, 23, 24, 25, 26])
def test_migrate_offline_preserves_history_without_pending_grants(tmp_path, pg_target, version):
    source = _source(tmp_path, version)
    _populate(source, version)
    before = source.path.read_bytes()
    expected = migrate(source.path, pg_target)
    with pg_target.transaction() as db:
        assert not db.execute("SELECT 1 FROM users").fetchone()
    assert migrate(source.path, pg_target, apply=True) == expected
    assert before == source.path.read_bytes()
    with pg_target.transaction(write=True) as db:
        pg = db.raw
        for table in ("sessions", "invitations", "wechat_flows", "wechat_teacher_codes", "registration_codes"):
            assert not pg.execute(sql.SQL("SELECT 1 FROM {}").format(sql.Identifier(table))).fetchone()
        assert pg.execute("SELECT max(version) FROM schema_migrations").fetchone() == (SCHEMA_VERSION,)
        assert expected["roster_usernames"] == 6
        assert dict(pg.execute("SELECT user_id,username FROM roster_usernames")) == {
            "student-a": "test-student-a" if version >= 24 else "student-a", "student-b": "student-b",
            "teacher-a": "teacher-a", "teacher-b": "teacher-b", "guardian-a": "parent-a", "guardian-b": "parent-b",
        }
        assert pg.execute("SELECT attempt,action FROM events").fetchall() == [("a", "pick")]
        assert pg.execute("SELECT guardian_id FROM active_reading_shares").fetchall() == [("guardian-a",)]
        assert pg.execute("SELECT revoked_ms FROM memberships WHERE user_id='teacher-b'").fetchone() == (42,)
        assert pg.execute("SELECT revoked_ms FROM guardians WHERE guardian_id='guardian-b'").fetchone() == (43,)
        assert pg.execute("SELECT DISTINCT revoked_ms FROM consents WHERE learner_id='student-b'").fetchall() == [(44,)]
        assert pg.execute("SELECT * FROM erasure_ledger").fetchall() == [("student-d", 1, 99)]
        assert pg.execute("SELECT active FROM users WHERE id='student-d'").fetchone() == (0,)
        assert pg.execute("SELECT status FROM data_requests WHERE kind='erase'").fetchone() == ("done",)
        assert pg.execute("SELECT teacher_id,revoked_ms FROM wechat_teachers ORDER BY teacher_id").fetchall() == (
            [("teacher-a", None), ("teacher-b", 3)] if version >= 23 else [])
        assert pg.execute("SELECT user_id,school_id FROM personal_learners").fetchall() == (
            [(PERSONAL_ID, PERSONAL_SPACE)] if version >= 25 else [])
        accounts = [("student-a", "test-student-a")] if version >= 24 else []
        if version >= 25:
            accounts.append((PERSONAL_ID, "independent.reader"))
        assert set(pg.execute("SELECT user_id,username,salt,password_hash FROM password_accounts")) == {
            (user, username, "a" * 32, "scrypt-v1$" + "b" * 64) for user, username in accounts}
        assert pg.execute("SELECT id,body FROM em_messages").fetchall() == [(7, "阅读\n\t\\")]
        assert pg.execute("""INSERT INTO em_messages (learner,thread,sender,request_id,topic,body,created_ms)
                             VALUES ('student-a','t','teacher-a','new','topic','next',126) RETURNING id"""
                          ).fetchone() == (13,)
    with pytest.raises(MigrationError, match="contains data"):
        migrate(source.path, pg_target, apply=True)


@pytest.mark.parametrize(("mutation", "reason"), [
    ("UPDATE password_accounts SET school_id='school-two'", "Account bindings"),
    ("UPDATE password_accounts SET role='teacher'", "Account bindings"),
    ("UPDATE password_accounts SET mode='school'", "Account bindings"),
    ("UPDATE password_accounts SET password_hash='invalid'", "credential format"),
    ("UPDATE password_accounts SET salt='invalid'", "credential format"),
])
def test_reject_invalid_accounts_before_import(tmp_path, mutation, reason):
    source = _source(tmp_path, 24)
    with source.transaction(write=True) as db:
        _account(db, "student-a")
        db.execute(mutation)
    target = PilotDB(replace(source.settings, pilot_database_url="postgresql://unused.invalid/test"))
    with pytest.raises(MigrationError, match=reason):
        migrate(source.path, target, apply=True)


def test_snapshot_cannot_revive_expired_codes_or_obsolete_credentials(tmp_path):
    source = _source(tmp_path, 24)
    with source.transaction(write=True) as db:
        for user in ("teacher-a", "student-a", "guardian-a", "guardian-b"):
            _account(db, user)
        assert db.execute("SELECT 1 FROM registration_codes").fetchone()
    sealed, recovered = tmp_path / "sealed.db", tmp_path / "recovered.db"
    snapshot(source, sealed)
    with closing(sqlite3.connect(sealed)) as db:
        assert not db.execute("SELECT 1 FROM registration_codes").fetchone()
    with source.transaction(write=True) as db:
        db.execute("UPDATE password_accounts SET password_hash=? WHERE user_id='teacher-a'", ("scrypt-v1$" + "c" * 64,))
        db.execute("DELETE FROM password_accounts WHERE user_id='student-a'")
        db.execute("UPDATE users SET active=0 WHERE id='guardian-a'")
        _account(db, "teacher-b")
    restore(source, sealed, recovered)
    with closing(sqlite3.connect(recovered)) as db:
        assert not db.execute("SELECT 1 FROM registration_codes").fetchone()
        assert db.execute("SELECT user_id FROM password_accounts").fetchall() == [("guardian-b",)]


def test_late_copy_failure_rolls_back_every_table(tmp_path, pg_target):
    source = _source(tmp_path)
    _populate(source, 22)
    with pg_target.transaction(write=True) as db:
        db.raw.execute("ALTER TABLE em_messages ADD CONSTRAINT reject_test_rows CHECK (false)")
    with pytest.raises(psycopg.errors.CheckViolation):
        migrate(source.path, pg_target, apply=True)
    with pg_target.transaction() as db:
        for table in ("schools", "users", "events", "erasure_ledger", "em_messages"):
            assert not db.raw.execute(sql.SQL("SELECT 1 FROM {}").format(sql.Identifier(table))).fetchone()
