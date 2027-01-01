"""G10/G11. Rehearse changes to family access across the pilot's real API and recovery path."""
from contextlib import closing
from dataclasses import replace
import sqlite3

import pytest

import test_data_rights as rights
from lexiguide.pilot_admin import provision_synthetic
from lexiguide.pilot_backup import restore, snapshot
from lexiguide.pilot_db import PilotDB
from test_pilot_reading import ATTEMPTS, PACK, action


async def attempts(client):
    response = await client.get("/api/pilot/workspace")
    assert response.is_success, response.text
    return next(row["attempts"] for row in response.json()["learners"] if row["id"] == "student-a")


async def download(env, client, name):
    receipt = await client.post(rights.REQUESTS, json=rights.request())
    assert receipt.is_success, receipt.text
    result = await client.post(f"{rights.REQUESTS}/{receipt.json()['id']}/download", json={"code": env.invite(name)})
    assert result.is_success, result.text
    return result.json()


def change_binding(env, guardian):
    env.advance(1)
    with env.pilot.transaction(write=True) as db:
        db.execute("""INSERT INTO guardians VALUES (?,'student-a',?,NULL)
            ON CONFLICT(guardian_id,learner_id) DO UPDATE SET granted_ms=excluded.granted_ms""",
                   (guardian, env.time))


@pytest.mark.parametrize("guardian", ["guardian-a", "guardian-none"])
@pytest.mark.parametrize("surface", ["workspace", "report", "export"])
async def test_new_or_rebound_guardian_cannot_inherit_personal_reading(pilot_env, guardian, surface):
    student = await pilot_env.client("student-a")
    key = await rights.work(student, "still a private draft")
    path = f"{ATTEMPTS}/{key}/report"
    original = await pilot_env.client("guardian-a")
    assert (await original.get(path)).json()["version"] == 1
    change_binding(pilot_env, guardian)
    family = await pilot_env.client(guardian)
    if surface == "workspace":
        assert not await attempts(family)
    elif surface == "report":
        assert (await family.get(path)).status_code == 404
    else:
        assert not (await download(pilot_env, family, guardian))["attempts"]
    if guardian != "guardian-a":
        assert (await original.get(path)).json()["version"] == 1


async def test_duplicate_or_stale_confirmation_cannot_add_a_guardian_to_the_same_version(pilot_env):
    student = await pilot_env.client("student-a")
    key = (await student.post(ATTEMPTS, json={"pack": PACK})).json()["attemptId"]
    path = f"{ATTEMPTS}/{key}"
    assert (await student.post(path + "/actions", json=action(0))).is_success
    first, = await attempts(student)
    stale = {"version": 1, "shareAudience": first["shareAudience"]}
    change_binding(pilot_env, "guardian-none")
    assert (await student.post(path + "/share", json=stale)).status_code == 409
    assert not await attempts(await pilot_env.client("guardian-none"))
    assert (await student.post(path + "/share", json={"version": 1})).status_code == 409
    current, = await attempts(student)
    original = {"version": 1, "shareAudience": current["shareAudience"]}
    assert (await student.post(path + "/share", json=original)).is_success
    assert (await student.post(path + "/share", json=original)).is_success
    previous, = await attempts(student)
    assert previous["sharedVersion"] == 1
    assert "guardian-" not in previous["shareAudience"]
    change_binding(pilot_env, "guardian-a")
    family = await pilot_env.client("guardian-a")
    assert (await student.post(path + "/share", json=original)).status_code == 409
    assert not await attempts(family)
    current, = await attempts(student)
    assert current["sharedVersion"] is None and current["shareAudience"] != previous["shareAudience"]
    confirmed = original | {"shareAudience": current["shareAudience"]}
    assert (await student.post(path + "/share", json=confirmed)).is_success
    item, = await attempts(family)
    assert item["version"] == 1 and "shareAudience" not in item
    assert (await family.get(path + "/report")).json()["version"] == 1


