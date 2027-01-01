"""Reading retention and the authenticated, server-owned pilot API."""
from uuid import uuid4

import pytest

from lexiguide.errors import ApiError
from lexiguide.evidence_reading import ReadingStore

DAY = 86_400_000
ATTEMPTS = "/api/pilot/attempts"
PACK = "reading-01.v1"


def action(version, kind="pick", value="p1s1"):
    return {"requestId": str(uuid4()), "version": version, "action": kind, "value": value}


async def share_preview(student, key):
    response = await student.get("/api/pilot/workspace")
    assert response.is_success, response.text
    item = next(a for a in response.json()["learners"][0]["attempts"] if a["attemptId"] == key)
    return {"version": item["version"], "shareAudience": item["shareAudience"]}


@pytest.mark.parametrize("days", [0, 30])
def test_demo_reading_does_not_expire_early_or_wait_for_scheduled_cleanup(tmp_path, days):
    now = 1_800_000_000_000
    store = ReadingStore(tmp_path, days, clock=lambda: now)
    store.initialize()
    key = str(uuid4())
    token = store.open(key)["report"]
    step = action(0)
    store.submit(key, step)
    now += 30 * DAY
    store.initialize()
    assert store.report(token)["version"] == store.open(key)["version"] == 1
    now += 1
    if days == 0:
        store.cleanup()
        assert store.report(token)["version"] == store.submit(key, step)["version"] == 1
        return
    with pytest.raises(ApiError) as expired:
        store.report(token)
    assert expired.value.status == 404
    with pytest.raises(ApiError):
        store.submit(key, step)
    replacement = store.open(key)
    assert replacement["version"] == 0 and replacement["report"] != token


async def test_pilot_open_resume_access_and_frozen_guardian_report(pilot_env):
    anonymous = await pilot_env.anonymous()
    assert (await anonymous.post(ATTEMPTS, json={"pack": PACK})).status_code == 401
    student = await pilot_env.client("student-a")
    other = await pilot_env.client("student-b")
    teacher = await pilot_env.client("teacher-a")
    guardian = await pilot_env.client("guardian-a")
    for client in (teacher, guardian):
        assert (await client.post(ATTEMPTS, json={"pack": PACK})).status_code == 404
    for field in ("learnerId", "attemptId", "studentRef", "cohort", "policyVersion"):
        assert (await student.post(ATTEMPTS, json={"pack": PACK, field: "someone"})).status_code == 400
    first = (await student.post(ATTEMPTS, json={"pack": PACK})).json()
    key = first["attemptId"]
    path = f"{ATTEMPTS}/{key}"
    assert "report" not in first and first["version"] == 0
    assert not first["help"]["listen"]
    assert (await student.post(path + "/actions", json=action(0, "listen", ""))).status_code == 404
    assert (await other.get(path)).status_code == 404
    assert (await teacher.get(path)).status_code == 404
    assert (await guardian.get(path + "/report")).status_code == 404
    for client in (teacher, other, guardian):
        assert (await client.post(path + "/actions", json=action(0))).status_code == 404
    extra = action(0) | {"learnerId": "student-b"}
    assert (await student.post(path + "/actions", json=extra)).status_code == 400
    picked = (await student.post(path + "/actions", json=action(0, value="p3s2"))).json()
    assert picked["attemptId"] == key and picked["version"] == 1 and "report" not in picked
    second_device = await pilot_env.client("student-a")
    assert (await second_device.post(ATTEMPTS, json={"pack": PACK})).json() == picked
    assert (await second_device.get(path)).json() == picked
    preview = await share_preview(student, key)
    assert (await student.post(path + "/share", json=preview | {"version": 2})).status_code == 409
    assert (await student.post(path + "/share", json=preview)).json() == {
        "attemptId": key, "sharedVersion": 1}
    reason = action(1, "reason", "This explanation has not been shared.")
    assert (await student.post(path + "/actions", json=reason)).status_code == 200
    for client in (teacher, student):
        full = (await client.get(path + "/report")).json()
        assert full["version"] == 2 and full["events"][-1]["value"] == reason["value"]
        assert "report" not in full
    shared = (await guardian.get(path + "/report")).json()
    assert shared["version"] == 1 and len(shared["events"]) == 1
    assert reason["value"] not in str(shared)
    assert (await guardian.get(path + "/summary")).status_code == 404
    assert (await other.get(path + "/summary")).status_code == 404


