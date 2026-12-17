"""Temporary failures only reorder this turn's existing stage-local candidates."""
from copy import deepcopy
from types import SimpleNamespace

import pytest

from lexiguide.agent_models import ModelBudget, ModelError, ModelRunner


def settings(**changes):
    return SimpleNamespace(**({"tutor_fallback_models": ["backup"],
        "judge_fallback_models": ["judge-backup"], "material_tutor_fallback_models": [],
        "model_attempt_timeout_ms": 3500} | changes))


def state(history=()):
    value = {"budget": ModelBudget(28000, 6), "input": {}, "request_budget_ms": 28000,
             "calls": deepcopy(list(history)), "reasons": []}
    for _ in history:
        value["budget"].acquire()
    return value


class Client:
    def __init__(self, replies):
        self.replies = list(replies)
        self.requests = []

    async def chat(self, request):
        self.requests.append(deepcopy(request))
        reply = self.replies.pop(0)
        if isinstance(reply, BaseException):
            raise reply
        return {"text": reply}


def request(model="primary"):
    return {"model": model, "messages": [{"role": "user", "content": "synthetic test"}], "maxTokens": 16}


@pytest.mark.asyncio
async def test_same_turn_repair_tries_healthy_backup_before_timed_out_primary_without_rewriting_trace():
    client = Client([ModelError("TIMEOUT"), "backup draft", "backup repair"])
    runner, turn = ModelRunner(settings(), client), state()
    draft_request, repair_request = request(), request()
    deadline = turn["budget"].deadline
    await runner.invoke(turn, "draft", draft_request)
    prior_calls = deepcopy(turn["calls"])
    reply = await runner.invoke(turn, "repair", repair_request)
    assert reply["text"] == "backup repair"
    assert [r["model"] for r in client.requests] == ["primary", "backup", "backup"]
    assert turn["calls"][:2] == prior_calls
    assert [r["stage"] for r in turn["calls"]] == ["draft", "draft", "repair"]
    assert draft_request == repair_request == request()
    assert "model-deprioritized:repair" in turn["reasons"]
    assert turn["budget"].deadline == deadline
    assert turn["budget"].max_attempts == 6 and turn["budget"].attempts == 3
    assert all(0 < r["perCallTimeoutMs"] <= 3500 for r in client.requests)


@pytest.mark.asyncio
async def test_deprioritized_primary_is_still_available_after_healthy_backup_fails():
    client = Client([ModelError("TIMEOUT"), "backup draft", ModelError("NETWORK"), "recovered primary repair"])
    runner, turn = ModelRunner(settings(), client), state()
    await runner.invoke(turn, "draft", request())
    reply = await runner.invoke(turn, "repair", request())
    assert reply["text"] == "recovered primary repair"
    assert [r["model"] for r in client.requests] == ["primary", "backup", "backup", "primary"]
    assert turn["budget"].attempts == 4 and turn["budget"].remaining_attempts() == 2


@pytest.mark.asyncio
async def test_judge_only_reorders_its_own_configured_pool_and_never_borrows_tutor_backup():
    client = Client([ModelError("TIMEOUT"), "backup draft", "judge-backup result"])
    runner, turn = ModelRunner(settings(), client), state()
    await runner.invoke(turn, "draft", request())
    reply = await runner.invoke(turn, "judge", request("primary"))
    assert reply["text"] == "judge-backup result"
    assert [r["model"] for r in client.requests] == ["primary", "backup", "judge-backup"]
    assert runner.fallbacks["judge"] == ["judge-backup"]