async def test_upgrade_keeps_personal_events_but_cannot_infer_a_legacy_audience(pilot_env, tmp_path, monkeypatch):
    old = PilotDB(replace(pilot_env.pilot.settings, data_dir=str(tmp_path / "old")), clock=lambda: pilot_env.time)
    old.initialize(through=21)
    provision_synthetic(old)
    with old.transaction(write=True) as db:
        db.execute("INSERT INTO attempts VALUES ('old','secret',?,'2027-01-15T08:00:00.000Z')", (PACK,))
        db.execute("INSERT INTO attempt_context VALUES ('old','student-a','reading',NULL,?,'v1',1)", (PACK,))
        db.execute("INSERT INTO events VALUES ('old',1,'request',0,'pick','p3s2','accepted','2027-01-15T08:00:00.000Z')")
    before = tmp_path / "migration-021.db"
    snapshot(old, before)
    old.initialize()
    old.initialize()
    with pytest.raises(ValueError, match="Migrations differ"):
        restore(old, before, tmp_path / "wrong-version.db")
    monkeypatch.setattr(pilot_env.pilot, "path", old.path)
    family, student = await pilot_env.client("guardian-a"), await pilot_env.client("student-a")
    path = f"{ATTEMPTS}/old"
    assert not await attempts(family)
    assert (await family.get(path + "/report")).status_code == 404
    assert not (await download(pilot_env, family, "guardian-a"))["attempts"]
    item, = await attempts(student)
    assert item["version"] == 1 and item["sharedVersion"] is None
    assert (await student.post(path + "/share", json={"version": 1})).status_code == 409
    assert (await student.post(path + "/share", json={"version": 1, "shareAudience": item["shareAudience"]})).is_success
    assert (await family.get(path + "/report")).json()["events"][0]["value"] == "p3s2"


@pytest.mark.parametrize("change", ["withdraw", "rebind"])
async def test_restore_does_not_reinstate_a_removed_personal_release(pilot_env, tmp_path, monkeypatch, change):
    student = await pilot_env.client("student-a")
    key = await rights.work(student, "owner-only")
    sealed, recovered = tmp_path / "before.db", tmp_path / "after.db"
    snapshot(pilot_env.pilot, sealed)
    if change == "rebind":
        change_binding(pilot_env, "guardian-a")
    else:
        with pilot_env.pilot.transaction(write=True) as db:
            db.execute("DELETE FROM personal_reading_shares WHERE attempt_id=?", (key,))
    restore(pilot_env.pilot, sealed, recovered)
    monkeypatch.setattr(pilot_env.pilot, "path", recovered)
    assert not pilot_env.rows("SELECT 1 FROM personal_reading_shares")
    if change == "rebind":
        # The old relationship is revoked on recovery. Even a separately
        # verified new binding must require a fresh confirmation.
        with pilot_env.pilot.transaction(write=True) as db:
            assert db.execute("SELECT revoked_ms FROM guardians WHERE guardian_id='guardian-a'").fetchone()[0]
            db.execute("UPDATE guardians SET revoked_ms=NULL,granted_ms=? WHERE guardian_id='guardian-a'",
                       (pilot_env.time,))
    family = await pilot_env.client("guardian-a")
    assert not await attempts(family)
    assert (await family.get(f"{ATTEMPTS}/{key}/report")).status_code == 404
    assert not (await download(pilot_env, family, "guardian-a"))["attempts"]
    assert (await attempts(await pilot_env.client("student-a")))[0]["version"] == 2


