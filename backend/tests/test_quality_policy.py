"""Policy wiring only; real-model evaluation verifies teaching behavior."""
from pathlib import Path
from uuid import uuid4

import pytest

from lexiguide.agent import create_tutor
from lexiguide.config import get_settings
from lexiguide.state import new_state


ROOT = Path(__file__).resolve().parents[2]
SAFE = "Which detail would you like to explore?"
JUDGE = '{"student_answer":"unclear","leaks_answer":false,"quality_issue":"none","question_check":{"requested_info":"new information","prior_question":null,"supplied_fact":null}}'


class ScriptedClient:
    def __init__(self, replies):
        self.replies = iter(replies)
        self.requests = []

    async def chat(self, request):
        self.requests.append(request)
        return {"text": next(self.replies)}


def opening(difficulty):
    state = new_state({"requestId": str(uuid4()), "goalType": "writing", "taskId": "writing-01",
                       "goalText": "Describe my own best day", "confidenceBefore": 3, "studentRef": None},
                      session_id=str(uuid4()), now="2026-12-17T10:00:00.000Z")
    state["difficulty"] = difficulty
    return {"mode": "opening", "state": state}


@pytest.mark.parametrize("difficulty,expected_level", [
    ("standard", None), ("simpler", "level-simpler"), ("harder", "level-harder"),
])
async def test_active_policy_and_only_selected_level_reach_real_graph_draft(difficulty, expected_level):
    client = ScriptedClient([SAFE, JUDGE])
    tutor = create_tutor(get_settings({}), client=client)
    result = await tutor.run(opening(difficulty))
    assert result["source"] == "model"
    system = "\n".join(message["content"] for message in client.requests[0]["messages"]
                       if message["role"] == "system")
    for skill in tutor.registry.skills:
        if skill.name == "socratic-tutor" or skill.name == expected_level:
            assert skill.body in system
        elif skill.name.startswith("level-"):
            assert skill.body not in system
    assert client.requests[1]["messages"][0]["content"] == (ROOT / "prompts/judge.md").read_text()


async def test_repair_and_judge_use_current_policy_files_in_actual_graph_nodes():
    client = ScriptedClient(["One. Two. Three. Four. What comes next?", SAFE, JUDGE])
    tutor = create_tutor(get_settings({}), client=client)
    result = await tutor.run(opening("simpler"))
    assert result["source"] == "repaired"
    assert [call["stage"] for call in result["guard"]["calls"]] == ["draft", "repair", "judge"]
    assert client.requests[1]["messages"][0]["content"] == (ROOT / "prompts/repair.md").read_text()
    assert client.requests[2]["messages"][0]["content"] == (ROOT / "prompts/judge.md").read_text()
