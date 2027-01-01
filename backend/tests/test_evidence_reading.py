from uuid import uuid4

import pytest

from lexiguide.catalog import TASKS
from lexiguide.city_lesson import LINES
from lexiguide.evidence_reading import ReadingStore
from lexiguide.errors import ApiError


def command(version, action, value=""):
    return {"requestId": str(uuid4()), "version": version, "action": action, "value": value}


def test_original_text_and_private_question_pack(tmp_path):
    assert " ".join(s for line in LINES for s in line) == " ".join(TASKS["reading"][0]["content"].splitlines())
    store = ReadingStore(tmp_path, 30)
    store.initialize()
    attempt = str(uuid4())
    first = store.open(attempt)
    assert first["stage"] == "evidence" and first["hints"] == [] and first["version"] == 0
    assert set(first["question"]) == {"en"}
    assert first["help"]["level"] == 3 and first["check"]["status"] == "not-started"
    assert all(set(s) == {"id", "paragraph", "text"} for s in first["sentences"])
    assert first == store.open(attempt)
    assert store.report(first["report"])["events"] == []


def test_wrong_hint_reason_review_and_replay_survive_restart(tmp_path):
    store = ReadingStore(tmp_path, 30)
    store.initialize()
    attempt = str(uuid4())
    token = store.open(attempt)["report"]
    wrong = command(0, "pick", "p1s1")
    assert store.submit(attempt, wrong)["outcome"] == "retry"
    hint = command(1, "hint")
    assert len(store.submit(attempt, hint)["hints"]) == 1
    assert store.submit(attempt, hint)["version"] == 2
    with pytest.raises(ApiError, match="already used"):
        store.submit(attempt, {**hint, "action": "next"})
    with pytest.raises(ApiError, match="another window"):
        store.submit(attempt, command(1, "hint"))

    store = ReadingStore(tmp_path, 30)
    store.initialize()
    assert store.submit(attempt, command(2, "pick", "p3s2"))["stage"] == "reason"
    assert store.submit(attempt, command(3, "reason", "My own first draft."))["outcome"] == "revise"
    assert store.submit(attempt, command(4, "reason", "My own second draft."))["outcome"] == "review"
    assert store.submit(attempt, command(5, "next"))["index"] == 1
    report = store.report(token)
    assert [e["outcome"] for e in report["events"]] == ["retry", "1", "matched", "revise", "review", "next"]
    assert [e["seq"] for e in report["events"]] == list(range(1, 7))
    assert attempt not in str(report) and hint["requestId"] not in str(report)
    with pytest.raises(ApiError):
        store.submit(token, command(6, "next"))
    with pytest.raises(ApiError):
        store.report(attempt)


def test_four_hints_and_completion(tmp_path):
    store = ReadingStore(tmp_path, 30)
    store.initialize()
    attempt = str(uuid4())
    store.open(attempt)
    version = 0

    def act(action, value=""):
        nonlocal version
        view = store.submit(attempt, command(version, action, value))
        version = view["version"]
        return view

    for count in range(1, 5):
        assert len(act("hint")["hints"]) == count
    with pytest.raises(ApiError):
        act("hint")
    with pytest.raises(ApiError):
        act("next")
    for idx, (sentence, reason) in enumerate([("p3s2", "He finds it hard to make friends."),
                                               ("p4s1", "他每天都去公園"),
                                               ("p4s2", "Leo is no longer afraid!")]):
        assert act("pick", sentence)["stage"] == "reason"
        assert act("reason", reason)["outcome"] == "accepted"
        result = act("next")
        assert result["index"] == idx + 1
    assert result["stage"] == "done" and result["question"] is None
    with pytest.raises(ApiError):
        act("next")


@pytest.fixture
def lesson(tmp_path):
    store = ReadingStore(tmp_path, 30)
    store.initialize()
    attempt = str(uuid4())
    token = store.open(attempt)["report"]

    def resume():
        return store.open(attempt)

    def act(action, value=""):
        return store.submit(attempt, command(resume()["version"], action, value))

    return act, resume, lambda: store.report(token)


