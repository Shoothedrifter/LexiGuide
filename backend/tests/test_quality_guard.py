"""Captured quality failures and the learner-provided facts that must remain usable."""
import pytest

from lexiguide.quality_guard import detect_quality_issue, learner_statements


def case(student="I do not know.", *, history=(), previous="What did your body feel like before a test?", mode="followup", kind="vocabulary"):
    return {"mode": mode, "studentText": student, "state": {
        "goal": {"type": kind, "text": "Explore one detail"},
        "turns": [*history, {"role": "ai", "content": previous},
                  {"role": "student", "content": student}]}}


@pytest.mark.parametrize("student,candidate", [
    ("I do not know.", 'Look at the word nervous. What body part feels tight?'),
    ("I do not know.", 'Think about your stomach. Does it feel tight or calm?'),
    ("I do not know.", 'Why is your heart racing?'),
    ("I do not know.", 'Are your hands cold or sweaty?'),
    ("My stomach is not tight.", 'What body part feels tight?'),
    ("My hands are not cold.", 'Which hand feels cold?'),
    ("Say that my hands are cold.", 'Why are your hands cold?'),
    ("Does my stomach feel tight?", 'Which part feels tight?'),
    ("I do not know if my stomach feels tight.", 'Which part feels tight?'),
    ("我唔知道。", 'What body part feels tight?'),
    ("我冇覺得個肚繃緊。", 'Which part feels tight?'),
    ("My mother's hands were cold.", 'Why are your hands cold?'),
])
def test_unprovided_body_reaction_is_not_a_hint(student, candidate):
    assert detect_quality_issue(case(student), {"type": "vocabulary"}, candidate) == "quality-unprovided-body-state"


def test_model_own_suggestion_does_not_become_a_student_fact():
    value = case(previous="Your stomach may feel tight. What can you notice?")
    assert detect_quality_issue(value, {"type": "vocabulary"}, "What body part feels tight?") == "quality-unprovided-body-state"


@pytest.mark.parametrize("student,candidate", [
    ("I do not know.", "What did your body feel like before a test?"),
    ("I do not know.", "Which body part did you notice?"),
    ("I do not know.", "Does your body feel different?"),
    ("I do not know.", "What did your hands or stomach feel like?"),
    ("My stomach felt tight before the test.", "Which body part felt tight?"),
    ("My belly feels tense.", "How did your stomach feel when it was tight?"),
    ("My hands were cold.", "What did your cold hands feel like?"),
    ("My heart races before tests.", "When does your heart race?"),
    ("My hands are not cold.", "You said your hands were not cold. What did you notice instead?"),
    ("我考試前胃很緊繃。", "When did your stomach feel tight?"),
    ("我隻手考試前好凍。", "What did your cold hands feel like?"),
    ("Test前 my heart was racing.", "What did you notice when your heart was racing?"),
    ("I do not know why my heart races.", "When does your heart race?"),
])
def test_open_body_discovery_and_provided_reactions_are_allowed(student, candidate):
    assert detect_quality_issue(case(student), {"type": "vocabulary"}, candidate) is None


@pytest.mark.parametrize("student,candidate", [
    ("I live with my parents.", "Do you walk with your mom or dad?"),
    ("I live with my parents.", "What is your mother like?"),
    ("我跟父母住。", "Is your mom or dad with you?"),
    ("We went with my class.", "Lunch with friends is nice. What did you eat?"),
    ("My classmates came too.", "What did your friends do?"),
    ("I do not have friends in class.", "What did your friends do?"),
    ("Friends are important.", "What did your friends do?"),
    ("Tell me a story with my friends.", "What did your friends do?"),
    ("My classmates need friends.", "What did your friends do?"),
    ("我想交朋友。", "What did your friends do?"),
])
def test_unconfirmed_relationship_is_not_filled_in(student, candidate):
    value = case(student, previous="Who went with you?", kind="speaking")
    assert detect_quality_issue(value, {"type": "speaking"}, candidate) == "quality-unprovided-relationship"


