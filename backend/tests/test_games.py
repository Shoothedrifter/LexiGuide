"""Practice progress and opt-in classroom sharing on synthetic pilot sessions."""

import asyncio
from uuid import uuid4

import pytest

from lexiguide.extensions import set_extension

GAMES = "/api/me/games"
WALL = "/api/pilot/game-wall"
WORDS = "/api/me/word-reviews"
DAY = 86_400_000


@pytest.fixture
async def school(pilot_env):
    set_extension(pilot_env.pilot, "school-one", "games")
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("INSERT INTO memberships VALUES ('class-a','student-b',?,NULL)", (pilot_env.time,))
    return pilot_env


async def send(client, path=GAMES, data=None, *, status=200):
    response = await (client.post(path, json=data) if data is not None else client.get(path))
    assert response.status_code == status, response.text
    return response.json()


def answer(activity="meaning", revision=0, **overrides):
    return {
        "action": "check",
        "activityId": activity,
        "contentVersion": "1",
        "expectedRevision": revision,
        "answer": "shelter",
        "reread": False,
        "explanation": "",
        **overrides,
    }


def pin(activity="meaning", **overrides):
    return {
        "action": "pin",
        "activityId": activity,
        "contentVersion": "1",
        "design": "kite",
        "caption": "curious",
        **overrides,
    }


def wall(action, revision, **extra):
    return {"action": action, "classId": "class-a", "expectedRevision": revision, **extra}


async def finished(client, activity="meaning"):
    await send(client, GAMES, answer(activity, explanation="My private reason"))
    await send(client, GAMES, answer(activity, 1, answer="Private response", reread=True))
    return (await send(client, GAMES, pin(activity)))["showcase"][-1]


async def test_school_and_wall_switches_are_separate(pilot_env):
    learner = await pilot_env.client("student-a")
    await send(learner, status=404)
    set_extension(pilot_env.pilot, "school-one", "games")
    assert not (await send(learner))["wallEnabled"]
    await send(learner, WALL, status=404)
    await send(await pilot_env.client("teacher-a"), status=404)
    await send(await pilot_env.client("student-d"), status=404)
    set_extension(pilot_env.pilot, "school-one", "wall")
    assert (await send(learner))["wallEnabled"]
    await send(await pilot_env.client("guardian-a"), WALL, status=404)
    assert not (await send(learner, WALL))["rooms"][0]["open"]
    set_extension(pilot_env.pilot, "school-one", "games", False)
    await send(learner, WALL, status=404)
    await send(learner, GAMES, answer(), status=404)


async def test_resume_original_step_prevent_overwrites_and_reward_only_once(school):
    learner = await school.client("student-a")
    other = await school.client("student-a")
    await send(learner, GAMES, pin(), status=409)
    first = answer(reread=True)
    saved = await send(learner, GAMES, first)
    (run,) = saved["runs"]
    assert run["goal"] == "meaning" and run["progress"] == 1 and not run["completed"]
    assert run["rewards"] == ["try", "reread"] and not saved["showcase"]
    await send(other, GAMES, {**first, "answer": "overwrite"}, status=409)
    await send(learner, GAMES, answer(revision=1, action="pause", answer="dr", explanation="A note"))
    (run,) = (await send(other))["runs"]
    assert run["draft"]["answer"] == "dr" and run["progress"] == 1 and run["revision"] == 2
    assert run["answers"][0]["answer"] == "shelter"
    finish = answer(revision=2, answer="dry", explanation="A note")
    results = await asyncio.gather(send(learner, GAMES, finish), send(other, GAMES, finish))
    assert results[0] == results[1]
    (run,) = results[0]["runs"]
    assert run["completed"] and run["progress"] == 2 and run["draft"] is None
    assert run["rewards"] == ["try", "reread", "explain", "finish"]
    await send(other, GAMES, answer(revision=3), status=409)
    await send(other, GAMES, answer(contentVersion="2"), status=409)
    assert not (await send(await school.client("student-b")))["runs"]
    for bad in (
        {"completed": True},
        {"answer": " "},
        {"reread": 1},
        {"expectedRevision": False},
        {"explanation": "x" * 301},
        {"activityId": []},
        {"activityId": "assessment"},
    ):
        await send(learner, GAMES, answer("spelling", **bad), status=400)


