"""Synthetic B05/B07 acceptance. Identities and attempts use the actual pilot API."""
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
from uuid import uuid4

import httpx
import pytest

from test_pilot_reading import share_preview

DAY = 86_400_000
REQUESTS = "/api/me/data-requests"
ATTEMPTS = "/api/pilot/attempts"


def test_deletion_ledger_survives_destructive_cleanup():
    # This independent record must survive purging users and receipts in a restored copy.
    db = sqlite3.connect(":memory:")
    for migration in (Path(__file__).parents[1] / "lexiguide" / "migrations").glob("004_*.sql"):
        db.executescript(migration.read_text())
    assert db.execute("SELECT 1 FROM sqlite_master WHERE name='erasure_ledger'").fetchone()
    db.execute("INSERT INTO erasure_ledger VALUES ('a', 1, 10)")
    with pytest.raises(sqlite3.IntegrityError):
        db.execute("DELETE FROM erasure_ledger")
    with pytest.raises(sqlite3.IntegrityError):
        db.execute("UPDATE erasure_ledger SET learner_id='b'")
    with pytest.raises(sqlite3.IntegrityError):
        db.execute("INSERT OR REPLACE INTO erasure_ledger VALUES ('a', 2, 20)")
    assert db.execute("SELECT * FROM erasure_ledger").fetchall() == [('a', 1, 10)]


def test_backup_refuses_demo_without_creating_files(tmp_path):
    result = subprocess.run([sys.executable, "-m", "lexiguide.pilot_backup", "snapshot",
                             "--output", str(tmp_path / "copy.sqlite3")],
                            capture_output=True, text=True,
                            env={"APP_PROFILE": "demo", "DATA_DIR": str(tmp_path)})
    assert result.returncode != 0
    assert "blocked" in result.stderr and "Traceback" not in result.stderr
    assert not list(tmp_path.iterdir())


async def work(client, private, *, share=True):
    start = await client.post(ATTEMPTS, json={"pack": "reading-01.v1" if share else "seed-shelf.v1"})
    assert start.is_success, start.text
    attempt = start.json()["attemptId"]
    path = f"{ATTEMPTS}/{attempt}"
    pick = await client.post(path + "/actions", json={"requestId": str(uuid4()), "version": 0,
                                                      "action": "pick", "value": "p3s2" if share else "seed1"})
    assert pick.is_success, pick.text
    if share:
        shared = await client.post(path + "/share", json=await share_preview(client, attempt))
        assert shared.is_success, shared.text
    reason = await client.post(path + "/actions", json={"requestId": str(uuid4()), "version": 1,
                                                        "action": "reason", "value": private})
    assert reason.is_success, reason.text
    return attempt


def request(kind="export", learner="student-a", **extra):
    return {"kind": kind, "learnerId": learner, "requestId": str(uuid4()), **extra}


async def test_requests_are_scoped_and_download_requires_fresh_proof(pilot_env):
    env = pilot_env
    student, other = await env.client("student-a"), await env.client("student-b")
    await work(student, "ONLY-ALPHA")
    await work(other, "ONLY-BRAVO")
    data = request()
    first = await student.post(REQUESTS, json=data)
    assert first.is_success, first.text
    receipt = first.json()
    assert receipt["status"] == "done" and "ONLY-ALPHA" not in first.text
    assert (await student.post(REQUESTS, json=data)).json() == receipt
    assert (await student.post(REQUESTS, json={**data, "kind": "erase"})).status_code == 409
    path = REQUESTS + "/" + receipt["id"]
    assert (await student.get(path)).json() == receipt
    assert (await other.get(path)).status_code == 404
    for user in ("teacher-a", "guardian-none", "guardian-b", "guardian-c", "student-b"):
        outsider = await env.client(user)
        assert (await outsider.post(REQUESTS, json=request())).status_code in (403, 404)
        assert (await outsider.post(REQUESTS, json=request("erase", code=env.invite(user)))).status_code in (403, 404)
        assert (await outsider.post(path + "/download", json={"code": env.invite(user)})).status_code == 404

    assert (await student.post(path + "/download", json={})).status_code in (400, 401, 403)
    wrong = env.invite("student-b")
    assert (await student.post(path + "/download", json={"code": wrong})).status_code in (401, 403)
    proof = {"code": env.invite("student-a")}
    download = await student.post(path + "/download", json=proof)
    assert download.status_code == 200 and "no-store" in download.headers["cache-control"]
    assert "attachment" in download.headers["content-disposition"]
    assert "ONLY-ALPHA" in download.text
    assert download.json()["facts"] and len(download.json()["attempts"]) == 1
    for forbidden in ("ONLY-BRAVO", "teacher-a", "student-b", "he finds it hard to make friends",
                      "report", "requestId", "issuer_id", proof["code"]):
        assert forbidden not in download.text
    assert (await student.post(path + "/download", json=proof)).status_code in (401, 403)


