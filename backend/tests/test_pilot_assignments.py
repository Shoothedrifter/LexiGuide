"""C04. Use only the isolated synthetic school and real authenticated API."""
import asyncio
from uuid import uuid4

import pytest

ROOT = "/api/pilot/assignments"
ATTEMPTS = "/api/pilot/attempts"
PACK = "reading-01.v1"
WORK = {"classId": "class-a", "target": "class", "pack": PACK, "title": "Our city",
        "rubric": "Use one line from the story.", "material": "School notes, for reference only.",
        "due": "2027-01-28", "supportLimit": 2}


async def post(client, url, data):
    reply = await client.post(url, json=data)
    assert reply.status_code == 200, reply.text
    return reply.json()


async def work(client):
    reply = await client.get(ROOT)
    assert reply.status_code == 200, reply.text
    return reply.json()["assignments"]


async def share_preview(teacher, path, data):
    assignment = next(row for row in await work(teacher) if path == ROOT + "/" + row["id"])
    learner = next(r for r in assignment["recipients"] if r["learnerId"] == data["learnerId"])
    item = next(v for v in learner["versions"] if v["version"] == data["version"])
    return {"shareRevision": item["shareRevision"], "shareAudience": item["shareAudience"]} | data


async def share(teacher, path, data):
    return await post(teacher, path + "/share", await share_preview(teacher, path, data))


async def test_group_roster_frozen_before_first_open(pilot_env, monkeypatch):
    from copy import deepcopy
    from lexiguide import pack_catalog, reading_lessons
    teacher = await pilot_env.client("teacher-a")
    a = await pilot_env.client("student-a")
    b = await pilot_env.client("student-b")
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("INSERT INTO memberships VALUES ('class-a','student-b',?,NULL)", (pilot_env.time,))
    group = {"classId": "class-a", "name": "Blue", "members": ["student-a"]}
    group_id = (await post(teacher, ROOT + "/groups", group))["id"]
    created = await post(teacher, ROOT, WORK | {"target": "group", "targetId": group_id})
    path = ROOT + "/" + created["id"]
    await post(teacher, ROOT + "/groups", group | {"id": group_id, "members": ["student-b"]})
    # A newer, reordered edition is available when the group first claims its work.
    city = pack_catalog.read_entries()[0]
    newer = deepcopy(city)
    newer.update(version="reading-01.v2", reviewStatus="approved", scope="school-pilot",
                 blindReader="synthetic-1", reviewer="synthetic-2", reviewDate="2026-12-12")
    newer["sentences"][:2] = newer["sentences"][1::-1]
    updated = pack_catalog.Catalog([newer, city])
    monkeypatch.setattr(pack_catalog, "practice_versions", updated.practice_versions)
    monkeypatch.setitem(reading_lessons.LESSONS, "reading-01.v2", updated.resolve_pack("reading-01.v2").lesson())
    assert not pilot_env.rows("SELECT * FROM attempts")
    assert not await work(b)
    assignment, = await work(a)
    assert assignment["material"] == WORK["material"]
    assert assignment["due"] == "2027-01-28" and assignment["supportLimit"] == 2
    assert assignment["recipients"][0]["status"] == "pending"
    assert (await b.post(path + "/start", json={})).status_code == 404
    opened, resumed = await asyncio.gather(post(a, path + "/start", {}), post(a, path + "/start", {}))
    assert opened == resumed and opened["pack"] == PACK
    assert len(pilot_env.rows("SELECT * FROM attempts")) == 1
    attempt = ATTEMPTS + "/" + opened["attemptId"]
    snapshot = (await a.get(attempt)).json()
    assert snapshot["sentences"][0]["id"] == "p1s1" and snapshot["help"]["level"] <= 2
    assert (await a.post(attempt + "/share", json={"version": 1})).status_code == 404