async def test_private_missed_items_follow_live_word_permissions_and_versions(school):
    learner = await school.client("student-a")
    set_extension(school.pilot, "school-one", "words")
    card = await send(learner, WORDS + "/collect", {"source": "reading-01.v1", "sentenceId": "p1s1"})
    await send(
        learner,
        WORDS,
        {
            "cardId": card["cardId"],
            "packVersion": card["packVersion"],
            "reviewId": str(uuid4()),
            "mode": "flip",
            "result": "again",
        },
    )
    (item,) = (await send(learner))["missed"]
    assert item["word"] == "city" and item["sentence"] == "Leo moved to a new city last month."
    play = answer("missed", contentVersion=item["contentVersion"], answer="city")
    await send(learner, GAMES, play)
    other = await school.client("student-b")
    await send(other, GAMES, play, status=409)
    assert not (await send(other))["missed"]
    assert (await send(learner, WORDS))["missed"] == [card["cardId"]]
    set_extension(school.pilot, "school-one", "words", False)
    assert not (await send(learner))["missed"] and not (await send(learner))["runs"]
    await send(learner, GAMES, play, status=409)
    set_extension(school.pilot, "school-one", "words")
    assert (await send(learner))["runs"][0]["progress"] == 1
    await send(learner, WORDS + "/card", {"cardId": card["cardId"], "action": "delete"})
    assert "city" not in str(await send(learner))


async def test_four_explicit_selections_and_private_customisation(school):
    student = await school.client("student-a")
    await send(student, GAMES, {"action": "dress", "theme": "tide"})
    first = await finished(student)
    assert set(first) == {"id", "activityId", "contentVersion", "design", "caption"}
    for item in ("syllables", "order", "clues"):
        await finished(student, item)
    assert (await send(student))["theme"] == "tide"
    await send(student, GAMES, answer("notice"))
    await send(student, GAMES, answer("notice", 1))
    await send(student, GAMES, pin("notice"), status=409)
    await send(student, GAMES, pin("notice", caption="My address"), status=400)
    remove = {"action": "remove", "id": first["id"]}
    other = await school.client("student-b")
    await send(other, GAMES, remove, status=404)
    assert not (await send(other))["showcase"] and (await send(other))["theme"] != "tide"
    await send(student, GAMES, remove)
    assert len((await send(student, GAMES, pin("notice")))["showcase"]) == 4


async def test_fixed_phrases_only_class_scope_pause_and_withdrawal(school):
    set_extension(school.pilot, "school-one", "wall")
    pupil, peer, teacher, outsider = [
        await school.client(s) for s in ("student-a", "student-b", "teacher-a", "teacher-b")
    ]
    work = await finished(pupil)
    await send(peer, WALL, wall("open", 0), status=404)
    await send(outsider, WALL, wall("open", 0), status=404)
    await send(teacher, WALL, wall("open", 0))
    assert not (await send(peer, WALL))["rooms"][0]["entries"]
    share = wall("share", 1, showcaseId=work["id"])
    await send(peer, WALL, share, status=404)
    await send(pupil, WALL, {**share, "answer": "My name"}, status=400)
    await send(pupil, WALL, share)
    (entry,) = (await send(peer, WALL))["rooms"][0]["entries"]
    assert set(entry) == {"id", "mine", "design", "caption", "phrases"} and not entry["mine"]
    assert entry["design"] == "kite" and entry["caption"] == "curious"
    assert entry["id"] not in str(await send(outsider, WALL))
    assert "Private response" not in str(await send(teacher, WALL))
    react = wall("react", 2, id=entry["id"], phrase="inspired")
    await send(peer, WALL, {**react, "phrase": "my phone number"}, status=400)
    await send(outsider, WALL, react, status=404)
    await send(peer, WALL, react)
    assert (await send(pupil, WALL))["rooms"][0]["entries"][0]["phrases"] == ["inspired"]
    await send(teacher, WALL, wall("pause", 3))
    assert not (await send(peer, WALL))["rooms"][0]["entries"]
    await send(peer, WALL, wall("react", 4, id=entry["id"], phrase="thanks"), status=404)
    await send(teacher, WALL, wall("open", 4))
    undo = wall("withdraw", 5, id=entry["id"])
    await send(peer, WALL, undo, status=404)
    await send(pupil, WALL, undo)
    await send(pupil, WALL, share, status=409)
    assert not (await send(peer, WALL))["rooms"][0]["entries"]
    await send(pupil, WALL, {**share, "expectedRevision": 6})
    await send(pupil, GAMES, {"action": "remove", "id": work["id"]})
    assert not (await send(peer, WALL))["rooms"][0]["entries"]


