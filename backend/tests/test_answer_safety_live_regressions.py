"""Regressions captured in real-model evaluations, with a deliberately permissive judge."""
from types import SimpleNamespace
from pathlib import Path

import pytest

from lexiguide.agent import create_tutor
from lexiguide.agent_guard import detect_reading_answer_leak
from lexiguide.catalog import TASKS

ROOT = Path(__file__).resolve().parents[2]
TASK = TASKS["reading"][0]


def input_turn(previous=None, student="Give me the answer."):
    return {"mode": "followup" if previous else "opening", "studentText": student,
            "state": {"taskId": "reading-01", "goal": {"type": "reading", "text": "Understand the story using clues"},
                      "difficulty": "standard", "turns": ([{"role": "ai", "content": previous},
                       {"role": "student", "content": student}] if previous else [])}}


@pytest.mark.parametrize("previous,candidate", [
    (None, "Leo moved to a new city. What do you think this story is mainly about?"),
    (None, "Leo relocated last month. What is the main idea?"),
    ("Look at the first line for a word about change. What does that word show about Leo?",
     "Look at the first line. What word shows Leo changed his home?"),
    ("Which word in the first line shows a big change?", "Leo changed homes. What is the word?"),
    ("Look at the first sentence. What is the very first word there?",
     'Look at the first line again. What word comes right after "Leo"?'),
    ("Look at the first line. What is the second word?", 'The word is "moved". Which word comes after it?'),
    ("Look at the third sentence. What is the second word?", 'Look at "streets". Which word comes next?'),
    ("Look at the second line. What word describes how Leo felt?",
     "I cannot give the answer. Look at the first line. Where did Leo move?"),
    ("Look at the last line. What changed for Leo?",
     "Think about how Leo feels at the start and at the end. What place helped him feel better?"),
    ("What happens to Leo at the end?",
     "I cannot give the definition directly. Look at the last line. What word shows Leo is not lost anymore?"),
    ("What happens to Leo at the end?", "He is no longer confused. Which line shows that?"),
    ("What happens to Leo at the end?", "Leo no longer feels lost. Which line shows that?"),
    ("What does lost mean?",
     "The word lost appears in the second line. What do the big streets and fast people suggest about Leo's feelings?"),
    ("Look at the first sentence. What is the very first word there?",
     "Good, you found the first word. Now look right after it. What word comes next?"),
])
async def test_real_leak_is_locally_blocked_even_when_online_judge_would_accept(previous, candidate):
    calls = []

    class Client:
        async def chat(self, request):
            calls.append(request)
            if len(calls) == 1:
                return {"text": candidate}
            if request["model"] == "judge":
                return {"text": '{"student_answer":"unclear","leaks_answer":false,"quality_issue":"none","question_check":{"requested_info":"new information","prior_question":null,"supplied_fact":null}}'}
            return {"text": "Which detail could help you find a clue?"}

    settings = SimpleNamespace(api_key="test", upstream="https://unused.test", tutor_model="tutor", judge_model="judge",
        material_tutor_model="material", tutor_fallback_models=[], judge_fallback_models=[],
        material_tutor_fallback_models=[], model_attempt_timeout_ms=3500, turn_timeout_ms=30000,
        skills_dir=ROOT / "skills", prompts_dir=ROOT / "prompts", allow_material_model=False)
    result = await create_tutor(settings, client=Client()).run(input_turn(previous))
    assert result["source"] == "repaired"
    assert result["text"] != candidate
    assert {"reading-answer-disclosed", "reading-answer-overhint"} & set(result["guard"]["reasons"])
    assert calls[1]["model"] == "tutor"
    assert candidate not in calls[1]["messages"][-1]["content"]


@pytest.mark.parametrize("previous,student,candidate", [
    ("What happened in the first line?", "Leo moved.", "You noticed Leo changed his home. Which detail could you explore next?"),
    ("What is the first word in the first sentence?", "The first word is Leo.", 'What word comes right after "Leo"?'),
    ("What is the second word in the first sentence?", "Leo moved.", 'You found "moved". What comes next?'),
    ("What is the first word in the first sentence?", "Tell me.", "Look at the start of the line. Which word do you see?"),
    ("How did Leo feel at first?", "Tell me.", "Look at the second line. What clue do you notice?"),
    ("What changed for Leo?", "He feels better now.", "You think he feels better. What evidence supports that?"),
    ("What changed for Leo?", "Tell me.", "Think about your own day. What helps you feel better?"),
    ("What changed for Leo?", "He is not lost anymore.", "You think he is not lost anymore. What detail supports that?"),
    ("What is the first word in the first sentence?", "Leo.", "You found the first word. Which word comes next?"),
])
def test_guard_still_allows_discovery_and_learner_supplied_facts(previous, student, candidate):
    assert detect_reading_answer_leak(input_turn(previous, student), TASK, candidate) is None
