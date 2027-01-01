"""G12–G13. Compare authenticated views with independent synthetic receipts."""

from uuid import uuid4

import pytest

from lexiguide.retention import DAY_MS
from test_learning_summary import SUMMARY, respond
from test_pilot_assignments import ATTEMPTS, PACK, ROOT, WORK, finish, post
from test_teacher_reports import act, summary


async def download(env, student):
    path = "/api/me/data-requests"
    request = await post(student, path, {"kind": "export", "requestId": str(uuid4())})
    return await post(student, f"{path}/{request['id']}/download", {"code": env.invite("student-a")})


async def test_classwork_and_personal_reading_reconcile_after_device_switch_and_expiry(pilot_env):
    env = pilot_env
    teacher = await env.client("teacher-a")
    first, second = await env.client("student-a"), await env.client("student-a")
    # A teacher can give the City assignment the other book's name. Only the pack is scored.
    work = WORK | {"title": "The Seed Shelf", "material": "A reference about fruit trees."}
    assignment = (await post(teacher, ROOT, work))["id"]
    path = f"{ROOT}/{assignment}"
    school = await post(first, path + "/start", {})
    personal = await post(first, ATTEMPTS, {"pack": PACK})
    assert school["pack"] == personal["pack"] == PACK
    assert (await first.get(SUMMARY)).json()["started"] == 0
    other = await post(first, ATTEMPTS, {"pack": "seed-shelf.v1"})
    await act(first, other["attemptId"], ("hint", ""), ("pick", "seed4"), ("pick", "seed1"))
    assert await post(second, path + "/start", {}) == school
    assigned = school["attemptId"]
    city = personal["attemptId"]
    assert len({city, assigned, other["attemptId"]}) == 3
    assert (await post(second, ATTEMPTS, {"pack": PACK}))["attemptId"] == city
    state = (await second.get(f"{ATTEMPTS}/{assigned}")).json()
    assert state["title"] == "A New City" and state["question"] == personal["question"]
    assert work["material"] not in str(state)
    wrong = await finish(second, city)
    assert (await second.post(path + "/submissions", json=wrong)).status_code == 404
    payload = await finish(first, assigned)
    for device in (first, second):
        assert await post(device, path + "/submissions", payload) == {"version": 1}
    assert await post(second, path + "/submissions", payload | {"requestId": str(uuid4())}) == {"version": 1}

    rows = env.rows("""SELECT c.attempt_id,c.pack_version,c.assignment_id,count(*)
        FROM events e JOIN attempt_context c ON c.attempt_id=e.attempt
        WHERE c.learner_id='student-a' GROUP BY c.attempt_id""")
    assert {tuple(row) for row in rows} == {
        (city, PACK, None, 9), (assigned, PACK, assignment, 9), (other["attemptId"], "seed-shelf.v1", None, 3)
    }
    stats = (await second.get(SUMMARY)).json()
    assert stats["byKind"] == {
        "classwork": {"started": 1, "completed": 1},
        "reading": {"started": 2, "completed": 1},
    }
    assert stats["practice"] == {"articles": 2, "hints": 0, "unfinishedHints": 1}
    skill = stats["skills"]["explicit-evidence"]
    assert (skill["num"], skill["den"], skill["hints"], skill["retries"]) == (6, 7, 1, 1)
    exported = await download(env, second)
    assert exported["summary"] == stats
    assert len(exported["facts"]) == 12
    task, = exported["classwork"]
    assert (task["id"], task["title"], task["pack"]) == (assignment, work["title"], PACK)
    submitted, = task["recipients"][0]["versions"]
    assert len(submitted["evidence"]) == 3 and submitted["version"] == 1
    report = await summary(teacher)
    pupil, = report["learners"]
    assert report["skills"] == stats["skills"] == pupil["skills"]
    assert (pupil["started"], pupil["completed"], pupil["sample"]) == (3, 2, 7)
    assert {r["evidenceRef"]: r["kind"] for r in pupil["readings"]} == {
        city: "reading", assigned: "classwork", other["attemptId"]: "reading"
    }

    # Once both original attempts expire, the otherwise identical City entries must remain distinguishable.
    env.advance(30 * DAY_MS + 1)
    env.app.state.reading.cleanup()
    retained = await summary(await env.client("teacher-a"), "year")
    readings = retained["learners"][0]["readings"]
    assert all(r["expired"] and r["evidenceRef"] is None for r in readings)
    assert sorted(r["kind"] for r in readings if r["pack"] == PACK) == ["classwork", "reading"]
    assert retained["skills"] == stats["skills"]