async def test_recovery_replays_pending_erasure_across_reading_classwork_writing_and_messages(
        pilot_env, tmp_path, monkeypatch):
    import test_family_reports as family
    import test_rubric_versions as writing
    import test_school_messages as inbox
    from lexiguide.extensions import set_extension

    for feature in ("writing", "messages"):
        set_extension(pilot_env.pilot, "school-one", feature)
    teacher, student, task = await family.submitted(pilot_env, "Alpha classwork")
    await family.share(teacher, task, family.V1 | {"family": family.OPTIONS})
    guardian = await pilot_env.client("guardian-a")
    first = await rights.work(student, "Alpha personal")
    other = await rights.work(await pilot_env.client("student-b"), "Bravo personal")
    item = await writing.assign(teacher, student)
    path = writing.ROOT + "/" + item["id"]
    await writing.send(student, path + "/submit", writing.writing(first="Alpha rough", final="Alpha final"))
    await writing.send(teacher, path + "/share", await writing.share_preview(teacher, item))
    channel = (await inbox.thread(teacher))["id"]
    thread_path = f"{inbox.ROOT}/{channel}"
    assert (await teacher.post(thread_path + "/messages", json=inbox.message(text="Alpha message"))).is_success
    assert (await teacher.put(thread_path + "/note", json={"text": "Alpha private", "expectedVersion": 0})).is_success
    assert (await family.weekly(guardian))["releasedItems"]
    assert "Alpha rough" not in str(await writing.desk(guardian))
    assert "Alpha private" not in str(await inbox.thread(guardian))
    sealed, recovered = tmp_path / "all.db", tmp_path / "recovered.db"
    snapshot(pilot_env.pilot, sealed)
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("""CREATE TRIGGER interrupted BEFORE DELETE ON attempts
            BEGIN SELECT RAISE(ABORT,'interrupted'); END""")
    receipt = await guardian.post(rights.REQUESTS, json=rights.request("erase", code=pilot_env.invite("guardian-a")))
    assert receipt.json()["status"] == "failed"
    for url in (family.WEEK, inbox.ROOT, writing.ROOT, f"{ATTEMPTS}/{first}/report"):
        assert (await guardian.get(url)).status_code == 404
    assert not await family.work(guardian)
    assert not await family.work(teacher)
    assert (await student.get("/api/me")).status_code == 401
    restore(pilot_env.pilot, sealed, recovered)
    with closing(sqlite3.connect(recovered)) as db:
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        assert db.execute("SELECT status FROM data_requests WHERE id=?", (receipt.json()["id"],)).fetchone() == ("done",)
        assert db.execute("SELECT attempt_id FROM personal_reading_shares").fetchall() == [(other,)]
        assert db.execute("SELECT DISTINCT learner_id FROM learning_facts").fetchall() == [("student-b",)]
        for table in ("assignment_submissions", "assignment_shares", "family_release_revisions", "er_works",
                      "er_versions", "er_shares", "er_receipts", "em_messages", "em_notes"):
            assert not db.execute(f"SELECT 1 FROM {table}").fetchall(), table
    assert b"Alpha " not in recovered.read_bytes()
    monkeypatch.setattr(pilot_env.pilot, "path", recovered)
    assert (await guardian.get("/api/me")).status_code == 401
    survivor = await pilot_env.client("guardian-b")
    assert (await survivor.get(f"{ATTEMPTS}/{other}/report")).json()["version"] == 1
    assert (await (await pilot_env.client("student-b")).get(f"{ATTEMPTS}/{other}/report")).json()[
        "events"][1]["value"] == "Bravo personal"


async def test_unpublished_feedback_change_invalidates_only_the_old_classroom_preview(pilot_env):
    import test_family_reports as family

    teacher, _, path = await family.submitted(pilot_env)
    guardian = await pilot_env.client("guardian-a")
    preview = (await family.work(teacher))[0]["recipients"][0]["versions"][0]
    command = family.V1 | {"shareRevision": preview["shareRevision"], "shareAudience": preview["shareAudience"],
                           "family": family.OPTIONS}
    await family.post(teacher, path + "/return", family.V1 | {"feedback": "Newly returned"})
    assert (await teacher.post(path + "/share", json=command)).status_code == 409
    assert not await family.work(guardian)
    updated = (await family.work(teacher))[0]["recipients"][0]["versions"][0]
    await family.post(teacher, path + "/share", command | {"shareRevision": updated["shareRevision"]})
    assert "Newly returned" in str(await family.work(guardian))
    published = (await family.work(teacher))[0]["recipients"][0]["versions"][0]
    old = family.V1 | {"shareRevision": updated["shareRevision"]}
    assert (await teacher.post(path + "/unshare", json=old)).status_code == 409
    await family.post(teacher, path + "/unshare", family.V1 | {"shareRevision": published["shareRevision"]})
    assert not await family.work(guardian)