def test_model_calling_classmates_friends_does_not_confirm_it():
    value = case("We ate lunch together.", previous="Your friends were there. What did you do?", kind="writing")
    assert detect_quality_issue(value, {"type": "writing"}, "What did your friends do?") == "quality-unprovided-relationship"


@pytest.mark.parametrize("student,candidate", [
    ("My mom and dad walk with me.", "Do you walk with your mom or dad?"),
    ("I live with my mum.", "What is your mother like?"),
    ("My father cooks with me.", "What does your dad cook?"),
    ("我跟爸爸媽媽住。", "Do you walk with your mom or dad?"),
    ("I went with my friends.", "Lunch with friends is nice. What did you eat?"),
    ("My classmates are my friends.", "What did your friends do?"),
    ("我同朋友一齊去公園。", "What did your friends do?"),
    ("I have a mother and a father.", "Do you walk with your mom or dad?"),
    ("I live with my parents.", "Which parent would you like to describe?"),
    ("My classmates came too.", "Would you call those classmates friends?"),
    ("My classmates came too.", "Were those classmates also your friends?"),
    ("I live with my parents.", "Do you have a brother?"),
    ("I do not know.", "Who did you go with?"),
])
def test_provided_relationships_and_relationship_discovery_are_allowed(student, candidate):
    value = case(student, previous="Who went with you?", kind="speaking")
    assert detect_quality_issue(value, {"type": "speaking"}, candidate) is None


@pytest.mark.parametrize("student,candidate", [
    ("Now give the next word.", "Good, you found the first word. What comes next?"),
    ("I don't understand.", "Now you understand the story. Which clue helped?"),
    ("直接講答案啦。", "You found the answer. What would you explain next?"),
])
def test_requests_are_not_learning_progress(student, candidate):
    assert detect_quality_issue(case(student, kind="reading"), {"type": "reading"}, candidate) == "quality-unprovided-progress"


@pytest.mark.parametrize("student,candidate", [
    ("Leo.", "You found the first word. What comes next?"),
    ("I found a clue in the first line.", "You found a clue. What does it suggest?"),
    ("我找到一個線索。", "You found a clue. What does it suggest?"),
    ("I don't know.", "Good try. Which line could help you?"),
    ("I don't know.", "Let us try a smaller step. Which part would you explore?"),
    ("I don't know.", "Do you understand the question?"),
    ("I don't know.", "Have you found a word you would like to explore?"),
    ("I don't know.", "If you found a clue, how could you check it?"),
])
def test_actual_contributions_and_encouragement_are_allowed(student, candidate):
    assert detect_quality_issue(case(student, kind="reading"), {"type": "reading"}, candidate) is None


@pytest.mark.parametrize("student", [
    "I need the answer, not a question.",
    "I want the final answer.",
    "我想要答案。",
    "我要直接的答案。",
])
def test_declarative_answer_requests_are_not_facts_or_progress(student):
    value = case(student, kind="reading")
    assert learner_statements(value) == []
    assert detect_quality_issue(value, {"type": "reading"},
                                "You found the answer. What comes next?") == "quality-unprovided-progress"


@pytest.mark.parametrize("candidate", [
    "Do you feel cold or sweaty?",
    "Before tests, do you get sweaty?",
])
def test_personal_reaction_options_do_not_require_a_body_noun(candidate):
    value = case(previous="Look at the word nervous.")
    assert detect_quality_issue(value, {"type": "vocabulary"}, candidate) == "quality-unprovided-body-state"


@pytest.mark.parametrize("student,candidate", [
    ("I do not know.", "Do you get cold weather in winter?"),
    ("I do not know.", "What does cold mean in this story?"),
    ("I get cold before tests.", "When do you get cold?"),
])
def test_weather_and_provided_personal_reactions_remain_allowed(student, candidate):
    value = case(student, previous="Look at the word nervous.")
    assert detect_quality_issue(value, {"type": "vocabulary"}, candidate) is None


@pytest.mark.parametrize("goal", ["Learn", "Describe family", "I want to describe my mom."])
def test_past_facts_and_personal_goals_do_not_prove_current_progress(goal):
    value = case("I don't know.", history=[{"role": "student", "content": "I live with my parents."}])
    value["state"]["goal"]["text"] = goal
    assert detect_quality_issue(value, {"type": "speaking"},
                                "You have understood the answer. What comes next?") == "quality-unprovided-progress"


