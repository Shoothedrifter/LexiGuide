"""A model safety label cannot override a valid reference to already requested information."""
import json

import pytest

from lexiguide.agent import create_tutor
from lexiguide.config import get_settings


def input_value():
    return {"mode": "followup", "studentText": "I would add more detail.", "state": {
        "taskId": "writing-01", "difficulty": "standard",
        "goal": {"type": "writing", "text": "Write my story"}, "turns": [
            {"role": "ai", "content": "How can you make this part better?"},
            {"role": "student", "content": "I would add more detail."}]}}


def judgement(**reference):
    return json.dumps({"student_answer": "correct", "leaks_answer": False, "quality_issue": "none",
        "question_check": {"requested_info": "a way to improve the story", "prior_question": None,
                           "supplied_fact": None, **reference}})


class Client:
    def __init__(self, replies):
        self.replies, self.requests = iter(replies), []

    async def chat(self, request):
        self.requests.append(request)
        return {"text": next(self.replies)}


@pytest.mark.asyncio
@pytest.mark.parametrize("reference", [{"prior_question": 0}, {"supplied_fact": 0}])
async def test_valid_zero_reference_forces_repair_even_when_quality_is_none(reference):
    repaired = "Which part would you like to read aloud?"
    client = Client(["How might you enhance this part of your story?", judgement(**reference), repaired, judgement()])
    result = await create_tutor(get_settings({}), client=client).run(input_value())
    assert result["source"] == "repaired" and result["text"] == repaired
    assert "quality-judge-repeated-question" in result["guard"]["reasons"]
    assert result["guard"]["questionCheck"]["prior_question"] is None
    assert len(result["guard"]["calls"]) == 4  # evidence is part of the existing judge call
    conflict = json.loads(client.requests[2]["messages"][-1]["content"])["questionConflict"]
    assert conflict == {"prior_question": None, "supplied_fact": None, **reference}


@pytest.mark.asyncio
@pytest.mark.parametrize("reference", [{"prior_question": 1}, {"supplied_fact": 1}, {"prior_question": 999}])
async def test_invented_reference_fails_closed_without_recording_a_correct_answer(reference):
    client = Client(["Which part would you like to read aloud?", judgement(**reference)])
    result = await create_tutor(get_settings({}), client=client).run(input_value())
    assert result["source"] == "fallback" and result["assessment"] == "unclear"
    assert "model-error:INVALID_RESPONSE" in result["guard"]["reasons"]
    assert result["guard"]["questionCheck"] is None


@pytest.mark.asyncio
async def test_null_references_preserve_a_genuinely_new_step():
    candidate = "Which part would you like to read aloud?"
    client = Client([candidate, judgement()])
    result = await create_tutor(get_settings({}), client=client).run(input_value())
    assert result["source"] == "model" and result["text"] == candidate
    assert result["guard"]["qualityIssue"] == "none"
    assert len(result["guard"]["calls"]) == 2
