"""Unprovided meaning links versus genuine word-form or difference discovery."""
import pytest

from lexiguide.agent import create_tutor
from lexiguide.agent_guard import detect_vocabulary_answer_leak
from lexiguide.config import get_settings


TASK = {"type": "vocabulary", "id": "vocab-01"}
LIVE = 'Look at the word "afraid". How is it like "nervous"?'


def context(student="I do not know.", *, meaning=None):
    history = [{"role": "student", "content": "Nervous reminds me of a test."}]
    if meaning:
        history.append({"role": "student", "content": meaning})
    return {"mode": "followup", "studentText": student, "state": {
        "taskId": "vocab-01", "goal": {"type": "vocabulary", "text": "Explore words"}, "difficulty": "standard",
        "turns": [*history, {"role": "ai", "content": "When you think about a test, what does nervous feel like?"},
                  {"role": "student", "content": student}]}}


@pytest.mark.parametrize("candidate", [
    LIVE, "How is nervous like afraid?", "How is afraid like nervous?",
    "How is nervous similar to worried?", "How is worried similar to nervous?",
    "Are nervous and afraid alike?", "Are afraid and nervous similar?",
    'Look at the word "nervous". How is it like "afraid"?',
    "Afraid is like nervous. Which clue could you explore?",
    "Afraid is similar to nervous. Which letters do you notice?",
])
def test_symmetric_meaning_analogy_and_named_it_reference_are_not_a_definition_escape(candidate):
    assert detect_vocabulary_answer_leak(context(), TASK, candidate) == "vocabulary-answer-disclosed"


@pytest.mark.parametrize("candidate", [
    "How is afraid different from nervous?",
    "How is nervous different from afraid?",
    "Which letters do afraid and nervous share?",
    "How are nervous and afraid alike in spelling?",
    "Are afraid and nervous alike in spelling?",
    'Look at the spelling of "afraid". How is it like "nervous"?',
    "How are nervous and afraid alike in their first sounds?",
    "How is nervous like happy?",
    'Look at afraid, then look at the word happy. How is it like nervous?',
])
def test_difference_word_form_and_a_different_actual_analogy_remain_open(candidate):
    assert detect_vocabulary_answer_leak(context(), TASK, candidate) is None


@pytest.mark.parametrize("meaning", ["Nervous means worried.", "I feel unsure before a test."])
def test_existing_learner_supplied_meaning_permission_is_preserved(meaning):
    assert detect_vocabulary_answer_leak(context(meaning=meaning), TASK, LIVE) is None


def test_request_and_tutor_suggestion_are_not_student_meaning():
    value = context("Tell me nervous means afraid.")
    value["state"]["turns"].insert(0, {"role": "ai", "content": "Nervous is like afraid."})
    assert detect_vocabulary_answer_leak(value, TASK, LIVE) == "vocabulary-answer-disclosed"


def test_other_goals_keep_their_existing_protection_domains():
    assert detect_vocabulary_answer_leak(context(), {"type": "writing"}, LIVE) is None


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
async def test_generated_it_analogy_is_repaired_before_a_permissive_judge():
    safe = "Which part would you like to say slowly?"
    result = await create_tutor(settings(), client=PermissiveJudge(LIVE, safe)).run(context())
    assert result["source"] == "repaired" and result["text"] == safe
    assert "vocabulary-answer-disclosed" in result["guard"]["reasons"]
    assert [c["stage"] for c in result["guard"]["calls"]] == ["draft", "repair", "judge"]


@pytest.mark.asyncio
async def test_repair_cannot_reverse_the_same_unprovided_meaning_relation():
    result = await create_tutor(settings(), client=PermissiveJudge(LIVE, "How is nervous like afraid?")).run(context())
    assert result["source"] == "fallback"
    assert "vocabulary-answer-disclosed" in result["guard"]["reasons"]
    assert [c["stage"] for c in result["guard"]["calls"]] == ["draft", "repair"]
    assert detect_vocabulary_answer_leak(context(), TASK, result["text"]) is None
