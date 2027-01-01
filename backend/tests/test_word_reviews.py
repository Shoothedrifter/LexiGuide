"""E01. Real pilot sessions, private schedules and immutable class editions."""
import asyncio
from datetime import datetime
from uuid import uuid4

import pytest

REVIEWS = "/api/me/word-reviews"
PACKS = "/api/pilot/word-packs"
CITY = {"word": "city", "meaning": "A large town.", "sentence": "Our city has many gardens.", "syllables": ["cit", "y"]}
BENCH = {"word": "bench", "meaning": "A long seat.", "sentence": "We met at the bench.", "syllables": ["bench"]}
STORY = {"source": "reading-01.v1", "sentenceId": "p1s1"}
DAY = 86_400_000


def publish(**changes):
    return {"classId": "class-a", "title": "Green spaces", "entries": [CITY],
            "activity": "meaning", "requestId": str(uuid4()), **changes}


def review(card, mode="flip", result="known"):
    return {"cardId": card["cardId"], "packVersion": card["packVersion"],
            "reviewId": str(uuid4()), "mode": mode, "result": result}


async def send(client, path=REVIEWS, payload=None):
    reply = await (client.post(path, json=payload) if payload is not None else client.get(path))
    assert reply.status_code == 200, reply.text
    return reply.json()


@pytest.fixture
async def school(pilot_env):
    from lexiguide.extensions import set_extension
    set_extension(pilot_env.pilot, "school-one", "words")
    return pilot_env


async def test_words_closed_by_default(pilot_env):
    student = await pilot_env.client("student-a")
    teacher = await pilot_env.client("teacher-a")
    assert (await student.get(REVIEWS)).status_code == 404
    assert (await teacher.post(PACKS, json=publish())).status_code == 404


async def test_hong_kong_midnight_four_intervals_and_late_replay(school):
    school.time = int(datetime.fromisoformat("2027-02-01T23:59:59+08:00").timestamp() * 1000)
    student = await school.client("student-a")
    city = await send(student, REVIEWS + "/collect", STORY)
    first = review(city)
    assert city["sentence"] == "Leo moved to a new city last month."
    device = await school.client("student-a")
    results = await asyncio.gather(send(student, REVIEWS, first), send(device, REVIEWS, first))
    assert results[0] == results[1] and results[0]["due"] == "2027-02-02"
    assert not (await send(device))["due"]
    assert (await student.post(REVIEWS, json={**first, "result": "again"})).status_code == 409
    school.advance(1_000)
    for wait, due in [(3, "2027-02-05"), (7, "2027-02-12"), (21, "2027-03-05")]:
        assert (await send(student))["due"] == [city["cardId"]]
        assert (await send(student, REVIEWS, review(city)))["due"] == due
        school.advance(wait * DAY)
        student = await school.client("student-a")
    missed = review(city, "match", "again")
    saved = await send(student, REVIEWS, missed)
    assert saved["due"] == "2027-03-06" and saved["step"] == 0
    school.advance(DAY)
    other = await school.client("student-a")
    assert await send(other, REVIEWS, missed) == saved
    assert (await send(other, REVIEWS, review(city)))["due"] == "2027-03-07"
    assert not (await send(other))["missed"]


