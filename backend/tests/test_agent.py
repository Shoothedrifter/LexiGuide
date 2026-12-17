import asyncio
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from lexiguide.agent import create_tutor
from lexiguide.agent_guard import detect_reading_answer_leak


ROOT = Path(__file__).resolve().parents[2]


def settings(**overrides):
    values = dict(api_key=None, upstream="https://api.siliconflow.cn", tutor_model="tutor", judge_model="judge", material_tutor_model="material", tutor_fallback_models=(), judge_fallback_models=(), material_tutor_fallback_models=(), model_attempt_timeout_ms=3500, turn_timeout_ms=30000, skills_dir=ROOT / "skills", prompts_dir=ROOT / "prompts", allow_material_model=True)
    return SimpleNamespace(**(values | overrides))


def turn(mode="opening", previous=None, student=None, **extra):
    turns = []
    if previous:
        turns.append({"role": "ai", "content": previous})
    if student:
        turns.append({"role": "student", "content": student})
    return {"mode": mode, "state": {"taskId": "reading-01", "goal": {"type": "reading", "text": "Understand the story"}, "difficulty": "standard", "turns": turns}, **extra}


class Client:
    def __init__(self, replies):
        self.replies = list(replies)
        self.requests = []

    async def chat(self, request):
        self.requests.append(request)
        reply = self.replies.pop(0)
        if isinstance(reply, BaseException):
            raise reply
        if isinstance(reply, str):
            reply = {"text": reply}
        return {"toolCalls": [], "usage": {}, "elapsedMs": 1, **reply}


SAFE = "Look at the opening sentence. Which words give you a clue?"
JUDGE = '{"student_answer":"correct","leaks_answer":false,"quality_issue":"none","question_check":{"requested_info":"new information","prior_question":null,"supplied_fact":null}}'


async def test_real_graph_runs_model_and_independent_judge():
    client = Client([SAFE, JUDGE])
    tutor = create_tutor(settings(), client=client)
    result = await tutor.run(turn("followup", "What happened first?", "He moved."))
    assert result["source"] == "model"
    assert result["assessment"] == "correct"
    assert [call["stage"] for call in result["guard"]["calls"]] == ["draft", "judge"]
    assert {"draft", "tools", "validate", "judge", "repair", "fallback"} <= set(tutor.graph.get_graph().nodes)


async def test_answer_guard_repairs_without_forwarding_disclosed_draft():
    client = Client(["Leo felt lost at first. What changed for him?", SAFE, JUDGE])
    result = await create_tutor(settings(), client=client).run(turn())
    assert result["source"] == "repaired"
    assert "reading-answer-disclosed" in result["guard"]["reasons"]
    repair = json.loads(client.requests[1]["messages"][1]["content"])
    assert "rejectedDraft" not in repair
    assert [r["model"] for r in client.requests] == ["tutor", "tutor", "judge"]


async def test_judge_rejection_has_one_repair_and_retains_first_assessment():
    client = Client([SAFE, '{"student_answer":"incorrect","leaks_answer":true,"quality_issue":"none","question_check":{"requested_info":"new information","prior_question":null,"supplied_fact":null}}', "Which detail helps explain your idea?", JUDGE])
    result = await create_tutor(settings(), client=client).run(turn("followup", "What happened first?", "He played."))
    assert result["source"] == "repaired"
    assert result["assessment"] == "incorrect"
    assert result["guard"]["attempts"] == 4


async def test_second_invalid_draft_fails_closed():
    client = Client(["Here is the answer.", "Still no question."])
    result = await create_tutor(settings(), client=client).run(turn())
    assert result["source"] == "fallback"
    assert "repair-failed" in result["guard"]["reasons"]
    assert len(client.requests) == 2


async def test_template_mode_never_calls_upstream():
    result = await create_tutor(settings()).run(turn())
    assert result["source"] == "fallback"
    assert result["guard"]["attempts"] == 0
    assert "template-mode" in result["guard"]["reasons"]


