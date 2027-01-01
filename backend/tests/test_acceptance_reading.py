"""G02–G04 across the synthetic pilot APIs and their persisted learning records."""
from uuid import uuid4

import pytest

from lexiguide.evidence_reading import normalize_reason
from lexiguide.pack_catalog import read_entries


ATTEMPTS = "/api/pilot/attempts"
MEASUREMENTS = "/api/pilot/measurements"
LOCK = "/api/pilot/learners/student-a/support/explicit-evidence"


def command(version, action, value=""):
    return dict(version=version, action=action, value=value, requestId=str(uuid4()))


async def submit(student, path, payload):
    response = await student.post(path + "/actions", json=payload)
    assert response.is_success, response.text
    return response.json()


async def start_form(teacher, student, wave, **options):
    assigned = await teacher.post(MEASUREMENTS, json={"learnerId": "student-a", "wave": wave, **options})
    assert assigned.is_success, assigned.text
    path = MEASUREMENTS + "/" + assigned.json()["id"]
    response = await student.post(path + "/start", json={})
    assert response.is_success, response.text
    return path, response.json()


@pytest.mark.parametrize("wave", ["baseline", "weekly", "weekly-2", "weekly-3", "weekly-4", "weekly-5", "endline"])
async def test_probes_only_release_earned_hints_and_never_publish_marking_notes(pilot_env, wave):
    teacher, student = await pilot_env.client("teacher-a"), await pilot_env.client("student-a")
    path, state = await start_form(teacher, student, wave)
    pack = next(row for row in read_entries() if row["pool"] == "probe" and row["purpose"] == wave)
    for index, question in enumerate(pack["questions"]):
        assert state["index"] == index and state["question"] == question["ask"]["en"]
        assert state["level"] == 1 and state["hintLimit"] == 0 and not state["listen"]
        assert not {"hints", "zh", "frame", "reasons", "evidence", "outcome"}.intersection(state)
        assert all(set(s) == {"id", "paragraph", "text"} for s in state["sentences"])
        for action, value in [("hint", ""), ("listen", ""), ("translate", ""), ("frame", ""),
                              ("clarify", "question"), ("more", "")]:
            rejected = await student.post(path + "/actions", json=command(state["version"], action, value))
            assert rejected.status_code == 400
        state = await submit(student, path, command(state["version"], "use-help"))
        assert state["hints"] == [] and state["hintLimit"] == 4 and not state["listen"]
        for depth in range(1, 5):
            request = command(state["version"], "hint")
            state = await submit(student, path, request)
            assert await submit(student, path, request) == state
            assert state["hints"] == question["hints"][:depth]
            assert not {"reasons", "evidence", "outcome", "zh", "frame"}.intersection(state)
        assert (await student.post(path + "/actions", json=command(state["version"], "hint"))).status_code == 400
        state = await submit(student, path, command(state["version"], "skip-check"))
    assert state["finished"] and "sentences" not in state
    summary = (await teacher.get(MEASUREMENTS)).json()["forms"][0]["summary"]
    assert (summary["num"], summary["den"], summary["missing"], summary["beforePick"]) == (0, 3, 0, 3)
    assert summary["hints"] == 12 and summary["listens"] == summary["translations"] == 0


async def test_second_unmatched_reason_unlocks_progress_without_regrading_the_first_choice(pilot_env):
    teacher, student = await pilot_env.client("teacher-a"), await pilot_env.client("student-a")
    opened = (await student.post(ATTEMPTS, json={"pack": "reading-01.v1"})).json()
    path = ATTEMPTS + "/" + opened["attemptId"]
    assert (await submit(student, path, command(0, "pick", "p1s1")))["outcome"] == "retry"
    assert (await submit(student, path, command(1, "pick", "p3s2")))["stage"] == "reason"
    first = command(2, "reason", "I am unsure")
    revision = await submit(student, path, first)
    assert revision["outcome"] == "revise" and await submit(student, path, first) == revision
    assert (await student.post(path + "/actions", json=command(3, "next"))).status_code == 400
    reviews = "/api/pilot/reviews"
    assert (await teacher.get(reviews)).json()["items"] == []
    student = await pilot_env.client("student-a")
    second = command(3, "reason", "I still need a little help")
    pending = await submit(student, path, second)
    assert pending["outcome"] == "review" and pending["stage"] == "resolved"
    assert await submit(student, path, second) == pending
    assert (await submit(student, path, command(4, "next")))["index"] == 1
    item, = (await teacher.get(reviews)).json()["items"]
    assert item["decision"] is None and item["reason"] == second["value"]
    assert item["sentence"] == '"It is hard to make friends."'
    decision = {"decision": "accepted", "explanation": "Explained the connection in class."}
    assert (await teacher.post(f"{reviews}/{item['attemptId']}/{item['seq']}", json=decision)).is_success
    for actor in (teacher, student):
        score = (await actor.get(path + "/summary")).json()["practice"]
        assert (score["numerator"], score["denominator"], score["laterMatches"]) == (0, 1, 1)
    assert pilot_env.rows("SELECT streak FROM skill_progress")[0][0] == 0