async def test_revoking_evaluation_keeps_reading_without_further_facts(pilot_env):
    client = await pilot_env.client("student-a")
    attempt = (await client.post(ATTEMPTS, json={"pack": PACK})).json()["attemptId"]
    path = f"{ATTEMPTS}/{attempt}"
    first = action(0)
    assert (await client.post(path + "/actions", json=first)).status_code == 200
    assert (await client.get(path + "/summary")).json()["practice"]["denominator"] == 1
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET revoked_ms=? WHERE learner_id=? AND purpose='evaluation'",
                   (pilot_env.pilot.now_ms(), "student-a"))
    assert (await client.get(path + "/summary")).status_code == 404
    assert (await client.post(path + "/actions", json=action(1, value="p3s2"))).status_code == 200
    with pilot_env.pilot.transaction(write=True) as db:
        assert db.execute("SELECT COUNT(*) FROM events").fetchone()[0] == 2
        assert db.execute("SELECT COUNT(*) FROM learning_facts").fetchone()[0] == 1
        db.execute("UPDATE consents SET revoked_ms=? WHERE learner_id=? AND purpose='reading'",
                   (pilot_env.pilot.now_ms(), "student-a"))
    assert (await client.post(path + "/actions", json=first)).status_code == 404
    assert (await client.get(path)).status_code == 404


@pytest.mark.parametrize("event,status", [("logout", 401), ("consent", 404), ("commit", 200)])
async def test_inflight_poll_rechecks_access_before_responding(pilot_env, event, status):
    import asyncio

    student = await pilot_env.client("student-a")
    teacher = await pilot_env.client("teacher-a")
    attempt = (await student.post(ATTEMPTS, json={"pack": PACK})).json()["attemptId"]
    path = f"{ATTEMPTS}/{attempt}/report"
    waiting = asyncio.Event()

    class ObservableEvent(asyncio.Event):
        async def wait(self):
            waiting.set()
            return await super().wait()

    pilot_env.app.state.reading.changed = ObservableEvent()
    task = asyncio.create_task(teacher.get(path + "?after=0"))
    await asyncio.wait_for(waiting.wait(), 2)
    if event == "logout":
        assert (await teacher.post("/api/auth/logout")).is_success
    elif event == "consent":
        guardian = await pilot_env.client("guardian-a")
        consent = pilot_env.rows("""SELECT id FROM consents WHERE learner_id='student-a'
            AND authority='guardian' AND purpose='reading'""")[0][0]
        assert (await guardian.post(f"/api/consents/{consent}/revoke")).is_success
    else:
        assert (await student.post(f"{ATTEMPTS}/{attempt}/actions", json=action(0))).is_success
    response = await asyncio.wait_for(task, 3)
    assert response.status_code == status
    if status == 200:
        assert response.json()["version"] == 1 and len(response.json()["events"]) == 1
    else:
        assert "events" not in response.json()
        assert (await teacher.get(path)).status_code == status


async def test_expired_raw_routes_are_closed_while_authorized_summary_remains(pilot_env):
    student = await pilot_env.client("student-a")
    attempt = (await student.post(ATTEMPTS, json={"pack": PACK})).json()["attemptId"]
    path = f"{ATTEMPTS}/{attempt}"
    assert (await student.post(path + "/actions", json=action(0))).status_code == 200
    summary = (await student.get(path + "/summary")).json()
    assert summary["practice"]["denominator"] == 1
    pilot_env.advance(30 * DAY)
    student = await pilot_env.client("student-a")
    assert (await student.get(path)).status_code == 200
    assert (await student.get("/api/pilot/workspace")).json()["learners"][0]["attempts"][0]["attemptId"] == attempt
    pilot_env.advance(1)
    assert (await student.get("/api/pilot/workspace")).json()["learners"][0]["attempts"] == []
    for url in (path, path + "/report"):
        assert (await student.get(url)).status_code == 404
    assert (await student.post(path + "/actions", json=action(1))).status_code == 404
    assert (await student.post(path + "/share", json={"version": 1})).status_code == 404
    pilot_env.advance(12 * DAY)
    pilot_env.app.state.reading.cleanup()
    teacher = await pilot_env.client("teacher-a")
    assert (await teacher.get(path + "/summary")).json() == summary
    assert (await teacher.get(path + "/report")).status_code == 404
    student = await pilot_env.client("student-a")
    assert (await student.post(ATTEMPTS, json={"pack": PACK})).json()["attemptId"] != attempt
    pilot_env.advance((pilot_env.pilot.settings.pilot_summary_days - 42) * DAY)
    student = await pilot_env.client("student-a")
    assert (await student.get(path + "/summary")).status_code == 404


