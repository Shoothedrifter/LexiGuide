"""Only a reviewed version of a completed personal reading can reach one linked family."""
import asyncio

import pytest

from test_data_rights import REQUESTS, request
from test_pilot_assignments import ROOT, WORK, finish, post
from test_pilot_reading import ATTEMPTS, PACK, action

WORKSPACE = "/api/pilot/workspace"


async def adult(env, account, provider="email"):
    client = await env.anonymous()
    challenge = await post(client, "/api/auth/adult/start", {
        "role": account.split("-")[0], "account": account, "provider": provider})
    proof = await post(client, "/api/auth/adult/verify", {
        "challenge": challenge["challenge"], "code": challenge["verificationCode"]})
    data = {"ticket": proof["ticket"]}
    if "secondCode" in proof:
        data["secondCode"] = proof["secondCode"]
    if not proof["linked"]:
        data["linkCode"] = (await post(client, "/api/auth/rehearsal/link-code",
                                       {"ticket": proof["ticket"]}))["code"]
    await post(client, "/api/auth/adult/link", data)
    return client


@pytest.fixture
async def participants(pilot_factory, round_database_url):
    async with pilot_factory(PILOT_ACCESS_MODE="rehearsal", database_url=round_database_url) as env:
        student = await env.client("student-a")
        teacher = await adult(env, "teacher-a")
        family = await adult(env, "guardian-a")
        yield env, student, teacher, family


async def open_reading(student):
    opened = await post(student, ATTEMPTS, {"pack": PACK})
    assert not opened["checkAvailable"]
    return f'{ATTEMPTS}/{opened["attemptId"]}'


async def attempts(client):
    response = await client.get(WORKSPACE)
    assert response.is_success, response.text
    learner, = response.json()["learners"]
    assert learner["availablePacks"] == [PACK]
    return learner["attempts"]


async def preview(teacher, path, guardian="guardian-a", operation="share"):
    response = await teacher.get(path + "/report")
    assert response.is_success, response.text
    report = response.json()
    panel = report["teacherRelease"]
    assert panel["reviewToken"] not in report["support"]
    return {"action": operation, "reviewed": operation == "share", "guardianId": guardian,
            "version": report["version"], "reviewToken": panel["reviewToken"]}


async def test_pilot_targeted_family_report_and_withdrawal(participants, monkeypatch):
    from lexiguide import pilot_access
    env, student, teacher, family = participants
    # A second verified adult is a valid target but has not been selected.
    key = "SELECT guardian_id,learner_id FROM guardians"
    monkeypatch.setitem(pilot_access._FIXTURE_KEYS, key, pilot_access._FIXTURE_KEYS[key] | {("guardian-b", "student-a")})
    with env.pilot.transaction(write=True) as db:
        db.execute("INSERT INTO guardians VALUES ('guardian-b','student-a',?,NULL)", (env.time,))
    other = await adult(env, "guardian-b")
    path = await open_reading(student)
    assert (await student.post(ATTEMPTS, json={"pack": "seed-shelf.v1"})).status_code == 404
    before, = await attempts(student)
    assert not before["completed"] and "shareAudience" not in before
    await finish(student, before["attemptId"])
    assert path == await open_reading(student)
    finished, = await attempts(teacher)
    assert finished["completed"] and not finished["sharedVersion"]
    assert await attempts(family) == []
    assert (await student.post(path + "/share", json={"version": finished["version"]})).status_code == 404
    release = path + "/release"
    share = await preview(teacher, path)
    assert (await student.post(release, json=share)).status_code == 404
    assert (await teacher.post(release, json=share | {"reviewed": False})).status_code == 404
    assert (await teacher.post(release, json=share | {"guardianId": "guardian-c"})).status_code == 404
    assert (await teacher.post(release, json=share | {"version": 1})).status_code == 409
    assert (await teacher.post(release, json=share | {"reviewToken": ""})).status_code == 409
    other_session = await adult(env, "teacher-a", provider="wechat")
    assert (await other_session.post(release, json=share)).status_code == 409
    results = await asyncio.gather(teacher.post(release, json=share), teacher.post(release, json=share))
    assert sorted(r.status_code for r in results) == [200, 409]
    assert (await other.get(path + "/report")).status_code == 404
    assert (await family.post(release, json=share)).status_code == 404
    published, = await attempts(family)
    assert published["version"] == published["sharedVersion"] == share["version"]
    view = (await family.get(path + "/report")).json()
    assert set(view) == {"title", "version", "support", "approvedAnswers"}
    assert len(view["approvedAnswers"]) == 3
    assert all(set(answer) == {"number", "question", "sentence", "reason"} for answer in view["approvedAnswers"])
    assert view["approvedAnswers"][0]["reason"] == "He finds it hard to make friends"
    receipt = await post(family, REQUESTS, request())
    download = REQUESTS + "/" + receipt["id"] + "/download"
    monkeypatch.setattr("lexiguide.assignments.export_classwork", lambda *args: [{"feedback": "old classroom"}])
    export = await post(family, download, await post(family, "/api/auth/rehearsal/reauth", {}))
    assert export["classwork"] == []
    assert export["attempts"] == [{"packVersion": PACK, "version": share["version"],
                                   "approvedAnswers": view["approvedAnswers"]}]
    # A different recipient cannot silently replace the active grant.
    transfer = await preview(teacher, path, guardian="guardian-b")
    assert (await teacher.post(release, json=transfer)).status_code == 404
    withdraw = await preview(teacher, path, operation="withdraw")
    waiting = asyncio.create_task(family.get(path + "/report?after=" + str(share["version"])))
    await post(teacher, release, withdraw)
    assert (await asyncio.wait_for(waiting, 2)).status_code == 404
    assert await attempts(family) == []
    assert (await post(family, download, await post(family, "/api/auth/rehearsal/reauth", {})))["attempts"] == []
    assert (await teacher.post(release, json=share)).status_code == 409
    await post(teacher, release, await preview(teacher, path, guardian="guardian-b"))
    assert (await family.get(path + "/report")).status_code == 404
    assert (await other.get(path + "/report")).is_success