async def finish(student, attempt):
    path = f"{ATTEMPTS}/{attempt}/actions"
    version = 0
    for sentence, reason in [("p3s2", "He finds it hard to make friends"),
                             ("p4s1", "He goes to the park every day"),
                             ("p4s2", "He was afraid before but now he feels safe")]:
        for kind, value in (("pick", sentence), ("reason", reason), ("next", "")):
            result = await post(student, path, {"requestId": str(uuid4()), "action": kind,
                                                 "version": version, "value": value})
            version = result["version"]
    assert result["stage"] == "done"
    return {"attemptId": attempt, "readingVersion": version, "expectedVersion": 0,
            "requestId": str(uuid4()), "reflection": "I used a clue about friends."}


async def test_submission_is_frozen_idempotent_and_shared_by_version(pilot_env):
    teacher = await pilot_env.client("teacher-a")
    student = await pilot_env.client("student-a")
    second = await pilot_env.client("student-a")
    family = await pilot_env.client("guardian-a")
    path = ROOT + "/" + (await post(teacher, ROOT, WORK))["id"]
    personal = (await post(student, ATTEMPTS, {"pack": PACK}))["attemptId"]
    wrong = await finish(student, personal)
    submit = path + "/submissions"
    assert (await student.post(submit, json=wrong)).status_code == 404
    attempt = (await post(student, path + "/start", {}))["attemptId"]
    assert attempt != personal
    assert (await student.post(submit, json=wrong | {"attemptId": attempt, "readingVersion": 0})).status_code == 400
    data = await finish(student, attempt)
    assert (await student.post(submit, json=data | {"readingVersion": 8})).status_code == 409
    first, duplicate = await asyncio.gather(post(student, submit, data), post(second, submit, data))
    assert first["version"] == 1 and first == duplicate
    assert (await post(second, submit, data | {"requestId": str(uuid4())})) == first
    for request in (data["requestId"], str(uuid4())):
        assert (await student.post(submit, json=data | {"reflection": "Changed", "requestId": request})).status_code == 409
    assert not await work(family)
    target = {"learnerId": "student-a", "version": 1}
    feedback = target | {"feedback": "You quoted Leo directly."}
    assert (await student.post(path + "/share", json=target)).status_code == 404
    assert (await teacher.post(path + "/return", json=feedback | {"version": 2})).status_code == 404
    await post(teacher, path + "/return", feedback)
    returned = (await work(student))[0]["recipients"][0]
    assert returned["status"] == "returned" and returned["versions"][0]["feedback"] == feedback["feedback"]
    await share(teacher, path, target | {"family": {"example": 1, "words": False, "scene": ""}})
    shared = await work(family)
    assert feedback["feedback"] in str(shared) and data["reflection"] in str(shared)
    assert "He finds it hard to make friends" in str(shared)
    assert "He goes to the park every day" not in str(shared)
    assert "requestId" not in str(shared) and attempt not in str(shared)
    assert (await family.get(f"{ATTEMPTS}/{attempt}/report")).status_code == 404
    assert (await post(student, submit, data | {"requestId": str(uuid4()), "expectedVersion": 1,
                                                "reflection": "My private revision."}))["version"] == 2
    assert await post(student, submit, data) == first
    assert await work(family) == shared
    assert not await work(await pilot_env.client("guardian-b"))
    recipients = (await work(teacher))[0]["recipients"]
    assert [r["version"] for r in recipients[0]["versions"]] == [2, 1]
    assert recipients[0]["versions"][1]["evidence"] == returned["versions"][0]["evidence"]
    assert len(pilot_env.rows("SELECT * FROM assignment_submissions")) == 2


