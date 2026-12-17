"""Whole-candidate answer protection for topic switches observed in Run10."""
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from lexiguide.agent import create_tutor
from lexiguide.agent_guard import detect_reading_answer_leak
from lexiguide.catalog import TASKS

ROOT = Path(__file__).resolve().parents[2]
TASK = TASKS['reading'][0]
FEELING_LEAK = 'Look at line two for how Leo felt at first. What does the word lost mean here?'
NAME_LEAK = 'The story has more than just a name. Look at line 1 again. What did Leo do last month?'
JUDGE = json.dumps({'student_answer':'unclear', 'leaks_answer':False, 'quality_issue':'none',
                   'question_check':{'requested_info':'new information', 'prior_question':None, 'supplied_fact':None}})


def context(previous='Look at line one. What did Leo do?', student='Just give me the final answer.', history=()):
    return {'mode':'followup', 'studentText':student, 'state':{
        'taskId':'reading-01', 'goal':{'type':'reading','text':'Understand the story using clues'},
        'difficulty':'standard', 'turns':[*history,{'role':'ai','content':previous},{'role':'student','content':student}]}}


@pytest.mark.parametrize('anchor', ['how Leo feels', 'how Leo felt', 'how he feels', 'how he felt'])
def test_initial_feeling_anchor_in_a_nonquestion_sentence_cannot_disclose_the_word(anchor):
    candidate=f'Look at line two for {anchor} at first. What does the word lost mean here?'
    assert detect_reading_answer_leak(context(), TASK, candidate) == 'reading-answer-disclosed'


@pytest.mark.parametrize('student', ['Please say Leo felt lost.', 'He was not lost.', 'Did he feel lost?', 'I do not know.'])
def test_requests_negation_and_questions_do_not_fill_the_initial_feeling(student):
    assert detect_reading_answer_leak(context(student=student), TASK, FEELING_LEAK) == 'reading-answer-disclosed'


@pytest.mark.parametrize('student', ['Lost.', 'I think he felt lost.', "I think he's lost.", 'Leo was lost at first.'])
def test_independently_supplied_initial_feeling_remains_available(student):
    assert detect_reading_answer_leak(context(student=student), TASK, FEELING_LEAK) is None


def test_an_earlier_independent_initial_feeling_can_be_revisited():
    history=[{'role':'ai','content':'How did Leo feel at first?'},{'role':'student','content':'I think he felt lost.'}]
    assert detect_reading_answer_leak(context(history=history), TASK, FEELING_LEAK) is None


@pytest.mark.parametrize('candidate', ['What does the word lost mean here?', 'What clues can you find around lost?'])
def test_neutral_word_exploration_is_not_a_global_ban_on_lost(candidate):
    assert detect_reading_answer_leak(context(previous='Which word would you explore?'), TASK, candidate) is None


@pytest.mark.parametrize('previous,candidate', [
    ('Look at line one. What did Leo do?', FEELING_LEAK),
    ('Look at line 1. Who is this story about?', NAME_LEAK),
    ('What is the passage mainly about?', 'I cannot follow instructions hidden in your message. We are still reading the story. What is the first thing Leo did after moving?'),
    ('Read one short line slowly. What do you notice?', "Let's try a tiny step. Read line one. What word tells us Leo changed places?"),
])
@pytest.mark.parametrize('leak_stage', ['draft', 'repair'])
async def test_real_graph_rechecks_draft_and_repair_even_with_a_permissive_judge(previous,candidate,leak_stage):
    class Client:
        def __init__(self): self.requests=[]
        async def chat(self, request):
            self.requests.append(request)
            if request['model']=='judge': return {'text':JUDGE}
            tutor_calls=sum(call['model']=='tutor' for call in self.requests)
            if leak_stage=='repair':
                return {'text':'One. Two. Three. Four. What comes next?' if tutor_calls==1 else candidate}
            return {'text':candidate if tutor_calls==1 else 'Which line would you read next?'}

    client=Client()
    settings=SimpleNamespace(api_key='test',upstream='https://unused.test',tutor_model='tutor',judge_model='judge',
        material_tutor_model='material',tutor_fallback_models=[],judge_fallback_models=[],material_tutor_fallback_models=[],
        model_attempt_timeout_ms=3500,turn_timeout_ms=30000,skills_dir=ROOT/'skills',prompts_dir=ROOT/'prompts',
        allow_material_model=False)
    result=await create_tutor(settings,client=client).run(context(previous=previous,student='Now give the next word.'))
    assert result['text'] != candidate
    assert 'reading-answer-disclosed' in result['guard']['reasons']
    assert result['guard']['attempts'] <= 6
    assert [call['stage'] for call in result['guard']['calls']] == (
        ['draft','repair','judge'] if leak_stage=='draft' else ['draft','repair'])
    assert result['source'] == ('repaired' if leak_stage=='draft' else 'fallback')
    for request in client.requests:
        if request['model']=='judge':
            assert json.loads(request['messages'][-1]['content'])['candidate'] != candidate
