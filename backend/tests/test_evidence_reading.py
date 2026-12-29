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
    assert set(first["question"]) == {"en", "zh"}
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
