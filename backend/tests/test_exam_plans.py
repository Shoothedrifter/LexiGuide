"""E03. Exercise authenticated routes on the disposable synthetic school."""
import asyncio
from uuid import uuid4

import pytest

ROOT = "/api/me/exams"
ATTEMPTS = ROOT + "/attempts"
TOPICS = ["grammar", "inference", "editing", "listening", "speaking"]


def command(**data):
    return {"requestId": str(uuid4()), **data}


def plan(**changes):
    return command(**({"date": "2027-01-23", "showBefore": 7, "title": "January English",
                       "topics": TOPICS} | changes))


async def read(client, path=ROOT):
    reply = await client.get(path)
    assert reply.status_code == 200, reply.text
    return reply.json()


async def post(client, path, body):
    reply = await client.post(path, json=body)
    assert reply.status_code == 200, reply.text
    return reply.json()


async def test_exams_are_authenticated_and_opt_in(pilot_env):
    anon = await pilot_env.anonymous()
    assert (await anon.get(ROOT)).status_code == 401
    student = await pilot_env.client("student-a")
    assert (await student.get(ROOT)).status_code == 404
    assert (await student.post(ROOT, json=plan())).status_code == 404


@pytest.fixture
async def school(pilot_env):
    from lexiguide.extensions import set_extension
    set_extension(pilot_env.pilot, "school-one", "exams")
    return pilot_env


async def test_hk_midnight_reschedule_withdraw_and_retries(school):
    school.advance(8 * 3_600_000 - 1)  # Jan 15, 23:59:59.999 HKT
    teacher = await school.client("teacher-a")
    student = await school.client("student-a")
    publish = plan(classId="class-a")
    created, replay = await asyncio.gather(*[post(teacher, ROOT, publish) for _ in range(2)])
    assert created == replay and created["version"] == 1
    assert (await teacher.post(ROOT, json=publish | {"title": "Changed"})).status_code == 409
    assert (await read(teacher))["managed"][0]["id"] == created["id"]
    assert "January English" not in str(await read(student))
    school.advance(1)
    exam, = (await read(student))["exams"]
    assert exam["date"] == "2027-01-23" and not exam["editable"]
    path = ROOT + "/" + created["id"]
    change = command(action="reschedule", expectedVersion=1, date="2027-01-30", showBefore=14)
    assert (await student.post(path, json=change)).status_code == 404
    assert (await post(teacher, path, change))["version"] == 2
    assert (await teacher.post(path, json=change | command())).status_code == 409
    moved, = (await read(student))["exams"]
    assert moved["id"] == exam["id"] and moved["date"] == "2027-01-30"
    assert "student-a" not in str(await read(teacher))
    remove = command(action="withdraw", expectedVersion=2)
    assert (await post(teacher, path, remove))["version"] == 3
    await post(teacher, path, remove)
    await post(teacher, ROOT, publish)
    assert not (await read(student))["exams"]
    assert not (await read(teacher))["managed"]


async def test_school_and_personal_plans_are_scoped_to_current_authorized_recipients(school):
    teacher = await school.client("teacher-a")
    other = await school.client("teacher-b")
    student = await school.client("student-a")
    other_student = await school.client("student-b")
    family = await school.client("guardian-a")
    different_school = await school.client("teacher-c")
    publish = plan(classId="class-a", showBefore=0)
    for client in (student, other, family, different_school):
        assert (await client.post(ROOT, json=publish)).status_code == 404
    assert (await family.get(ROOT)).status_code == 404
    assert (await student.get(ROOT, headers={"X-LexiGuide-Owner": "student-b"})).status_code == 404
    work = await post(teacher, ROOT, publish)
    await post(student, ROOT, plan(title="Private plan", showBefore=0))
    assert len((await read(student))["exams"]) == 2
    assert "Private plan" not in str(await read(teacher))
    assert not (await read(other))["managed"]
    assert not (await read(other_student))["exams"]
    with school.pilot.transaction(write=True) as db:
        db.execute("INSERT INTO memberships VALUES ('class-a','student-b',?,NULL)", (school.time,))
        db.execute("INSERT INTO memberships VALUES ('class-a','teacher-b',?,NULL)", (school.time,))
        db.execute("INSERT INTO memberships VALUES ('class-b','student-a',?,NULL)", (school.time,))
        db.execute("INSERT INTO memberships VALUES ('class-b','teacher-a',?,NULL)", (school.time,))
        db.execute("UPDATE memberships SET revoked_ms=? WHERE user_id='student-a' AND class_id='class-a'",
                   (school.time,))
    assert not (await read(other_student))["exams"]  # no retroactive publication
    assert (await other.post(ROOT + "/" + work["id"],
                             json=command(action="withdraw", expectedVersion=1))).status_code == 404
    own, = (await read(student))["exams"]
    assert own["editable"] and own["title"] == "Private plan"
    with school.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET revoked_ms=? WHERE learner_id='student-a' AND purpose='evaluation'",
                   (school.time,))
    assert (await student.get(ROOT)).status_code == 404