async def test_corrected_choice_and_both_transfer_timings_count_once_across_devices(pilot_env):
    teacher, student = await pilot_env.client("teacher-a"), await pilot_env.client("student-a")
    path, _ = await start_form(teacher, student, "baseline")
    retry = command(0, "pick", "harbour-bell-s1")
    wrong = await submit(student, path, retry)
    corrected = await submit(student, path, command(1, "pick", "harbour-bell-s2"))
    # Responses for an incorrect and a correct choice reveal the same public state.
    assert corrected == {**wrong, "version": 2}
    second = await submit(student, path, command(2, "next"))
    student = await pilot_env.client("student-a")
    assert await submit(student, path, retry) == second
    assert (await student.post(path + "/start", json={})).json() == second
    await submit(student, path, command(3, "pick", "harbour-bell-s5"))
    await submit(student, path, command(4, "use-help"))
    await submit(student, path, command(5, "next"))
    await submit(student, path, command(6, "use-help"))
    await submit(student, path, command(7, "pick", "harbour-bell-s8"))
    assert (await student.get(MEASUREMENTS)).json()["forms"][0]["summary"] is None
    done = await submit(student, path, command(8, "next"))
    assert done["finished"] and await submit(student, path, retry) == done
    for actor in (teacher, student):
        summary = (await actor.get(MEASUREMENTS)).json()["forms"][0]["summary"]
        assert (summary["num"], summary["den"], summary["missing"]) == (0, 3, 0)
        assert (summary["beforePick"], summary["afterPick"]) == (1, 1)
    choices = pilot_env.rows("SELECT first_pick, outcome_code FROM learning_facts WHERE kind='pick' ORDER BY seq")
    assert [tuple(r) for r in choices] == [(1, "retry"), (0, "matched"), (1, "matched"), (1, "matched")]
    assert not pilot_env.rows("SELECT * FROM skill_progress")


async def test_read_aloud_exception_is_separate_from_practice_support_and_score(pilot_env):
    teacher, student = await pilot_env.client("teacher-a"), await pilot_env.client("student-a")
    assert (await teacher.put(LOCK, json={"level": 1, "expectedVersion": 0})).is_success
    path, check = await start_form(teacher, student, "baseline", listen=True)
    assert check["level"] == 1 and check["listen"] and not check["canTransfer"]
    for action in ("use-help", "translate", "frame", "hint"):
        assert (await student.post(path + "/actions", json=command(0, action))).status_code == 400
    listen = command(0, "listen")
    assert await submit(student, path, listen) == await submit(student, path, listen) == {**check, "version": 1}
    await submit(student, path, command(1, "pick", "harbour-bell-s2"))
    for version, action in enumerate(("next", "skip-check", "skip-check"), 2):
        await submit(student, path, command(version, action))
    for actor in (teacher, student):
        form, = (await actor.get(MEASUREMENTS)).json()["forms"]
        assert form["cohort"] == "listen" and form["finished"]
        score = form["summary"]
        assert (score["num"], score["den"], score["missing"], score["listens"]) == (1, 1, 2, 1)
    changed = await teacher.post(MEASUREMENTS, json={"learnerId": "student-a", "wave": "endline"})
    assert changed.status_code == 409 and changed.json()["error"]["code"] == "COHORT_LOCKED"


@pytest.mark.parametrize("policy", ["reading-v1", "reading-v2"])
async def test_self_check_transfer_matches_receipt_without_inheriting_full_practice_preview(pilot_env, policy):
    teacher, student = await pilot_env.client("teacher-a"), await pilot_env.client("student-a")
    opened = (await student.post(ATTEMPTS, json={"pack": "reading-01.v1"})).json()
    path = ATTEMPTS + "/" + opened["attemptId"]
    if policy == "reading-v1":
        with pilot_env.pilot.transaction(write=True) as db:
            db.execute("UPDATE attempt_context SET policy_version='reading-v1'")
            db.execute("DELETE FROM attempt_support")
    assert (await teacher.put(LOCK, json={"level": 4, "expectedVersion": 0})).is_success
    practice = (await student.get(path)).json()
    assert practice["help"]["level"] == 4 and practice["offeredHint"]
    check = await submit(student, path, command(0, "start-check"))
    assert check["help"]["level"] == 1 and not check["offeredHint"]
    transfer = command(1, "use-help")
    aided = await submit(student, path, transfer)
    report = (await teacher.get(path + "/report")).json()
    assert report["events"][-1]["outcome"] == "1>3"
    assert aided["help"]["level"] == 3 and not aided["offeredHint"]
    assert aided["help"]["locked"] and aided["help"]["reason"] == "teacher"
    assert set(aided["question"]) == {"en"}
    assert (await student.get(path)).json() == await submit(student, path, transfer) == aided
    assert not pilot_env.rows("SELECT * FROM learning_facts WHERE purpose='self-check' AND kind='hint-offered'")
    returned = await submit(student, path, command(2, "skip-check"))
    assert returned["help"]["level"] == 4 and returned["offeredHint"] == practice["offeredHint"]
    assert returned["check"]["transfer"] == "before-pick"


def test_all_practice_and_measurement_hints_exclude_literal_answers_and_marking_examples():
    """Include unpublished practice versions without making them available via the API."""
    for pack in read_entries():
        for question in pack["questions"]:
            answers = [s for s in pack["sentences"] if s["id"] in question["evidence"]]
            assert answers and len(question["hints"]) == 4
            for hint in question["hints"]:
                assert set(hint) == {"en", "zh"}
                for text in hint.values():
                    normalized = normalize_reason(text)
                    for answer in answers:
                        assert answer["id"] not in text
                        assert normalize_reason(answer["text"]) not in normalized
                    assert not any(normalize_reason(reason) in normalized for reason in question["reasons"])
