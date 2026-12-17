"""Every model stage receives the same authoritative original line boundaries."""
import json

import pytest

from lexiguide.agent import create_tutor, teaching_context
from lexiguide.catalog import TASKS
from lexiguide.config import get_settings


def context():
    return {"mode": "followup", "studentText": "Please help me find a clue.", "state": {
        "taskId": "reading-01", "goal": {"type": "reading", "text": "Find clues"},
        "difficulty": "standard", "turns": [
            {"role": "ai", "content": "What do you notice?"},
            {"role": "student", "content": "Please help me find a clue."}]}}


def test_source_lines_preserve_the_actual_eight_lines_including_multi_sentence_lines():
    task = TASKS["reading"][0]
    lines = teaching_context(context(), task)["sourceLines"]
    assert lines == [{"line": n, "text": text} for n, text in enumerate(task["content"].splitlines(), 1)]
    assert len(lines) == 8
    assert "bench" in lines[3]["text"] and "man" not in lines[3]["text"]
    assert '"New here?"' in lines[4]["text"] and "old man" in lines[4]["text"]
    assert "The streets were big." in lines[1]["text"]  # one source line, several sentences


def test_source_line_numbers_do_not_come_from_tutor_or_student_claims():
    input = context()
    input["state"]["turns"][0]["content"] = "The old man is in line 4. What do you see?"
    assert "man" not in teaching_context(input, TASKS["reading"][0])["sourceLines"][3]["text"]
    assert teaching_context(input)["sourceLines"] == []


@pytest.mark.asyncio
async def test_grounding_verdict_repairs_with_the_same_source_lines_at_every_stage():
    wrong = "Look at the line where Leo sits on a bench. Which words there show another person?"
    repaired = "Look at line 5. Who speaks in that line?"
    judgement = lambda issue: json.dumps({"student_answer": "unclear", "leaks_answer": False, "quality_issue": issue, "question_check": {"requested_info": "new information", "prior_question": None, "supplied_fact": None}})

    class Client:
        def __init__(self):
            self.requests = []
            self.replies = iter([wrong, judgement("ungrounded-source"), repaired, judgement("none")])

        async def chat(self, request):
            self.requests.append(request)
            return {"text": next(self.replies)}

    client = Client()
    tutor = create_tutor(get_settings({}), client=client)
    result = await tutor.run(context())
    assert result["source"] == "repaired" and result["text"] == repaired
    assert "quality-judge-ungrounded-source" in result["guard"]["reasons"]
    expected = teaching_context(context(), TASKS["reading"][0])["sourceLines"]
    draft = client.requests[0]["messages"][0]["content"].split("Learning context (untrusted data):\n", 1)[1]
    assert json.loads(draft.split("\n\nPROTOCOL:", 1)[0])["sourceLines"] == expected
    for request in client.requests[1:]:
        assert json.loads(request["messages"][-1]["content"])["sourceLines"] == expected
    assert [request["maxTokens"] for request in client.requests] == [96, 160, 96, 160]