@pytest.mark.parametrize("decision", ["keep", "accept"])
def test_two_successes_offer_one_reversible_step(lesson, decision):
    act, resume, report = lesson
    act("hint")
    act("pick", "p3s2")
    first = act("reason", "He finds it hard to make friends.")
    assert first["help"]["suggestion"] is None
    act("next")
    act("pick", "p4s1")
    second = act("reason", "他每天都去公園")
    assert second["help"]["level"] == 3
    suggestion = {"target": 2, "reason": "two-successes"}
    assert second["help"]["suggestion"] == report()["events"][-1]["suggestion"] == suggestion
    act(decision)
    help = resume()["help"]
    assert help["suggestion"] is None
    assert help["level"] == (2 if decision == "accept" else 3)
    if decision == "accept":
        assert help["undo"] == 3
        assert act("undo")["help"]["level"] == 3
        assert resume()["help"]["suggestion"] is None


def test_reviewed_explanation_does_not_trigger_a_reduction(lesson):
    act, _, _ = lesson
    act("pick", "p3s2")
    act("reason", "my first draft")
    act("reason", "my revision")
    act("next")
    act("pick", "p4s1")
    assert act("reason", "他每天都去公園")["help"]["suggestion"] is None


def test_support_limits_and_full_preview(lesson):
    act, resume, report = lesson
    assert act("less")["hintLimit"] == 2
    act("hint")
    act("hint")
    with pytest.raises(ApiError):
        act("hint")
    act("pick", "p1s1")
    assert act("pick", "p1s2")["help"]["suggestion"] == {"target": 3, "reason": "more-support"}
    assert act("accept")["help"]["level"] == 3
    assert act("hint")["help"]["suggestion"]["target"] == 4
    assert act("keep")["help"]["level"] == 3
    assert act("hint")["help"]["suggestion"] is None
    act("pick", "p3s2")
    assert act("frame")["frame"]["en"]
    act("reason", "He finds it hard to make friends.")
    act("next")
    full = act("more")
    assert full["offeredHint"] and "zh" in full["question"] and not full["hints"]
    assert report()["events"][-1]["offeredOn"] == 1
    assert resume() == full
    act("pick", "p4s1")
    act("reason", "他每天都去公園")
    assert act("next")["offeredHint"]
    assert report()["events"][-1]["offeredOn"] == 2
    assert len(act("hint")["hints"]) == 1


def test_mode_change_removes_previously_visible_content(lesson):
    act, _, _ = lesson
    assert act("translate")["question"]["zh"]
    act("hint")
    act("pick", "p3s2")
    assert act("frame")["frame"]
    assert act("less")["frame"] is None
    exam = act("less")
    assert exam["hints"] == [] and exam["question"].keys() == {"en"}
    assert exam["help"]["listen"] is False and exam["frame"] is None
    for action in ("hint", "frame", "translate", "listen"):
        with pytest.raises(ApiError):
            act(action)


@pytest.mark.parametrize("actions,status,numerator,denominator,transfer", [
    ([("skip-check", "")], "skipped", 0, 0, None),
    ([("use-help", ""), ("hint", ""), ("skip-check", "")], "assisted", 0, 1, "before-pick"),
    ([("pick", "f1"), ("use-help", ""), ("skip-check", "")], "assisted", 0, 1, "after-pick"),
    ([("pick", "f4"), ("use-help", ""), ("skip-check", "")], "assisted", 0, 1, "after-pick"),
    ([("pick", "f4"), ("reason", "She moves her bag to free the seat."), ("next", "")], "correct", 1, 1, None),
    ([("pick", "f1"), ("pick", "f4"), ("reason", "She moves her bag to free the seat."), ("next", "")], "incorrect", 0, 1, None),
])
def test_independent_scoring_and_return(lesson, actions, status, numerator, denominator, transfer):
    act, resume, report = lesson
    act("pick", "p1s1")
    previous = act("more")
    check = act("start-check")
    assert check == resume() and check["checking"] and check["title"] == "On the Ferry"
    assert check["help"]["independent"] and check["hintLimit"] == 0
    assert set(check["question"]) == {"en"} and check["offeredHint"] is None
    assert (check["check"]["status"], check["check"]["denominator"]) == ("in-progress", 0)
    for restricted in ("hint", "translate", "listen", "frame", "more", "undo", "accept"):
        with pytest.raises(ApiError):
            act(restricted)
    with pytest.raises(ApiError):
        act("pick", "p3s2")
    assert resume() == check
    for action, value in actions:
        view = act(action, value)
    assert view["check"] == report()["check"] == {
        "finished": True, "status": status, "numerator": numerator, "denominator": denominator, "transfer": transfer,
    }
    assert view["checking"] is False
    for key in ("stage", "help", "question", "index", "offeredHint", "picks", "completedAt"):
        assert view[key] == previous[key]
    assert len(report()["questions"]) == report()["practiceTotal"] + 1
    with pytest.raises(ApiError):
        act("start-check")


