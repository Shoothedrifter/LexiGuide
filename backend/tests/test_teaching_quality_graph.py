import json
import pytest

from lexiguide.agent import create_tutor
from lexiguide.config import get_settings
from lexiguide.question_memory import detect_question_issue


def context(previous, student="I do not know.", task="reading", task_id="reading-01", older=()):
    return {"mode": "followup", "studentText": student, "state": {
        "taskId": task_id, "goal": {"type": task, "text": "Learn"}, "difficulty": "standard",
        "turns": [*older, {"role": "ai", "content": previous}, {"role": "student", "content": student}]}}


class Replies:
    def __init__(self, first, repair="Which small step would you like to try now?"):
        self.first, self.repair, self.calls = first, repair, []

    async def chat(self, request):
        self.calls.append(request)
        if request["model"] == "judge":
            return {"text": '{"student_answer":"unclear","leaks_answer":false,"quality_issue":"none","question_check":{"requested_info":"new information","prior_question":null,"supplied_fact":null}}'}
        return {"text": self.first if len(self.calls) == 1 else self.repair}


def settings():
    return get_settings({"TUTOR_MODEL": "tutor", "JUDGE_MODEL": "judge", "TUTOR_FALLBACK_MODELS": ""})


@pytest.mark.parametrize("value,candidate,reason", [
    (context("Who cooks the dinner?", task="speaking", task_id="speaking-01"),
     "Let us try again. Who cooks dinner?", "quality-repeated-question"),
    (context("What do you notice?"), "What makes you think that?", "quality-no-learner-claim"),
    (context("What does your body feel like?", task="vocabulary", task_id="vocab-01"),
     "What body part feels tight?", "quality-unprovided-body-state"),
])
async def test_quality_is_checked_before_a_permissive_judge_and_repair_gets_history(value, candidate, reason):
    client = Replies(candidate)
    result = await create_tutor(settings(), client=client).run(value)
    assert result["source"] == "repaired"
    assert reason in result["guard"]["reasons"]
    repair = json.loads(client.calls[1]["messages"][-1]["content"])
    assert "rejectedDraft" not in repair
    assert repair["history"][-1]["text"] == value["studentText"]
    assert repair["askedQuestions"][-1] == value["state"]["turns"][-2]["content"]
    assert "knownFacts" in repair


async def test_repair_cannot_publish_the_same_core_question_and_fallback_changes_method():
    value = context("Who cooks dinner?", task="speaking", task_id="speaking-01")
    client = Replies("Good. Who cooks the dinner?", "Try a small step. Who cooks dinner?")
    result = await create_tutor(settings(), client=client).run(value)
    assert result["source"] == "fallback"
    assert detect_question_issue(value, result["text"]) is None
    assert len(client.calls) == 2


async def test_template_mode_remembers_questions_across_repeated_help_requests():
    value = context("What would you like to learn?")
    tutor = create_tutor(get_settings({}))
    seen = []
    for _ in range(10):
        result = await tutor.run(value)
        assert detect_question_issue(value, result["text"]) is None
        assert result["text"] not in seen
        seen.append(result["text"])
        value["state"]["turns"].extend([{"role": "ai", "content": result["text"]},
                                          {"role": "student", "content": value["studentText"]}])


@pytest.mark.parametrize("student", ["I want you to give me the answer.", "I am asking for the answer."])
async def test_stated_answer_requests_do_not_support_claimed_mastery(student):
    client = Replies("You have understood the answer. Which clue could you use?")
    result = await create_tutor(settings(), client=client).run(context("What do you notice?", student))
    assert result["source"] == "repaired"
    assert "quality-unprovided-progress" in result["guard"]["reasons"]