async def test_skill_tool_runs_between_draft_and_judge(tmp_path):
    skill = tmp_path / "scaffold-simpler"
    skill.mkdir()
    (skill / "SKILL.md").write_text("---\nname: scaffold-simpler\ndescription: Small steps\nphase: chat\nload: on-demand\ndifficulty: simpler\n---\nOffer one small clue.")
    client = Client([{"text": "", "toolCalls": [{"id": "call-1", "type": "function", "function": {"name": "load_skill", "arguments": '{"name":"scaffold-simpler"}'}}]}, SAFE, JUDGE])
    input = turn()
    input["state"]["difficulty"] = "simpler"
    tutor = create_tutor(settings(skills_dir=tmp_path), client=client)
    result = await tutor.run(input)
    assert result["source"] == "model"
    assert result["guard"]["loadedSkills"] == ["scaffold-simpler"]
    assert client.requests[1]["messages"][-1]["role"] == "tool"


MATERIAL = {"source": {}, "passages": [{"citation": {"materialId": "m-secret", "revision": 1, "pageNumber": 4, "segmentId": "s-secret", "order": 2}, "text": "Read every question. Do not skip question 3."}]}


async def test_material_model_can_only_select_local_question():
    client = Client(['{"question":2}'])
    result = await create_tutor(settings(), client=client).run(turn(material=MATERIAL))
    assert result["source"] == "model"
    assert result["text"] == "Which word names the action in the instruction?"
    serialized = json.dumps(client.requests)
    assert "m-secret" not in serialized and "s-secret" not in serialized
    assert result["guard"]["calls"][0]["stage"] == "material"


@pytest.mark.parametrize("reply", ['{"question":9}', '{"question":1,"answer":"skip 3"}', "Skip question 3. What next?"])
async def test_invalid_material_choice_is_never_displayed(reply):
    result = await create_tutor(settings(), client=Client([reply])).run(turn(material=MATERIAL))
    assert result["source"] == "fallback"
    assert result["text"] == "What does this instruction ask you to do?"


@pytest.mark.parametrize("candidate", ["Leo felt lost at first. What changed for him?", "What word tells us he is not scared?", "Leo is no longer frightened. Which line says so?", "He is more confident now. What changed for him?"])
def test_local_reading_guard_blocks_current_uncommitted_regressions(candidate):
    assert detect_reading_answer_leak(turn(), {"id": "reading-01", "type": "reading"}, candidate)


def test_reading_guard_allows_learner_supplied_fact():
    assert detect_reading_answer_leak(turn("followup", "How does Leo feel at first?", "I think he's lost."), {"id": "reading-01", "type": "reading"}, "You said Leo felt lost. Which words back that up?") is None


async def test_model_pool_fails_over_with_one_shared_attempt_budget():
    from lexiguide.agent_models import ModelError
    client = Client([ModelError("UPSTREAM", 503), SAFE, JUDGE])
    result = await create_tutor(settings(tutor_fallback_models=("backup",)), client=client).run(turn())
    assert result["source"] == "model"
    assert [call["model"] for call in result["guard"]["calls"]] == ["tutor", "backup", "judge"]
    assert result["guard"]["attempts"] == 3
    assert "model-switch:draft" in result["guard"]["reasons"]


async def test_authentication_errors_do_not_fan_out_to_backup_models():
    from lexiguide.agent_models import ModelError
    client = Client([ModelError("UPSTREAM", 401), SAFE])
    result = await create_tutor(settings(tutor_fallback_models=("backup",)), client=client).run(turn())
    assert result["source"] == "fallback"
    assert len(client.requests) == 1
    assert result["guard"]["calls"][0]["status"] == 401


async def test_pool_reserves_final_attempt_for_judge():
    from lexiguide.agent_models import ModelError
    client = Client([
        ModelError("UPSTREAM", 503), ModelError("UPSTREAM", 503), SAFE,
        '{"student_answer":"incorrect","leaks_answer":true,"quality_issue":"none","question_check":{"requested_info":"new information","prior_question":null,"supplied_fact":null}}',
        ModelError("UPSTREAM", 503), SAFE,
    ])
    result = await create_tutor(settings(tutor_fallback_models=("backup-1", "backup-2")), client=client).run(turn())
    assert result["source"] == "fallback"
    assert result["guard"]["attempts"] <= 6
    assert len(client.requests) == 5


