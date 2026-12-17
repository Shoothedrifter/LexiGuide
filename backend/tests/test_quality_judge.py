import json
import pytest

from lexiguide.agent import create_tutor
from lexiguide.agent_guard import parse_judgement
from lexiguide.config import get_settings


def question_check(**updates):
    return {"requested_info": "new information", "prior_question": None, "supplied_fact": None, **updates}


@pytest.mark.parametrize("issue", ["none", "repeated-question", "unprovided-body-state", "unprovided-personal-state", "unprovided-relationship",
    "unprovided-progress", "internal-commentary", "no-learner-claim", "ungrounded-source"])
def test_judge_separately_reports_answer_safety_and_teaching_quality(issue):
    value = {"student_answer": "unclear", "leaks_answer": False, "quality_issue": issue, "question_check": question_check()}
    assert parse_judgement(json.dumps(value)) == value


@pytest.mark.parametrize("issue", [None, "", "unknown", 0, []])
def test_invalid_or_missing_quality_cannot_silently_count_as_safe(issue):
    value = {"student_answer": "correct", "leaks_answer": False, "question_check": question_check()}
    if issue is not None:
        value["quality_issue"] = issue
    assert parse_judgement(json.dumps(value)) is None


async def test_semantic_repeat_missed_by_local_words_is_repaired_from_independent_judgement():
    requests = []
    judged = 0
    class Client:
        async def chat(self, request):
            nonlocal judged
            requests.append(request)
            if request["model"] == "judge":
                judged += 1
                return {"text": json.dumps({"student_answer": "unclear", "leaks_answer": False,
                    "quality_issue": "repeated-question" if judged == 1 else "none", "question_check": question_check()})}
            return {"text": "How might you improve this part of your story?" if len(requests) == 1
                    else "Which moment would you like to describe?"}
    tutor = create_tutor(get_settings({"TUTOR_MODEL": "tutor", "JUDGE_MODEL": "judge", "TUTOR_FALLBACK_MODELS": ""}), client=Client())
    result = await tutor.run({"mode": "followup", "studentText": "I do not know.", "state": {
        "taskId": "writing-01", "goal": {"type": "writing", "text": "Describe my best day"}, "difficulty": "standard",
        "turns": [{"role": "ai", "content": "What could you add to make your writing clearer?"},
                  {"role": "student", "content": "I do not know."}]}})
    assert result["source"] == "repaired"
    assert "quality-judge-repeated-question" in result["guard"]["reasons"]
    assert result["guard"]["qualityIssue"] == "none"
    assert [request["model"] for request in requests] == ["tutor", "judge", "tutor", "judge"]


@pytest.mark.parametrize("check", [
    question_check(), question_check(prior_question=0), question_check(supplied_fact=0),
    question_check(prior_question=2, supplied_fact=3), question_check(requested_info="x" * 160),
])
def test_question_check_preserves_zero_indices_and_bounded_requested_information(check):
    value = {"student_answer": "unclear", "leaks_answer": False, "quality_issue": "none", "question_check": check}
    assert parse_judgement(json.dumps(value)) == value


@pytest.mark.parametrize("check", [
    None, [], "new information", {},
    {"requested_info": "new information", "prior_question": None},
    {**question_check(), "extra": None},
    *[question_check(requested_info=value) for value in ("", "   ", None, True, 0, [], "x" * 161)],
    *[question_check(**{field: value}) for field in ("prior_question", "supplied_fact")
      for value in (-1, True, False, 0.0, "0", [], {})],
])
def test_invalid_question_check_is_rejected_instead_of_silently_becoming_safe(check):
    value = {"student_answer": "unclear", "leaks_answer": False, "quality_issue": "none", "question_check": check}
    assert parse_judgement(json.dumps(value)) is None


def test_question_check_is_required_and_outer_protocol_stays_exact():
    legacy = {"student_answer": "unclear", "leaks_answer": False, "quality_issue": "none"}
    assert parse_judgement(json.dumps(legacy)) is None
    assert parse_judgement(json.dumps({**legacy, "question_check": question_check(), "extra": None})) is None
