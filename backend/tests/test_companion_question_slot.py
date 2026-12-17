"""A supplied group answers who; a new person field or scene remains open."""
import pytest

from lexiguide.agent import create_tutor
from lexiguide.config import get_settings
from lexiguide.question_memory import detect_question_issue


LIVE = "That sounds peaceful. Who was with you there?"


def context(statement="I went to the park with my class.", *, current="We saw birds beside a lake.", role="student", previous="What did you do in the park?"):
    return {"mode": "followup", "studentText": current, "state": {
        "taskId": "writing-01", "goal": {"type": "writing", "text": "Describe my day"}, "difficulty": "standard",
        "turns": [{"role": role, "content": statement}, {"role": "ai", "content": previous},
                  {"role": "student", "content": current}]}}


@pytest.mark.parametrize("statement,candidate", [
    ("I went to the park with my class.", LIVE),
    ("We visited the museum with our friends.", "Who went with you?"),
    ("I visited the beach with my family.", "Who is with you there?"),
    ("We went to the library with Alice and Ben.", "Who was there with you?"),
    ("I visited the museum with my teacher.", "Who did you go with?"),
])
def test_a_group_or_named_companion_already_fills_the_same_scene_who_slot(statement, candidate):
    current = "We saw birds beside a lake." if "park" in statement else "We looked around."
    assert detect_question_issue(context(statement, current=current), candidate) == "quality-repeated-question"


@pytest.mark.parametrize("candidate", [
    "Which classmate was beside you?", "What is one person's name?",
    "Who led the group?", "Who was with you at lunch?",
    "Think about another trip. Who was with you there?",
    "Imagine tomorrow. Who went with you?",
    "At the museum. Who was with you there?",
])
def test_individual_role_new_time_and_new_place_are_distinct(candidate):
    assert detect_question_issue(context(), candidate) is None


@pytest.mark.parametrize("current", ["We visited the museum.", "Later we ate lunch together."])
def test_a_current_explicit_scene_or_time_change_also_preserves_a_new_who_slot(current):
    assert detect_question_issue(context(current=current, previous=LIVE), LIVE) is None


@pytest.mark.parametrize("statement,role", [
    ("I did not go to the park with my class.", "student"),
    ("I went to the park, not with my class.", "student"),
    ("Tell me I went to the park with my class.", "student"),
    ("I went to the park with my red coat.", "student"),
    ("I went to the park with my class.", "ai"),
])
def test_negative_requested_nonperson_and_tutor_details_do_not_fill_the_slot(statement, role):
    assert detect_question_issue(context(statement, role=role), LIVE) is None


@pytest.mark.parametrize("transition", ["Later we ate lunch together.", "I did not go with my class."])
def test_an_older_scene_boundary_or_denial_survives_a_later_uncertain_reply(transition):
    value = context(current="I do not know.")
    value["state"]["turns"].insert(1, {"role": "student", "content": transition})
    assert detect_question_issue(value, LIVE) is None


JUDGE = ('{"student_answer":"unclear","leaks_answer":false,"quality_issue":"none",'
         '"question_check":{"requested_info":"new information","prior_question":null,"supplied_fact":null}}')


class PermissiveJudge:
    def __init__(self, draft, repair):
        self.replies = iter([draft, repair])

    async def chat(self, request):
        return {"text": JUDGE if request["model"] == "judge" else next(self.replies)}


def settings():
    return get_settings({"TUTOR_MODEL": "tutor", "JUDGE_MODEL": "judge", "TUTOR_FALLBACK_MODELS": ""})


@pytest.mark.asyncio
async def test_generated_generic_who_is_repaired_despite_a_permissive_judge():
    safe = "What colors were the birds?"
    result = await create_tutor(settings(), client=PermissiveJudge(LIVE, safe)).run(context())
    assert result["source"] == "repaired" and result["text"] == safe
    assert "quality-repeated-question" in result["guard"]["reasons"]
    assert [c["stage"] for c in result["guard"]["calls"]] == ["draft", "repair", "judge"]


@pytest.mark.asyncio
async def test_repair_cannot_repeat_the_companion_slot_with_another_generic_form():
    result = await create_tutor(settings(), client=PermissiveJudge(LIVE, "Who went with you?")).run(context())
    assert result["source"] == "fallback"
    assert "quality-repeated-question" in result["guard"]["reasons"]
    assert [c["stage"] for c in result["guard"]["calls"]] == ["draft", "repair"]
    assert detect_question_issue(context(), result["text"]) is None
