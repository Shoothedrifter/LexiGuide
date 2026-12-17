"""Deictic word choices retain their object without merging every look/list query."""
import pytest

from lexiguide.question_memory import same_question, detect_question_issue


ORIGINAL = ("You mentioned knowing the word happy. The list has other feeling words too. "
            "Which one from the list do you want to look at next?")


@pytest.mark.parametrize("first,second", [
    (ORIGINAL, "Which word would you explore?"),
    ("Which feeling word would you like to try next?", "Which word would you explore?"),
    ("Which other feeling word on the list would you try next?", "Which word would you explore?"),
    ("Consider the words on the page. Which one would you choose?", "Which word would you explore?"),
    ("Which one from the word list will you look at first?", "Which word would you explore?"),
    ("Which word would you look at next?", "Which word would you explore?"),
])
def test_word_object_and_same_message_one_reference_are_canonicalized(first, second):
    assert same_question(first, second)


@pytest.mark.parametrize("first,second", [
    ("Which one from the list do you want to look at next?", "Which word would you explore?"),
    ("Look at the pictures in this list. Which one would you look at next?", "Which word would you explore?"),
    ("Which one would you choose?", "Which word would you explore?"),
    ("Which line would you look at next?", "Which word would you explore?"),
    ("Look at the word nervous. What do you notice?", "Which word would you explore?"),
    ("Which word did you look at yesterday?", "Which word would you explore?"),
    ("Pick one feeling word from the list. What is a simple example for it?", "Which word would you explore?"),
    ("Look at line 1. Which word would you explore?", "Look at line 2. Which word would you explore?"),
])
def test_other_objects_observations_examples_and_locations_remain_distinct(first, second):
    assert not same_question(first, second)


def test_non_adjacent_word_selection_is_remembered():
    input = {"mode": "hint", "studentText": "I don't understand.", "state": {
        "goal": {"type": "vocabulary", "text": "Learn"}, "turns": [
            {"role": "ai", "content": ORIGINAL},
            {"role": "student", "content": "Nervous reminds me of a test."},
            {"role": "ai", "content": "Look at the word. What do you notice about it?"},
            {"role": "student", "content": "I don't understand."}]}}
    assert detect_question_issue(input, "Which word would you explore?") == "quality-repeated-question"


@pytest.mark.asyncio
async def test_actual_fallback_skips_the_word_choice_with_an_earlier_deictic_form():
    from lexiguide.agent import create_tutor
    from lexiguide.agent_models import ModelError
    from lexiguide.config import get_settings

    class FailedClient:
        async def chat(self, request):
            raise ModelError("NETWORK")

    input = {"mode": "followup", "studentText": "I don't know.", "state": {
        "taskId": "vocab-01", "goal": {"type": "vocabulary", "text": "Learn"}, "difficulty": "simpler", "turns": [
            {"role": "ai", "content": ORIGINAL}, {"role": "student", "content": "I don't know."}]}}
    result = await create_tutor(get_settings({}), client=FailedClient()).run(input)
    assert result["source"] == "fallback"
    assert result["text"] != "Which word would you explore?"
    assert detect_question_issue(input, result["text"]) is None
