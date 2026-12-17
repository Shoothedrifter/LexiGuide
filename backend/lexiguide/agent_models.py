"""LangChain provider adapter and one shared, bounded model pool per graph run."""
import asyncio
from dataclasses import dataclass
import math
import time
from urllib.parse import urljoin

from langchain_core.messages import convert_to_messages
from langchain_openai import ChatOpenAI
from openai import APIConnectionError, APIStatusError, APITimeoutError


class ModelError(Exception):
    def __init__(self, code, status=None):
        super().__init__(code)
        self.code = code
        self.status = status


class BudgetExhausted(Exception):
    pass


@dataclass
class ModelBudget:
    timeout_ms: int = 28000
    max_attempts: int = 6

    def __post_init__(self):
        self.deadline = time.monotonic() + self.timeout_ms / 1000
        self.attempts = 0
        self.retries = 0

    def remaining(self):
        return max(0, (self.deadline - time.monotonic()) * 1000)

    def remaining_attempts(self):
        return max(0, self.max_attempts - self.attempts)

    def acquire(self):
        if self.remaining() <= 0 or self.remaining_attempts() <= 0:
            raise BudgetExhausted()
        self.attempts += 1


def check_cancelled(input):
    signal = input.get("signal")
    if signal is not None and (getattr(signal, "aborted", False) or callable(getattr(signal, "is_set", None)) and signal.is_set()):
        raise asyncio.CancelledError()


class LangChainClient:
    def __init__(self, settings):
        self.settings = settings

    async def chat(self, request):
        settings = self.settings
        model = ChatOpenAI(
            api_key=settings.api_key,
            base_url=urljoin(settings.upstream.rstrip("/") + "/", "/v1/"),
            model=request["model"],
            temperature=request.get("temperature", 0.6),
            timeout=request["perCallTimeoutMs"] / 1000,
            max_retries=0,
            # New ChatOpenAI versions rename max_tokens to max_completion_tokens.
            # SiliconFlow's compatible API retains max_tokens, so put this
            # provider field in extra_body instead of the renamed model field.
            extra_body={"max_tokens": request.get("maxTokens", 300), "thinking": {"type": "disabled"}, "enable_thinking": False},
            use_responses_api=False,
        )
        runnable = model.bind_tools(request["tools"]) if request.get("tools") else model
        response = await runnable.ainvoke(convert_to_messages(request["messages"]))
        if response.invalid_tool_calls:
            raise ModelError("INVALID_RESPONSE")
        if not isinstance(response.content, str):
            raise ModelError("INVALID_RESPONSE")
        import json
        calls = [{"id": call["id"], "type": "function", "function": {"name": call["name"], "arguments": json.dumps(call["args"])}} for call in response.tool_calls]
        return {
            "text": response.content.strip(), "toolCalls": calls,
            "usage": response.usage_metadata or {}, "finishReason": response.response_metadata.get("finish_reason"),
        }


def classify_error(error):
    if isinstance(error, ModelError):
        return error
    if isinstance(error, (APITimeoutError, asyncio.TimeoutError)):
        return ModelError("TIMEOUT")
    if isinstance(error, APIStatusError):
        return ModelError("UPSTREAM", error.status_code)
    if isinstance(error, (APIConnectionError, OSError)):
        return ModelError("NETWORK")
    return None


def can_failover(error):
    return error.code != "UPSTREAM" or error.status in {408, 429} or isinstance(error.status, int) and 500 <= error.status <= 599 and error.status not in {501, 505}


def _temporarily_failed(call):
    return (call.get("errorCode") in {"TIMEOUT", "NETWORK"}
            or call.get("errorCode") == "UPSTREAM"
            and can_failover(ModelError("UPSTREAM", call.get("status"))))