async def test_incomplete_cross_class_and_stale_reports(participants):
    env, student, teacher, family = participants
    other = await adult(env, "teacher-b")
    path = await open_reading(student)
    await post(student, path + "/actions", action(0, value="p3s2"))
    assert (await teacher.get(path + "/report")).status_code == 404
    share = {"action": "share", "reviewed": True, "guardianId": "guardian-a", "version": 1, "reviewToken": ""}
    assert (await teacher.post(path + "/release", json=share)).status_code == 404
    assert (await other.get(path + "/report")).status_code == 404
    assert (await other.post(path + "/release", json=share)).status_code == 404
    await post(student, path + "/actions", action(1, "reason", "He finds it hard to make friends"))
    assert (await teacher.post(path + "/release", json=share)).status_code == 404
    assert (await teacher.get(path + "/report?after=1")).status_code == 404
    assert (await family.get(path + "/report")).status_code == 404
    with env.pilot.transaction(write=True) as db:
        db.execute("UPDATE attempt_context SET learner_id='student-c' WHERE attempt_id=?", (path.split("/")[-1],))
    assert (await teacher.get(path + "/report")).status_code == 404
    assert (await teacher.post(path + "/release", json=share)).status_code == 404


@pytest.mark.parametrize("change", ["teacher", "guardian", "consent", "rebind"])
async def test_live_release_authority_and_recipient(participants, change):
    env, student, teacher, family = participants
    path = await open_reading(student)
    await finish(student, path.split("/")[-1])
    share = await preview(teacher, path)
    await post(teacher, path + "/release", share)
    assert (await family.get(path + "/report")).is_success
    withdraw = await preview(teacher, path, operation="withdraw")
    env.advance(1)
    with env.pilot.transaction(write=True) as db:
        if change == "teacher":
            db.execute("UPDATE memberships SET revoked_ms=? WHERE user_id='teacher-a'", (env.time,))
        elif change == "guardian":
            db.execute("UPDATE guardians SET revoked_ms=? WHERE guardian_id='guardian-a'", (env.time,))
        elif change == "rebind":
            db.execute("UPDATE guardians SET granted_ms=? WHERE guardian_id='guardian-a'", (env.time,))
        else:
            db.execute("UPDATE consents SET revoked_ms=? WHERE learner_id='student-a' AND purpose='reading'", (env.time,))
    assert (await family.get(path + "/report")).status_code in (401, 404)
    assert (await teacher.post(path + "/release", json=withdraw)).status_code in (401, 404, 409)
    if change == "rebind":
        assert (await teacher.post(path + "/release", json=share)).status_code == 409