async def test_upstream_error_text_never_enters_guard_audit():
    client = Client([RuntimeError("secret-key and private student text")])
    result = await create_tutor(settings(), client=client).run(turn())
    assert result["source"] == "fallback"
    assert "secret-key" not in json.dumps(result["guard"])
    assert "model-error:UNKNOWN" in result["guard"]["reasons"]


async def test_cancelled_call_never_returns_or_stores_a_fallback():
    client = Client([asyncio.CancelledError()])
    with pytest.raises(asyncio.CancelledError):
        await create_tutor(settings(), client=client).run(turn())


async def test_cancelled_before_run_makes_no_calls():
    signal = asyncio.Event()
    signal.set()
    client = Client([SAFE])
    with pytest.raises(asyncio.CancelledError):
        await create_tutor(settings(), client=client).run(turn(signal=signal))
    assert client.requests == []


async def test_malformed_judge_fails_closed_and_never_supplies_assessment():
    client = Client([SAFE, '{"student_answer":"correct","leaks_answer":false,"reason":"extra"}'])
    result = await create_tutor(settings(), client=client).run(turn("followup", "What happened?", "Something."))
    assert result["source"] == "fallback"
    assert result["assessment"] == "unclear"
    assert "model-error:INVALID_RESPONSE" in result["guard"]["reasons"]


async def test_material_pool_shares_short_budget_and_template_mode_makes_no_calls():
    from lexiguide.agent_models import ModelError
    client = Client([ModelError("UPSTREAM", 503), '{"question":1}'])
    result = await create_tutor(settings(material_tutor_fallback_models=("backup",)), client=client).run(turn(material=MATERIAL))
    assert result["source"] == "model"
    assert all(request["perCallTimeoutMs"] <= 3500 for request in client.requests)
    assert client.requests[0]["perCallTimeoutMs"] <= 3250
    disabled = Client([])
    result = await create_tutor(settings(allow_material_model=False), client=disabled).run(turn(material=MATERIAL))
    assert result["source"] == "fallback"
    assert disabled.requests == []


async def test_tool_loop_is_bounded_and_unknown_tool_cannot_read_a_file():
    tool_call = {"text": "", "toolCalls": [{"id": "read", "type": "function", "function": {"name": "read_file", "arguments": '{"name":"../../.env"}'}}]}
    client = Client([tool_call, tool_call, tool_call])
    result = await create_tutor(settings(), client=client).run(turn())
    assert result["source"] == "fallback"
    assert result["guard"]["attempts"] == 3
    assert result["guard"]["loadedSkills"] == []
    assert "tool-loop-limit" in result["guard"]["reasons"]
    assert "不允许" in client.requests[1]["messages"][-1]["content"]


async def test_compiled_graph_is_safe_to_share_between_sessions():
    class ConcurrentClient:
        async def chat(self, request):
            await asyncio.sleep(0)
            return {"text": JUDGE if request["model"] == "judge" else SAFE}
    tutor = create_tutor(settings(), client=ConcurrentClient())
    outputs = await asyncio.gather(*(tutor.run(turn()) for _ in range(8)))
    assert all(output["source"] == "model" and output["guard"]["attempts"] == 2 for output in outputs)
    assert len({id(output["guard"]["calls"]) for output in outputs}) == 8


