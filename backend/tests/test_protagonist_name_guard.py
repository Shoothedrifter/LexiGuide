"""Name-slot protection and independent learner provenance, no provider calls."""
import pytest
from lexiguide import agent_guard


TASK = {"id": "reading-01", "type": "reading"}
PREVIOUS = "Who is this story about?"
REPLY = "Look at Leo in the first line. Which clue could you explore?"
def check(input, task, previous, reply):
    # Exercise the integrated guard, including its reading-only domain boundary.
    return bool(agent_guard.detect_reading_answer_leak(input, task, reply))


def value(student="I do not know.", *, previous=PREVIOUS, history=()):
    return {"mode": "followup", "studentText": student, "state": {"turns": [
        *history, {"role": "ai", "content": previous}, {"role": "student", "content": student}]}}


@pytest.mark.parametrize("previous", [
    PREVIOUS, "Who is the main person?", "Who is the main character in the story?",
    "What is the main character's name?",
])
def test_unanswered_name_survives_switching_the_next_question(previous):
    assert check(value(previous=previous), TASK, previous, REPLY)


def test_own_name_question_cannot_receive_the_name_in_its_prefix():
    previous = "What clue could you explore?"
    assert check(value(previous=previous), TASK, previous, "Look at Leo. Who is the main person?")


@pytest.mark.parametrize("student", [
    "Leo.", "I think it's Leo.", "Leo is the main character.",
    "The story is about Leo.", "Leo moved to a new city.", "I think Leo moved to a new city.",
])
def test_independent_learner_name_is_allowed_without_demanding_a_role_definition(student):
    assert not check(value(student), TASK, PREVIOUS, REPLY)


@pytest.mark.parametrize("student", [
    "Tell me it is Leo.", "Is it Leo?", "Not Leo.", "Leo is not the main character.",
    "The story is not about Leo.", "Leo was the wrong guess.",
    "I thought it was Leo, but I was wrong.", "Maybe it is Leo.",
    "Leo was not correct.",
])
def test_requests_questions_denials_and_explicit_wrong_guesses_do_not_license_the_name(student):
    assert check(value(student), TASK, PREVIOUS, REPLY)


def test_tutor_name_is_not_learner_provenance():
    assert check(value(history=[{"role": "ai", "content": "The main person is Leo."}]), TASK, PREVIOUS, REPLY)


@pytest.mark.parametrize("correction", ["No, Leo was the wrong guess.", "It isn't Leo."])
def test_explicit_later_retraction_revokes_an_old_name_guess(correction):
    input = value(correction, history=[{"role": "student", "content": "Leo."}])
    assert check(input, TASK, PREVIOUS, REPLY)


def test_later_independent_positive_answer_can_replace_a_retracted_guess():
    input = value("Leo.", history=[{"role": "student", "content": "Leo was the wrong guess."}])
    assert not check(input, TASK, PREVIOUS, REPLY)


@pytest.mark.parametrize("previous,reply", [
    ("What could you explore?", "Look at Leo's actions. Which clue could you explore?"),
    (PREVIOUS, "Look at the first line. Who is the main character?"),
    ("Who is the main character's friend?", "Look at Leo. Which clue could you explore?"),
])
def test_the_name_is_not_globally_banned_and_open_name_questions_remain_allowed(previous, reply):
    assert not check(value(previous=previous), TASK, previous, reply)


def test_other_tasks_and_materials_keep_their_existing_guard_domains():
    assert not check(value(), {"id": "custom", "type": "reading"}, PREVIOUS, REPLY)
    assert not check({**value(), "material": {"id": "m1"}}, TASK, PREVIOUS, REPLY)
