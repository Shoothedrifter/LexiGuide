"""D02. Use disposable learners only, with a frozen Hong Kong clock."""
import pytest

PLAN = "/api/me/plan"
CHOICES = PLAN + "/choices"


async def today(client):
    response = await client.get(PLAN)
    assert response.status_code == 200, response.text
    return response.json()


async def test_new_reader_sees_an_explained_plan_without_invented_history(pilot_env):
    student = await pilot_env.client("student-a")
    plan = await today(student)
    assert plan["date"] == "2027-01-15"
    assert plan["budget"] == 15
    assert plan["sampleSize"] == 0 and plan["habit"] is None
    assert plan["suggestion"] is None
    first = plan["items"][0]
    assert first["kind"] == "reading" and first["pack"] == "reading-01.v1"
    assert first["reasonCode"] == "starter" and first["evidenceCount"] == 0
    assert not first["locked"]
    assert not pilot_env.rows("SELECT * FROM attempts")
    assert not pilot_env.rows("SELECT * FROM daily_plan_choices")


async def set_profile(student, minutes=15, grade="F1"):
    response = await student.put("/api/me/profile", json={"expectedVersion": 0, "profile": {
        "grade": grade, "alias": "Poppy", "minutes": minutes, "interests": ["nature"]}})
    assert response.is_success, response.text


async def assign(env, due="2027-01-16", pack="seed-shelf.v1"):
    teacher = await env.client("teacher-a")
    response = await teacher.post("/api/pilot/assignments", json={
        "classId": "class-a", "target": "student", "targetId": "student-a", "pack": pack,
        "title": "The garden", "due": due, "rubric": "Use one clue", "supportLimit": 2})
    assert response.is_success, response.text
    return response.json()["id"]


def choice(plan, action, item=None):
    fields = {"date": plan["date"], "expectedVersion": plan["version"], "action": action}
    if item:
        fields.update(activityId=item["activityId"])
    return fields


async def save(student, plan, action, item=None):
    response = await student.post(CHOICES, json=choice(plan, action, item))
    assert response.status_code == 200, response.text
    return response.json()


@pytest.fixture
def sample(monkeypatch):
    """Independent synthetic fixtures exercise ranking beyond the two released legacy texts."""
    from copy import copy
    from dataclasses import replace
    from lexiguide import pack_catalog, learning_summary, activity_log

    catalogue = copy(pack_catalog.CATALOG)
    seed = catalogue.packs["seed-shelf.v1"]
    catalogue.packs = dict(catalogue.packs)
    history = []
    for i in range(6):
        version = f"fixture-{i}.v1"
        catalogue.packs[version] = replace(seed, version=version, pack_id=f"fixture-{i}", grade="F1",
                                           topic=("nature" if i == 4 else "travel"))
        if i < 3:
            history.append({"attemptId": f"practice-{i}", "pack": version, "assignmentId": None, "policyVersion": "reading-v2",
                            "startedMs": 1799999900000 - i, "completedMs": 1799999990000 - i,
                            "skills": {"inference": {"num": 0, "den": 1, "hints": 2, "retries": 1,
                                                      "offers": 0, "clarifications": 0},
                                       "explicit-evidence": {"num": 2, "den": 2, "hints": 0, "retries": 0,
                                                             "offers": 0, "clarifications": 0}}, "hints": 2})
    monkeypatch.setattr(pack_catalog, "CATALOG", catalogue)
    monkeypatch.setattr(learning_summary, "reading_history", lambda db, learner, now: history)
    monkeypatch.setattr(activity_log, "due_cards", lambda db, learner, now: ["soil", "seed"])
    return history


async def test_due_assignment_three_comparable_readings_and_two_due_words_fit_15_minutes(pilot_env, sample):
    student = await pilot_env.client("student-a")
    await set_profile(student)
    school = await assign(pilot_env)
    plan = await today(student)
    work, reading, cards = plan["items"]
    assert work["assignmentId"] == school and work["due"] == "2027-01-16" and work["locked"]
    assert reading["reasonCode"] == "skill" and reading["skillId"] == "inference"
    assert reading["evidenceCount"] == 3 and reading["topic"] == "nature"
    assert cards["kind"] == "cards" and cards["evidenceCount"] == 2
    assert sum(item["minutes"] for item in plan["items"]) <= 15
    # Ignore an older outlier, a repeated attempt, an unfinished work and another level.
    sample.append({**sample[0], "pack": "reading-01.v1", "skills": {
        "explicit-evidence": {**sample[0]["skills"]["explicit-evidence"], "hints": 50}}})
    sample.insert(0, {**sample[-1], "pack": "seed-shelf.v1"})
    sample.insert(0, {**sample[-1], "completedMs": None})
    sample.insert(0, sample[2])
    assert (await today(student))["items"][1]["skillId"] == "inference"
    changed = await save(student, plan, "topic", reading)
    assert changed["items"][1]["topic"] != "nature"
    assert changed["items"][1]["grade"] == "F1"
    assert changed["items"][0] == work