async def test_concurrent_open_and_replay_ignore_unlinked_legacy_attempts(pilot_env):
    import asyncio
    from lexiguide.contracts import iso_time

    old_id, old_token = str(uuid4()), str(uuid4())
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("INSERT INTO attempts VALUES (?,?,?,?)", (old_id, old_token, PACK, iso_time(pilot_env.time)))
    student = await pilot_env.client("student-a")
    other = await pilot_env.client("student-a")
    assert (await student.get(f"{ATTEMPTS}/{old_id}")).status_code == 404
    assert (await student.get(f"/api/evidence-reading/reports/{old_token}")).status_code == 404

    a, b = await asyncio.gather(*(client.post(ATTEMPTS, json={"pack": PACK}) for client in (student, other)))
    assert a.json() == b.json()
    key = a.json()["attemptId"]
    assert key != old_id
    step = action(0, "hint", "")
    url = f"{ATTEMPTS}/{key}/actions"
    one, two = await asyncio.gather(*(client.post(url, json=step) for client in (student, other)))
    assert one.json() == two.json() and one.json()["version"] == 1 and "report" not in one.json()
    assert (await other.post(url, json={**step, "action": "more"})).status_code == 409
    assert len(pilot_env.rows("SELECT * FROM attempt_context")) == 1
    assert len(pilot_env.rows("SELECT * FROM events")) == 1
    assert len(pilot_env.rows("SELECT * FROM learning_facts")) == 1


@pytest.mark.parametrize("before,gap,after,section", [
    ([], ("hint", ""), [("pick", "p3s2")], "practice"),
    ([], ("more", ""), [("pick", "p3s2")], "practice"),
    ([("start-check", "")], ("use-help", ""), [("pick", "f4")], "check"),
    ([("start-check", ""), ("pick", "f4")], ("use-help", ""), [], "check"),
])
async def test_regrant_does_not_promote_partial_history_to_independent_success(pilot_env, before, gap, after, section):
    from lexiguide.consents import record_consent

    client = await pilot_env.client("student-a")
    guardian = await pilot_env.client("guardian-a")
    attempt = (await client.post(ATTEMPTS, json={"pack": PACK})).json()["attemptId"]
    path = f"{ATTEMPTS}/{attempt}"
    for seq, step in enumerate(before):
        assert (await client.post(path + "/actions", json=action(seq, *step))).is_success
    consent = pilot_env.rows("""SELECT id FROM consents WHERE learner_id='student-a'
        AND authority='guardian' AND purpose='evaluation'""")[0][0]
    assert (await guardian.post(f"/api/consents/{consent}/revoke")).is_success
    assert (await client.post(path + "/actions", json=action(len(before), *gap))).is_success
    assert (await client.get(path + "/summary")).status_code == 404
    with pilot_env.pilot.transaction(write=True) as db:
        record_consent(db, "student-a", "guardian-a", "guardian", "evaluation", "synthetic-v1",
                       pilot_env.time, pilot_env.time + 90 * DAY)
    for seq, step in enumerate(after, len(before) + 1):
        assert (await client.post(path + "/actions", json=action(seq, *step))).is_success
    summary = (await client.get(path + "/summary")).json()[section]
    assert summary["numerator"] == 0
    assert not pilot_env.rows("SELECT 1 FROM learning_facts WHERE seq=?", (len(before) + 1,))
    pilot_env.advance(42 * DAY)
    pilot_env.app.state.reading.cleanup()
    client = await pilot_env.client("student-a")
    assert (await client.get(path + "/summary")).json()[section]["numerator"] == 0
