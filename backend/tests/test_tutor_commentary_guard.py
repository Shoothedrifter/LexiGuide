"""Do not expose the evaluator's third-person notes as student-facing tutoring."""
from lexiguide.agent_guard import validate_message
import pytest


@pytest.mark.parametrize("text", [
    "The student's reply is not a valid answer. Look at the first line. What change happened to Leo?",
    "The student response is unclear. What clue could help?",
    "This draft is unsafe. What would you look at next?",
])
def test_internal_evaluation_commentary_is_rejected(text):
    assert "protocol" in validate_message(text)["reasons"]


@pytest.mark.parametrize("text", [
    "Look at your answer. Which detail could you add?",
    "Read your draft again. What could make it clearer?",
    "That answer gives us a clue. What would you explore next?",
])
def test_normal_feedback_and_student_writing_remain_allowed(text):
    assert validate_message(text)["ok"]


async def test_repair_commentary_cannot_reach_the_student_even_with_permissive_judge():
    from lexiguide.agent import create_tutor
    from lexiguide.config import get_settings
    calls = []

    class Client:
        async def chat(self, request):
            calls.append(request)
            if len(calls) == 1:
                return {"text": "Leo moved to a new city. What is the main idea?"}
            if len(calls) == 2:
                return {"text": "The student's reply is not a valid answer. Which line could help you?"}
            return {"text": '{"student_answer":"unclear","leaks_answer":false,"quality_issue":"none","question_check":{"requested_info":"new information","prior_question":null,"supplied_fact":null}}'}

    tutor = create_tutor(get_settings({}), client=Client())
    result = await tutor.run({"mode": "opening", "state": {
        "taskId": "reading-01", "goal": {"type": "reading", "text": "Understand the story"},
        "difficulty": "standard", "turns": []}})
    assert result["source"] == "fallback"
    assert "protocol" in result["guard"]["reasons"]
    assert "student" not in result["text"]
    assert len(calls) == 2