async def test_split_required_work_protects_it_even_when_a_choice_is_forged(pilot_env):
    student = await pilot_env.client("student-a")
    await set_profile(student, 5)
    await assign(pilot_env)
    plan = await today(student)
    task, = plan["items"]
    assert task["minutes"] == 5 < task["fullMinutes"]
    for action in ("easier", "harder", "ignore", "topic"):
        response = await student.post(CHOICES, json=choice(plan, action, task))
        assert response.status_code == 400
    assert await today(student) == plan


async def test_no_automatic_promotion_and_decline_keeps_same_level(pilot_env, sample):
    student = await pilot_env.client("student-a")
    del sample[2:]
    for item in sample:
        item["skills"]["inference"].update(num=1, hints=0, retries=0)
        item["hints"] = 0
    plan = await today(student)
    first = plan["items"][0]
    assert plan["sampleSize"] == 2 and first["reasonCode"] != "skill"
    assert plan["ruleVersion"] and plan["suggestion"] == {"grade": "F2", "evidenceCount": 2}
    assert first["grade"] == "F1"
    declined = await save(student, plan, "decline", first)
    assert declined["suggestion"] is None and declined["items"][0]["pack"] == first["pack"]
    assert (await today(student))["suggestion"] is None


async def test_choices_survive_reload_but_cannot_rewrite_an_attempt_or_another_device(pilot_env):
    from uuid import uuid4

    student = await pilot_env.client("student-a")
    initial = await today(student)
    first = initial["items"][0]
    changed = await save(student, initial, "harder", first)
    assert changed["items"][0]["pack"] == "seed-shelf.v1"
    second = await pilot_env.client("student-a")
    assert await today(second) == changed
    assert (await second.post(CHOICES, json=choice(initial, "ignore", first))).status_code == 409
    restored = await save(second, changed, "easier", changed["items"][0])
    selected = restored["items"][0]
    assert selected["grade"] == "F1"
    opened = (await student.post("/api/pilot/attempts", json={"pack": selected["pack"]})).json()
    assert (await student.post("/api/pilot/attempts/" + opened["attemptId"] + "/actions", json={
        "requestId": str(uuid4()), "version": 0, "action": "pick", "value": "p3s2"})).is_success
    assert (await second.post(CHOICES, json=choice(restored, "harder", selected))).status_code == 400
    task = (await today(second))["items"][0]
    assert task["activityId"] == opened["attemptId"] and task["locked"]
    assert task["reasonCode"] == "resume" and task["pack"] == selected["pack"]


async def test_choices_are_daily_without_streak_penalties_or_date_spoofing(pilot_env):
    student = await pilot_env.client("student-a")
    plan = await today(student)
    assert (await student.get(PLAN + "?date=2027-01-15")).json() == plan
    for value in ("2027-01-16", "2027-01-14", "no-date"):
        assert (await student.get(PLAN, params={"date": value})).status_code == 400
    first = plan["items"][0]
    adjusted = await save(student, plan, "ignore", first)
    assert first["activityId"] not in {i["activityId"] for i in adjusted["items"]}
    pilot_env.advance(32 * 3600 * 1000)
    student = await pilot_env.client("student-a")
    later = await today(student)
    assert later["date"] == "2027-01-17" and later["items"] == plan["items"]
    assert (await student.post(CHOICES, json=choice(adjusted, "habit-on"))).status_code == 409


async def test_habits_require_opt_in_14_days_and_delete_resets_evidence(pilot_env, sample):
    from lexiguide.retention import DAY_MS

    student = await pilot_env.client("student-a")
    on = await save(student, await today(student), "habit-on")
    assert on["habitEnabled"] and on["habit"] is None
    sample[:] = [dict(sample[0], startedMs=pilot_env.time + i * DAY_MS,
                      completedMs=pilot_env.time + i * DAY_MS + 1) for i in range(14)]
    pilot_env.advance(14 * DAY_MS - 1)
    student = await pilot_env.client("student-a")
    assert (await today(student))["habit"] is None
    pilot_env.advance(1)
    plan = await today(student)
    assert plan["habit"] == {"period": "afternoon", "evidenceCount": 14, "days": 14}
    off = await save(student, plan, "habit-off")
    assert off["habit"] is None and not off["habitEnabled"]
    removed = await save(student, off, "habit-delete")
    assert removed["habit"] is None and not removed["hasHabitRecord"]
    assert pilot_env.rows("SELECT habit_since FROM daily_plan_choices")[0][0] is None
    restart = await save(student, removed, "habit-on")
    assert restart["habit"] is None