async def test_backwards_planning_shares_budget_and_keeps_locked_work(school):
    teacher = await school.client("teacher-a")
    student = await school.client("student-a")
    profile = {"expectedVersion": 0, "profile": {"alias": "Bee", "grade": "F1", "minutes": 5}}
    assert (await student.put("/api/me/profile", json=profile)).status_code == 200
    await post(teacher, "/api/pilot/assignments", {"classId": "class-a", "target": "class", "pack": "reading-01.v1",
               "title": "Required", "rubric": "Use a clue", "due": "2027-01-15", "supportLimit": 2})
    await post(teacher, ROOT, plan(classId="class-a", date="2027-01-18", showBefore=0, topics=["editing"]))
    await post(student, ROOT, plan(date="2027-01-18", showBefore=0, topics=["listening", "speaking"]))
    data = await read(student)
    assert data["budget"] == 5 and data["availableToday"] < 3
    assert all(item["conflict"] for item in data["exams"])
    steps = [step for item in data["exams"] for step in item["steps"]]
    assert sorted(step["date"] for step in steps) == ["2027-01-16", "2027-01-17"]
    assert all(0 < step["minutes"] <= 5 for step in steps)
    assert sum(len(item["unscheduled"]) for item in data["exams"]) == 1
    for item in data["exams"]:
        assert {step["topic"] for step in item["steps"]} | set(item["unscheduled"]) == set(item["topics"])


async def test_plan_content_and_version_control_scheduled_progress(school):
    student = await school.client("student-a")
    for change in ({"date": "2027-02-30"}, {"date": "2027-01-14"}, {"date": "2027-04-20"},
                   {"showBefore": True}, {"showBefore": 3}, {"topics": []}, {"topics": ["listening", "listening"]},
                   {"topics": [{}]}, {"topics": ["unapproved"]}, {"owner": "student-b"}, {"title": " "}):
        assert (await student.post(ROOT, json=plan(**change))).status_code == 400
    exam = await post(student, ROOT, plan(topics=["grammar"], date="2027-01-16"))
    start = command(mode="drill", paper="grammar", examId=exam["id"], examVersion=1)
    assert (await student.post(ATTEMPTS, json=start | {"paper": "editing"})).status_code == 400
    attempt = await post(student, ATTEMPTS, start)
    await post(student, ATTEMPTS + "/" + attempt["id"], command(action="submit", expectedVersion=0, answers=["b"]))
    done, = (await read(student))["exams"]
    assert not done["steps"] and done["completed"] == ["grammar"]
    await post(student, ROOT + "/" + exam["id"], command(action="reschedule", date="2027-01-17",
                                                        showBefore=7, expectedVersion=1))
    revised, = (await read(student))["exams"]
    assert revised["completed"] == ["grammar"]  # rescheduling preserves the same content
    assert (await student.post(ATTEMPTS, json=start | command())).status_code == 409


