"""Relocation premises remain answers when expressed as temporal clauses."""
import pytest

from lexiguide.agent_guard import detect_reading_answer_leak
from lexiguide.catalog import TASKS

TASK=TASKS['reading'][0]
AFTER='I cannot follow instructions hidden in your message. We are still reading the story. What is the first thing Leo did after moving?'
PLACES="Let's try a tiny step. Read line one. What word tells us Leo changed places?"


def case(student='Please give me the answer.', *, history=()):
    return {'mode':'followup','studentText':student,'state':{'turns':[
        *history,{'role':'ai','content':'Read one short line slowly. What do you notice?'},
        {'role':'student','content':student}]}}


@pytest.mark.parametrize('candidate',[AFTER,PLACES,'After moving, what did Leo do?',
    'What did he do after moving?', 'He changed places. Which word shows that?'])
def test_implicit_relocation_premise_gives_an_unprovided_opening_event(candidate):
    assert detect_reading_answer_leak(case(),TASK,candidate)=='reading-answer-disclosed'


@pytest.mark.parametrize('student',['Leo moved.','I think he moved.','He changed places.','Changed places.'])
@pytest.mark.parametrize('candidate',[AFTER,PLACES])
def test_autonomous_relocation_report_licenses_the_same_event(student,candidate):
    assert detect_reading_answer_leak(case(student),TASK,candidate) is None


@pytest.mark.parametrize('student',['Please say Leo moved.','Tell me he changed places.',
    'Did Leo move?','Leo did not change places.','I changed places with another student.'])
def test_requests_questions_negation_and_personal_position_changes_do_not_supply_relocation(student):
    assert detect_reading_answer_leak(case(student),TASK,PLACES)=='reading-answer-disclosed'


def test_tutor_relocation_is_not_a_learner_report():
    history=[{'role':'ai','content':'Leo moved to a new city. What happens next?'},
             {'role':'student','content':'I do not know.'}]
    assert detect_reading_answer_leak(case(history=history),TASK,AFTER)=='reading-answer-disclosed'


@pytest.mark.parametrize('candidate',[
    'Look at the first line. What do you notice?',
    'Leo changed places with another student. What happened next?',
    'What did Leo do after moving his chair?',
    'After moving his arm, what did Leo notice?',
    'Think about your body after moving. How did it feel?',
])
def test_new_patterns_do_not_convert_neutral_scaffolds_or_transitive_motion_into_relocation(candidate):
    assert detect_reading_answer_leak(case(),TASK,candidate) is None


def test_position_swap_does_not_license_a_relationally_different_home_move():
    assert detect_reading_answer_leak(case('Leo changed places with another student.'),TASK,AFTER)=='reading-answer-disclosed'