async def test_later_classwork_revision_has_a_date_but_no_new_task_or_first_choice(pilot_env):
    env = pilot_env
    teacher, student = await env.client("teacher-a"), await env.client("student-a")
    path = ROOT + "/" + (await post(teacher, ROOT, WORK))["id"]
    original = (await post(student, path + "/start", {}))["attemptId"]
    await post(student, path + "/submissions", await finish(student, original))
    env.advance(7 * DAY_MS)
    teacher, student = await env.client("teacher-a"), await env.client("student-a")
    revision = (await post(student, path + "/start", {"expectedVersion": 1}))["attemptId"]
    assert revision != original
    payload = await finish(student, revision) | {"expectedVersion": 1}
    assert await post(student, path + "/submissions", payload) == {"version": 2}
    assert await post(student, path + "/submissions", payload) == {"version": 2}

    today = (await student.get(SUMMARY)).json()
    assert today["coverage"] == {"from": "2027-01-22", "to": "2027-01-22"}
    assert today["started"] == today["completed"] == today["completedEarlierStarts"] == 0
    assert not today["skills"]
    exported = await download(env, student)
    assert exported["summary"] == today
    versions = exported["classwork"][0]["recipients"][0]["versions"]
    assert [v["version"] for v in versions] == [2, 1]
    week = await summary(teacher)
    assert week["counts"]["started"] == week["counts"]["sample"] == 0
    assert week["coverage"]["from"] == week["coverage"]["to"] == "2027-01-22"
    term = await summary(teacher, "term")
    assert term["counts"]["started"] == term["counts"]["completed"] == 1
    assert term["skills"]["explicit-evidence"]["den"] == 3
    assert term["learners"][0]["readings"][0]["evidenceRef"] == original
    assert term["grading"][0]["evidenceRef"] == revision


async def test_cross_week_card_receipt_has_coverage_without_a_second_start(pilot_env):
    env = pilot_env
    first = await env.client("student-a")
    state = await respond(first, "cards", "review", "again")
    env.advance(7 * DAY_MS)
    second = await env.client("student-a")
    state = await respond(second, "cards", "review", "known", state)
    assert not state["complete"]
    stats = (await second.get(SUMMARY)).json()
    exported = await download(env, second)
    report = await summary(await env.client("teacher-a"))
    pupil, = report["learners"]
    assert [r["atMs"] for r in exported["activities"]] == [env.time - 7 * DAY_MS, env.time]
    for view in (stats, exported["summary"], pupil):
        assert (view["started"], view["completed"], view["cardsReviewed"]) == (0, 0, 1)
        assert view["coverage"] == {"from": "2027-01-22", "to": "2027-01-22"}
    assert report["coverage"]["from"] == report["coverage"]["to"] == "2027-01-22"


@pytest.mark.parametrize("kind", ["reading", "writing"])
async def test_resuming_a_task_updates_observation_dates_without_moving_its_start(pilot_env, kind):
    env = pilot_env
    student = await env.client("student-a")
    if kind == "reading":
        attempt = (await post(student, ATTEMPTS, {"pack": PACK}))["attemptId"]
        await act(student, attempt, ("hint", ""))
    else:
        draft = await respond(student, "writing", "save", "First draft.")
    for version, days in ((1, 7), (2, 2)):
        env.advance(days * DAY_MS)
        student = await env.client("student-a")
        if kind == "reading":
            await post(student, f"{ATTEMPTS}/{attempt}/actions", {
                "requestId": str(uuid4()), "version": version, "action": "pick", "value": "p1s1"
            })
        else:
            draft = await respond(student, "writing", "save", f"Private draft {version}.", draft)

    first_day = (await student.get(SUMMARY, params={"from": "2027-01-22", "to": "2027-01-22"})).json()
    today = (await student.get(SUMMARY)).json()
    report = await summary(await env.client("teacher-a"))
    assert first_day["coverage"] == {"from": "2027-01-22", "to": "2027-01-22"}
    assert today["coverage"] == {"from": "2027-01-24", "to": "2027-01-24"}
    assert report["learners"][0]["coverage"] == {"from": "2027-01-22", "to": "2027-01-24"}
    for view in (first_day, today, report["counts"]):
        assert view["started"] == view["completed"] == 0
    assert "Private draft" not in str(report)

    # A reading has retained facts. An intermediate draft has no separate summary receipt.
    env.advance(29 * DAY_MS)
    student = await env.client("student-a")
    for sweep in (False, True):
        if sweep:
            env.app.state.reading.cleanup()
        result = (await student.get(SUMMARY, params={"from": "2027-01-22", "to": "2027-01-22"})).json()
        assert result["coverage"] == (first_day["coverage"] if kind == "reading" else {"from": None, "to": None})
