"""D03. Synthetic class reports, authorised interventions and observed decision times."""
import asyncio
from uuid import uuid4

import pytest

from lexiguide.consents import record_consent
from lexiguide.retention import DAY_MS
from test_pilot_assignments import ATTEMPTS, ROOT, WORK, finish, post

CLASS = "/api/pilot/classes/class-a"
SUMMARY = CLASS + "/summary"
REMINDERS = "/api/pilot/me/reminders"
SKILL = "explicit-evidence"


def add_learners(env, *learners):
    with env.pilot.transaction(write=True) as db:
        for learner in learners:
            db.execute("INSERT INTO users VALUES (?, 'school-one', 'student', 1)", (learner,))
            db.execute("INSERT INTO memberships VALUES ('class-a', ?, ?, NULL)", (learner, env.time))
            db.execute("INSERT INTO guardians VALUES ('guardian-a', ?, ?, NULL)", (learner, env.time))
            for purpose in ("reading", "evaluation"):
                for authority, issuer in (("school", "teacher-a"), ("guardian", "guardian-a")):
                    record_consent(db, learner, issuer, authority, purpose, "synthetic-v1",
                                   env.time, env.time + 90 * DAY_MS)


async def act(student, attempt, *actions):
    for version, (action, value) in enumerate(actions):
        await post(student, ATTEMPTS + "/" + attempt + "/actions",
                   dict(action=action, value=value, version=version, requestId=str(uuid4())))


async def summary(client, window="week"):
    result = await client.get(SUMMARY, params={"window": window})
    assert result.status_code == 200, result.text
    return result.json()


async def visit(client):
    return (await post(client, CLASS + "/visits", {}))["visitId"]


async def test_offsetting_changes_missing_samples_and_transfer(pilot_env):
    add_learners(pilot_env, "student-e", "student-f", "student-g", "absent", "transfer")
    learners = ("student-a", "student-e", "student-f", "student-g", "absent", "transfer")
    for week in (0, 1):
        if week:
            pilot_env.advance(7 * DAY_MS)
        teacher = await pilot_env.client("teacher-a")
        work = (await post(teacher, ROOT, WORK))["id"]
        for index, learner in enumerate(learners):
            if learner == "absent" and week:
                continue
            student = await pilot_env.client(learner)
            opened = await post(student, ROOT + "/" + work + "/start", {})
            if learner == "absent":
                await act(student, opened["attemptId"], ("hint", ""))
                continue
            correct = (index < 2) == bool(week)
            await act(student, opened["attemptId"], ("pick", "p3s2" if correct else "p1s1"))
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE memberships SET revoked_ms=? WHERE user_id='transfer'", (pilot_env.time,))
        db.execute("INSERT INTO memberships VALUES ('class-b', 'transfer', ?, NULL)", (pilot_env.time,))
    data = await summary(teacher)
    assert "transfer" not in str(data)
    assert data["coverage"]["from"] == data["coverage"]["to"] == "2027-01-22"
    assert data["counts"]["learners"] == 5 and data["counts"]["sample"] == 4
    assert data["counts"]["started"] == 4 and data["counts"]["completed"] == 0
    current, previous = data["skills"][SKILL], data["previousSkills"][SKILL]
    assert (current["num"], current["den"]) == (2, 4)
    assert (previous["num"], previous["den"]) == (2, 4)
    pupils = {p["learnerId"]: p for p in data["learners"]}
    assert pupils["absent"]["sample"] == 0
    assert {p["learnerId"] for p in data["followUps"] if p["reasonCode"] == "fewer-first-matches"} == {
        "student-f", "student-g"}
    for pupil in learners[:2]:
        assert pupils[pupil]["skills"][SKILL]["num"] == 1
        assert pupils[pupil]["previousSkills"][SKILL]["num"] == 0
    assert (await summary(teacher, "term"))["counts"]["started"] == 9
    assert (await summary(teacher, "year"))["coverage"]["from"] == "2027-01-15"
    assert (await teacher.get(SUMMARY + "?window=all")).status_code == 400
    pilot_env.advance(7 * DAY_MS)
    empty = await summary(await pilot_env.client("teacher-a"))
    assert empty["counts"]["sample"] == 0 and empty["coverage"]["from"] is None
    assert not empty["followUps"] and not empty["groups"]