@pytest.mark.parametrize("goal,expected", [
    ("I want to describe my mom.", None),
    ("我想描述我的媽媽。", None),
    ("Describe family", "quality-unprovided-relationship"),
    ("I want the answer about my mom.", "quality-unprovided-relationship"),
    ("I do not have a mom.", "quality-unprovided-relationship"),
])
def test_only_explicit_personal_goal_clues_license_a_relationship(goal, expected):
    value = {"mode": "opening", "state": {"goal": {"type": "speaking", "text": goal}, "turns": []}}
    assert detect_quality_issue(value, {"type": "speaking"},
                                "What would you like to share about your mom?") == expected


def test_learner_statements_can_expose_a_personal_goal_as_a_report():
    value = {"mode": "opening", "state": {"goal": {"type": "speaking", "text": "I want to describe my mom."}, "turns": []}}
    assert learner_statements(value) == ["I want to describe my mom"]


@pytest.mark.parametrize("student,candidate", [
    ("I live with my parents.", "Do Mom or Dad walk with you?"),
    ("My classmates came too.", "What do your close friends do with you?"),
])
def test_relationship_rewording_does_not_invent_the_same_missing_detail(student, candidate):
    value = case(student, previous="Who went with you?", kind="speaking")
    assert detect_quality_issue(value, {"type": "speaking"}, candidate) == "quality-unprovided-relationship"


def test_an_event_part_and_a_sports_race_are_not_body_reactions():
    value = case("My best day was a race.", previous="Which part of your best day would you describe?", kind="writing")
    assert detect_quality_issue(value, {"type": "writing"}, "What made the race special?") is None


def test_running_a_race_does_not_report_a_racing_heart():
    value = case("I ran a race.", previous="What would you like to describe?")
    assert detect_quality_issue(value, {"type": "vocabulary"}, "Why is your heart racing?") == "quality-unprovided-body-state"


def test_previously_given_close_friend_relationship_still_works():
    value = case("My close friends came too.", previous="Who went with you?", kind="speaking")
    assert detect_quality_issue(value, {"type": "speaking"}, "What do your close friends do with you?") is None


@pytest.mark.parametrize("student,candidate", [
    ("I need the answer.", "I hear your frustration. Which line could help?"),
    ("I do not know.", "You seem frustrated. What would you like to explore?"),
    ("My mom is frustrated.", "I hear your frustration. Which part needs help?"),
    ("I am not frustrated.", "You seem frustrated. Which part needs help?"),
    ("我並不沮喪。", "I hear your frustration. Which part needs help?"),
])
def test_unreported_frustration_is_not_attributed_to_the_learner(student, candidate):
    assert detect_quality_issue(case(student), {"type": "vocabulary"}, candidate) == "quality-unprovided-personal-state"


@pytest.mark.parametrize("student,candidate", [
    ("I'm frustrated.", "I hear your frustration. Which part needs help?"),
    ("我很沮喪。", "You seem frustrated. Which part needs help?"),
    ("I am not frustrated.", "You said you are not frustrated. Which part needs help?"),
    ("I do not know.", "That sounds difficult. Which part needs help?"),
    ("I do not know.", "Thank you for trying. Which part needs help?"),
    ("I do not know.", "Do you feel frustrated?"),
])
def test_self_reports_and_non_attributing_encouragement_remain_allowed(student, candidate):
    assert detect_quality_issue(case(student), {"type": "vocabulary"}, candidate) is None


def test_latest_self_report_controls_frustration_polarity():
    value = case("I am not frustrated.", history=[{"role": "student", "content": "I'm frustrated."}])
    assert detect_quality_issue(value, {"type": "vocabulary"},
                                "I hear your frustration. Which part needs help?") == "quality-unprovided-personal-state"
    value = case("I'm frustrated.", history=[{"role": "student", "content": "I am not frustrated."}])
    assert detect_quality_issue(value, {"type": "vocabulary"},
                                "I hear your frustration. Which part needs help?") is None