def test_independent_check_after_completion_preserves_completion(lesson):
    act, _, _ = lesson
    for pick, explanation in [("p3s2", "他覺得很難交朋友"), ("p4s1", "他每天都去公園"), ("p4s2", "他現在不再害怕")]:
        act("pick", pick)
        act("reason", explanation)
        done = act("next")
    assert done["stage"] == "done" and done["completedAt"]
    act("start-check")
    previous = act("skip-check")
    assert previous["stage"] == "done" and previous["completedAt"] == done["completedAt"]


def test_word_lookup_is_separate_from_evidence_and_unavailable_in_independent_check(lesson):
    act, resume, report = lesson
    view = act("gloss", "p2s2")
    assert view["stage"] == "evidence" and not view["picks"] and not view["hints"]
    assert report()["events"][-1]["action"] == "gloss"
    with pytest.raises(ApiError):
        act("gloss", "unlisted")
    act("start-check")
    with pytest.raises(ApiError):
        act("gloss", "p2s2")
    assert resume()["check"]["denominator"] == 0


def test_two_stories_keep_separate_evidence_help_and_reports(tmp_path):
    store = ReadingStore(tmp_path, 30)
    store.initialize()
    city_id, seed_id = str(uuid4()), str(uuid4())
    city = store.open(city_id)  # Historical clients only supplied the attempt.
    seed = store.open(seed_id, "seed-shelf.v1")
    assert seed["title"] == "The Seed Shelf" and seed["report"] != city["report"]
    assert seed["checkAvailable"] is False and set(seed["question"]) == {"en"}
    with pytest.raises(ApiError, match="different story"):
        store.open(seed_id, city["pack"])
    for invalid_pack in ("unknown", [], 0):
        with pytest.raises(ApiError, match="Unknown reading pack"):
            store.open(str(uuid4()), invalid_pack)
    for action, value in [("pick", "p3s2"), ("gloss", "p2s2"), ("start-check", "")]:
        with pytest.raises(ApiError):
            store.submit(seed_id, command(0, action, value))
    store.submit(city_id, command(0, "hint"))
    for action, value in [("gloss", "seed4"), ("hint", ""), ("pick", "seed1"),
                          ("reason", "The shelf is outside their classroom."), ("next", ""),
                          ("pick", "seed4"), ("reason", "The labels show different plants."), ("next", ""),
                          ("pick", "seed6"), ("reason", "They can write their names in the notebook."), ("next", "")]:
        seed = store.submit(seed_id, command(seed["version"], action, value))
    assert seed["stage"] == "done" and seed["completedAt"]
    store = ReadingStore(tmp_path, 30)
    assert store.open(seed_id) == seed
    report = store.report(seed["report"])
    assert report["pack"] == seed["pack"] and report["title"] == seed["title"]
    assert report["practiceTotal"] == len(report["questions"]) == 3 and report["checkTitle"] is None
    assert [q["hints"] for q in seed["reviewed"]] == [1, 0, 0]
    assert seed["reviewed"][1]["sentence"] == report["sentences"][3]["text"]
    assert [row["value"] for row in report["events"] if row["action"] == "pick"] == ["seed1", "seed4", "seed6"]
    assert store.open(city_id)["index"] == 0 and len(store.report(city["report"])["events"]) == 1


