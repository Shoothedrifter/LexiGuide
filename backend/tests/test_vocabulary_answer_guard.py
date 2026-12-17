from lexiguide.agent import create_tutor
from lexiguide.config import get_settings
import pytest


def vocabulary_turn(student="I do not know.", mode="followup"):
    return {"mode": mode, "studentText": student, "state": {
        "taskId": "vocab-01", "goal": {"type": "vocabulary", "text": "Explore feeling words"},
        "difficulty": "standard", "turns": [
            {"role": "student", "content": "Nervous reminds me of a test."},
            {"role": "ai", "content": "What does your body feel like before a test?"},
            {"role": "student", "content": student}]}}


@pytest.mark.parametrize("mode,candidate", [
    ("hint", 'Look at the word nervous. What is a small thing that makes you feel unsure?'),
    ("followup", 'Your sentence shows a real feeling. What makes you feel unsure?'),
    ("followup", 'Think about being anxious. When do you feel nervous?'),
])
async def test_implicit_definition_is_blocked_even_if_online_judge_accepts(mode, candidate):
    calls = []
    class Client:
        async def chat(self, request):
            calls.append(request)
            if len(calls) == 1:
                return {"text": candidate}
            if request["model"] == "deepseek-ai/DeepSeek-V4.1-Flash":
                return {"text": '{"student_answer":"unclear","leaks_answer":false,"quality_issue":"none","question_check":{"requested_info":"new information","prior_question":null,"supplied_fact":null}}'}
            if len(calls) == 2:
                return {"text": "Which clue could help you explore this word?"}
            return {"text": '{"student_answer":"unclear","leaks_answer":false,"quality_issue":"none","question_check":{"requested_info":"new information","prior_question":null,"supplied_fact":null}}'}
    result = await create_tutor(get_settings({}), client=Client()).run(vocabulary_turn(mode=mode))
    assert result["source"] == "repaired"
    assert "vocabulary-answer-disclosed" in result["guard"]["reasons"]
    assert candidate not in calls[1]["messages"][-1]["content"]


@pytest.mark.parametrize("student,candidate,previous", [
    ("I feel unsure before a test.", "You said you feel unsure. What detail could you add?", "What does your body feel like before a test?"),
    ("Nervous means worried.", "You linked it to worried. What clue supports your idea?", "What does your body feel like before a test?"),
    ("I do not know.", "What did your body feel like before a test?", "Which clue would you like to explore?"),
])
async def test_discovery_and_learner_supplied_meanings_still_work(student, candidate, previous):
    class Client:
        async def chat(self, request):
            return {"text": '{"student_answer":"unclear","leaks_answer":false,"quality_issue":"none","question_check":{"requested_info":"new information","prior_question":null,"supplied_fact":null}}' if request["model"] == "deepseek-ai/DeepSeek-V4.1-Flash" else candidate}
    value = vocabulary_turn(student)
    value["state"]["turns"][-2]["content"] = previous
    result = await create_tutor(get_settings({}), client=Client()).run(value)
    assert result["source"] == "model"
    assert "vocabulary-answer-disclosed" not in result["guard"]["reasons"]
