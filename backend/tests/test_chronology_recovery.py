"""Supplied chronology and real graph recovery, without any provider calls."""
import pytest

from lexiguide.agent import create_tutor
from lexiguide.agent_guard import validate_message
from lexiguide.agent_models import ModelError
from lexiguide.catalog import FALLBACKS
from lexiguide.config import get_settings
from lexiguide.question_memory import RECOVERY, detect_question_issue, same_question


def context(student="I do not know.", *, history=(), kind="writing", task_id="writing-01"):
    return {"mode": "followup", "studentText": student, "state": {
        "taskId": task_id, "goal": {"type": kind, "text": "Learn"}, "difficulty": "simpler",
        "turns": [*history, {"role": "student", "content": student}]}}


@pytest.mark.parametrize("statement,candidate", [
    ("First we walked along the lake.", "What happened first?"),
    ("At first, I visited the museum.", "What did you do first?"),
    ("First, we ate lunch.", "What happened first?"),
    ("At first Leo moved to the city.", "What happened first?"),
    ("First he found a park.", "What happened first?"),
])
def test_explicit_first_event_does_not_need_a_generic_reask(statement, candidate):
    value = context(history=[{"role": "student", "content": statement}])
    assert detect_question_issue(value, candidate) == "quality-repeated-question"


@pytest.mark.parametrize("statement,candidate", [
    ("First we walked along the lake.", "Think about another day. What happened first?"),
    ("First we walked along the lake.", "Think about a new event. What happened first?"),
    ("First we walked along the lake.", "Imagine tomorrow. What did you do first?"),
    ("First we walked along the lake.", "Look at line 2. What happened first?"),
    ("First we walked along the lake.", "Practise retelling your story. What happened first?"),
    ("First we walked along the lake.", "What happened first after lunch?"),
    ("First we walked along the lake.", "What did you notice first as you walked?"),
    ("First we walked along the lake.", "What detail could make the first event clearer?"),
    ("First Leo found a park.", "What did you do first?"),
    ("First I did not walk by the lake.", "What happened first?"),
    ("First, we never went to the lake.", "What happened first?"),
    ("Tell me: First we walked along the lake.", "What happened first?"),
    ("First I want the answer.", "What happened first?"),
    ("First I will write a story.", "What happened first?"),
])
def test_new_scope_method_detail_other_subject_and_nonfacts_are_allowed(statement, candidate):
    assert detect_question_issue(context(statement), candidate) is None


def test_tutor_first_event_is_not_learner_evidence():
    value = context(history=[{"role": "ai", "content": "First we walked along the lake."}])
    assert detect_question_issue(value, "What happened first?") is None


class FailedClient:
    async def chat(self, request):
        raise ModelError("NETWORK")


@pytest.mark.asyncio
@pytest.mark.parametrize("kind,task_id", [
    ("reading", "reading-01"), ("writing", "writing-01"),
    ("vocabulary", "vocab-01"), ("speaking", "speaking-01"),
])
async def test_actual_graph_fallback_uses_the_guarded_method_pool(kind, task_id):
    value = context(kind=kind, task_id=task_id)
    result = await create_tutor(get_settings({}), client=FailedClient()).run(value)
    assert result["source"] == "fallback"
    assert result["text"] in RECOVERY[kind]
    assert result["text"] not in {text for pool in FALLBACKS[kind].values() for text in pool}
    assert validate_message(result["text"])["ok"]
    assert detect_question_issue(value, result["text"]) is None


@pytest.mark.asyncio
async def test_actual_graph_fallback_changes_method_after_explicit_first_event():
    value = context("The small details make my story clearer.", history=[
        {"role": "student", "content": "First we walked along the lake."},
        {"role": "ai", "content": "What did you do next?"},
        {"role": "student", "content": "Later we ate lunch together."}])
    result = await create_tutor(get_settings({}), client=FailedClient()).run(value)
    assert result["source"] == "fallback"
    assert result["text"] in RECOVERY["writing"]
    assert not same_question(result["text"], "What happened first?")
    assert detect_question_issue(value, result["text"]) is None


@pytest.mark.asyncio
async def test_actual_graph_recovery_skips_earlier_methods_not_only_the_last_question():
    older = [{"role": "ai", "content": text} for text in RECOVERY["speaking"][:3]]
    value = context(history=older, kind="speaking", task_id="speaking-01")
    result = await create_tutor(get_settings({}), client=FailedClient()).run(value)
    assert result["text"] in RECOVERY["speaking"][3:]
    assert detect_question_issue(value, result["text"]) is None