async def test_authority_and_queues_are_separate(pilot_env):
    teacher = await pilot_env.client("teacher-a")
    student = await pilot_env.client("student-a")
    draft, submitted = [(await post(teacher, ROOT, WORK))["id"] for _ in range(2)]
    attempt = (await post(student, ROOT + "/" + draft + "/start", {}))["attemptId"]
    await act(student, attempt, ("hint", ""), ("pick", "p3s2"), ("reason", "I have a question"),
              ("reason", "I am still unsure"), ("next", ""))
    done = (await post(student, ROOT + "/" + submitted + "/start", {}))["attemptId"]
    await post(student, ROOT + "/" + submitted + "/submissions", await finish(student, done))
    data = await summary(teacher)
    assert data["counts"]["pending"] == data["counts"]["grading"] == data["counts"]["review"] == 1
    assert data["pending"][0]["assignmentId"] == draft
    assert data["grading"][0]["evidenceRef"] == done and data["review"][0]["evidenceRef"] == attempt
    assert "I am still unsure" not in str(data) and WORK["material"] not in str(data)
    raw = ATTEMPTS + "/" + attempt + "/report"
    assert "I am still unsure" in (await teacher.get(raw)).text
    for who in ("teacher-b", "teacher-c", "guardian-a", "student-a"):
        actor = await pilot_env.client(who)
        assert (await actor.get(SUMMARY)).status_code == (await actor.post(CLASS + "/visits", json={})).status_code == 404
        if who != "student-a":
            assert (await actor.get(raw)).status_code == 404
    await post(teacher, "/api/pilot/reviews/" + attempt + "/4", {"decision": "unsure", "explanation": "Read aloud."})
    await post(teacher, ROOT + "/" + submitted + "/return",
               {"learnerId": "student-a", "version": 1, "feedback": "Nice evidence."})
    data = await summary(teacher)
    assert not data["grading"] and not data["review"]
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET revoked_ms=? WHERE learner_id='student-a' AND purpose='evaluation'",
                   (pilot_env.time,))
    assert "student-a" not in str(await summary(teacher))


async def test_repeat_help_only_proposes_group_until_confirmed_then_freezes_checked_roster(pilot_env):
    add_learners(pilot_env, "student-e")
    teacher = await pilot_env.client("teacher-a")
    for learner in ("student-a", "student-e"):
        student = await pilot_env.client(learner)
        for book in ("reading-01.v1", "seed-shelf.v1"):
            attempt = (await post(student, ATTEMPTS, {"pack": book}))["attemptId"]
            await act(student, attempt, ("hint", ""), ("hint", ""))
    data = await summary(teacher)
    group, = data["groups"]
    assert group["skillId"] == SKILL and group["members"] == ["student-a", "student-e"]
    assert all(i["reasonCode"] == "repeated-help" and i["evidenceRef"] for i in data["followUps"])
    visit_id = await visit(teacher)
    assert not pilot_env.rows("SELECT * FROM class_groups") and not pilot_env.rows("SELECT * FROM assignments")
    action = dict(visitId=visit_id, requestId=str(uuid4()), kind="publish", confirmed=True, skillId=SKILL,
                  window="week", members=group["members"], pack="reading-01.v1", due="2027-01-25", supportLimit=3,
                  title="Find a clue", rubric="Explain the word that helped you.")
    url = CLASS + "/interventions"
    assert (await teacher.post(url, json=action | {"confirmed": False})).status_code == 400
    assert (await teacher.post(url, json=action | {"members": ["student-a", "student-b"]})).status_code == 404
    assert (await teacher.post(url, json=action | {"pack": "ferry.v1"})).status_code in (400, 404)
    assert not pilot_env.rows("SELECT * FROM class_groups")
    pilot_env.advance(32_400)
    first = await post(teacher, url, action)
    assert first["elapsedMs"] == 32_400
    assert (await post(teacher, url, action)) == first
    assert (await teacher.post(url, json=action | {"due": "2027-01-29"})).status_code == 409
    assert len(pilot_env.rows("SELECT * FROM class_groups")) == len(pilot_env.rows("SELECT * FROM assignments")) == 1
    assert len(pilot_env.rows("SELECT * FROM assignment_recipients")) == 2
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE memberships SET revoked_ms=? WHERE user_id='student-e'", (pilot_env.time,))
    assert (await teacher.post(url, json=action | {"requestId": str(uuid4())})).status_code == 404
    assert not (await summary(teacher))["groups"]


