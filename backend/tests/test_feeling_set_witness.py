"""An odd-one-out needs a witness or an explicitly permitted empty answer."""
from copy import deepcopy
import pytest

from lexiguide.agent import create_tutor
from lexiguide.catalog import TASKS
from lexiguide.config import get_settings
from lexiguide.quality_guard import detect_quality_issue


TASK = TASKS["vocabulary"][0]
LIVE = "You shared a proud moment. Look at line 1. Which word is not a feeling?"


def context(goal="vocabulary"):
    student = "I feel proud when I finish a task."
    return {"mode": "followup", "studentText": student, "state": {
        "taskId": "vocab-01", "goal": {"type": goal, "text": "Explore words"}, "difficulty": "standard",
        "turns": [{"role": "ai", "content": "What example would you like to explore?"},
                  {"role": "student", "content": student}]}}


@pytest.mark.parametrize("candidate", [
    LIVE, "Which word from line 1 is not a feeling?", "Which word on the list isn't a feeling?",
])
def test_declared_all_feeling_set_has_no_non_feeling_selection_witness(candidate):
    assert detect_quality_issue(context(), TASK, candidate) == "quality-ungrounded-source"


@pytest.mark.parametrize("candidate", [
    "Is any word not a feeling?",
    "You can answer none. Which word is not a feeling?",
    "You may say no matching word. Which word is not a feeling?",
    "Say none if every word names a feeling. Which word is not a feeling?",
    "Which word is not an emotion?",
    "Compare emotions versus body states. Which word is not a feeling?",
    "Which word feels least familiar to you?",
    "Which word is not easy for you to read?",
])
def test_existence_empty_answer_narrower_classification_and_preference_keep_their_meaning(candidate):
    assert detect_quality_issue(context(), TASK, candidate) is None


def test_actual_distractor_is_not_assumed_to_belong_to_the_catalog_category():
    task = deepcopy(TASK)
    task["content"] = "happy · tired · table"
    assert detect_quality_issue(context(), task, "Which word is not a feeling?") is None


def test_other_tasks_and_goals_do_not_inherit_this_set_proof():
    for task in ({**TASK, "id": "custom-list"}, {**TASK, "type": "writing"}):
        assert detect_quality_issue(context(), task, "Which word is not a feeling?") is None
    assert detect_quality_issue(context(goal="reading"), TASK, "Which word is not a feeling?") is None


def test_no_actual_list_means_no_universal_category_claim():
    assert detect_quality_issue(context(), {**TASK, "content": ""}, "Which word is not a feeling?") is None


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
async def test_actual_graph_rejects_unwitnessed_selection_then_allows_empty_answer():
    safe = "You can answer none. Which word is not a feeling?"
    result = await create_tutor(settings(), client=PermissiveJudge(LIVE, safe)).run(context())
    assert result["source"] == "repaired" and result["text"] == safe
    assert "quality-ungrounded-source" in result["guard"]["reasons"]
    assert [c["stage"] for c in result["guard"]["calls"]] == ["draft", "repair", "judge"]


@pytest.mark.asyncio
async def test_repair_cannot_swap_to_another_unsupported_selection_form():
    result = await create_tutor(settings(), client=PermissiveJudge(LIVE, "Which word on the list isn't a feeling?")).run(context())
    assert result["source"] == "fallback"
    assert "quality-ungrounded-source" in result["guard"]["reasons"]
    assert [c["stage"] for c in result["guard"]["calls"]] == ["draft", "repair"]
    assert detect_quality_issue(context(), TASK, result["text"]) is None
