"""D04. A family report is a projection of live releases, never a learner history."""
import asyncio
from contextlib import closing
import sqlite3
from uuid import uuid4

import pytest

from lexiguide.pilot_backup import restore, snapshot
from lexiguide.retention import DAY_MS
from test_pilot_assignments import ATTEMPTS, ROOT, WORK, finish, post, share, share_preview, work

WEEK = "/api/pilot/children/student-a/week"
V1 = {"learnerId": "student-a", "version": 1}
OPTIONS = {"example": 2, "words": True, "scene": "journey"}


async def submitted(env, title="Find one clue", *, hint=False):
    teacher, student = await env.client("teacher-a"), await env.client("student-a")
    path = ROOT + "/" + (await post(teacher, ROOT, WORK | {"title": title}))["id"]
    attempt = (await post(student, path + "/start", {}))["attemptId"]
    if hint:
        actions = ATTEMPTS + "/" + attempt + "/actions"
        for index, (action, value) in enumerate([
            ("hint", ""), ("pick", "p3s2"), ("reason", "He finds it hard to make friends"), ("next", ""),
            ("pick", "p4s1"), ("reason", "He goes to the park every day"), ("next", ""),
            ("pick", "p4s2"), ("reason", "He was afraid before but now he feels safe"), ("next", ""),
        ]):
            await post(student, actions, {"version": index, "requestId": str(uuid4()), "action": action, "value": value})
        data = {"expectedVersion": 0, "requestId": str(uuid4()), "reflection": "I used a clue about friends."}
    else:
        data = await finish(student, attempt)
    await post(student, path + "/submissions", data)
    return teacher, student, path


async def weekly(client):
    reply = await client.get(WEEK)
    assert reply.status_code == 200, reply.text
    assert "no-store" in reply.headers["cache-control"]
    return reply.json()


async def test_only_released_snapshot_reaches_week_and_preview(pilot_env):
    teacher, student, path = await submitted(pilot_env, hint=True)
    family = await pilot_env.client("guardian-a")
    empty = await weekly(family)
    assert empty["releasedItems"] == [] and empty["summary"] is None and empty["homePrompt"] is None
    assert empty["coverage"]["questions"] == 0
    await share(teacher, path, V1 | {"family": OPTIONS})
    first = await weekly(family)
    assert first == await weekly(student) == await weekly(teacher)
    assert first["coverage"]["assignments"] == 1 and first["coverage"]["questions"] == 3
    assert first["coverage"]["from"] == "2027-01-09" and first["coverage"]["to"] == "2027-01-15"
    assert first["summary"]["difficulty"]["en"] and first["summary"]["difficulty"]["zh"]
    assert first["summary"]["change"] is None and first["homePrompt"]["zh"].endswith("？")
    item, = first["releasedItems"]
    assert item["version"] == 1 and item["title"] == "Find one clue"
    assert item["example"]["number"] == 2 and "regularly" in item["example"]["question"]["en"]
    assert item["words"][0]["term"] == "city" and item["suggestion"]["zh"]
    evidence = (await work(family))[0]["recipients"][0]["versions"][0]["evidence"]
    assert [row["number"] for row in evidence] == [2]
    await post(teacher, path + "/return", V1 | {"feedback": "Private feedback after sharing"})
    await post(student, path + "/submissions", {
        "expectedVersion": 1, "requestId": str(uuid4()), "reflection": "Unreleased revision"})
    personal = (await post(student, ATTEMPTS, {"pack": "reading-01.v1"}))["attemptId"]
    await finish(student, personal)
    assert first == await weekly(family) == await weekly(student)
    for forbidden in ("feedback", "reflection", "report", "attempt", "requestId", "events", "mood",
                      "reason", "chat", "I used a clue", "He goes to the park", "Unreleased revision",
                      "Private feedback", WORK["material"], WORK["rubric"],
                      *(row[0] for row in pilot_env.rows("SELECT report FROM attempts"))):
        assert forbidden not in str(first)
    for user in ("guardian-b", "guardian-none", "teacher-b", "teacher-c", "student-b"):
        other = await pilot_env.client(user)
        assert (await other.get(WEEK)).status_code == 404
        assert (await other.post(path + "/unshare", json=V1)).status_code == 404
    for actor in (student, family):
        assert (await actor.post(path + "/unshare", json=V1)).status_code == 404
    await post(teacher, path + "/unshare", V1)
    await post(teacher, path + "/unshare", V1)
    assert await weekly(family) == empty == await weekly(student)
    assert not await work(family)
    assert len((await work(student))[0]["recipients"][0]["versions"]) == 2