@pytest.mark.parametrize("module", ["classroom", "writing"])
async def test_new_guardian_between_teacher_preview_and_confirmation_requires_refresh(pilot_env, module):
    import test_family_reports as family
    import test_rubric_versions as writing
    from lexiguide.extensions import set_extension

    if module == "classroom":
        teacher, _, path = await family.submitted(pilot_env)
        command = family.V1 | {"family": family.OPTIONS}

        async def versions(client):
            return [v for row in await family.work(client) for v in row["recipients"][0]["versions"]]
    else:
        set_extension(pilot_env.pilot, "school-one", "writing")
        teacher, student = await pilot_env.client("teacher-a"), await pilot_env.client("student-a")
        item = await writing.assign(teacher, student)
        path = writing.ROOT + "/" + item["id"]
        await writing.send(student, path + "/submit", writing.writing())
        command = writing.command(submissionVersion=1, shared=True)

        async def versions(client):
            return [v for row in (await writing.desk(client))["works"] for v in row["versions"]]

    original, = await versions(teacher)
    change_binding(pilot_env, "guardian-none")
    newcomer = await pilot_env.client("guardian-none")
    stale = command | {"shareRevision": original["shareRevision"], "shareAudience": original["shareAudience"]}
    assert (await teacher.post(path + "/share", json=stale)).status_code == 409
    legacy = command | {"shareRevision": original["shareRevision"]}
    assert (await teacher.post(path + "/share", json=legacy)).status_code == 409
    assert not await versions(newcomer)
    updated, = await versions(teacher)
    assert updated["shareAudience"] != original["shareAudience"]
    fresh = stale | {"shareAudience": updated["shareAudience"]}
    await family.post(teacher, path + "/share", fresh)
    released, = await versions(newcomer)
    assert "shareAudience" not in released
    published, = await versions(teacher)
    change_binding(pilot_env, "guardian-b")
    assert (await teacher.post(path + "/share", json=fresh)).status_code == 409
    assert not await versions(await pilot_env.client("guardian-b"))
    if module == "classroom":
        await family.post(teacher, path + "/return", family.V1 | {"feedback": "Later response"})
        await family.post(teacher, path + "/unshare", family.V1 | {"shareRevision": published["shareRevision"]})
    else:
        await writing.send(teacher, path + "/share", writing.command(
            submissionVersion=1, shared=False, shareRevision=published["shareRevision"]))
    assert not await versions(newcomer)


async def test_continuing_a_check_does_not_extend_an_old_family_release_before_cleanup(pilot_factory):
    import test_family_reports as family
    from lexiguide.retention import DAY_MS

    async with pilot_factory(SESSION_RETENTION_DAYS="1") as env:
        teacher, student, path = await family.submitted(env)
        await family.share(teacher, path, family.V1 | {"family": family.OPTIONS})
        recipient = (await family.work(student))[0]["recipients"][0]
        env.advance(1000)
        url = f"{ATTEMPTS}/{recipient['attemptId']}/actions"
        await family.post(student, url, action(recipient["readingVersion"], "start-check", ""))
        env.advance(DAY_MS - 1000)
        guardian = await env.client("guardian-a")
        assert await family.work(guardian)
        env.advance(1)
        assert not (await family.weekly(guardian))["releasedItems"]
        assert not await family.work(guardian)
        assert not (await download(env, guardian, "guardian-a"))["classwork"]
        original = (await family.work(await env.client("teacher-a")))[0]["recipients"][0]["versions"][0]
        assert not original["shared"]
        env.app.state.reading.cleanup()
        assert not await family.work(guardian)


@pytest.mark.parametrize("kind", ["erase", "export"])
async def test_expired_receipts_are_inaccessible_before_scheduled_cleanup(pilot_factory, kind):
    from lexiguide.retention import DAY_MS

    async with pilot_factory(SESSION_RETENTION_DAYS="1", PILOT_BACKUP_DAYS="1") as env:
        guardian = await env.client("guardian-a")
        command = rights.request(kind)
        if kind == "erase":
            command["code"] = env.invite("guardian-a")
        receipt = (await guardian.post(rights.REQUESTS, json=command)).json()
        assert receipt["status"] == "done"
        path = rights.REQUESTS + "/" + receipt["id"]
        env.advance(DAY_MS)
        guardian = await env.client("guardian-a")
        assert (await guardian.get(path)).json() == receipt
        env.advance(1)
        assert (await guardian.get(path)).status_code == 404
        if kind == "erase":
            assert (await guardian.post(path + "/retry", json={})).status_code == 404
        else:
            assert (await guardian.post(path + "/download", json={"code": env.invite("guardian-a")})).status_code == 404
        replay = await guardian.post(rights.REQUESTS, json=command)
        assert receipt["id"] not in replay.text
