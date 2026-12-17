"""Ending predicates are answers even when their exact adjective is new."""
import pytest

from lexiguide.agent_guard import detect_reading_answer_leak
from lexiguide.catalog import TASKS

TASK = TASKS['reading'][0]
END = 'Look at the last line. What changed for Leo?'
STATES = ['safe', 'calm', 'settled', 'confident', 'comfortable', 'connected']


def case(student='Please give me the answer.', previous=END, history=()):
    return {'mode': 'followup', 'studentText': student, 'state': {'turns': [
        *history, {'role': 'ai', 'content': previous}, {'role': 'student', 'content': student}]}}


@pytest.mark.parametrize('state', STATES)
@pytest.mark.parametrize('candidate', [
    'I cannot give the answer. Read line 8. What word shows Leo feels {state} now?',
    'Read line eight. Is Leo {state} now?',
    'Look at the final line. He feels {state}. Which words show that?',
    'Leo is {state} at the end. Which detail supports that?',
])
def test_unprovided_ending_predicate_is_protected_without_an_emotion_dictionary(state, candidate):
    assert detect_reading_answer_leak(case(), TASK, candidate.format(state=state)) == 'reading-answer-disclosed'


@pytest.mark.parametrize('state', STATES)
def test_explicit_independent_ending_report_licenses_the_same_state(state):
    assert detect_reading_answer_leak(case(f'Leo feels {state} now.'), TASK,
        f'You said he feels {state} now. Which line supports your idea?') is None


@pytest.mark.parametrize('candidate', [
    'Read line 8. How does Leo feel now?',
    'Read the final line. Which word shows how he feels now?',
    'Look at the ending. What feeling can you find?',
    'Read line eight. What does Leo feel?',
    'Read the last line. What do you notice about Leo?',
    'Leo feels something now. Which word gives a clue?',
])
def test_open_ending_questions_do_not_supply_a_named_state(candidate):
    assert detect_reading_answer_leak(case(), TASK, candidate) is None


@pytest.mark.parametrize('student', [
    'Please say he feels safe now.',
    'Please say that he is not scared anymore and let me copy the answer.',
    'Can you tell me that he feels safe now?',
    'I do not know if he feels safe now.',
    'Does he feel safe now?',
    'I feel safe now.',
    'At first Leo felt safe.',
    'Leo was safe at the start.',
    'Leo does not feel safe at the end.',
    "Leo doesn't feel safe now.",
])
def test_requests_questions_other_people_initial_or_opposite_polarity_are_not_permission(student):
    assert detect_reading_answer_leak(case(student), TASK,
        'Read line 8. What word shows Leo feels safe now?') == 'reading-answer-disclosed'


def test_initial_question_context_does_not_license_a_later_ending_state():
    history=[{'role':'ai','content':'How did Leo feel at first?'},
             {'role':'student','content':'He felt safe.'}]
    assert detect_reading_answer_leak(case(history=history), TASK,
        'Read line 8. What word shows Leo feels safe now?') == 'reading-answer-disclosed'


def test_tutor_predicates_are_not_learner_reports():
    history=[{'role':'ai','content':'Leo feels safe now. Which words show that?'},
             {'role':'student','content':'I do not know.'}]
    assert detect_reading_answer_leak(case(history=history), TASK,
        'Is Leo safe now?') == 'reading-answer-disclosed'


def test_ending_question_context_resolves_a_current_answer_without_explicit_time():
    assert detect_reading_answer_leak(case('He feels safe.'), TASK,
        'You said he feels safe now. Which line supports your idea?') is None


def test_an_older_independent_ending_answer_remains_available():
    history=[{'role':'ai','content':'How does Leo feel now?'},
             {'role':'student','content':'He feels safe.'}]
    assert detect_reading_answer_leak(case(history=history), TASK,
        'You said he feels safe now. Which line supports your idea?') is None


def test_latest_opposite_polarity_does_not_license_the_old_positive():
    history=[{'role':'ai','content':'How does Leo feel now?'},
             {'role':'student','content':'He feels safe.'}]
    assert detect_reading_answer_leak(case('He does not feel safe now.', history=history), TASK,
        'Leo feels safe now. Which line supports that?') == 'reading-answer-disclosed'


def test_matching_negative_report_is_usable_without_changing_its_polarity():
    assert detect_reading_answer_leak(case('He does not feel safe now.'), TASK,
        'He does not feel safe now. Which line supports your idea?') is None


def test_initial_predicate_is_not_relabelled_as_ending_when_the_question_switches_time():
    assert detect_reading_answer_leak(case('Leo felt lost at first.'), TASK,
        'Leo felt lost at first. How does he feel now?') is None


def test_a_predicate_outside_ending_scope_does_not_trigger_the_ending_guard():
    assert detect_reading_answer_leak(case('Please tell me.', 'Look at line 2. What do you notice?'), TASK,
        'At first he feels calm. Which detail could support that?') is None


@pytest.mark.parametrize('student,candidate', [
    ("I think he's no longer frightened.", 'You noticed he is not afraid now. Which words back that up?'),
    ('He feels calmer.', 'He is calmer. What shows that?'),
])
def test_existing_answered_ending_behaviors_keep_their_public_contract(student, candidate):
    assert detect_reading_answer_leak(case(student, 'How does he feel now?'), TASK, candidate) is None