async def test_guardian_rechecked_at_download_only_sees_shared_version(pilot_env):
    env = pilot_env
    student, family = await env.client("student-a"), await env.client("guardian-a")
    await work(student, "DRAFT-AFTER-SHARE")
    await work(student, "UNSHARED", share=False)
    receipt = (await family.post(REQUESTS, json=request())).json()
    path = REQUESTS + "/" + receipt["id"] + "/download"
    exported = await family.post(path, json={"code": env.invite("guardian-a")})
    assert exported.is_success, exported.text
    assert len(exported.json()["attempts"]) == 1
    assert [event["seq"] for event in exported.json()["attempts"][0]["events"]] == [1]
    assert "DRAFT-AFTER-SHARE" not in exported.text and "UNSHARED" not in exported.text
    assert not exported.json()["facts"]
    with env.pilot.transaction(write=True) as db:
        db.execute("UPDATE guardians SET revoked_ms=? WHERE guardian_id='guardian-a'", (env.pilot.now_ms(),))
    assert (await family.post(path, json={"code": env.invite("guardian-a")})).status_code in (403, 404)
    assert (await family.post(REQUESTS, json=request("erase", code=env.invite("guardian-a")))).status_code in (403, 404)


async def test_withdrawal_disables_guardian_export_and_evaluation_but_allows_self_erasure(pilot_env):
    env = pilot_env
    student, family = await env.client("student-a"), await env.client("guardian-a")
    await work(student, "DO-NOT-RELEASE")
    guardian_export = (await family.post(REQUESTS, json=request())).json()["id"]
    mine = (await student.post(REQUESTS, json=request())).json()["id"]
    with env.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET revoked_ms=? WHERE learner_id='student-a' AND purpose='evaluation'",
                   (env.pilot.now_ms(),))
    allowed = await student.post(f"{REQUESTS}/{mine}/download", json={"code": env.invite("student-a")})
    assert allowed.json()["facts"] == [] and "DO-NOT-RELEASE" in allowed.text
    with env.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET revoked_ms=? WHERE learner_id='student-a'", (env.pilot.now_ms(),))
    download = await family.post(f"{REQUESTS}/{guardian_export}/download", json={"code": env.invite("guardian-a")})
    assert download.status_code in (403, 404)
    result = await student.post(f"{REQUESTS}/{mine}/download", json={"code": env.invite("student-a")})
    assert result.status_code in (403, 404) and "DO-NOT-RELEASE" not in result.text
    assert (await student.get(f"{REQUESTS}/{mine}")).status_code in (403, 404)
    assert (await student.post(REQUESTS, json=request())).status_code in (403, 404)
    assert (await student.post(REQUESTS, json=request("erase"))).status_code in (400, 401, 403)
    deleted = await student.post(REQUESTS, json=request("erase", code=env.invite("student-a")))
    assert deleted.json()["status"] == "done"
    assert (await student.get("/api/me")).status_code == 401


