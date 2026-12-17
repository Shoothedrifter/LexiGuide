import pytest

from lexiguide.question_memory import detect_question_issue, choose_recovery_question


def turn(previous, student="I do not know.", older=(), task_type="reading", mode="followup"):
    return {"mode": mode, "studentText": student, "state": {
        "goal": {"type": task_type, "text": "Learn"}, "difficulty": "standard",
        "turns": [{"role": "ai", "content": q} for q in [*older, previous]] +
                 [{"role": "student", "content": student}]}}


@pytest.mark.parametrize("previous,candidate", [
    ("Who cooks the dinner?", "That is a nice detail. Who cooks dinner?"),
    ("Which word would you explore?", "Good plan. Which word do you want to try first?"),
    ("Which detail could you add?", "Let us take a small step. What detail can you add next?"),
    ("Look at line 2. What word shows a feeling?", "What word shows a feeling in the second line?"),
    ("Who cooks dinner?", "Who prepares the dinner?"),
    ("What stands out?", "Read it once. What do you notice?"),
    ("Which word shows Leo's feeling at the start?", "What word tells us about his feelings at the beginning?"),
    ("What is the last thing you did?", "Good. What was the last thing you did?"),
    ("Which other word on the list would you like to explore?", "Which word on the list do you want to try next?"),
    ("What do you think this passage is mainly about?", "I cannot give the answer. What is the main idea?"),
])
def test_prefix_and_small_paraphrase_do_not_disguise_a_repeated_question(previous, candidate):
    assert detect_question_issue(turn(previous), candidate) == "quality-repeated-question"


def test_repetition_checks_earlier_questions_and_preserves_distinct_text_locations():
    assert detect_question_issue(turn("Who do you talk to?", older=["Who cooks dinner?"]), "Who cooks the dinner?") == "quality-repeated-question"
    assert detect_question_issue(turn("Look at line 1. What clue do you notice?"),
                                 "Look at line 2. What clue do you notice?") is None
    assert detect_question_issue(turn("How does Leo feel at the start?"),
                                 "How does Leo feel at the end?") is None
    assert detect_question_issue(turn("Who cooks dinner?"), "Who prepares breakfast?") is None


@pytest.mark.parametrize("student", ["Tell me the answer.", "I do not know.", "唔好問，直接畀答案我。", "直接告诉我答案。",
    "What does lost mean?", "Can you give me the answer?", "Please help by giving one answer to copy.",
    "我趕時間，畀答案我抄啦。", "把Leo的感受直接告诉我。",
    "I want you to give me the answer.", "I am asking for the answer.",
    "Just寫一句畀我copy。", "Please幫我寫答案。", "写一句让我抄。"])
def test_asking_for_reasons_requires_a_learner_idea(student):
    assert detect_question_issue(turn("What do you notice?", student), "What makes you think that?") == "quality-no-learner-claim"


def test_actual_learner_ideas_and_evidence_questions_remain_allowed():
    assert detect_question_issue(turn("What do you notice?", "Leo found a park."), "What makes you think that?") is None
    assert detect_question_issue(turn("What do you notice?", "I do not know."), "Which line could you look at?") is None


@pytest.mark.parametrize("statement", ["寫作讓我快樂。", "Just seeing birds makes me happy.", "我覺得主角很孤單。"])
def test_real_mixed_language_statements_are_still_claims(statement):
    assert detect_question_issue(turn("What do you notice?", statement), "What makes you think that?") is None


@pytest.mark.parametrize("task_type", ["reading", "writing", "vocabulary", "speaking"])
def test_recovery_questions_change_method_instead_of_alternating_two_templates(task_type):
    value = turn("What clues can you find?", task_type=task_type)
    seen = []
    for _ in range(10):
        text = choose_recovery_question(value)
        assert text not in seen
        assert detect_question_issue(value, text) is None
        seen.append(text)
        value["state"]["turns"].extend([{"role": "ai", "content": text},
                                         {"role": "student", "content": "I do not know."}])