async def test_actual_first_decision_time_and_local_reminder_idempotence(pilot_env):
    teacher = await pilot_env.client("teacher-a")
    work = (await post(teacher, ROOT, WORK))["id"]
    student = await pilot_env.client("student-a")
    url = CLASS + "/interventions"
    action = dict(kind="remind", confirmed=True, requestId=str(uuid4()), visitId=await visit(teacher),
                  learnerId="student-a", assignmentId=work)
    assert (await student.get(REMINDERS)).json()["items"] == []
    assert (await teacher.post(url, json=action | {"elapsedMs": 3})).status_code == 400
    assert (await teacher.post(url, json=action | {"learnerId": "student-b"})).status_code == 404
    assert (await (await pilot_env.client("teacher-b")).post(url, json=action)).status_code == 404
    pilot_env.advance(13_245)
    first, retry = await asyncio.gather(post(teacher, url, action), post(teacher, url, action))
    assert first == retry and first["elapsedMs"] == 13_245
    pilot_env.advance(1_000)
    await post(teacher, url, action | {"requestId": str(uuid4())})
    data = await summary(teacher)
    assert data["pending"][0]["reminded"]
    assert data["timing"] == {"teachers": 1, "decisions": 1, "elapsedMs": [13_245]}
    item, = (await student.get(REMINDERS)).json()["items"]
    assert item["title"] == WORK["title"] and item["due"] == WORK["due"]
    assert (await (await pilot_env.client("student-b")).get(REMINDERS)).json()["items"] == []
    assert (await (await pilot_env.client("guardian-a")).get(REMINDERS)).status_code == 404
    attempt = (await post(student, ROOT + "/" + work + "/start", {}))["attemptId"]
    await post(student, ROOT + "/" + work + "/submissions", await finish(student, attempt))
    assert not (await student.get(REMINDERS)).json()["items"]
    assert (await teacher.post(url, json=action | {"requestId": str(uuid4())})).status_code == 404


async def test_raw_expiry_does_not_invent_a_drilldown_or_erase_authorised_statistics(pilot_env):
    student = await pilot_env.client("student-a")
    attempt = (await post(student, ATTEMPTS, {"pack": "reading-01.v1"}))["attemptId"]
    await act(student, attempt, ("hint", ""), ("pick", "p1s1"))
    pilot_env.advance(30 * DAY_MS + 1)
    pilot_env.app.state.reading.cleanup()
    teacher = await pilot_env.client("teacher-a")
    data = await summary(teacher, "year")
    assert data["skills"][SKILL]["den"] == 1
    entry, = data["followUps"]
    assert entry["evidenceRef"] is None and entry["expired"] and entry["hints"] == 1
    assert attempt not in str(data)
    assert (await teacher.get(ATTEMPTS + "/" + attempt + "/report")).status_code == 404
    pilot_env.advance(19 * DAY_MS)
    assert not (await summary(await pilot_env.client("teacher-a"), "year"))["followUps"]


async def test_teacher_lock_requires_confirmation_current_observation_and_version(pilot_env):
    teacher = await pilot_env.client("teacher-a")
    student = await pilot_env.client("student-a")
    attempt = (await post(student, ATTEMPTS, {"pack": "reading-01.v1"}))["attemptId"]
    await act(student, attempt, ("hint", ""), ("pick", "p1s1"))
    follow, = (await summary(teacher))["followUps"]
    assert follow["support"]["version"] == 0 and follow["support"]["lockedLevel"] is None
    url = CLASS + "/interventions"
    action = dict(kind="support", confirmed=True, requestId=str(uuid4()), visitId=await visit(teacher),
                  learnerId="student-a", skillId=SKILL, level=2, expectedVersion=0, window="week")
    for change in ({"level": True}, {"level": 5}, {"confirmed": False}, {"expectedVersion": False}):
        assert (await teacher.post(url, json=action | change)).status_code == 400
    assert (await teacher.post(url, json=action | {"skillId": "inference"})).status_code == 404
    assert not pilot_env.rows("SELECT * FROM skill_locks")
    pilot_env.advance(1000)
    first = await post(teacher, url, action)
    assert first["elapsedMs"] == 1000 and await post(teacher, url, action) == first
    assert (await student.get(ATTEMPTS + "/" + attempt)).json()["help"]["level"] == 2
    assert (await teacher.post(url, json=action | {"requestId": str(uuid4())})).status_code == 409
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET revoked_ms=? WHERE learner_id='student-a' AND purpose='evaluation'",
                   (pilot_env.time,))
    assert (await teacher.post(url, json=action)).status_code == 404