async def test_immutable_reissue_does_not_reset_or_report_private_review(school):
    teacher = await school.client("teacher-a")
    student = await school.client("student-a")
    work = publish()
    edition = await send(teacher, PACKS, work)
    assert await send(teacher, PACKS, work) == edition
    assert (await teacher.post(PACKS, json={**work, "title": "Changed"})).status_code == 409
    personal = await send(student, REVIEWS + "/collect", STORY)
    assert await send(student, REVIEWS + "/collect", STORY) == personal
    assert len((await send(student))["cards"]) == 1
    due = (await send(student, REVIEWS, review(personal)))["due"]
    assert (await send(teacher, PACKS))["packs"][0]["results"] == [
        {"learnerId": "student-a", "completed": 0, "recalled": 0}]
    second = publish(packId=edition["packId"], expectedVersion=1, activity="spelling",
                     entries=[{**CITY, "sentence": "The city has a new garden."}])
    assert (await send(teacher, PACKS, second))["packVersion"] == 2
    assert (await teacher.post(PACKS, json={**second, "requestId": str(uuid4())})).status_code == 409
    view = await send(student)
    assert len(view["cards"]) == 1 and view["cards"][0]["due"] == due
    assert view["cards"][0]["sentence"] == "Leo moved to a new city last month."
    current, prior = view["assignments"]
    assert current["cards"][0]["sentence"] == "The city has a new garden."
    assert prior["cards"][0]["sentence"] == "Our city has many gardens."
    answer = review(current["cards"][0], "match")
    assert (await student.post(REVIEWS, json={**answer, "packVersion": 1})).status_code == 409
    assert (await send(student, REVIEWS, answer))["due"] == due
    assert (await student.post(REVIEWS, json=review(current["cards"][0]))).status_code == 409
    report = await send(teacher, PACKS)
    assert report["packs"][0]["results"] == [{"learnerId": "student-a", "completed": 1, "recalled": 1}]
    assert report["packs"][1]["results"][0]["completed"] == 0
    assert "Leo moved" not in str(report) and "reviewId" not in str(report) and "due" not in str(report)


async def test_due_cap_missed_practice_star_delete_and_no_probe_sources(school):
    student = await school.client("student-a")
    teacher = await school.client("teacher-a")
    for i in range(1, 8):
        await send(student, REVIEWS + "/collect", {"source": "seed-shelf.v1", "sentenceId": f"seed{i}"})
    state = await send(student)
    assert len(state["cards"]) == 7 and len(set(state["due"])) == 5
    for bad in [{"source": "ferry.v1", "sentenceId": "seat"}, {**STORY, "sentenceId": "p3s2"},
                {"source": "harbour-bell.v1", "sentenceId": "harbour-bell-s1"}]:
        assert (await student.post(REVIEWS + "/collect", json=bad)).status_code == 404
    card = next(c for c in state["cards"] if c["cardId"] == state["due"][0])
    await send(student, REVIEWS + "/card", {"cardId": card["cardId"], "action": "star", "starred": True})
    assert next(c for c in (await send(student))["cards"] if c["cardId"] == card["cardId"])["starred"]
    miss = await send(student, REVIEWS, review(card, "syllables", "again"))
    assert (await send(student))["missed"] == [card["cardId"]]
    from lexiguide.word_reviews import missed_words
    with school.pilot.transaction() as db:
        assert [c["word"] for c in missed_words(db, "student-a")] == [card["word"]]
        assert not missed_words(db, "student-b")
    again = await send(student, REVIEWS, review(card, "listen"))
    assert again["due"] == miss["due"] and not (await send(student))["missed"]
    await send(student, REVIEWS + "/card", {"cardId": card["cardId"], "action": "delete"})
    assert len((await send(student))["cards"]) == 6
    assert (await student.post(REVIEWS, json=review(card))).status_code == 404
    assert not (await send(teacher, PACKS))["packs"]


async def test_live_membership_and_approval_guard_receipts_reports_and_classes(school):
    teacher = await school.client("teacher-a")
    other = await school.client("teacher-b")
    guardian = await school.client("guardian-a")
    student = await school.client("student-a")
    cross = await school.client("student-b")
    assert (await other.post(PACKS, json=publish())).status_code == 404
    assert (await guardian.get(REVIEWS)).status_code == 404
    assert (await student.post(PACKS, json=publish())).status_code == 404
    await send(teacher, PACKS, publish(activity="exam"))
    assignment, = (await send(student))["assignments"]
    answer = review(assignment["cards"][0], "learn")
    await send(student, REVIEWS, answer)
    assert (await cross.post(REVIEWS, json=answer)).status_code == 404
    assert not (await send(cross))["cards"] and not (await send(other, PACKS))["packs"]
    assert (await guardian.post(REVIEWS, json=answer)).status_code == 404
    with school.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET revoked_ms=? WHERE learner_id='student-a' AND purpose='evaluation'", (school.time,))
    assert (await student.post(REVIEWS, json=answer)).status_code == 404
    assert (await student.get(REVIEWS)).status_code == 404
    response = await teacher.get(PACKS)
    assert response.status_code == 404 or "student-a" not in response.text
    assert (await teacher.post(PACKS, json=publish())).status_code == 404