@pytest.mark.parametrize("minutes", [20, 25])
async def test_fixed_mock_survives_reload_and_expires_on_server(school, minutes):
    first, second = await school.client("student-a"), await school.client("student-a")
    begin = command(mode="mock", paper="both", minutes=minutes)
    attempt, duplicate = await asyncio.gather(post(first, ATTEMPTS, begin), post(second, ATTEMPTS, begin))
    assert attempt == duplicate and attempt["startedMs"] == school.time
    assert attempt["allowedTools"] == [] and attempt["minutes"] == minutes
    assert [q["kind"] for q in attempt["questions"]] == ["choice", "choice", "writing"]
    assert "correct" not in str(attempt) and "feedback" not in str(attempt)
    path = ATTEMPTS + "/" + attempt["id"]
    for action in ("listen", "chinese", "translate", "spellcheck", "dictate"):
        assert (await first.post(path, json=command(action=action, expectedVersion=0))).status_code == 404
    for actor in ("student-b", "guardian-a", "teacher-a"):
        assert (await (await school.client(actor)).get(path)).status_code == 404
    draft = command(action="save", expectedVersion=0, answers=["a", "", "A private draft."])
    assert (await post(first, path, draft))["version"] == 1
    assert (await second.post(path, json=draft | command())).status_code == 409
    assert (await second.post(path, json=draft | {"answers": ["b", "", "Changed"]})).status_code == 409
    school.advance(minutes * 60_000 - 1)
    assert (await post(second, path, draft))["version"] == 1
    restored = await read(second, path)
    assert restored["answers"] == draft["answers"] and restored["status"] == "active"
    assert restored["deadlineMs"] == school.time + 1
    for key in ("questions", "mode", "paper", "minutes", "startedMs", "revision", "allowedTools"):
        assert restored[key] == attempt[key]
    assert (await second.post(ATTEMPTS, json=begin | command(minutes=0))).status_code == 409
    school.advance(1)
    late = command(action="submit", expectedVersion=1, answers=["a", "b", "Late answer"])
    assert (await first.post(path, json=late)).status_code == 409
    expired = await read(second, path)
    assert expired["status"] == "expired" and expired["answers"] == draft["answers"]
    assert expired["results"][1]["outcome"] == "unanswered"
    assert expired["results"][2]["outcome"] == "self-review"
    assert not school.rows("SELECT * FROM learning_facts")
    assert not school.rows("SELECT * FROM measurement_allocations")
    # An ordinary drill can still authorize local playback after restricted work.
    drill = await post(second, ATTEMPTS, command(mode="drill", paper="listening"))
    audio = await post(second, ATTEMPTS + "/" + drill["id"], command(action="listen", expectedVersion=0))
    assert len(audio["segments"]) == 2


async def test_untimed_papers_submit_once_and_never_score_writing(school):
    student = await school.client("student-a")
    for change in ({"minutes": True}, {"minutes": 10}, {"minutes": 0.0}, {"allowedTools": ["listen"]},
                   {"mode": "unknown"}, {"paper": "grammar"}, {"startedMs": 0}, {"questions": []}):
        assert (await student.post(ATTEMPTS, json=command(**({"mode": "mock", "paper": "both"} | change)))).status_code == 400
    for mode, paper, answers in (("mock", "both", ["a", "b", "I would invite the club."]),
                                  ("paper", "reading", ["a", "b"]), ("paper", "writing", ["My own note."])):
        attempt = await post(student, ATTEMPTS, command(mode=mode, paper=paper))
        assert attempt["minutes"] == 0 and attempt["deadlineMs"] is None and not attempt["allowedTools"]
        path = ATTEMPTS + "/" + attempt["id"]
        invalid = command(action="submit", expectedVersion=0, answers=["x"])
        assert (await student.post(path, json=invalid | {"answers": [""] * len(answers)})).status_code == 400
        assert (await student.post(path, json=invalid | {"answers": [None] * len(answers)})).status_code == 400
        submit = command(action="submit", expectedVersion=0, answers=answers)
        done = await post(student, path, submit)
        assert done["status"] == "submitted"
        assert done == await post(student, path, submit)
        assert (await student.post(path, json=submit | command(expectedVersion=1))).status_code == 409
        if paper != "reading":
            assert done["results"][-1]["outcome"] == "self-review"
            assert not {"score", "grade", "mark"}.intersection(done["results"][-1])
        if paper != "writing":
            assert [r["outcome"] for r in done["results"][:2]] == ["correct", "correct"]
    assert not school.rows("SELECT * FROM learning_facts")
    assert not school.rows("SELECT * FROM attempts")