@pytest.mark.asyncio
async def test_new_turn_on_same_runner_restores_configured_primary_order():
    client = Client([ModelError("TIMEOUT"), "backup draft", "fresh primary draft"])
    runner, old_turn = ModelRunner(settings(), client), state()
    await runner.invoke(old_turn, "draft", request())
    old_calls = deepcopy(old_turn["calls"])
    new_turn = state()
    reply = await runner.invoke(new_turn, "draft", request())
    assert reply["text"] == "fresh primary draft"
    assert client.requests[-1]["model"] == "primary"
    assert old_turn["calls"] == old_calls
    assert not any(r.startswith("model-deprioritized:") for r in new_turn["reasons"])
    assert new_turn["budget"].attempts == 1


@pytest.mark.parametrize("code,status", [("TIMEOUT", None), ("NETWORK", None), ("UPSTREAM", 408),
    ("UPSTREAM", 429), ("UPSTREAM", 500), ("UPSTREAM", 502), ("UPSTREAM", 503), ("UPSTREAM", 504)])
@pytest.mark.asyncio
async def test_only_transient_latest_failures_move_existing_candidate_behind_healthy_candidate(code, status):
    call = {"stage": "draft", "model": "primary", "errorCode": code}
    if status is not None:
        call["status"] = status
    turn = state([call, {"stage": "draft", "model": "backup"}])
    client = Client(["healthy repair"])
    await ModelRunner(settings(), client).invoke(turn, "repair", request())
    assert client.requests[0]["model"] == "backup"
    assert "model-deprioritized:repair" in turn["reasons"]


@pytest.mark.parametrize("code,status", [("INVALID_RESPONSE", None), ("UPSTREAM", 401),
    ("UPSTREAM", 501), ("UPSTREAM", 505), ("UNKNOWN", None), ("ABORTED", None)])
@pytest.mark.asyncio
async def test_non_transient_record_does_not_change_configured_order(code, status):
    call = {"stage": "draft", "model": "primary", "errorCode": code}
    if status is not None:
        call["status"] = status
    turn, client = state([call, {"stage": "draft", "model": "backup"}]), Client(["primary repair"])
    await ModelRunner(settings(), client).invoke(turn, "repair", request())
    assert client.requests[0]["model"] == "primary"
    assert not any(r.startswith("model-deprioritized:") for r in turn["reasons"])


@pytest.mark.asyncio
async def test_later_success_for_same_model_clears_prior_transient_record():
    turn = state([{"stage": "draft", "model": "primary", "errorCode": "TIMEOUT"},
                  {"stage": "draft", "model": "primary"}])
    client = Client(["primary repair"])
    await ModelRunner(settings(), client).invoke(turn, "repair", request())
    assert client.requests[0]["model"] == "primary"
    assert not any(r.startswith("model-deprioritized:") for r in turn["reasons"])


@pytest.mark.asyncio
async def test_stable_partition_retains_both_failed_candidates_as_backstops_within_original_budget():
    turn = state([{"stage": "draft", "model": "primary", "errorCode": "TIMEOUT"},
                  {"stage": "draft", "model": "backup", "errorCode": "UPSTREAM", "status": 429}])
    client = Client([ModelError("NETWORK"), ModelError("NETWORK"), "last backup recovered"])
    runner = ModelRunner(settings(tutor_fallback_models=["backup", "third"]), client)
    reply = await runner.invoke(turn, "repair", request())
    assert reply["text"] == "last backup recovered"
    assert [r["model"] for r in client.requests] == ["third", "primary", "backup"]
    assert turn["budget"].max_attempts == 6 and turn["budget"].attempts == 5
    assert turn["budget"].remaining_attempts() == 1  # judge remains reserved


@pytest.mark.asyncio
async def test_when_all_candidates_are_temporarily_failed_original_relative_order_remains():
    turn = state([{"stage": "draft", "model": "primary", "errorCode": "TIMEOUT"},
                  {"stage": "draft", "model": "backup", "errorCode": "NETWORK"}])
    client = Client(["primary recovered"])
    await ModelRunner(settings(), client).invoke(turn, "repair", request())
    assert client.requests[0]["model"] == "primary"
    assert not any(r.startswith("model-deprioritized:") for r in turn["reasons"])