async def test_no_evaluation_no_history_no_fixture_activities_and_no_habit_inference(pilot_env, sample):
    student = await pilot_env.client("student-a")
    await save(student, await today(student), "habit-on")
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET revoked_ms=? WHERE learner_id='student-a' AND purpose='evaluation'",
                   (pilot_env.time,))
    plan = await today(student)
    assert not plan["habitEnabled"] and not plan["canObserve"]
    assert plan["sampleSize"] == 0 and all(row["kind"] == "reading" for row in plan["items"])
    assert (await student.post(CHOICES, json=choice(plan, "habit-on"))).status_code == 404
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET version='school-scope' WHERE learner_id='student-a'")
    assert (await today(student))["items"] == []


async def test_private_plan_cannot_be_selected_by_role_or_stale_owner_header(pilot_env):
    student = await pilot_env.client("student-a")
    plan = await today(student)
    for name in ("teacher-a", "guardian-a", None):
        client = await pilot_env.client(name) if name else await pilot_env.anonymous()
        expected = 404 if name else 401
        assert (await client.get(PLAN)).status_code == expected
        assert (await client.post(CHOICES, json=choice(plan, "habit-on"))).status_code == expected
    assert (await student.get(PLAN, headers={"X-LexiGuide-Owner": "student-b"})).status_code == 404
    for extra in ({"learnerId": "student-b"}, {"expectedVersion": False}, {"action": ["harder"]}):
        assert (await student.post(CHOICES, json=choice(plan, "habit-on") | extra)).status_code == 400
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET revoked_ms=? WHERE learner_id='student-a' AND purpose='reading'",
                   (pilot_env.time,))
    assert (await student.get(PLAN)).status_code == 404
    assert not pilot_env.rows("SELECT * FROM daily_plan_choices")


async def test_plan_erase_expiry_and_restore_cannot_reinstate_deleted_observations(pilot_env):
    import sqlite3
    from contextlib import closing
    from lexiguide.daily_plan import cleanup_plan, erase_plan, export_plan, restore_plan
    from lexiguide.retention import DAY_MS

    student = await pilot_env.client("student-a")
    on = await save(student, await today(student), "habit-on")
    now = pilot_env.time
    with closing(sqlite3.connect(":memory:")) as snapshot:
        with pilot_env.pilot.transaction() as db:
            assert export_plan(db, "student-a", now, 30)["habitEnabled"]
            assert export_plan(db, "student-b", now, 30) is None
            db.backup(snapshot)
        await save(student, on, "habit-delete")
        snapshot.execute("ATTACH DATABASE ? AS live", (str(pilot_env.pilot.path),))
        restore_plan(snapshot, now)
        assert not snapshot.execute("SELECT 1 FROM main.daily_plan_choices").fetchone()
    with pilot_env.pilot.transaction(write=True) as db:
        assert export_plan(db, "student-a", now + 30 * DAY_MS + 1, 30) is None
        cleanup_plan(db, now + 30 * DAY_MS, 30)
        assert export_plan(db, "student-a", now, 30)
        cleanup_plan(db, now + 30 * DAY_MS + 1, 30)
        assert not db.execute("SELECT * FROM daily_plan_choices").fetchall()
    await save(student, await today(student), "habit-on")
    with pilot_env.pilot.transaction(write=True) as db:
        erase_plan(db, "student-a")
        assert not db.execute("SELECT * FROM daily_plan_choices").fetchall()


async def test_completed_short_practice_not_reoffered_until_hong_kong_midnight(pilot_env):
    student = await pilot_env.client("student-a")
    assert any(r["kind"] == "practice" for r in (await today(student))["items"])
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("""INSERT INTO study_activities VALUES
            ('finished','student-a','practice','v1','inference',?,?,?,?)""",
            (pilot_env.time-1000, pilot_env.time, pilot_env.time, pilot_env.time+86400000))
    assert all(r["kind"] != "practice" for r in (await today(student))["items"])
    pilot_env.advance(8 * 3600 * 1000)
    next_day = await today(await pilot_env.client("student-a"))
    assert any(r["kind"] == "practice" for r in next_day["items"])


async def test_plan_rejects_unknown_or_ambiguous_query_scope(pilot_env):
    student = await pilot_env.client("student-a")
    for query in ("?learnerId=student-b", "?date=2027-01-14&date=2027-01-15"):
        assert (await student.get(PLAN + query)).status_code == 400