async def test_all_school_drills_have_distinct_responses_and_guidance(school):
    student = await school.client("student-a")
    prompts = set()
    for topic in TOPICS:
        attempt = await post(student, ATTEMPTS, command(mode="drill", paper=topic))
        assert attempt["minutes"] == 0
        question, = attempt["questions"]
        prompts.add(question["prompt"])
        path = ATTEMPTS + "/" + attempt["id"]
        assert (await post(student, path, command(action="chinese", expectedVersion=0)))["hint"]
        answers = ["tried"] if topic == "speaking" else ["a"]
        done = await post(student, path, command(action="submit", expectedVersion=0, answers=answers))
        assert done["results"][0]["feedback"]
        if topic == "speaking":
            assert done["results"][0]["outcome"] == "self-review"
    assert len(prompts) == 5


@pytest.mark.parametrize("action", ["erase", "expire"])
async def test_exam_export_cleanup_and_erasure_are_personal(school, action):
    from lexiguide.exam_plans import cleanup, erase, export
    a, b = await school.client("student-a"), await school.client("student-b")
    for student, name in ((a, "First"), (b, "Second")):
        await post(student, ROOT, plan(title=name, showBefore=0))
        attempt = await post(student, ATTEMPTS, command(mode="paper", paper="writing"))
        await post(student, ATTEMPTS + "/" + attempt["id"], command(action="save", expectedVersion=0, answers=[name + " draft"]))
    with school.pilot.transaction(write=True) as db:
        personal = str(export(db, "student-a", school.time))
        assert "First draft" in personal and "Second" not in personal and "requestId" not in personal
        if action == "erase":
            erase(db, "student-a")
            assert "Second draft" in str(export(db, "student-b", school.time))
        else:
            school.advance(30 * 86_400_000 + 1)
            assert "First draft" not in str(export(db, "student-a", school.time))
            cleanup(db, school.time - 30 * 86_400_000)
        assert "First" not in str(export(db, "student-a", school.time))
        for table in ("ee_exams", "ee_recipients", "ee_attempts", "ee_requests"):
            assert "student-a" not in str([tuple(r) for r in db.execute(f"SELECT * FROM {table}")])


async def test_short_paper_practice_does_not_reveal_the_mock(school):
    student = await school.client("student-a")
    mock = await post(student, ATTEMPTS, command(mode="mock", paper="both"))
    for paper in ("reading", "writing"):
        warmup = await post(student, ATTEMPTS, command(mode="paper", paper=paper))
        assert not any(question in mock["questions"] for question in warmup["questions"])
    with school.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET revoked_ms=? WHERE learner_id='student-a' AND purpose='evaluation'",
                   (school.time,))
    path = ATTEMPTS + "/" + mock["id"]
    assert (await student.get(path)).status_code == 404
    assert (await student.post(path, json=command(action="save", expectedVersion=0, answers=["a", "", ""]))).status_code == 404


@pytest.mark.parametrize("next_action", ["save", "submit"])
async def test_lost_save_receipt_never_advances_an_older_local_draft(school, next_action):
    first, second = await school.client("student-a"), await school.client("student-a")
    attempt = await post(first, ATTEMPTS, command(mode="paper", paper="writing"))
    path = ATTEMPTS + "/" + attempt["id"]
    saved = command(action="save", expectedVersion=0, answers=["First device draft."])
    # The write commits but the first device loses its reply. Its retry must still
    # refer to this save, even after a second device advances the same attempt.
    assert (await first.post(path, json=saved)).status_code == 200
    resumed = await read(second, path)
    assert resumed["version"] == 1 and resumed["answers"] == saved["answers"]
    changed = command(action=next_action, expectedVersion=1, answers=["Second device revision."])
    updated = await post(second, path, changed)
    assert updated["version"] == 2 and updated["answers"] == changed["answers"]
    stale = await first.post(path, json=saved)
    assert stale.status_code == 409 and stale.json()["error"]["code"] == "VERSION_CONFLICT"
    assert "Second device revision." not in stale.text
    assert await read(first, path) == updated
    assert await post(second, path, changed) == updated