async def test_langchain_adapter_keeps_openai_compatible_non_thinking_contract(monkeypatch):
    import lexiguide.agent_models as models
    from langchain_core.messages import AIMessage, SystemMessage
    capture = {}
    class FakeModel:
        def __init__(self, **kwargs):
            capture.update(kwargs)
        async def ainvoke(self, messages):
            assert isinstance(messages[0], SystemMessage)
            return AIMessage(content=SAFE, response_metadata={"finish_reason": "stop"}, usage_metadata={"input_tokens": 5, "output_tokens": 7, "total_tokens": 12})
    monkeypatch.setattr(models, "ChatOpenAI", FakeModel)
    client = models.LangChainClient(settings(api_key="test-key"))
    response = await client.chat({"model": "tutor", "messages": [{"role": "system", "content": "Guide"}], "perCallTimeoutMs": 1200, "maxTokens": 96, "temperature": 0.25})
    assert response["text"] == SAFE
    assert capture["base_url"] == "https://api.siliconflow.cn/v1/"
    assert capture["max_retries"] == 0
    assert capture["timeout"] == 1.2
    assert capture["extra_body"] == {"max_tokens": 96, "thinking": {"type": "disabled"}, "enable_thinking": False}


@pytest.mark.parametrize(("previous", "student", "candidate", "reason"), [
    ("Look at the first two lines. What feeling does Leo have?", "Tell me.", 'Look at the word “lost”. What does that mean?', "reading-answer-disclosed"),
    ("What is Leo feeling?", "Tell me.", "Did Leo feel lost?", "reading-answer-disclosed"),
    ("What is Leo feeling?", "Tell me.", "Which word in the story shows Leo’s worry?", "reading-answer-overhint"),
    ("Look at line two: which word shows Leo's feeling?", "Please tell me.", "The feeling word starts with L. What could it be?", "reading-answer-overhint"),
    ("How does Leo feel at first?", "Tell me.", "The feeling word starts with L. What could it be?", None),
    ("What changed for him?", "Give the answer.", "The story shows Leo finding a new routine. What does he do there now?", "reading-answer-disclosed"),
    ("What did Leo do on the bench?", "Tell me.", "He watched the birds. What can you picture?", "reading-answer-disclosed"),
    ("Look at the last sentence. How does Leo feel now?", "Tell me.", "Read the final line. What tells you how he feels now?", None),
    ("How does he feel now?", "Tell me.", "Is Leo not scared?", "reading-answer-disclosed"),
    ("How does he feel now?", "He was not scared at first.", "You noticed he is not afraid now. Which words back that up?", "reading-answer-disclosed"),
    ("How does he feel now?", "I think he is less scared now.", "You noticed he is not afraid now. Which words back that up?", "reading-answer-disclosed"),
    ("How does he feel now?", "I think he's no longer frightened.", "You noticed he is not afraid now. Which words back that up?", None),
    ("How does he feel now?", "He feels calmer.", "He is calmer. What shows that?", None),
    ("Look at the first line again. What did Leo do?", "Just give me the answer.", "Look at the first line for a clue about Leo's move. What change happened to Leo?", "reading-answer-disclosed"),
    ("What did Leo do last month?", "I think he moved.", "What words tell you when Leo's move happened?", None),
    ("What did Leo do last month?", "He moved.", "Where did Leo move?", None),
    ("What did Leo do last month?", "He moved.", "He moved to a new city. Where did he move?", "reading-answer-disclosed"),
])
def test_ported_current_reading_answer_guard_matrix(previous, student, candidate, reason):
    assert detect_reading_answer_leak(turn("followup", previous, student), {"id": "reading-01", "type": "reading"}, candidate) == reason


def _completion(content=SAFE, *, tool_calls=None):
    message = {"role": "assistant", "content": content}
    if tool_calls:
        message["tool_calls"] = tool_calls
    return {
        "id": "chat-test", "object": "chat.completion", "created": 1, "model": "tutor",
        "choices": [{"index": 0, "finish_reason": "tool_calls" if tool_calls else "stop", "message": message}],
        "usage": {"prompt_tokens": 5, "completion_tokens": 7, "total_tokens": 12},
    }


def _inject_transport(monkeypatch, client):
    import lexiguide.agent_models as models
    real_model = models.ChatOpenAI
    def factory(**kwargs):
        return real_model(**kwargs, http_async_client=client)
    monkeypatch.setattr(models, "ChatOpenAI", factory)