async def test_each_release_freezes_its_options_and_counts_only_one_assignment(pilot_env):
    teacher, student, path = await submitted(pilot_env)
    family = await pilot_env.client("guardian-a")
    for options in ({}, {"example": True}, {"example": 4}, {"words": 1}, {"scene": "private note"}, {"note": "raw"}):
        payload = V1 | {"family": OPTIONS | options if options else {}}
        assert (await teacher.post(path + "/share", json=payload)).status_code == 400
    opts = {"example": 0, "words": False, "scene": ""}
    await share(teacher, path, V1 | {"family": opts})
    await share(teacher, path, V1 | {"family": OPTIONS})
    v1, = (await weekly(family))["releasedItems"]
    assert not v1["words"] and v1["example"] is None and v1["suggestion"] is None
    assert not (await work(family))[0]["recipients"][0]["versions"][0]["evidence"]
    await post(student, path + "/submissions", {
        "expectedVersion": 1, "requestId": str(uuid4()), "reflection": "Second submission"})
    await share(teacher, path, V1 | {"version": 2, "family": OPTIONS})
    both = await weekly(family)
    assert [r["version"] for r in both["releasedItems"]] == [2, 1]
    assert both["coverage"]["assignments"] == 1 and both["coverage"]["questions"] == 3
    await post(teacher, path + "/unshare", V1)
    assert [r["version"] for r in (await weekly(family))["releasedItems"]] == [2]


@pytest.mark.parametrize("purpose", ["reading", "evaluation"])
async def test_revoke_stops_report_and_inflight_refresh(pilot_env, purpose):
    teacher, student, path = await submitted(pilot_env)
    family = await pilot_env.client("guardian-a")
    await share(teacher, path, V1)
    result = await family.get(WEEK)
    assert result.status_code == 200
    assert result.json()["releasedItems"][0]["example"] is None
    pending = asyncio.create_task(family.get(WEEK, headers={"If-None-Match": result.headers["etag"]}))
    await asyncio.sleep(.1)
    assert not pending.done()
    approval = pilot_env.rows("""SELECT id FROM consents WHERE learner_id='student-a'
        AND authority='guardian' AND purpose=?""", (purpose,))[0][0]
    assert (await family.post("/api/consents/" + approval + "/revoke")).is_success
    assert (await asyncio.wait_for(pending, 2)).status_code == 404
    for actor in (student, family, teacher):
        assert (await actor.get(WEEK)).status_code == 404
    if purpose == "evaluation":
        assert await work(family)
        await post(teacher, path + "/unshare", V1)
        assert not await work(family)


async def test_guardian_change_and_recovery_never_regrant_a_release(pilot_env, tmp_path):
    teacher, student, path = await submitted(pilot_env)
    command = await share_preview(teacher, path, V1 | {"family": OPTIONS})
    await post(teacher, path + "/share", command)
    snapshot(pilot_env.pilot, tmp_path / "before.db")
    pilot_env.advance(1)
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("INSERT INTO guardians VALUES ('guardian-b','student-a',?,NULL)", (pilot_env.time,))
    newcomer = await pilot_env.client("guardian-b")
    assert not (await weekly(newcomer))["releasedItems"] and not await work(newcomer)
    # Replaying the previously confirmed command must not widen its audience.
    assert (await teacher.post(path + "/share", json=command)).status_code == 409
    assert not (await weekly(newcomer))["releasedItems"] and not await work(newcomer)
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE guardians SET granted_ms=? WHERE guardian_id='guardian-a'", (pilot_env.time,))
    assert not (await weekly(student))["releasedItems"]
    assert not await work(await pilot_env.client("guardian-a"))
    await post(teacher, path + "/unshare", V1)
    restore(pilot_env.pilot, tmp_path / "before.db", tmp_path / "after.db")
    with closing(sqlite3.connect(tmp_path / "after.db")) as db:
        assert not db.execute("SELECT * FROM assignment_shares").fetchall()
        assert db.execute("SELECT COUNT(*) FROM assignment_submissions").fetchone()[0] == 1