@pytest.mark.parametrize("decision,expected", [("keep", 3), ("accept", 2)])
def test_reading_v1_replays_review_then_two_accepted(lesson, decision, expected):
    act, resume, report = lesson
    act("pick", "p3s2")
    act("reason", "My first idea")
    assert act("reason", "My revised idea")["outcome"] == "review"
    act("next")
    act("pick", "p4s1")
    assert act("reason", "他每天都去公園")["help"]["suggestion"] is None
    act("next")
    act("hint")
    act("pick", "p4s2")
    final = act("reason", "Leo is no longer afraid!")
    assert final == resume()
    assert final["help"]["suggestion"] == {"target": 2, "reason": "two-successes"}
    assert act(decision)["help"]["level"] == expected
    if decision == "accept":
        assert act("undo")["help"]["level"] == 3
    assert resume()["help"]["policyVersion"] == report()["policyVersion"] == "reading-v1"


def test_unversioned_events_replay_as_v1(tmp_path):
    from lexiguide.evidence_reading import snapshot
    from lexiguide.reading_lessons import CITY
    store = ReadingStore(tmp_path, 30)
    store.initialize()
    attempt = str(uuid4())
    token = store.open(attempt)["report"]
    store.submit(attempt, command(0, "less"))
    legacy = [dict(question=0, seq=1, action="less", value="", outcome="3>2")]
    reopened = ReadingStore(tmp_path, 30).open(attempt)
    assert snapshot(legacy, token, CITY) == reopened
    assert reopened["help"]["policyVersion"] == "reading-v1"
    assert reopened["help"]["level"] == reopened["hintLimit"] == 2


def test_clarify_retry_resumes_same_question_without_using_a_hint(tmp_path):
    store = ReadingStore(tmp_path, 30)
    store.initialize()
    attempt = str(uuid4())
    first = store.open(attempt)
    request = command(0, "clarify", "question")
    view = store.submit(attempt, request)
    assert view == store.open(attempt) == store.submit(attempt, request)
    assert view["index"] == first["index"] and view["hints"] == []
    assert view["clarification"]["kind"] == "question"
    assert view["clarification"]["text"].keys() == {"en", "zh"}
    with pytest.raises(ApiError, match="already used"):
        store.submit(attempt, {**request, "value": "step"})
    with pytest.raises(ApiError, match="another window"):
        store.submit(attempt, command(0, "clarify", "step"))
    assert len(store.submit(attempt, command(1, "hint"))["hints"]) == 1
    events = store.report(first["report"])["events"]
    assert [(e["action"], e["value"]) for e in events] == [("clarify", "question"), ("hint", "")]


def test_clarify_permissions_across_four_levels_and_check(lesson):
    act, resume, _ = lesson
    assert not resume().get("clarification")
    assert act("more")["help"]["level"] == 4
    assert act("clarify", "word")["clarification"]["kind"] == "word"
    assert not act("less").get("clarification")
    act("clarify", "word")
    assert not act("less").get("clarification")
    for invalid in ["word", "", "guess", "p3s2"]:
        with pytest.raises(ApiError):
            act("clarify", invalid)
    assert act("clarify", "step")["help"]["level"] == 2
    assert act("clarify", "question")["hints"] == []
    locked = act("less")
    for expected in [locked, None]:
        if expected is None:
            expected = act("start-check")
        assert expected["help"]["level"] == 1 and not expected.get("clarification")
        for kind in ("word", "step", "question"):
            with pytest.raises(ApiError) as error:
                act("clarify", kind)
            assert error.value.status == 400
        assert resume() == expected