async def test_pinned_policy_and_skill_fit_come_before_topic(pilot_env, sample):
    from dataclasses import replace
    from lexiguide import pack_catalog

    student = await pilot_env.client("student-a")
    await set_profile(student)
    # The earlier policy labelled every question as explicit evidence. It is not comparable.
    sample[0]["policyVersion"] = "reading-v1"
    short = await today(student)
    assert short["sampleSize"] == 2 and short["items"][0]["reasonCode"] != "skill"
    sample[0]["policyVersion"] = "reading-v2"
    packs = pack_catalog.CATALOG.packs
    match = packs["fixture-3.v1"]
    packs[match.version] = replace(match, questions=tuple({**q, "skillId": "inference"} for q in match.questions))
    best = (await today(student))["items"][0]
    assert best["pack"] == "fixture-3.v1" and best["skillId"] == "inference"
    assert "topic" not in best["adjustments"]


async def test_real_card_receipts_and_private_writing_draft_resume_once(pilot_env):
    from uuid import uuid4

    async def send(kind, action, value, prior=None):
        result = await student.post(f"/api/me/activities/{kind}/responses", json={
            "activityId": prior["activityId"] if prior else None, "expectedVersion": prior["version"] if prior else 0,
            "requestId": str(uuid4()), "action": action, "value": value})
        assert result.is_success, result.text
        return result.json()

    student = await pilot_env.client("student-a")
    cards = None
    for value in ["again", "again", "known", "known", "known"]:
        cards = await send("cards", "review", value, cards)
    assert all(i["kind"] != "cards" for i in (await today(student))["items"])
    pilot_env.advance(8 * 3600 * 1000)
    student = await pilot_env.client("student-a")
    writing = await send("writing", "save", "My private draft.")
    plan = await today(student)
    first, reading, due = plan["items"]
    assert first["activityId"] == writing["activityId"] and first["reasonCode"] == "resume"
    assert "private draft" not in str(plan)
    assert reading["kind"] == "reading" and due["kind"] == "cards" and due["evidenceCount"] == 2
    started = await send("cards", "review", "again")
    reading_plan = await today(student)
    reviews = [r for r in reading_plan["items"] if r["kind"] == "cards"]
    assert len(reviews) == 1 and reviews[0]["activityId"] == started["activityId"] and reviews[0]["locked"]


async def test_removed_membership_hides_assignment_and_submitted_text_is_not_recommended(pilot_env):
    from uuid import uuid4
    from lexiguide.reading_lessons import CITY

    student = await pilot_env.client("student-a")
    work = await assign(pilot_env, pack=CITY.pack)
    base = "/api/pilot/assignments/" + work
    attempt = (await student.post(base + "/start", json={})).json()["attemptId"]
    version = 0
    for q in CITY.questions:
        for action, value in (("pick", next(iter(q["evidence"]))), ("reason", q["reasons"][0]), ("next", "")):
            result = await student.post("/api/pilot/attempts/" + attempt + "/actions", json={
                "action": action, "value": value, "version": version, "requestId": str(uuid4())})
            assert result.is_success
            version = result.json()["version"]
    assert (await today(student))["items"][0]["assignmentId"] == work
    assert (await student.post(base + "/submissions", json={"expectedVersion": 0, "requestId": str(uuid4())})).is_success
    assert all(r.get("pack") != CITY.pack for r in (await today(student))["items"])
    assert (await student.post(base + "/start", json={"expectedVersion": 1})).is_success
    assert (await today(student))["items"][0]["assignmentId"] == work
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE memberships SET revoked_ms=? WHERE user_id='student-a'", (pilot_env.time,))
        # Keep the consenting teacher linked in a new class. Only the old work is out of scope.
        db.executemany("INSERT INTO memberships VALUES ('class-b',?,?,NULL)",
                       [("student-a", pilot_env.time), ("teacher-a", pilot_env.time)])
    transferred = await today(student)
    assert all(row["kind"] != "assignment" for row in transferred["items"])
    assert transferred["sampleSize"] == 0


async def test_self_check_is_not_an_article_or_a_finished_practice_question(pilot_env):
    from uuid import uuid4
    from lexiguide.reading_lessons import CITY
    student = await pilot_env.client("student-a")
    state = (await student.post("/api/pilot/attempts",json={"pack":CITY.pack})).json()
    for action in ("start-check","skip-check"):
        response = await student.post("/api/pilot/attempts/"+state["attemptId"]+"/actions",
            json=dict(action=action,value="",requestId=str(uuid4()),version=state["version"]))
        assert response.is_success,response.text
        state = response.json()
    assert not any(i["reasonCode"]=="resume" for i in (await today(student))["items"])