async def test_week_and_prior_week_follow_hong_kong_midnight_and_current_retention(pilot_env):
    teacher, _, path = await submitted(pilot_env)
    await share(teacher, path, V1 | {"family": OPTIONS})
    pilot_env.advance(6 * DAY_MS + 8 * 3600000 - 1)
    family = await pilot_env.client("guardian-a")
    assert (await weekly(family))["coverage"]["assignments"] == 1
    pilot_env.advance(1)
    assert not (await weekly(family))["releasedItems"]
    teacher, _, path2 = await submitted(pilot_env, "New article")
    await share(teacher, path2, V1)
    week = await weekly(family)
    assert week["coverage"]["previousAssignments"] == 1
    assert week["summary"]["change"]["zh"] and week["summary"]["change"]["en"]
    await post(teacher, path + "/unshare", V1)
    assert (await weekly(family))["summary"]["change"] is None
    pilot_env.advance(30 * DAY_MS + 1)
    pilot_env.app.state.reading.cleanup()
    assert not (await weekly(await pilot_env.client("guardian-a")))["releasedItems"]
    assert not pilot_env.rows("SELECT * FROM assignment_shares")


@pytest.mark.parametrize("new_options", [OPTIONS, {"example": 0, "words": False, "scene": ""}])
async def test_recovery_does_not_restore_a_superseded_release(pilot_env, tmp_path, new_options):
    teacher, _, path = await submitted(pilot_env)
    await share(teacher, path, V1 | {"family": OPTIONS})
    snapshot(pilot_env.pilot, tmp_path / "broad.db")
    await post(teacher, path + "/unshare", V1)
    revision = (await work(teacher))[0]["recipients"][0]["versions"][0]["shareRevision"]
    await share(teacher, path, V1 | {"shareRevision": revision, "family": new_options})
    restore(pilot_env.pilot, tmp_path / "broad.db", tmp_path / "narrow.db")
    with closing(sqlite3.connect(tmp_path / "narrow.db")) as db:
        assert not db.execute("SELECT * FROM assignment_shares").fetchall()
        assert db.execute("SELECT COUNT(*) FROM assignment_submissions").fetchone()[0] == 1


async def test_unrecorded_evaluation_is_not_backfilled_from_answers(pilot_env):
    from lexiguide.consents import record_consent
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("""UPDATE consents SET revoked_ms=? WHERE learner_id='student-a'
                      AND purpose='evaluation' AND authority='guardian'""", (pilot_env.time,))
    teacher, _, path = await submitted(pilot_env, hint=True)
    await share(teacher, path, V1 | {"family": OPTIONS})
    family = await pilot_env.client("guardian-a")
    assert (await family.get(WEEK)).status_code == 404
    with pilot_env.pilot.transaction(write=True) as db:
        record_consent(db, "student-a", "guardian-a", "guardian", "evaluation", "synthetic-v1",
                       pilot_env.time, pilot_env.time + DAY_MS)
    result = await weekly(family)
    assert result["coverage"]["questions"] == 0 and result["summary"]["difficulty"] is None
    assert len(result["releasedItems"]) == 1
    assert result["skills"] == {"current": {}, "previous": {}}


async def test_rebound_guardian_requires_a_new_explicit_release_without_waiting_for_cleanup(pilot_env):
    teacher, student, path = await submitted(pilot_env)
    family = await pilot_env.client("guardian-a")
    await share(teacher, path, V1 | {"family": OPTIONS})
    assert (await weekly(family))["releasedItems"]
    pilot_env.advance(1)
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE guardians SET granted_ms=? WHERE guardian_id='guardian-a'", (pilot_env.time,))
    assert not (await weekly(family))["releasedItems"]
    for client in (teacher, student):
        assert not (await work(client))[0]["recipients"][0]["versions"][0]["shared"]
    stale = await share_preview(teacher, path, V1 | {"family": OPTIONS, "shareRevision": 0})
    assert (await teacher.post(path + "/share", json=stale)).status_code == 409
    revision = (await work(teacher))[0]["recipients"][0]["versions"][0]["shareRevision"]
    await share(teacher, path, V1 | {"shareRevision": revision,
                                     "family": {"example": 0, "words": False, "scene": ""}})
    item, = (await weekly(family))["releasedItems"]
    assert not item["words"] and item["example"] is None and item["suggestion"] is None


async def test_omitted_options_never_share_raw_answers_or_word_lists(pilot_env):
    teacher, _, path = await submitted(pilot_env)
    family = await pilot_env.client("guardian-a")
    await share(teacher, path, V1)
    version, = (await work(family))[0]["recipients"][0]["versions"]
    assert version["evidence"] == [] and "He finds it hard" not in str(version)
    item, = (await weekly(family))["releasedItems"]
    assert item["example"] is None and not item["words"] and item["suggestion"] is None
    assert "shareRevision" not in version