@pytest.mark.parametrize("pack", ["reading-01.v1", "seed-shelf.v1"])
def test_all_six_questions_offer_scoped_help_without_marking_notes(tmp_path, pack):
    from lexiguide.reading_lessons import LESSONS
    lesson = LESSONS[pack]
    store = ReadingStore(tmp_path, 30)
    store.initialize()
    attempt = str(uuid4())
    view = store.open(attempt, pack)

    def act(action, value=""):
        nonlocal view
        view = store.submit(attempt, command(view["version"], action, value))
        return view

    rewrites = set()
    for question in lesson.questions:
        assert not view.get("clarification") and not view["hints"]
        rewrite = act("clarify", "question")["clarification"]["text"]
        rewrites.add(rewrite["en"])
        assert rewrite["zh"] and rewrite != question["ask"]
        assert act("clarify", "word")["clarification"]["kind"] == "word"
        step = act("clarify", "step")["clarification"]["text"]
        assert not view["hints"] and step["zh"]
        assert not any(reason in str(view).lower() for reason in question["reasons"])
        assert not any(h["en"] in str(view) for h in question["hints"])
        assert not act("pick", next(iter(question["evidence"]))).get("clarification")
        assert act("clarify", "step")["clarification"]["text"] != step
        assert not act("reason", question["reasons"][0]).get("clarification")
        with pytest.raises(ApiError):
            act("clarify", "question")
        act("next")
    assert len(rewrites) == 3


def test_pause_choice_is_scoped_to_supported_step_and_never_grants_content(tmp_path):
    store = ReadingStore(tmp_path, 30)
    store.initialize()
    attempt = str(uuid4())
    first = store.open(attempt)
    for value in ("", "hint", "frame", "step"):
        with pytest.raises(ApiError):
            store.submit(attempt, command(0, "pause-choice", value))
    thinking = command(0, "pause-choice", "thinking")
    view = store.submit(attempt, thinking)
    assert view == store.submit(attempt, thinking) == {**first, "version": 1}
    choice = command(1, "pause-choice", "help")
    assert store.submit(attempt, choice) == {**first, "version": 2}
    hint = command(2, "hint")
    view = store.submit(attempt, hint)
    assert view == store.submit(attempt, hint) and len(view["hints"]) == 1
    assert store.submit(attempt, choice) == view
    store.submit(attempt, command(3, "pick", "p3s2"))
    assert not store.submit(attempt, command(4, "pause-choice", "help"))["frame"]
    assert store.submit(attempt, command(5, "frame"))["frame"]
    report = store.report(first["report"])
    assert [(e["value"], e["outcome"]) for e in report["events"] if e["action"] == "pause-choice"] == [
        ("thinking", "evidence"), ("help", "evidence"), ("help", "reason")]
    assert report["version"] == 6 and sum(e["action"] == "hint" for e in report["events"]) == 1


@pytest.mark.parametrize("sequence", [
    ["less", "less"], ["start-check"], ["start-check", "use-help"], ["hint"] * 4,
    ["less", "hint", "hint"], ["pick", "reason"],
])
def test_pause_choice_rejected_without_eligible_action(lesson, sequence):
    act, resume, _ = lesson
    for action in sequence:
        act(action, {"pick": "p3s2", "reason": "He finds it hard to make friends."}.get(action, ""))
    locked = resume()
    for choice in ("help", "thinking"):
        with pytest.raises(ApiError):
            act("pause-choice", choice)
    assert resume() == locked


def test_read_only_report_does_not_bypass_independent_question_language(lesson):
    act, _, report = lesson
    act("less")
    act("less")
    assert all(set(q) == {"en"} for q in report()["questions"])
    act("more")
    assert "zh" in report()["questions"][0]
    act("start-check")
    assert set(report()["questions"][-1]) == {"en"}
    act("use-help")
    assert set(report()["questions"][-1]) == {"en"}


def test_glossary_cannot_double_as_an_answer_key(tmp_path):
    from lexiguide.reading_lessons import LESSONS
    store = ReadingStore(tmp_path, 30)
    store.initialize()
    for lesson in LESSONS.values():
        answers = set.union(*(q["evidence"] for q in lesson.questions))
        assert lesson.glosses - answers
        attempt = str(uuid4())
        store.open(attempt, lesson.pack)
        reply = store.submit(attempt, command(0, "clarify", "word"))
        assert reply["clarification"] == {"kind": "word", "seq": 1}