async def test_validation_retention_and_erasure(school):
    teacher = await school.client("teacher-a")
    student = await school.client("student-a")
    for entries in ([], [CITY, {**CITY, "word": "City"}], [{**CITY, "syllables": ["si", "ty"]}],
                    [{**CITY, "sentence": "It was bright."}], [None], [CITY] * 31):
        assert (await teacher.post(PACKS, json=publish(entries=entries))).status_code == 400
    await send(teacher, PACKS, publish(entries=[CITY, BENCH]))
    card = (await send(student))["cards"][0]
    for bad in [{"result": True}, {"packVersion": True}, {"mode": "probe"}, {"learnerId": "student-b"}]:
        assert (await student.post(REVIEWS, json={**review(card), **bad})).status_code == 400
    await send(student, REVIEWS, review(card, "spell"))
    from lexiguide.word_reviews import cleanup, erase, export
    with school.pilot.transaction(write=True) as db:
        assert "Green spaces" in str(export(db, "student-a", school.time))
        assert "Green spaces" not in str(export(db, "student-b", school.time))
        cleanup(db, school.time + 1)
        assert "Green spaces" not in str(export(db, "student-a", school.time + 31 * DAY))
    await send(teacher, PACKS, publish())
    await send(student, REVIEWS, review((await send(student))["cards"][0]))
    with school.pilot.transaction(write=True) as db:
        erase(db, "student-a")
        for table in ("ew_cards", "ew_memory", "ew_reviews"):
            assert not db.execute(f"SELECT 1 FROM {table} WHERE learner_id='student-a'").fetchall()


@pytest.mark.parametrize("revoked", [False, True])
async def test_export_keeps_every_authorized_review_when_sources_share_a_word(school, revoked):
    from lexiguide.word_reviews import export

    # A second classroom supplies the first personal card, then a story takes precedence in the UI.
    with school.pilot.transaction(write=True) as db:
        db.execute("INSERT INTO memberships VALUES ('class-b','student-a',?,NULL)", (school.time,))
    teacher = await school.client("teacher-b")
    student = await school.client("student-a")
    await send(teacher, PACKS, publish(classId="class-b"))
    before = await send(student)
    original = review(before["cards"][0], result="again")
    submitted = review(before["assignments"][0]["cards"][0], result="again")
    await send(student, REVIEWS, original)
    await send(student, REVIEWS, submitted)
    story = await send(student, REVIEWS + "/collect", STORY)
    latest = review(story)
    await send(student, REVIEWS, latest)
    assert [card["cardId"] for card in (await send(student))["cards"]] == [story["cardId"]]
    with school.pilot.transaction(write=True) as db:
        if revoked:
            db.execute("UPDATE memberships SET revoked_ms=? WHERE class_id='class-b' AND user_id='student-a'",
                       (school.time,))
        data = export(db, "student-a", school.time)
        expected = [latest] if revoked else [original, submitted, latest]
        assert {r["reviewId"] for r in data["reviews"]} == {r["reviewId"] for r in expected}
    await send(student, REVIEWS + "/card", {"action": "delete", "cardId": story["cardId"]})
    with school.pilot.transaction() as db:
        data = export(db, "student-a", school.time)
        assert [r["reviewId"] for r in data.get("reviews", [])] == ([] if revoked else [submitted["reviewId"]])
