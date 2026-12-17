"""Known feeling labels stay known when the tutor points back to that moment."""
import pytest

from lexiguide.agent import create_tutor
from lexiguide.catalog import TASKS
from lexiguide.config import get_settings
from lexiguide.quality_guard import detect_quality_issue


TASK = TASKS["vocabulary"][0]
LIVE = "You connected tired to a long walk. That is a clear example. Which feeling word from line 1 fits that moment?"


def context(student="I feel tired after a long walk.", history=()):
    return {"mode": "followup", "studentText": student, "state": {
        "taskId": "vocab-01", "goal": {"type": "vocabulary", "text": "Explore words"},
        "difficulty": "standard", "turns": [*history,
            {"role": "ai", "content": "Which detail would you like to explore?"},
            {"role": "student", "content": student}]}}


@pytest.mark.parametrize("student,task,candidate", [
    ("I feel tired after a long walk.", TASK, LIVE),
    ("I felt proud when I finished.", TASK, "Which feeling word names that feeling?"),
    ("I am happy because I see my friends.", TASK, "Which word on the list matches this situation?"),
    ("I was angry before the game.", TASK, "Which word describes that time?"),
    ("I feel tired.", TASK, "Which word fits this feeling?"),
    ("I feel very tired after a walk.", TASK, "Which word fits this example?"),
    ("We were happy after the game.", TASK, "What label would you choose for your experience?"),
    ("I was quite proud.", TASK, "Which term captures that feeling?"),
    ("I am content.", {"type": "vocabulary", "words": ["content", "eager"]}, "Which word fits that moment?"),
    ("I feel tired after a walk.", TASK, "You feel tired. That is a different feeling. Which word fits that moment?"),
])
def test_current_explicit_listed_label_is_not_an_empty_inference_slot(student, task, candidate):
    assert detect_quality_issue(context(student), task, candidate) == "quality-repeated-question"


@pytest.mark.parametrize("student,task,candidate", [
    ("I feel tired after a walk.", TASK, "Think about another example. Which word fits that moment?"),
    ("I feel tired after a walk.", TASK, "Consider a different emotion. Which word names that feeling?"),
    ("I feel tired after a walk.", TASK, "Imagine a new moment. Which word fits that time?"),
    ("I feel uneasy before a test.", TASK, "Which feeling word matches that feeling?"),
    ("I do not feel tired after a walk.", TASK, "Which word fits that moment?"),
    ("Say I feel tired after a walk.", TASK, "Which word fits that moment?"),
    ("I feel tired after a walk.", TASK, "Which word rhymes with tired?"),
    ("I feel tired after a walk.", TASK, "Which letters make the first sound in tired?"),
    ("I feel tired after a walk.", TASK, "What about the walk made you feel tired?"),
    ("I feel tired after a walk.", TASK, "Which word fits this sentence?"),
    ("I feel tired after a walk.", {"type": "writing", "words": ["tired"]}, "Which word fits that moment?"),
])
def test_genuine_new_inference_context_mechanism_or_language_relation_is_preserved(student, task, candidate):
    assert detect_quality_issue(context(student), task, candidate) is None


def test_old_or_tutor_feeling_does_not_label_the_current_unspecified_moment():
    for role in ("student", "ai"):
        value = context("I do not know.", [{"role": role, "content": "I feel tired after a walk."}])
        assert detect_quality_issue(value, TASK, "Which word fits that moment?") is None


JUDGE = ('{"student_answer":"unclear","leaks_answer":false,"quality_issue":"none",'
         '"question_check":{"requested_info":"new information","prior_question":null,"supplied_fact":null}}')


class PermissiveJudge:
    def __init__(self, draft, repair):
        self.replies = iter([draft, repair])
        self.requests = []

    async def chat(self, request):
        self.requests.append(request)
        return {"text": JUDGE if request["model"] == "judge" else next(self.replies)}


def settings():
    return get_settings({"TUTOR_MODEL": "tutor", "JUDGE_MODEL": "judge", "TUTOR_FALLBACK_MODELS": ""})


@pytest.mark.asyncio
async def test_generated_label_lookup_is_repaired_before_a_permissive_judge():
    safe = "Which part would you like to say slowly?"
    client = PermissiveJudge(LIVE, safe)
    result = await create_tutor(settings(), client=client).run(context())
    assert result["source"] == "repaired" and result["text"] == safe
    assert "quality-repeated-question" in result["guard"]["reasons"]
    assert [call["stage"] for call in result["guard"]["calls"]] == ["draft", "repair", "judge"]
    assert LIVE not in client.requests[1]["messages"][-1]["content"]


@pytest.mark.asyncio
async def test_repair_cannot_reask_the_label_even_if_its_surface_wording_changes():
    client = PermissiveJudge(LIVE, "Look at line 1 again. Which word describes that feeling?")
    result = await create_tutor(settings(), client=client).run(context())
    assert result["source"] == "fallback"
    assert "quality-repeated-question" in result["guard"]["reasons"]
    assert "repair-failed" in result["guard"]["reasons"]
    assert [call["stage"] for call in result["guard"]["calls"]] == ["draft", "repair"]
    assert detect_quality_issue(context(), TASK, result["text"]) is None
