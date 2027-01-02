"""The planning and reading views only use the current learner's retained evidence."""
from types import SimpleNamespace
from uuid import uuid4

from lexiguide.reading_coach import reading_coach
from lexiguide.reading_lessons import CITY, SEED_SHELF
from lexiguide.skill_progress import POLICY

URL = "/api/pilot/attempts"
PLAN = "/api/me/plan"


async def act(client, state, action, value=""):
    response = await client.post(f"{URL}/{state['attemptId']}/actions", json={
        "action": action, "value": value, "version": state["version"], "requestId": str(uuid4())})
    assert response.is_success, response.text
    return response.json()


async def practise(student):
    state = (await student.post(URL, json={"pack": CITY.pack})).json()
    for i, question in enumerate(CITY.questions[:2]):
        if i:
            state = await act(student, state, "next")
        else:
            state = await act(student, state, "hint")
        state = await act(student, state, "pick", next(iter(question["evidence"])))
        state = await act(student, state, "reason", question["reasons"][0])
    return await act(student, state, "accept")


async def test_coach_is_self_only_and_counts_first_attempts_separately_from_level(pilot_env):
    student = await pilot_env.client("student-a")
    assert (await student.get(PLAN)).json()["readingCoach"] == []
    await practise(student)
    second = await pilot_env.client("student-a")
    response = await second.get(PLAN)
    assert response.json()["readingCoach"] == [{
        "skill": "explicit-evidence", "level": 2, "source": "choice",
        "firstTries": 2, "withoutHints": 1, "hints": 1, "readings": 1, "nextStep": "find-clue",
    }]
    assert "no-store" in response.headers["cache-control"]
    assert CITY.questions[0]["reasons"][0] not in response.text
    assert (await (await pilot_env.client("student-b")).get(PLAN)).json()["readingCoach"] == []
    for role in ("guardian-a", "teacher-a"):
        assert (await (await pilot_env.client(role)).get(PLAN)).status_code == 404
    assert (await second.get(PLAN, headers={"X-LexiGuide-Owner": "student-b"})).status_code == 404
    seed = (await second.post(URL, json={"pack": SEED_SHELF.pack})).json()
    assert seed["help"]["carriedChoice"] is True and seed["help"]["level"] == 2
    seed = await act(second, seed, "pick", "seed1")
    seed = await act(second, seed, "reason", "the shelf is outside their classroom")
    seed = await act(second, seed, "next")
    assert "carriedChoice" not in seed["help"] and seed["help"]["skill"] == "inference"


async def test_coach_respects_locks_expiry_and_consent(pilot_env):
    student = await pilot_env.client("student-a")
    await practise(student)
    teacher = await pilot_env.client("teacher-a")
    response = await teacher.put("/api/pilot/learners/student-a/support/explicit-evidence",
                                 json={"level": 1, "expectedVersion": 0})
    assert response.is_success
    locked, = (await student.get(PLAN)).json()["readingCoach"]
    assert locked["source"] == "teacher" and locked["level"] == 1 and locked["nextStep"] is None
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE learning_facts SET expires_ms=occurred_ms WHERE learner_id='student-a'")
    pilot_env.advance(1)
    assert (await student.get(PLAN)).json()["readingCoach"] == []
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE learning_facts SET expires_ms=? WHERE learner_id='student-a'", (pilot_env.time+1000,))
        db.execute("UPDATE consents SET revoked_ms=? WHERE learner_id='student-a' AND purpose='evaluation'",
                   (pilot_env.time,))
    assert (await student.get(PLAN)).json()["readingCoach"] == []


async def test_independent_check_never_feeds_the_practice_coach(pilot_env):
    student = await pilot_env.client("student-a")
    state = (await student.post(URL, json={"pack": CITY.pack})).json()
    state = await act(student, state, "start-check")
    assert "carriedChoice" not in state["help"]
    await act(student, state, "pick", state["sentences"][0]["id"])
    assert (await student.get(PLAN)).json()["readingCoach"] == []


async def test_coach_uses_three_latest_distinct_available_texts_and_profile(pilot_env):
    packs = {name: SimpleNamespace(pack_id=name[0]) for name in ("a.2", "a.1", "b", "c", "d")}

    def row(pack, correct, hints=0):
        return dict(pack=pack, policyVersion=POLICY,
                    skills={"inference": dict(den=1, num=correct, hints=hints)})

    history = [row("withdrawn", 0, 3), row("a.2", 1), row("a.1", 0, 2),
               row("b", 0, 1), row("c", 1), row("d", 0, 2)]
    with pilot_env.pilot.transaction() as db:
        args = (db, "student-a", pilot_env.time, history, packs)
        card, = reading_coach(*args, {})
        assert (card["readings"], card["firstTries"], card["withoutHints"], card["hints"]) == (3, 3, 2, 1)
        assert card["nextStep"] == "connect-clues"
        short, = reading_coach(*args, {"preferences": ["short-steps"]})
        assert short == {**card, "nextStep": "short-step"}
        history[3] = row("b", 1)
        assert reading_coach(*args, {})[0]["nextStep"] == "explain"