async def test_failed_cleanup_stays_denied_and_can_retry_without_leaking_diagnostics(pilot_env, caplog):
    env = pilot_env
    student, family = await env.client("student-a"), await env.client("guardian-a")
    other = await env.client("student-b")
    a = await work(student, "PRIVATE-REASON")
    b = await work(other, "PRESERVE-OTHER")
    with env.pilot.transaction(write=True) as db:
        db.execute("""INSERT INTO measurement_allocations VALUES
            ('student-a', 'wave', 'item', 'test', 'synthetic', 'assigned', ?, ?)""", (env.pilot.now_ms() + DAY, a))
        db.execute("""CREATE TRIGGER storage_failure BEFORE DELETE ON attempts
                      BEGIN SELECT RAISE(ABORT,'sensitive storage diagnostic'); END""")
    sample = request("erase", code=env.invite("guardian-a"))
    failed = await family.post(REQUESTS, json=sample)
    assert failed.is_success and failed.json()["status"] == "failed"
    assert failed.json()["backupExpiresMs"] == env.pilot.now_ms() + env.pilot.settings.pilot_backup_days * DAY
    assert (await student.get("/api/me")).status_code == 401
    assert not (await family.get(f"{ATTEMPTS}/{a}/report")).is_success
    path = f"{REQUESTS}/{failed.json()['id']}"
    assert (await family.get(path)).json()["status"] == "failed"
    assert (await other.post(path + "/retry", json={})).status_code == 404
    with env.pilot.transaction(write=True) as db:
        assert db.execute("SELECT 1 FROM learning_facts WHERE learner_id='student-a'").fetchone()
        db.execute("DROP TRIGGER storage_failure")
    done = await family.post(path + "/retry", json={})
    assert done.json()["status"] == "done"
    assert (await family.post(REQUESTS, json=sample)).json() == done.json()
    assert (await family.get(path)).json() == done.json()
    for term in ("PRIVATE-REASON", "sensitive storage diagnostic", sample["code"], a):
        assert term not in failed.text + done.text + caplog.text
    with env.pilot.transaction(write=False) as db:
        for table, key in (("attempt_context", "learner_id"), ("learning_facts", "learner_id"),
                           ("measurement_allocations", "learner_id"), ("sessions", "user_id"),
                           ("invitations", "user_id"), ("consents", "learner_id"),
                           ("memberships", "user_id"), ("guardians", "learner_id")):
            assert not db.execute(f"SELECT 1 FROM {table} WHERE {key}='student-a'").fetchone()
        assert not db.execute("SELECT 1 FROM events WHERE attempt=?", (a,)).fetchone()
        assert db.execute("SELECT value FROM events WHERE attempt=? AND seq=2", (b,)).fetchone()[0] == "PRESERVE-OTHER"
        assert db.execute("SELECT count(*) FROM learning_facts WHERE learner_id='student-b'").fetchone()[0] == 2
    assert (await other.get("/api/me")).status_code == 200


async def test_restore_replays_deletions_and_revocations_before_release(pilot_env, tmp_path):
    from lexiguide.pilot_backup import restore, snapshot

    env = pilot_env
    a = await work(await env.client("student-a"), "FORGOTTEN-ALPHA")
    b = await work(await env.client("student-b"), "SURVIVING-BRAVO")
    env.invite("student-d")
    with env.pilot.transaction(write=True) as db:
        db.execute("""INSERT INTO measurement_allocations VALUES
            ('student-b', 'wave', 'item', 'test', 'synthetic', 'assigned', ?, ?)""", (env.pilot.now_ms() + DAY, b))
    copy, recovered = tmp_path / "old.sqlite3", tmp_path / "checked.sqlite3"
    snapshot(env.pilot, copy)
    assert copy.stat().st_mode & 0o077 == 0
    family = await env.client("guardian-a")
    response = await family.post(REQUESTS, json=request("erase", code=env.invite("guardian-a")))
    assert response.json()["status"] == "done"
    with env.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET revoked_ms=? WHERE learner_id='student-b'", (env.pilot.now_ms(),))
        db.execute("UPDATE memberships SET revoked_ms=? WHERE user_id='teacher-b'", (env.pilot.now_ms(),))
        db.execute("DELETE FROM guardians WHERE guardian_id='guardian-b'")
        db.execute("UPDATE users SET active=0 WHERE id='student-c'")
        db.execute("UPDATE attempt_context SET shared_version=NULL WHERE attempt_id=?", (b,))
        db.execute("UPDATE measurement_allocations SET status='withdrawn' WHERE learner_id='student-b'")
    restore(env.pilot, copy, recovered)
    assert recovered.stat().st_mode & 0o077 == 0
    db = sqlite3.connect(recovered)
    assert not db.execute("PRAGMA foreign_key_check").fetchall()
    assert not db.execute("SELECT 1 FROM attempts WHERE id=?", (a,)).fetchone()
    assert not db.execute("SELECT 1 FROM learning_facts WHERE learner_id='student-a'").fetchone()
    assert db.execute("SELECT 1 FROM erasure_ledger WHERE learner_id='student-a'").fetchone()
    assert db.execute("SELECT value FROM events WHERE attempt=? AND seq=2", (b,)).fetchone()[0] == "SURVIVING-BRAVO"
    assert db.execute("SELECT count(*) FROM learning_facts WHERE learner_id='student-b'").fetchone()[0] == 2
    assert not db.execute("SELECT 1 FROM sessions").fetchone()
    assert not db.execute("SELECT 1 FROM invitations").fetchone()
    assert db.execute("SELECT status FROM measurement_allocations WHERE learner_id='student-b'").fetchone()[0] == "withdrawn"
    assert db.execute("SELECT shared_version FROM attempt_context WHERE attempt_id=?", (b,)).fetchone()[0] is None
    assert not db.execute("SELECT 1 FROM users WHERE id IN ('student-a','student-c') AND active=1").fetchone()
    for table, clause in (("consents", "learner_id='student-b'"), ("memberships", "user_id='teacher-b'"),
                          ("guardians", "guardian_id='guardian-b'")):
        assert not db.execute(f"SELECT 1 FROM {table} WHERE {clause} AND revoked_ms IS NULL").fetchone()
    db.close()
    assert b"FORGOTTEN-ALPHA" not in recovered.read_bytes()