class ModelRunner:
    def __init__(self, settings, client=None):
        self.settings = settings
        self.client = client or LangChainClient(settings)
        tutor = getattr(settings, "tutor_fallback_models", ()) or ()
        self.fallbacks = {
            "draft": tutor, "repair": tutor,
            "judge": getattr(settings, "judge_fallback_models", ()) or (),
            "material": getattr(settings, "material_tutor_fallback_models", ()) or (),
        }

    async def invoke(self, state, stage, request, accept=None):
        budget = state["budget"]
        input = state["input"]
        settings = self.settings
        candidates = list(dict.fromkeys([request["model"], *self.fallbacks[stage]]))
        # Health is derived solely from this turn's audit, never shared across
        # sessions or used to introduce a model outside the configured stage.
        latest = {call["model"]: call for call in state["calls"]}
        failed = {model for model in candidates if _temporarily_failed(latest.get(model, {}))}
        ordered = [model for model in candidates if model not in failed] + [model for model in candidates if model in failed]
        if ordered != candidates:
            state["reasons"].append(f"model-deprioritized:{stage}")
        candidates = ordered
        pool_mode = len(candidates) > 1 or getattr(settings, "model_attempt_timeout_ms", None) is not None
        reserve_ms = min(3000, int(state["request_budget_ms"] / 3)) if pool_mode and stage in {"draft", "repair"} else 0
        reserve_attempts = 1 if pool_mode and stage in {"draft", "repair"} else 0
        last_error = None
        for index, model in enumerate(candidates):
            while True:
                check_cancelled(input)
                left = min(len(candidates) - index, budget.remaining_attempts() - reserve_attempts)
                remaining = budget.remaining() - reserve_ms
                if left <= 0 or remaining < 1:
                    raise last_error or BudgetExhausted()
                limit = getattr(settings, "model_attempt_timeout_ms", None)
                timeout_ms = int(min(20000, limit or float("inf"), remaining / left if pool_mode else remaining))
                if timeout_ms < 1:
                    raise last_error or BudgetExhausted()
                budget.acquire()
                started = time.monotonic()
                reply = None
                error = None
                try:
                    call = dict(request, model=model, perCallTimeoutMs=timeout_ms)
                    if hasattr(self.client, "chat"):
                        operation = self.client.chat(call)
                    else:
                        operation = self.client.complete(call, timeout_ms=timeout_ms)
                    raw = await asyncio.wait_for(operation, timeout=timeout_ms / 1000)
                    check_cancelled(input)
                    if budget.remaining() <= 0:
                        raise BudgetExhausted()
                    reply = normalize_reply(raw)
                    if reply.get("finishReason") == "length" or accept and not accept(reply):
                        raise ModelError("INVALID_RESPONSE")
                except asyncio.CancelledError:
                    self._record(state, stage, model, started, reply, "ABORTED")
                    raise
                except Exception as cause:
                    classified = classify_error(cause)
                    code = classified.code if classified else "BUDGET_EXHAUSTED" if isinstance(cause, BudgetExhausted) else "UNKNOWN"
                    self._record(state, stage, model, started, reply, code, classified.status if classified else None)
                    error = classified or cause
                if error is None:
                    self._record(state, stage, model, started, reply)
                    if model != request["model"]:
                        state["reasons"].append(f"model-switch:{stage}")
                    return reply
                if not pool_mode and isinstance(error, ModelError) and (error.code == "NETWORK" or error.code == "UPSTREAM" and (error.status == 429 or (error.status or 0) >= 500)) and budget.retries < 1 and budget.remaining_attempts() and budget.remaining() > 100:
                    budget.retries += 1
                    await asyncio.sleep(0.1)
                    continue
                if not isinstance(error, ModelError) or not can_failover(error):
                    raise error
                last_error = error
                break
        raise last_error or BudgetExhausted()

    @staticmethod
    def _record(state, stage, model, started, reply=None, code=None, status=None):
        call = {"stage": stage, "model": model, "elapsedMs": max(0, (time.monotonic() - started) * 1000), "usage": reply.get("usage", {}) if reply else {}}
        if code:
            call["errorCode"] = code
            state["reasons"].append(f"model-error:{code}")
        if type(status) is int and 100 <= status <= 599:
            call["status"] = status
        state["calls"].append(call)


def normalize_reply(raw):
    if not isinstance(raw, dict):
        raise ModelError("INVALID_RESPONSE")
    text = raw.get("text", raw.get("content"))
    calls = raw.get("toolCalls", raw.get("tool_calls", []))
    if not isinstance(text, (str, type(None))) or not isinstance(calls, list):
        raise ModelError("INVALID_RESPONSE")
    for call in calls:
        if (not isinstance(call, dict) or not isinstance(call.get("id"), str) or call.get("type") != "function"
            or not isinstance(call.get("function"), dict) or not isinstance(call["function"].get("name"), str)
            or not isinstance(call["function"].get("arguments"), str)):
            raise ModelError("INVALID_RESPONSE")
    if not (text or "").strip() and not calls:
        raise ModelError("INVALID_RESPONSE")
    usage = raw.get("usage", {})
    usage = {key: value for key, value in usage.items() if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)} if isinstance(usage, dict) else {}
    return {"text": (text or "").strip(), "toolCalls": calls, "usage": usage, "finishReason": raw.get("finishReason")}