async def test_class_scoping_survives_another_valid_membership(pilot_env):
    teacher = await pilot_env.client("teacher-a")
    student = await pilot_env.client("student-a")
    other = await pilot_env.client("teacher-b")
    with pilot_env.pilot.transaction(write=True) as db:
        for who in ("student-a", "teacher-a"):
            db.execute("INSERT INTO memberships VALUES ('class-b',?, ?,NULL)", (who, pilot_env.time))
    path = ROOT + "/" + (await post(teacher, ROOT, WORK | {"target": "student", "targetId": "student-a"}))["id"]
    attempt = (await post(student, path + "/start", {}))["attemptId"]
    url = f"{ATTEMPTS}/{attempt}"
    submitted = await finish(student, attempt)
    await post(student, path + "/submissions", submitted)
    assert (await teacher.get(url + "/report")).status_code == 200
    assert (await other.get(url + "/report")).status_code == 404
    assert (await other.get(url + "/summary")).status_code == 404
    assert not await work(other)
    target = {"learnerId": "student-a", "version": 1}
    assert (await other.post(path + "/share", json=target)).status_code == 404
    await share(teacher, path, target)
    family = await pilot_env.client("guardian-a")
    assert await work(family)
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE memberships SET revoked_ms=? WHERE user_id='student-a' AND class_id='class-a'",
                   (pilot_env.time,))
    for actor in (student, family, teacher):
        assert not await work(actor)
        assert (await actor.get(url + "/report")).status_code == 404
    assert (await student.get(url)).status_code == 404
    assert (await student.get(url + "/summary")).status_code == 404
    receipt = await post(student, "/api/me/data-requests", {"kind":"export", "requestId":str(uuid4())})
    export = await post(student, "/api/me/data-requests/" + receipt["id"] + "/download",
                        {"code":pilot_env.invite("student-a")})
    assert not export["facts"] and not export["classwork"]
    assert (await student.post(path + "/start", json={})).status_code == 404
    assert (await student.post(path + "/submissions", json=submitted)).status_code == 404
    assert (await teacher.post(path + "/share", json=target)).status_code == 404
    assert (await student.post(ATTEMPTS, json={"pack": PACK})).status_code == 200


async def test_only_reviewed_practice_can_be_assigned_to_current_authorized_roster(pilot_env):
    teacher = await pilot_env.client("teacher-a")
    for actor in ("student-a", "guardian-a", "teacher-b", "teacher-c"):
        assert (await (await pilot_env.client(actor)).post(ROOT, json=WORK)).status_code == 404
    for change in ({"pack": "school-upload"}, {"pack": "ferry.v1"}, {"pack": "reading-01"},
                   {"supportLimit": True}, {"supportLimit": 5}, {"due": "2027-02-30"},
                   {"due": "2027-01-29T00:00:00Z"}, {"questions": []}, {"targetId": "student-b"}):
        assert (await teacher.post(ROOT, json=WORK | change)).status_code == 400
    for learner in ("student-b", "student-c", "teacher-a"):
        assert (await teacher.post(ROOT, json=WORK | {"target": "student", "targetId": learner})).status_code == 404
        assert (await teacher.post(ROOT + "/groups", json={
            "classId": "class-a", "name": "Wrong class", "members": [learner]})).status_code == 404
    assert not await work(teacher)
    await post(teacher, ROOT, WORK)
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("INSERT INTO memberships VALUES ('class-a','student-b',?,NULL)", (pilot_env.time,))
    assert not await work(await pilot_env.client("student-b"))
    await post(teacher, ROOT, WORK | {"title": "Second book"})
    b_work = await work(await pilot_env.client("student-b"))
    assert [w["title"] for w in b_work] == ["Second book"]
    assert "student-a" not in str(b_work)
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET revoked_ms=? WHERE learner_id='student-b' AND purpose='reading'",
                   (pilot_env.time,))
    assert not await work(await pilot_env.client("student-b"))
    assert "student-b" not in str((await teacher.get(ROOT)).json())


async def test_hong_kong_midnight_changes_due_status(pilot_env):
    pilot_env.advance(8 * 3_600_000 - 1)  # 2027-01-15 23:59:59.999 HKT
    teacher = await pilot_env.client("teacher-a")
    await post(teacher, ROOT, WORK | {"due": "2027-01-15"})
    assert not (await work(teacher))[0]["overdue"]
    pilot_env.advance(1)
    assert (await work(teacher))[0]["overdue"]