@pytest.mark.parametrize("method", ["erase", "expire", "restore"])
async def test_reminders_cannot_outlive_authority(pilot_env, method, tmp_path):
    from contextlib import closing
    import sqlite3
    from lexiguide.pilot_backup import snapshot, restore

    teacher = await pilot_env.client("teacher-a")
    work = (await post(teacher, ROOT, WORK))["id"]
    await post(teacher, CLASS + "/interventions", dict(kind="remind", confirmed=True, requestId=str(uuid4()),
               visitId=await visit(teacher), learnerId="student-a", assignmentId=work))
    assert len(pilot_env.rows("SELECT * FROM teacher_reminders")) == 1
    if method == "restore":
        snapshot(pilot_env.pilot, tmp_path / "saved.db")
        with pilot_env.pilot.transaction(write=True) as db:
            db.execute("DELETE FROM teacher_reminders")
        restore(pilot_env.pilot, tmp_path / "saved.db", tmp_path / "restored.db")
        with closing(sqlite3.connect(tmp_path / "restored.db")) as db:
            assert not db.execute("SELECT * FROM teacher_reminders").fetchall()
        return
    if method == "erase":
        student = await pilot_env.client("student-a")
        await post(student, "/api/me/data-requests", {
            "kind": "erase", "requestId": str(uuid4()), "code": pilot_env.invite("student-a")})
    else:
        pilot_env.advance(30 * DAY_MS + 1)
        pilot_env.app.state.reading.cleanup()
        assert not pilot_env.rows("SELECT * FROM teacher_visits")
    assert not pilot_env.rows("SELECT * FROM teacher_reminders")
    assert not pilot_env.rows("SELECT * FROM teacher_receipts")


async def test_each_authorised_reading_drills_down_without_leaking_another_class_or_text(pilot_env):
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("INSERT INTO memberships VALUES ('class-b','student-a',?,NULL)", (pilot_env.time,))
    teacher = await pilot_env.client("teacher-a")
    other = await pilot_env.client("teacher-b")
    student = await pilot_env.client("student-a")
    work = (await post(other, ROOT, WORK | {"classId": "class-b"}))["id"]
    outside = (await post(student, ROOT + "/" + work + "/start", {}))["attemptId"]
    await act(student, outside, ("hint", ""), ("pick", "p1s1"))
    personal = (await post(student, ATTEMPTS, {"pack": "reading-01.v1"}))["attemptId"]
    await act(student, personal, ("pick", "p3s2"), ("reason", "He finds it hard to make friends"))
    data = await summary(teacher)
    assert outside not in str(data) and "make friends" not in str(data)
    assert data["skills"][SKILL]["den"] == data["skills"][SKILL]["num"] == 1
    item, = data["learners"][0]["readings"]
    assert item["evidenceRef"] == personal and not item["expired"]
    assert (await teacher.get(ATTEMPTS + "/" + outside + "/report")).status_code == 404


async def test_a_duplicate_reminder_in_a_new_visit_is_not_a_new_decision(pilot_env):
    teacher = await pilot_env.client("teacher-a")
    works = [(await post(teacher, ROOT, WORK))["id"] for _ in range(2)]
    path = CLASS + "/interventions"
    first = dict(kind="remind", confirmed=True, visitId=await visit(teacher), requestId=str(uuid4()),
                 learnerId="student-a", assignmentId=works[0])
    pilot_env.advance(1500)
    await post(teacher, path, first)
    duplicate = first | {"visitId": await visit(teacher), "requestId": str(uuid4())}
    retry = await post(teacher, path, duplicate)
    assert retry["elapsedMs"] is None
    pilot_env.advance(4900)
    await post(teacher, path, duplicate | {"requestId": str(uuid4()), "assignmentId": works[1]})
    assert await post(teacher, path, duplicate) == retry
    assert (await summary(teacher))["timing"] == {"teachers": 1, "decisions": 2, "elapsedMs": [1500, 4900]}


async def test_a_completion_from_an_earlier_week_is_separate_from_this_weeks_starts(pilot_env):
    from test_learning_summary import respond

    student = await pilot_env.client("student-a")
    draft = await respond(student, "writing", "save", "Private example")
    pilot_env.advance(7 * DAY_MS)
    device = await pilot_env.client("student-a")
    await respond(device, "writing", "submit", "My earlier task is ready.", draft)
    report = await summary(await pilot_env.client("teacher-a"))
    pupil, = report["learners"]
    for scope in (pupil, report["counts"]):
        assert scope["completedEarlierStarts"] == 1
        assert scope["started"] == scope["completed"] == 0
    assert "Private" not in str(report)