async def test_late_share_cannot_undo_withdrawal_even_after_restore(pilot_env, tmp_path):
    teacher, _, path = await submitted(pilot_env)
    family = await pilot_env.client("guardian-a")
    command = await share_preview(teacher, path, V1 | {"family": OPTIONS})
    snapshot(pilot_env.pilot, tmp_path / "unpublished.db")
    await post(teacher, path + "/share", command)
    await post(teacher, path + "/unshare", V1)
    assert (await teacher.post(path + "/share", json=command)).status_code == 409
    assert not await work(family) and not (await weekly(family))["releasedItems"]
    revision = (await work(teacher))[0]["recipients"][0]["versions"][0]["shareRevision"]
    assert revision > 0
    restore(pilot_env.pilot, tmp_path / "unpublished.db", tmp_path / "recovered.db")
    with closing(sqlite3.connect(tmp_path / "recovered.db")) as db:
        assert db.execute("SELECT revision FROM family_release_revisions").fetchone() == (revision,)
        assert not db.execute("SELECT * FROM assignment_shares").fetchall()
    for stale in [0, False, -1, None]:
        assert (await teacher.post(path + "/share", json=command | {"shareRevision": stale})).status_code in (400, 409)
    await share(teacher, path, V1 | {"shareRevision": revision})
    assert (await work(family))[0]["recipients"][0]["versions"][0]["evidence"] == []
    assert (await teacher.post(path + "/unshare", json=V1)).status_code == 409
    assert (await weekly(family))["releasedItems"]
    updated = (await work(teacher))[0]["recipients"][0]["versions"][0]["shareRevision"]
    assert updated > revision
    await post(teacher, path + "/unshare", V1 | {"shareRevision": updated})
    assert not await work(family)


async def test_c04_upgrade_preserves_only_already_confirmed_full_releases(pilot_env, tmp_path):
    from dataclasses import replace
    from lexiguide.pilot_admin import provision_synthetic
    from lexiguide.pilot_db import PilotDB
    from lexiguide.submissions import versions

    _, _, path = await submitted(pilot_env)
    work_id = path.rsplit("/", 1)[1]
    old = PilotDB(replace(pilot_env.pilot.settings, data_dir=str(tmp_path / "prior")), clock=lambda: pilot_env.time)
    old.initialize(through=11)
    provision_synthetic(old)
    with old.transaction(write=True) as db:
        db.execute("ATTACH DATABASE ? AS fixture", (str(pilot_env.pilot.path),))
        for table in ("attempts", "events", "assignments", "assignment_recipients", "assignment_submissions"):
            db.execute(f"INSERT INTO main.{table} SELECT * FROM fixture.{table}")
        db.execute("""INSERT INTO assignment_shares VALUES (?, 'student-a', 1, 'teacher-a', 'guardian-a', 0, ?)""",
                   (work_id, pilot_env.time))
    old.initialize()
    with old.transaction() as db:
        row = {"assignment_id": work_id, "learner_id": "student-a", "pack_version": WORK["pack"], "cutoff": ""}
        released, = versions(db, row, "guardian-a")
        assert [q["number"] for q in released["evidence"]] == [1, 2, 3]
        assert versions(db, row, "guardian-b") == []
        assert versions(db, row, teacher=True)[0]["shareRevision"] == 1


async def test_skill_counts_only_use_live_shared_versions_in_two_windows(pilot_env):
    teacher, _, old = await submitted(pilot_env, "Earlier reading", hint=True)
    await share(teacher, old, V1)
    pilot_env.advance(7 * DAY_MS)
    teacher, student, latest = await submitted(pilot_env, "New reading")
    family = await pilot_env.client("guardian-a")
    await submitted(pilot_env, "Never shared", hint=True)
    await share(teacher, latest, V1)
    await post(student, latest + "/submissions", {
        "expectedVersion": 1, "requestId": str(uuid4()), "reflection": "Not a new exercise"})
    await share(teacher, latest, V1 | {"version": 2})
    week = await weekly(family)
    assert week["skills"] == {
        "current": {"explicit-evidence": {"questions": 3, "withHelp": 0}},
        "previous": {"explicit-evidence": {"questions": 3, "withHelp": 1}},
    }
    assert [item["submitted"] for item in week["releasedItems"]] == ["2027-01-22", "2027-01-22"]
    assert "Earlier reading" not in str(week) and "Never shared" not in str(week)
    await post(teacher, old + "/unshare", V1)
    assert (await weekly(family))["skills"]["previous"] == {}
    await post(teacher, latest + "/unshare", V1 | {"version": 2})
    assert (await weekly(family))["skills"]["current"] == week["skills"]["current"]
    await post(teacher, latest + "/unshare", V1)
    assert (await weekly(family))["skills"] == {"current": {}, "previous": {}}
