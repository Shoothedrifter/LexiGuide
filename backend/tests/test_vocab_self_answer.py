"""Only list-to-identical-name questions are blocked; distinct word tasks stay usable."""
import pytest

from lexiguide.catalog import TASKS
from lexiguide.quality_guard import detect_quality_issue

VOCAB = TASKS['vocabulary'][0]
INPUT = {'mode': 'followup', 'studentText': 'I feel tired.', 'state': {'turns': []}}


@pytest.mark.parametrize('task,candidate', [
    (VOCAB, 'You mentioned feeling tired. That is a different feeling. Which word on the list matches "tired"?'),
    (VOCAB, "Which word from the list matches 'proud'?"),
    (VOCAB, 'What word in the list is the same as happy?'),
    ({'type': 'vocabulary', 'words': ['gentle', 'rough']}, "Which word matches 'rough'?"),
    ({'type': 'vocabulary', 'words': ['whimsical']}, 'Which word is identical to whimsical?'),
])
def test_same_name_selection_already_supplies_the_requested_list_item(task, candidate):
    assert detect_quality_issue(INPUT, task, candidate) == 'quality-self-answering-question'


@pytest.mark.parametrize('task,candidate', [
    (VOCAB, 'Which word on the list matches needing sleep?'),
    (VOCAB, 'Which word on the list has a meaning like "tired"?'),
    (VOCAB, 'Which word on the list does not match "tired"?'),
    (VOCAB, 'Which word on the list is the opposite of "tired"?'),
    (VOCAB, 'Which word on the list matches the first sound in "tired"?'),
    (VOCAB, 'Which word on the list matches the spelling pattern in "tired"?'),
    (VOCAB, 'Which letters do you notice in "tired"?'),
    (VOCAB, 'In your example sentence, which word matches "tired"?'),
    (VOCAB, 'Which word on the list matches "gentle"?'),
    ({'type': 'writing', 'words': ['tired']}, 'Which word on the list matches "tired"?'),
    ({'type': 'vocabulary', 'content': 'A story about tired people.'}, 'Which word matches "tired"?'),
])
def test_distinct_meaning_sound_spelling_negation_or_nonlist_tasks_are_not_self_answers(task, candidate):
    assert detect_quality_issue(INPUT, task, candidate) is None


def test_material_learning_keeps_its_own_validation_path():
    assert detect_quality_issue({**INPUT, 'material': {'id': 'x'}}, VOCAB,
        'Which word on the list matches "tired"?') is None