async def test_personal_release_never_applies_to_classwork(participants):
    env, student, teacher, _ = participants
    assert (await teacher.post(ROOT, json=WORK)).status_code == 404
    path = await open_reading(student)
    with env.pilot.transaction(write=True) as db:
        db.execute("UPDATE attempt_context SET assignment_id='outside-scope' WHERE attempt_id=?", (path.split("/")[-1],))
    command = {"action": "share", "guardianId": "guardian-a", "version": 1, "reviewed": True, "reviewToken": ""}
    assert (await teacher.post(path + "/release", json=command)).status_code == 404
    assert "teacherRelease" not in (await teacher.get(path + "/report")).json()


async def test_rounds_hide_out_of_scope_modules_and_deep_links(participants):
    _, student, teacher, family = participants
    path = await open_reading(student)
    await post(student, path + "/actions", action(0))
    assert (await student.post(path + "/actions", json=action(1, "start-check", ""))).status_code == 404
    for actor, routes in (
        (student, ["/api/me/plan", "/api/me/activities", "/api/me/profile", "/api/pilot/measurements", path + "/summary"]),
        (teacher, [ROOT, "/api/pilot/reviews", "/api/pilot/classes/class-a/summary"]),
        (family, ["/api/pilot/children/student-a/week"]),
    ):
        workspace = (await actor.get(WORKSPACE)).json()
        learner, = workspace["learners"]
        assert not learner["canMeasure"] and not learner["canPhoto"] and not learner["summaries"]
        assert workspace["photoMode"] == "off" and "extensions" not in workspace
        for route in routes:
            assert (await actor.get(route)).status_code == 404, route


async def test_legacy_does_not_expose_teacher_release(pilot_env):
    student, teacher = await pilot_env.client("student-a"), await pilot_env.client("teacher-a")
    opened = await post(student, ATTEMPTS, {"pack": PACK})
    path = ATTEMPTS + "/" + opened["attemptId"]
    assert "teacherRelease" not in (await teacher.get(path + "/report")).json()
    assert (await teacher.post(path + "/release", json={})).status_code == 404
    assignment = await post(teacher, ROOT, WORK)
    classwork = await post(student, ROOT + "/" + assignment["id"] + "/start", {})
    draft = ATTEMPTS + "/" + classwork["attemptId"]
    assert (await teacher.post(draft + "/release", json={})).status_code == 404
    assert (await student.post(draft + "/share", json={"version": 1})).status_code == 404
    assert "teacherRelease" not in (await teacher.get(draft + "/report")).json()


async def test_old_student_grant_cannot_become_a_teacher_release(participants):
    env, student, teacher, family = participants
    path = await open_reading(student)
    attempt = path.split("/")[-1]
    submit = await finish(student, attempt)
    with env.pilot.transaction(write=True) as db:
        db.execute("UPDATE attempt_context SET shared_version=? WHERE attempt_id=?", (submit["readingVersion"], attempt))
        db.execute("INSERT INTO personal_reading_shares VALUES (?, 'guardian-a', ?)", (attempt, env.time))
    assert await attempts(family) == []
    assert (await family.get(path + "/report")).status_code == 404
    report = (await teacher.get(path + "/report")).json()
    assert report["teacherRelease"]["recipient"] is None
    await post(teacher, path + "/release", await preview(teacher, path))
    updated = await asyncio.wait_for(teacher.get(path + "/report", params={
        "after": report["version"], "support": report["support"]}), 2)
    assert updated.json()["teacherRelease"]["recipient"] == "guardian-a"
    assert (await family.get(path + "/report")).is_success
    # An older shelf entry in a reused database cannot bypass this round's
    # single approved reading through a saved URL, workspace or export.
    with env.pilot.transaction(write=True) as db:
        db.execute("UPDATE attempts SET pack='seed-shelf.v1' WHERE id=?", (attempt,))
        db.execute("UPDATE attempt_context SET pack_version='seed-shelf.v1' WHERE attempt_id=?", (attempt,))
    for client in (family, teacher, student):
        assert await attempts(client) == []
        assert (await client.get(path + "/report")).status_code == 404
    receipt = await post(family, REQUESTS, request())
    proof = await post(family, "/api/auth/rehearsal/reauth", {})
    assert (await post(family, REQUESTS + "/" + receipt["id"] + "/download", proof))["attempts"] == []