async def test_snapshot_restore_cannot_restore_revoked_shares_or_removed_group_members(pilot_env, tmp_path):
    import sqlite3
    from contextlib import closing
    from lexiguide.pilot_backup import snapshot, restore

    teacher = await pilot_env.client("teacher-a")
    student = await pilot_env.client("student-a")
    await post(teacher, ROOT + "/groups", {"classId": "class-a", "name": "Blue", "members": ["student-a"]})
    path = ROOT + "/" + (await post(teacher, ROOT, WORK))["id"]
    attempt = (await post(student, path + "/start", {}))["attemptId"]
    await post(student, path + "/submissions", await finish(student, attempt))
    await share(teacher, path, {"learnerId": "student-a", "version": 1})
    snapshot(pilot_env.pilot, tmp_path / "saved.db")
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("DELETE FROM assignment_shares")
        db.execute("DELETE FROM class_group_members")
    restore(pilot_env.pilot, tmp_path / "saved.db", tmp_path / "restored.db")
    with closing(sqlite3.connect(tmp_path / "restored.db")) as db:
        assert not db.execute("SELECT * FROM assignment_shares").fetchall()
        assert not db.execute("SELECT * FROM class_group_members").fetchall()
        assert db.execute("SELECT COUNT(*) FROM assignment_submissions").fetchone()[0] == 1


async def test_retake_preserves_earlier_evidence_and_withdrawal_stops_new_revisions(pilot_env, monkeypatch):
    from lexiguide import pack_catalog

    teacher = await pilot_env.client("teacher-a")
    student = await pilot_env.client("student-a")
    path = ROOT + "/" + (await post(teacher, ROOT, WORK))["id"]
    first = (await post(student, path + "/start", {}))["attemptId"]
    submission = await finish(student, first)
    await post(student, path + "/submissions", submission)
    await share(teacher, path, {"learnerId": "student-a", "version": 1})
    family = await pilot_env.client("guardian-a")
    original = await work(family)
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("INSERT INTO guardians VALUES ('guardian-b','student-a',?,NULL)", (pilot_env.time,))
    assert not await work(await pilot_env.client("guardian-b"))
    second = (await post(student, path + "/start", {"expectedVersion": 1}))["attemptId"]
    assert first != second
    assert (await post(student, path + "/start", {"expectedVersion": 1}))["attemptId"] == second
    assert (await student.post(f"{ATTEMPTS}/{first}/actions", json={
        "requestId": str(uuid4()), "version": 9, "action": "start-check", "value": ""})).status_code == 404
    revision = await finish(student, second)
    revision.update(expectedVersion=1, reflection="My second draft.")
    assert (await post(student, path + "/submissions", revision))["version"] == 2
    assert await work(family) == original
    monkeypatch.setattr(pack_catalog, "practice_versions", lambda: ("seed-shelf.v1",))
    assert (await student.post(path + "/start", json={"expectedVersion": 2})).status_code == 404
    assert (await student.post(path + "/submissions", json={
        "requestId": str(uuid4()), "expectedVersion": 2, "reflection": "Third draft"})).status_code == 404
    assert await work(family) == original


@pytest.mark.parametrize("action", ["erase", "expire"])
async def test_raw_classwork_follows_learner_erasure_and_retention(pilot_env, action):
    teacher = await pilot_env.client("teacher-a")
    student = await pilot_env.client("student-a")
    await post(teacher, ROOT + "/groups", {"classId": "class-a", "name": "Blue", "members": ["student-a"]})
    path = ROOT + "/" + (await post(teacher, ROOT, WORK))["id"]
    attempt = (await post(student, path + "/start", {}))["attemptId"]
    await post(student, path + "/submissions", await finish(student, attempt))
    target = {"learnerId": "student-a", "version": 1}
    await post(teacher, path + "/return", target | {"feedback": "A helpful clue"})
    await share(teacher, path, target)
    if action == "erase":
        result = await post(student, "/api/me/data-requests", {
            "kind": "erase", "requestId": str(uuid4()), "code": pilot_env.invite("student-a")})
        assert result["status"] == "done"
    else:
        pilot_env.advance(30 * 86_400_000 + 1)
        assert not await work(await pilot_env.client("guardian-a"))
        pilot_env.app.state.reading.cleanup()
    for table in ("assignments", "assignment_recipients", "assignment_submissions", "assignment_returns",
                  "assignment_shares", "family_release_revisions", "class_groups", "class_group_members"):
        assert not pilot_env.rows(f"SELECT * FROM {table}")
