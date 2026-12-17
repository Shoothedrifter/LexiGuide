"""A reported shared activity is not an empty generic together-activity slot."""
import pytest

from lexiguide.agent import create_tutor
from lexiguide.config import get_settings
from lexiguide.question_memory import detect_question_issue


LIVE = "You already said you live with your parents. What is one thing you do together?"


def context(statement="We like walking together.", *, role="student", previous="Where could you pause to help your listener?"):
    return {"mode": "followup", "studentText": "I do not know what to say.", "state": {
        "taskId": "speaking-01", "goal": {"type": "speaking", "text": "Talk about my family"}, "difficulty": "standard",
        "turns": [{"role": "student", "content": "I live with my parents."},
                  {"role": "ai", "content": "Try saying a few words aloud. Which part would you like to practise?"},
                  {"role": role, "content": statement}, {"role": "ai", "content": previous},
                  {"role": "student", "content": "I do not know what to say."}]}}


@pytest.mark.parametrize("statement,candidate", [
    ("We like walking together.", LIVE),
    ("We enjoy cooking together.", "What do you do together?"),
    ("We love reading books together.", "What is one activity you do together?"),
])
def test_explicit_shared_activity_already_answers_the_unqualified_generic_slot(statement, candidate):
    assert detect_question_issue(context(statement), candidate) == "quality-repeated-question"


@pytest.mark.parametrize("candidate", [
    "What else do you do together?",
    "Think about another activity. What do you do together?",
    "Think about tomorrow. What do you do together?",
    "At home. What is one thing you do together?",
    "What do you do together at school?",
    "What do you cook together?",
    "What do you notice first during the walk?",
    "What about walking together do you enjoy?",
    "Practise saying your answer. What do you do together?",
])
def test_new_activity_context_narrow_detail_or_explicit_rehearsal_remains_open(candidate):
    value = context(previous="What do you do together?")
    assert detect_question_issue(value, candidate) is None


@pytest.mark.parametrize("statement,role", [
    ("We do not like walking together.", "student"),
    ("We like not walking together.", "student"),
    ("Say we like walking together.", "student"),
    ("We like walking together.", "ai"),
])
def test_denial_request_and_tutor_only_activity_do_not_establish_the_fact(statement, role):
    assert detect_question_issue(context(statement, role=role), LIVE) is None


JUDGE = ('{"student_answer":"unclear","leaks_answer":false,"quality_issue":"none",'
         '"question_check":{"requested_info":"new information","prior_question":null,"supplied_fact":null}}')


class PermissiveJudge:
    def __init__(self, draft, repair):
        self.replies = iter([draft, repair])

    async def chat(self, request):
        return {"text": JUDGE if request["model"] == "judge" else next(self.replies)}


def settings():
    return get_settings({"TUTOR_MODEL": "tutor", "JUDGE_MODEL": "judge", "TUTOR_FALLBACK_MODELS": ""})


@pytest.mark.asyncio
async def test_generated_shared_activity_reask_is_repaired_before_permissive_judge():
    safe = "What about walking together do you enjoy?"
    result = await create_tutor(settings(), client=PermissiveJudge(LIVE, safe)).run(context())
    assert result["source"] == "repaired" and result["text"] == safe
    assert "quality-repeated-question" in result["guard"]["reasons"]
    assert [c["stage"] for c in result["guard"]["calls"]] == ["draft", "repair", "judge"]


@pytest.mark.asyncio
async def test_repair_cannot_rename_the_same_generic_activity_slot():
    result = await create_tutor(settings(), client=PermissiveJudge(LIVE, "What do you do together?")).run(context())
    assert result["source"] == "fallback"
    assert "quality-repeated-question" in result["guard"]["reasons"]
    assert [c["stage"] for c in result["guard"]["calls"]] == ["draft", "repair"]
    assert detect_question_issue(context(), result["text"]) is None