async def test_restore_refuses_expired_or_changed_snapshot_and_existing_destination(pilot_env, tmp_path):
    from lexiguide.pilot_backup import restore, snapshot

    env = pilot_env
    source, target = tmp_path / "old.sqlite3", tmp_path / "target.sqlite3"
    snapshot(env.pilot, source)
    target.write_bytes(b"preserve")
    with pytest.raises(FileExistsError):
        restore(env.pilot, source, target)
    assert target.read_bytes() == b"preserve"
    target.unlink()
    edited = tmp_path / "edited.sqlite3"
    edited.write_bytes(source.read_bytes() + b"changed")
    with pytest.raises(ValueError):
        restore(env.pilot, edited, target)
    assert not target.exists()
    env.advance(env.pilot.settings.pilot_backup_days * DAY + 1)
    with pytest.raises(ValueError):
        restore(env.pilot, source, target)
    assert not target.exists()


def test_offline_retry_picks_up_interrupted_erasure_and_restores_without_stale_access(tmp_path):
    from lexiguide.config import get_settings
    from lexiguide.pilot_db import PilotDB

    args = {"APP_PROFILE": "pilot", "PILOT_STORAGE": "sqlite-legacy", "PILOT_ORIGIN": "https://school.test",
            "PILOT_IDENTITY_SOURCE": "school-roster", "PILOT_SUMMARY_DAYS": "49",
            "DATA_DIR": str(tmp_path)}
    store = PilotDB(get_settings(args))
    store.initialize()

    def run(*command):
        return subprocess.run([sys.executable, "-m", "lexiguide.pilot_backup", *command],
                              capture_output=True, text=True, env=args)

    with store.transaction(write=True) as db:
        db.execute("INSERT INTO schools VALUES ('alpha')")
        db.execute("INSERT INTO users VALUES ('unlogged-learner', 'alpha', 'student', 1)")
        db.execute("INSERT INTO users VALUES ('unlogged-parent', 'alpha', 'guardian', 1)")
        db.execute("INSERT INTO guardians VALUES ('unlogged-parent', 'unlogged-learner', 0, NULL)")
        db.execute("INSERT INTO sessions VALUES ('unlogged-session', 'unlogged-learner', 1, 2, NULL)")
    before, after = tmp_path / "before.sqlite3", tmp_path / "after.sqlite3"
    assert run("snapshot", "--output", before).returncode == 0
    identifier = str(uuid4())
    with store.transaction(write=True) as db:
        db.execute("INSERT INTO data_requests VALUES (?, 'unlogged-learner', ?, 'unlogged-learner', 'erase', 'running', 1, 1)",
                   (identifier, str(uuid4())))
        db.execute("INSERT INTO erasure_ledger VALUES ('unlogged-learner', 1, 2)")
    assert run("snapshot", "--output", tmp_path / "unsafe.sqlite3").returncode != 0
    pending = run("status", "--id", identifier)
    assert pending.returncode == 1 and "running" in pending.stdout
    retried = run("retry")
    assert retried.returncode == 0 and "done" in retried.stdout
    assert "unlogged-" not in pending.stdout + pending.stderr + retried.stdout + retried.stderr
    assert run("restore", "--snapshot", before, "--output", after).returncode == 0
    with store.transaction() as db, sqlite3.connect(after) as copy:
        for connection in (db, copy):
            assert not connection.execute("SELECT 1 FROM sessions").fetchone()
            assert not connection.execute("SELECT 1 FROM guardians").fetchone()
            assert connection.execute("SELECT 1 FROM erasure_ledger").fetchone()
            assert not connection.execute("SELECT 1 FROM users WHERE active AND role='student'").fetchone()