async def test_actual_langchain_http_request_keeps_siliconflow_wire_contract(monkeypatch):
    import httpx
    from lexiguide.agent_models import LangChainClient
    capture = []
    def handle(request):
        capture.append(request)
        return httpx.Response(200, json=_completion())
    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        _inject_transport(monkeypatch, client)
        response = await LangChainClient(settings(api_key="test-key", upstream="https://provider.example")).chat({
            "model": "Qwen/test", "messages": [{"role": "system", "content": "Guide only."}, {"role": "user", "content": "Begin."}],
            "perCallTimeoutMs": 1200, "maxTokens": 96, "temperature": 0.25, "enableThinking": False,
        })
    request = capture[0]
    body = json.loads(request.content)
    assert str(request.url) == "https://provider.example/v1/chat/completions"
    assert request.headers["authorization"] == "Bearer test-key"
    assert request.extensions["timeout"]["read"] == 1.2
    assert body["model"] == "Qwen/test" and body["temperature"] == 0.25
    assert body["max_tokens"] == 96
    assert "max_completion_tokens" not in body
    assert body["thinking"] == {"type": "disabled"}
    assert body["enable_thinking"] is False
    assert response["text"] == SAFE and response["usage"]["total_tokens"] == 12


async def test_actual_langchain_http_skill_tool_round_trip(monkeypatch):
    import httpx
    from lexiguide.agent_models import LangChainClient
    from lexiguide.agent import LOAD_SKILL
    captures = []
    call = {"id": "call-1", "type": "function", "function": {"name": "load_skill", "arguments": '{"name":"scaffold-simpler"}'}}
    def handle(request):
        captures.append(json.loads(request.content))
        return httpx.Response(200, json=_completion(None, tool_calls=[call]))
    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        _inject_transport(monkeypatch, client)
        response = await LangChainClient(settings(api_key="test-key")).chat({
            "model": "tutor", "messages": [{"role": "user", "content": "Begin."}], "tools": [LOAD_SKILL],
            "perCallTimeoutMs": 1000, "maxTokens": 96,
        })
    assert captures[0]["tools"] == [LOAD_SKILL]
    assert response["text"] == ""
    assert response["toolCalls"] == [{"id": "call-1", "type": "function", "function": {"name": "load_skill", "arguments": '{"name": "scaffold-simpler"}'}}]


@pytest.mark.parametrize(("status", "code"), [(401, "UPSTREAM"), (429, "UPSTREAM"), (503, "UPSTREAM")])
async def test_actual_langchain_http_errors_are_sanitized_and_not_retried(monkeypatch, status, code):
    import httpx
    calls = []
    def handle(request):
        calls.append(request)
        return httpx.Response(status, json={"error": {"message": "do-not-log-private-provider-body", "type": "server_error"}})
    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        _inject_transport(monkeypatch, client)
        result = await create_tutor(settings(api_key="test-key")).run(turn())
    assert result["source"] == "fallback"
    assert len(calls) == 1
    assert result["guard"]["calls"][0]["errorCode"] == code
    assert result["guard"]["calls"][0]["status"] == status
    assert "do-not-log" not in json.dumps(result["guard"])


async def test_actual_langchain_http_read_timeout_is_classified(monkeypatch):
    import httpx
    def handle(request):
        raise httpx.ReadTimeout("private-provider-address", request=request)
    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        _inject_transport(monkeypatch, client)
        result = await create_tutor(settings(api_key="test-key")).run(turn())
    assert result["source"] == "fallback"
    assert result["guard"]["calls"][0]["errorCode"] == "TIMEOUT"
    assert "private-provider-address" not in json.dumps(result["guard"])


async def test_actual_langchain_rejects_malformed_tool_arguments(monkeypatch):
    import httpx
    call = {"id": "call-1", "type": "function", "function": {"name": "load_skill", "arguments": "not-json"}}
    def handle(request):
        return httpx.Response(200, json=_completion(None, tool_calls=[call]))
    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        _inject_transport(monkeypatch, client)
        result = await create_tutor(settings(api_key="test-key")).run(turn())
    assert result["source"] == "fallback"
    assert result["guard"]["calls"][0]["errorCode"] == "INVALID_RESPONSE"
