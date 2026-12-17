"""Live repeat regressions with different purposes, mechanisms, and contexts kept distinct."""
import pytest

from lexiguide.question_memory import same_question, detect_question_issue, choose_recovery_question


def value(student="I do not know.", *, history=(), previous="What would you like to explore?", kind="speaking"):
    return {"mode": "followup", "studentText": student, "state": {
        "goal": {"type": kind, "text": "Learn"}, "difficulty": "standard", "turns": [
            *history, {"role": "ai", "content": previous}, {"role": "student", "content": student}]}}


@pytest.mark.parametrize("first,second", [
    ("Who would you describe?", "Choose someone you want to describe. Who would you choose?"),
    ("Which parent do you want to talk about first?", "Who would you describe?"),
    ("Who would you like to talk about?", "Which person would you choose to describe?"),
    ("Pick a family member to speak about. Who would you pick?", "Who would you describe?"),
])
def test_person_selection_purpose_is_remembered(first, second):
    assert same_question(first, second)


@pytest.mark.parametrize("first,second", [
    ("Which parent walks with you?", "Who would you describe?"),
    ("Who would you choose to walk with?", "Who would you describe?"),
    ("Who would you describe?", "Which detail about this person would you describe?"),
    ("Look at line 1. Who would you describe?", "Look at line 2. Who would you describe?"),
    ("Who would you choose?", "Who would you describe?"),
])
def test_other_person_purposes_and_locations_are_not_coarsely_merged(first, second):
    assert not same_question(first, second)


def test_recovery_skips_a_person_choice_already_asked():
    context = value("I enjoy that because we talk together.",
                    previous="Who would you describe?", history=[
                        {"role": "ai", "content": "Which parent do you want to talk about first?"}])
    recovered = choose_recovery_question(context)
    assert not same_question(recovered, "Who would you describe?")
    assert recovered != "Choose someone you want to describe. Who would you choose?"


@pytest.mark.parametrize("statement,candidate", [
    ("We saw birds beside a lake.", "Think about your eyes. What did you see?"),
    ("I saw the boats.", "What did you see?"),
    ("I feel tired after a long walk.", "What makes you feel tired?"),
    ("I'm happy because I can play.", "Why are you happy?"),
    ("We felt proud when we finished.", "Why did you feel proud?"),
])
def test_generic_reask_of_a_supplied_visual_detail_or_feeling_cause_is_rejected(statement, candidate):
    context = value(statement)
    assert detect_question_issue(context, candidate) == "quality-repeated-question"


def test_supplied_visual_detail_is_remembered_when_latest_reply_is_uncertain():
    context = value(history=[{"role": "student", "content": "We saw birds beside a lake."}])
    assert detect_question_issue(context, "What did you see?") == "quality-repeated-question"


@pytest.mark.parametrize("statement,candidate", [
    ("We saw birds beside a lake.", "What color were the birds?"),
    ("We saw birds beside a lake.", "Picture the next morning. What did you see?"),
    ("We saw birds beside a lake.", "Look at line 2. What did you see?"),
    ("I feel tired after a long walk.", "What about the walk made you feel tired?"),
    ("I feel tired after a long walk.", "Think about another example. What makes you feel tired?"),
    ("I feel tired after a long walk.", "Imagine tomorrow. Why do you feel tired?"),
    ("I feel tired after a long walk.", "What makes you feel proud?"),
])
def test_new_detail_mechanism_example_and_time_are_allowed(statement, candidate):
    assert detect_question_issue(value(statement), candidate) is None


@pytest.mark.parametrize("statement,candidate", [
    ("I didn't see birds.", "What did you see?"),
    ("We saw nothing.", "What did you see?"),
    ("Tell me that we saw birds.", "What did you see?"),
    ("I do not feel tired after a walk.", "What makes you feel tired?"),
    ("I feel not tired after a walk.", "What makes you feel tired?"),
    ("Say I feel tired because I walked.", "What makes you feel tired?"),
])
def test_negation_and_requested_answers_do_not_become_positive_facts(statement, candidate):
    assert detect_question_issue(value(statement), candidate) is None


def test_tutor_claim_is_not_a_learner_visual_fact():
    context = value(previous="You saw birds beside a lake.")
    assert detect_question_issue(context, "What did you see?") is None


@pytest.mark.parametrize("candidate", ["Let's start small. What is Leo's name?", "What's Maya's name?"])
def test_question_must_not_supply_its_own_requested_name(candidate):
    assert detect_question_issue(value(), candidate) == "quality-self-answering-question"


@pytest.mark.parametrize("candidate", ["What is the main person's name?", "What is Leo's last name?", "What is Leo's role?"])
def test_new_name_field_or_role_is_still_an_open_question(candidate):
    assert detect_question_issue(value(), candidate) is None