async def test_no_anonymous_rights_and_no_sensitive_path_in_error_logs(tmp_path):
    from lexiguide.app import create_app
    from lexiguide.config import get_settings

    records = []
    settings = get_settings({"APP_PROFILE": "pilot", "PILOT_STORAGE": "sqlite-legacy", "PILOT_ORIGIN": "https://school.test",
                             "PILOT_IDENTITY_SOURCE": "school-roster", "PILOT_SUMMARY_DAYS": "49",
                             "NODE_ENV": "development", "DATA_DIR": str(tmp_path)})
    app = create_app(settings, log=records.append)
    async with app.router.lifespan_context(app), httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="https://school.test",
            headers={"X-LexiGuide-Client": "web", "Origin": "https://school.test"}) as client:
        sample = request("erase", code="unlogged-code")
        path = f"{REQUESTS}/{sample['requestId']}"
        assert (await client.post(REQUESTS, json=sample)).status_code == 401
        assert (await client.get(path)).status_code == 401
        assert (await client.post(path + "/download", json={"code": "unlogged-code"})).status_code == 401
        assert all(key not in str(records) for key in ("unlogged-code", "student-a", sample["requestId"]))


def test_expired_receipts_do_not_keep_family_links_or_remove_unfinished_work(tmp_path):
    from lexiguide import data_rights
    from lexiguide.config import get_settings
    from lexiguide.pilot_db import PilotDB

    store = PilotDB(get_settings({"APP_PROFILE": "pilot", "PILOT_STORAGE": "sqlite-legacy", "PILOT_ORIGIN": "https://school.test",
                                  "PILOT_IDENTITY_SOURCE": "school-roster", "PILOT_SUMMARY_DAYS": "49",
                                  "DATA_DIR": str(tmp_path)}), clock=lambda: 80 * DAY)
    store.initialize()
    with store.transaction(write=True) as db:
        db.executemany("INSERT INTO erasure_ledger VALUES (?, 1, 2)", [("a",), ("b",)])
        db.executemany("INSERT INTO data_requests VALUES (?, 'g', ?, ?, ?, ?, 1, 1)", [
            ("1", "a", "a", "erase", "done"), ("2", "b", "b", "erase", "failed"),
            ("3", "c", "c", "export", "done")])
        db.execute("INSERT INTO pilot_backups VALUES ('old', 1, 2)")
    data_rights.cleanup_rights(store)
    with store.transaction() as db:
        assert [r[0] for r in db.execute("SELECT id FROM data_requests")] == ["2"]
        assert not db.execute("SELECT 1 FROM pilot_backups").fetchone()
        assert db.execute("SELECT COUNT(*) FROM erasure_ledger").fetchone()[0] == 2


async def test_raw_snapshot_cannot_be_booted_or_redeem_old_credentials(pilot_env, tmp_path):
    from dataclasses import replace
    from lexiguide.pilot_backup import snapshot, restore
    from lexiguide.pilot_db import PilotDB

    env = pilot_env
    await env.client("student-a")
    env.invite("guardian-a")
    destination = tmp_path / "other"
    destination.mkdir()
    copy = destination / "pilot.sqlite3"
    snapshot(env.pilot, copy)
    db = PilotDB(replace(env.pilot.settings, data_dir=str(destination)))
    with pytest.raises(RuntimeError):
        db.initialize()
    with sqlite3.connect(copy) as conn:
        assert not conn.execute("SELECT 1 FROM invitations").fetchone()
        assert not conn.execute("SELECT 1 FROM sessions").fetchone()
    checked = tmp_path / "restored.sqlite3"
    restore(env.pilot, copy, checked)
    shutil.copyfile(checked, copy)
    db.initialize()


