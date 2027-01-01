import asyncio
from uuid import uuid4
import pytest

URL = "/api/pilot/attempts"


async def test_cross_school_cross_class_and_missing_guardian_are_indistinguishable(pilot_env):
    env = pilot_env
    owner = await env.client("student-a")
    created = await owner.post(URL, json={"pack": "reading-01.v1"})
    assert created.is_success and "report" not in created.json()
    item = URL + "/" + created.json()["attemptId"]
    assert (await owner.get(item)).is_success
    for user in ("teacher-b", "teacher-c", "student-b", "guardian-a", "guardian-b", "guardian-none"):
        c = await env.client(user)
        for path in (item, item + "/report", item + "/summary"):
            assert (await c.get(path)).status_code == 404
        assert (await c.post(item + "/actions", json={
            "requestId": str(uuid4()), "version": 0, "action": "hint", "value": ""})).status_code == 404
    assert (await owner.get(item)).json()["version"] == 0
    teacher = await env.client("teacher-a")
    assert (await teacher.get(item + "/report")).is_success
    assert (await teacher.get(item)).status_code == 404
    assert (await owner.post(URL, json={"pack": "reading-01.v1", "learnerId": "student-b"})).status_code == 400


async def test_revoke_teacher_during_long_poll(pilot_env):
    env = pilot_env
    student, teacher = await env.client("student-a"), await env.client("teacher-a")
    item = URL + "/" + (await student.post(URL, json={"pack": "reading-01.v1"})).json()["attemptId"]
    task = asyncio.create_task(teacher.get(item + "/report?after=0"))
    await asyncio.sleep(.08)
    assert not task.done()
    with env.pilot.transaction(write=True) as db:
        db.execute("UPDATE memberships SET revoked_ms=? WHERE user_id='teacher-a'", (env.pilot.now_ms(),))
    assert (await asyncio.wait_for(task, 2)).status_code == 404
    assert (await teacher.get(item + "/report")).status_code == 404


async def test_revoke_blocks_new_and_existing_reading_without_side_effects(pilot_env):
    env = pilot_env
    s = await env.client("student-a")
    guardian = await env.client("guardian-a")
    consent = env.rows("SELECT id FROM consents WHERE learner_id='student-a' AND purpose='reading' AND authority='guardian'")[0][0]
    path = f"/api/consents/{consent}/revoke"
    assert (await (await env.client("guardian-none")).post(path)).status_code == 404
    assert (await guardian.post(path)).is_success
    assert (await s.post(URL, json={"pack": "reading-01.v1"})).status_code == 404
    assert not env.rows("SELECT * FROM attempts")
    assert not (await s.get("/api/pilot/workspace")).json()["learners"][0]["canRead"]
    for url in ("/api/evidence-reading/open", "/api/sessions", "/api/materials", "/api/asr",
                "/api/tts", "/api/demo-classrooms", "/api/materials/access"):
        assert (await s.post(url, json={})).status_code == 404


async def test_workspace_lists_retained_scores_only_for_authorized_roles(pilot_env):
    env = pilot_env
    student = await env.client("student-a")
    teacher = await env.client("teacher-a")
    guardian = await env.client("guardian-a")
    attempt = (await student.post(URL, json={"pack":"reading-01.v1"})).json()["attemptId"]
    assert (await student.post(f"{URL}/{attempt}/actions", json={
        "requestId": str(uuid4()), "version": 0, "action": "hint", "value": ""})).is_success

    async def workspace(client):
        return (await client.get("/api/pilot/workspace")).json()["learners"][0]

    assert (await workspace(student))["attempts"][0]["version"] == 1
    assert not (await workspace(guardian))["summaries"]
    env.advance(42 * 86400000)
    student, teacher, guardian = [await env.client(user) for user in ("student-a", "teacher-a", "guardian-a")]
    assert not (await workspace(teacher))["attempts"]
    assert (await workspace(student))["summaries"] == (await workspace(teacher))["summaries"] == [
        {"attemptId": attempt, "pack": "reading-01.v1"}]
    approval = next(a for a in (await workspace(guardian))["approvals"] if a["purpose"] == "evaluation")
    assert (await guardian.post("/api/consents/" + approval["id"] + "/revoke")).is_success
    assert not (await workspace(teacher))["summaries"]
    assert (await student.get(f"{URL}/{attempt}/summary")).status_code == 404


@pytest.mark.parametrize("table, field, actor", [
    ("memberships", "user_id", "teacher-a"), ("guardians", "guardian_id", "guardian-a")])
async def test_relationship_cannot_be_used_before_effective_time(pilot_env, table, field, actor):
    env = pilot_env
    student, observer = await env.client("student-a"), await env.client(actor)
    with env.pilot.transaction(write=True) as db:
        db.execute(f"UPDATE {table} SET granted_ms=? WHERE {field}=?", (env.time + 1, actor))
    assert (await observer.get("/api/pilot/workspace")).json()["learners"] == []
    assert (await student.post(URL, json={"pack": "reading-01.v1"})).status_code == 404
    env.advance(1)
    assert (await student.post(URL, json={"pack": "reading-01.v1"})).is_success
