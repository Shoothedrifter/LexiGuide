"""Known live question intents, with source, purpose and relation boundaries."""
import pytest

from lexiguide.agent import create_tutor
from lexiguide.agent_models import ModelError
from lexiguide.config import get_settings
from lexiguide.question_memory import detect_question_issue, same_question


def context(student="I do not know.", *, previous="Which detail could you explore?", history=(), kind="writing"):
    task_id = {"reading": "reading-01", "writing": "writing-01", "vocabulary": "vocab-01"}[kind]
    return {"mode": "followup", "studentText": student, "state": {
        "taskId": task_id, "goal": {"type": kind, "text": "Learn"}, "difficulty": "simpler",
        "turns": [*history, {"role": "ai", "content": previous}, {"role": "student", "content": student}]}}


def test_evidence_location_resolves_the_target_without_merging_every_one():
    first = "Look at line 2. It has three parts. Which part talks about people?"
    repeated = "Line 2 lists three things Leo noticed. Which one mentions people?"
    assert same_question(first, repeated)
    assert not same_question(first, "Look at line 3. Which one mentions people?")
    assert not same_question(first, "Look at line 2. Which part describes the streets?")
    assert not same_question(first, "Look at line 2. Which one would you read aloud?")
    assert not same_question(first, "Look at line 2. What do the people do?")


@pytest.mark.parametrize("candidate", [
    "You have three moments now. Which one comes first in your story?",
    "Which event happened first?", "What came first?", "How did your story begin?",
])
def test_first_event_slot_is_not_limited_to_one_question_wording(candidate):
    value = context(history=[{"role": "student", "content": "First we walked along the lake."}])
    assert detect_question_issue(value, candidate) == "quality-repeated-question"


@pytest.mark.parametrize("candidate", [
    "Think about another day. Which event happened first?",
    "Look at line 2. What came first?",
    "Practise retelling the story. How did your story begin?",
    "How could you begin in your own words?",
    "What detail made the first event special?",
])
def test_first_event_methods_new_context_and_details_keep_their_purpose(candidate):
    value = context(history=[{"role": "student", "content": "First we walked along the lake."}],
                    previous="What came first?")
    assert detect_question_issue(value, candidate) is None


@pytest.mark.parametrize("statement,candidate", [
    ("Nervous reminds me of a test.", "Look at line 1 again. Which word there sounds like a test feeling?"),
    ("Excited reminds me of a birthday.", "Which word on the list sounds like a birthday feeling?"),
])
def test_explicit_word_event_association_does_not_need_a_reverse_label_lookup(statement, candidate):
    value = context(kind="vocabulary", history=[{"role": "student", "content": statement}])
    assert detect_question_issue(value, candidate) == "quality-repeated-question"


@pytest.mark.parametrize("statement,candidate", [
    ("Nervous reminds me of a test.", "Think about another example. Which word there sounds like a test feeling?"),
    ("Nervous reminds me of a test.", "Which word sounds like test?"),
    ("Nervous reminds me of a test.", "Which word rhymes with test?"),
    ("Nervous reminds me of a test.", "Which word there sounds like a birthday feeling?"),
    ("Nervous does not remind me of a test.", "Which word there sounds like a test feeling?"),
    ("Tell me that nervous reminds me of a test.", "Which word there sounds like a test feeling?"),
])
def test_new_relations_phonics_negation_and_requests_are_not_old_associations(statement, candidate):
    assert detect_question_issue(context(statement, kind="vocabulary"), candidate) is None


def test_tutor_word_association_is_not_a_learner_fact():
    value = context(kind="vocabulary", previous="Nervous reminds me of a test. Which clue could you use?")
    assert detect_question_issue(value, "Which word there sounds like a test feeling?") is None


class FailedClient:
    async def chat(self, request):
        raise ModelError("NETWORK")


@pytest.mark.asyncio
async def test_actual_graph_gates_an_already_answered_order_then_uses_another_method():
    value = context(history=[{"role": "student", "content": "First we walked along the lake."}])
    tutor = create_tutor(get_settings({}), client=FailedClient())
    assert tutor._teaching_issue({"input": value, "task": {"type": "writing"}},
                                 "Which one comes first in your story?") == "quality-repeated-question"
    result = await tutor.run(value)
    assert result["source"] == "fallback"
    assert detect_question_issue(value, result["text"]) is None