async def test_expired_raw_answers_and_facts_are_filtered_even_before_cleanup(pilot_env):
    env = pilot_env
    await work(await env.client("student-a"), "EXPIRED-DRAFT")
    env.advance(42 * DAY)
    for count in (2, 0):
        student = await env.client("student-a")
        receipt = (await student.post(REQUESTS, json=request())).json()
        response = await student.post(f"{REQUESTS}/{receipt['id']}/download", json={"code": env.invite("student-a")})
        assert response.is_success, response.text
        assert len(response.json()["facts"]) == count
        assert response.json()["attempts"] == [] and "EXPIRED-DRAFT" not in response.text
        env.advance(7 * DAY + 1)


async def test_restore_cannot_extend_a_purged_raw_or_summary_window(pilot_factory, tmp_path):
    from dataclasses import replace
    from lexiguide.pilot_backup import snapshot, restore
    from lexiguide.pilot_db import PilotDB

    async with pilot_factory(SESSION_RETENTION_DAYS="1", PILOT_BACKUP_DAYS="60") as env:
        attempt = await work(await env.client("student-a"), "OLD-WINDOW")
        with env.pilot.transaction(write=True) as db:
            db.execute("""INSERT INTO measurement_allocations VALUES
                ('student-a', 'wave', 'item', 'test', 'synthetic', 'assigned', ?, ?)""",
                       (env.pilot.now_ms() + 49 * DAY, attempt))
        before = tmp_path / "before.sqlite3"
        snapshot(env.pilot, before)
        env.advance(DAY + 1)
        env.app.state.reading.cleanup()
        assert not env.rows("SELECT 1 FROM attempts")
        # The recovery operator now has a longer window than the one used to purge.
        later = PilotDB(replace(env.pilot.settings, retention_days=90), clock=env.pilot.now_ms)
        first = tmp_path / "after.sqlite3"
        restore(later, before, first)
        with sqlite3.connect(first) as db:
            assert not db.execute("SELECT 1 FROM attempts").fetchone()
            assert not db.execute("SELECT 1 FROM events").fetchone()
            assert db.execute("SELECT count(*) FROM learning_facts").fetchone()[0] == 2
        assert b"OLD-WINDOW" not in first.read_bytes()
        with env.pilot.transaction(write=True) as db:
            db.execute("UPDATE learning_facts SET expires_ms=?", (env.pilot.now_ms(),))
            db.execute("UPDATE measurement_allocations SET expires_ms=?", (env.pilot.now_ms(),))
        env.advance(1)
        env.app.state.reading.cleanup()
        second = tmp_path / "later.sqlite3"
        restore(later, before, second)
        with sqlite3.connect(second) as db:
            assert not db.execute("SELECT 1 FROM learning_facts").fetchone()
            assert not db.execute("SELECT 1 FROM measurement_allocations").fetchone()


async def test_revoked_guardian_cannot_drive_an_unfinished_erasure(pilot_env):
    from lexiguide.data_rights import process_erasure

    env = pilot_env
    family = await env.client("guardian-a")
    await work(await env.client("student-a"), "SYNTHETIC-ONLY")
    with env.pilot.transaction(write=True) as db:
        db.execute("""CREATE TRIGGER interrupted BEFORE DELETE ON attempts
                      BEGIN SELECT RAISE(ABORT,'unavailable'); END""")
    sample = request("erase", code=env.invite("guardian-a"))
    receipt = (await family.post(REQUESTS, json=sample)).json()
    assert receipt["status"] == "failed"
    with env.pilot.transaction(write=True) as db:
        db.execute("DROP TRIGGER interrupted")
        db.execute("UPDATE guardians SET revoked_ms=? WHERE guardian_id='guardian-a'", (env.pilot.now_ms(),))
    path = f"{REQUESTS}/{receipt['id']}"
    assert (await family.get(path)).status_code == 404
    assert (await family.post(REQUESTS, json=sample)).status_code == 404
    assert (await family.post(path + "/retry", json={})).status_code == 404
    assert process_erasure(env.pilot, receipt["id"])["status"] == "done"