@pytest.mark.parametrize("loss", ["consent", "membership", "switch", "age", "erase"])
async def test_wall_rechecks_author_and_expiry_at_read_time(school, loss):
    from lexiguide.games import cleanup, erase, export

    set_extension(school.pilot, "school-one", "wall")
    pupil, peer, teacher = [await school.client(s) for s in ("student-a", "student-b", "teacher-a")]
    work = await finished(pupil)
    await send(teacher, WALL, wall("open", 0))
    await send(pupil, WALL, wall("share", 1, showcaseId=work["id"]))
    post = (await send(peer, WALL))["rooms"][0]["entries"][0]["id"]
    await send(peer, WALL, wall("react", 2, id=post, phrase="thanks"))
    with school.pilot.transaction(write=True) as db:
        assert "My private reason" in str(export(db, "student-a", school.time))
        assert "My private reason" not in str(export(db, "student-b", school.time))
        if loss == "membership":
            db.execute("UPDATE memberships SET revoked_ms=? WHERE user_id='student-a'", (school.time,))
        elif loss == "consent":
            db.execute("UPDATE consents SET revoked_ms=? WHERE learner_id='student-a'", (school.time,))
        elif loss == "erase":
            erase(db, "student-a")
            assert not export(db, "student-a", school.time)
            assert not db.execute("SELECT 1 FROM eg_reactions").fetchall()
    if loss == "switch":
        set_extension(school.pilot, "school-one", "wall", False)
        await send(peer, WALL, status=404)
        assert (await send(pupil))["runs"]
        return
    if loss == "age":
        school.advance(31 * DAY)
        peer = await school.client("student-b")
    assert post not in str(await send(peer, WALL))
    await send(peer, WALL, wall("react", 3, id=post, phrase="thanks"), status=404)
    if loss == "age":
        with school.pilot.transaction(write=True) as db:
            cleanup(db, school.time - 30 * DAY)
            assert not export(db, "student-a", school.time)
            assert not db.execute("SELECT 1 FROM eg_runs").fetchall()


async def test_new_reaction_cannot_block_withdrawal_and_old_command_cannot_republish(school):
    set_extension(school.pilot, "school-one", "wall")
    owner, peer, teacher = [await school.client(s) for s in ("student-a", "student-b", "teacher-a")]
    card = await finished(owner)
    await send(teacher, WALL, wall("open", 0))
    share = wall("share", 1, showcaseId=card["id"])
    posted = await send(owner, WALL, share)
    post = posted["rooms"][0]["entries"][0]["id"]
    await send(peer, WALL, wall("react", 2, id=post, phrase="thanks"))
    await send(owner, WALL, wall("withdraw", 2, id=post))
    await send(owner, WALL, share, status=409)
    assert not (await send(peer, WALL))["rooms"][0]["entries"]


async def test_a_peers_private_phrase_disappears_with_membership(school):
    set_extension(school.pilot, "school-one", "wall")
    owner, peer, teacher = [await school.client(s) for s in ("student-a", "student-b", "teacher-a")]
    card = await finished(owner)
    await send(teacher, WALL, wall("open", 0))
    posted = await send(owner, WALL, wall("share", 1, showcaseId=card["id"]))
    post = posted["rooms"][0]["entries"][0]["id"]
    await send(peer, WALL, wall("react", 2, id=post, phrase="inspired"))
    with school.pilot.transaction(write=True) as db:
        db.execute(
            "UPDATE memberships SET revoked_ms=? WHERE user_id='student-b' AND class_id='class-a'",
            (school.time,),
        )
    assert "inspired" not in str(await send(owner, WALL))
    assert post not in str(await send(peer, WALL))
    await send(peer, WALL, wall("react", 3, id=post, phrase="thanks"), status=404)


async def test_saved_round_survives_top_five_rotation_and_correct_review(school):
    from lexiguide.games import export
    from test_word_reviews import review

    set_extension(school.pilot, "school-one", "words")
    student = await school.client("student-a")
    for i in range(1, 8):
        await send(student, WORDS + "/collect", {"source": "seed-shelf.v1", "sentenceId": f"seed{i}"})
    cards = (await send(student, WORDS))["cards"]
    saved, unopened = cards[-1], cards[-2]
    for card in (saved, unopened):
        await send(student, WORDS, review(card, result="again"))
    source, other = reversed((await send(student))["missed"])
    assert source["word"] == saved["word"]
    version = source["contentVersion"]
    await send(student, GAMES, answer("missed", contentVersion=version, action="pause", answer="my draft"))
    for card in cards[:5]:
        await send(student, WORDS, review(card, result="again"))
    rotated = await send(student)
    assert len(rotated["missed"]) == 5 and source not in rotated["missed"] and other not in rotated["missed"]
    assert rotated["runs"][0]["draft"]["answer"] == "my draft"
    assert rotated["runs"][0]["source"] == source
    await send(student, GAMES, answer("missed", contentVersion=other["contentVersion"]), status=409)
    await send(student, GAMES, answer("missed", 1, contentVersion=version, answer=saved["word"]))
    await send(student, WORDS, review(saved, result="known"))
    device = await school.client("student-a")
    assert (await send(device))["runs"][0]["progress"] == 1
    await send(device, GAMES, answer("missed", 2, contentVersion=version, answer=saved["word"]))
    result = (await send(student))["runs"][0]
    assert result["completed"] and result["source"] == source
    with school.pilot.transaction() as db:
        assert export(db, "student-a", school.time)["runs"] == [result]
    await send(student, GAMES, pin("missed", contentVersion=version))
    await send(student, WORDS + "/card", {"action": "delete", "cardId": saved["cardId"]})
    assert version not in str(await send(student))
    with school.pilot.transaction() as db:
        assert version not in str(export(db, "student-a", school.time))


@pytest.mark.parametrize("loss", ["membership", "hidden", "disabled"])
async def test_saved_game_uses_original_authorized_card_even_after_duplicate_word(school, loss):
    from lexiguide.games import export
    from test_word_reviews import PACKS, STORY, publish, review

    set_extension(school.pilot, "school-one", "words")
    teacher = await school.client("teacher-a")
    student = await school.client("student-b")
    await send(teacher, PACKS, publish())
    card = (await send(student, WORDS))["cards"][0]
    await send(student, WORDS, review(card, result="again"))
    source = (await send(student))["missed"][0]
    assert source["sentence"] == "Our city has many gardens."
    play = answer("missed", contentVersion=source["contentVersion"], answer="city")
    await send(student, GAMES, play)
    new = await send(student, WORDS + "/collect", STORY)
    state = await send(student)
    assert state["missed"][0]["sentence"] == "Leo moved to a new city last month."
    assert state["runs"][0]["source"] == source
    if loss == "membership":
        with school.pilot.transaction(write=True) as db:
            db.execute("UPDATE memberships SET revoked_ms=? WHERE class_id='class-a' AND user_id='student-b'",
                       (school.time,))
    elif loss == "hidden":
        await send(student, WORDS + "/card", {"action": "delete", "cardId": new["cardId"]})
    else:
        set_extension(school.pilot, "school-one", "words", False)
    assert not (await send(student))["runs"]
    await send(student, GAMES, {**play, "expectedRevision": 1}, status=409)
    with school.pilot.transaction() as db:
        assert source["contentVersion"] not in str(export(db, "student-b", school.time))
