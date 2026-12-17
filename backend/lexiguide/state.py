"""Pure session transitions; durable version and receipts belong to the service."""
from __future__ import annotations

from copy import deepcopy
from datetime import timedelta
import math
from typing import Any

from .contracts import MATERIAL_TASK_ID, iso_time, is_integer, parse_time
from .errors import ApiError


REFLECTION_QUESTIONS = (
    "What worked well for you today?",
    "What was difficult?",
    "What will you try differently next time?",
)
LEVELS = ("simpler", "standard", "harder")


def new_state(input: dict[str, Any], *, session_id: str, now: str,
              time_cap_minutes: int = 20, max_turns: int = 60,
              creation_payload_hash: str = "", material_owner_id: str | None = None) -> dict[str, Any]:
    source = input.get("source")
    if source and not material_owner_id:
        raise ValueError("缺少材料会话所有者")
    state = {
        "schemaVersion": 2 if source else 1, "sessionId": session_id, "version": 1,
        "creationRequestId": input["requestId"], "creationPayloadHash": creation_payload_hash,
        "studentRef": input["studentRef"], "phase": "chat",
        "goal": {"type": input["goalType"], "text": input["goalText"]},
        "taskId": MATERIAL_TASK_ID if source else input["taskId"],
        "confidenceBefore": input["confidenceBefore"], "confidenceAfter": None,
        "difficulty": "standard", "streak": 0, "turns": [], "guardLog": [],
        "reflections": [], "receipts": [], "record": None, "chatStartedAt": now,
        "chatEndedAt": None, "timeCapMinutes": time_cap_minutes,
        "maxTurns": max_turns, "lastUpdatedAt": now,
    }
    if source:
        state.update(learningSource=deepcopy(source), materialOwnerId=material_owner_id)
    return state


def adjust_difficulty(difficulty: str, streak: int, assessment: str) -> dict[str, Any]:
    if assessment == "unclear":
        return {"difficulty": difficulty, "streak": streak}
    if assessment not in ("correct", "incorrect"):
        raise ValueError("回答评估必须是 correct、incorrect 或 unclear")
    next_streak = max(streak, 0) + 1 if assessment == "correct" else min(streak, 0) - 1
    if abs(next_streak) < 3:
        return {"difficulty": difficulty, "streak": next_streak}
    level = max(0, min(2, LEVELS.index(difficulty) + (1 if next_streak > 0 else -1)))
    return {"difficulty": LEVELS[level], "streak": 0}


def simplify_difficulty(difficulty: str) -> str:
    return LEVELS[max(0, LEVELS.index(difficulty) - 1)]


def apply_event(state: dict[str, Any], event: dict[str, Any], now: str) -> dict[str, Any]:
    next_state = deepcopy(state)

    def require_phase(expected: str) -> None:
        if next_state["phase"] != expected:
            raise ApiError(409, "INVALID_PHASE", "当前阶段不能执行此操作", next_state["version"])

    def end() -> None:
        next_state["phase"] = "reflection"
        next_state["chatEndedAt"] = now

    def ai_turn(identifier: str, assessment: str | None = None) -> dict[str, Any]:
        turn = {"id": identifier, "role": "ai", "content": event["text"], "at": now,
                "source": event["source"]}
        if assessment is not None:
            turn["assessment"] = assessment
        if event.get("citations") is not None:
            turn["citations"] = deepcopy(event["citations"])
        return turn

    kind = event["type"]
    if kind == "opening":
        require_phase("chat")
        if next_state["turns"]:
            raise ApiError(409, "INVALID_PHASE", "会话已经开始", next_state["version"])
        next_state["turns"].append(ai_turn(f"{next_state['sessionId']}:opening"))
        if event.get("guard") is not None:
            next_state["guardLog"].append(deepcopy(event["guard"]))
    elif kind == "simplify":
        require_phase("chat")
        next_state["difficulty"] = simplify_difficulty(next_state["difficulty"])
        next_state["streak"] = 0
    elif kind == "turn":
        require_phase("chat")
        count = sum(turn["role"] == "student" for turn in next_state["turns"])
        if count >= next_state["maxTurns"]:
            raise ApiError(409, "INVALID_PHASE", "已达到会话轮次上限", next_state["version"])
        next_state["turns"].extend([
            {"id": f"{next_state['sessionId']}:student:{count}", "role": "student",
             "content": event["studentText"], "at": now},
            ai_turn(f"{next_state['sessionId']}:ai:{count}", event["assessment"]),
        ])
        next_state.update(adjust_difficulty(next_state["difficulty"], next_state["streak"], event["assessment"]))
        if event.get("guard") is not None:
            next_state["guardLog"].append(deepcopy(event["guard"]))
        if count + 1 >= next_state["maxTurns"]:
            end()
    elif kind == "end":
        require_phase("chat")
        end()
    elif kind == "reflection":
        require_phase("reflection")
        index = event["questionIndex"]
        if not is_integer(index, 0, len(REFLECTION_QUESTIONS) - 1) or index != len(next_state["reflections"]):
            raise ApiError(409, "REFLECTION_INDEX_CONFLICT", "反思题号已变化，请刷新后重试", next_state["version"])
        next_state["reflections"].append({"questionIndex": index, "question": REFLECTION_QUESTIONS[index], "answer": event["answer"].strip()})
    elif kind == "finish":
        require_phase("reflection")
        if len(next_state["reflections"]) != len(REFLECTION_QUESTIONS):
            raise ApiError(409, "INVALID_PHASE", "请先完成三道反思题", next_state["version"])
        confidence = event["confidenceAfter"]
        if not is_integer(confidence, 1, 5):
            raise ApiError(400, "BAD_REQUEST", "信心必须为 1–5")
        next_state["confidenceAfter"] = confidence
        next_state["phase"] = "done"
        started, ended = next_state["chatStartedAt"], next_state["chatEndedAt"]
        duration = max(1, math.floor((parse_time(ended) - parse_time(started)).total_seconds() / 60 + 0.5)) if started and ended else 20
        next_state["record"] = {
            "sessionId": next_state["sessionId"],
            "studentId": next_state["studentRef"] if next_state["studentRef"] is not None else next_state["sessionId"],
            "date": started or now, "goalType": next_state["goal"]["type"],
            "goalText": next_state["goal"]["text"], "duration": duration,
            "confidenceBefore": next_state["confidenceBefore"], "confidenceAfter": confidence,
            "difficulty": next_state["difficulty"], "completed": True,
        }
    else:
        raise ValueError(f"未知会话事件：{kind}")
    return next_state


def snapshot(state: dict[str, Any], now: str) -> dict[str, Any]:
    started = state["chatStartedAt"]
    cap = parse_time(started) + timedelta(minutes=state["timeCapMinutes"]) if started else None
    result = {key: deepcopy(state[key]) for key in (
        "sessionId", "studentRef", "version", "phase", "goal", "taskId",
        "confidenceBefore", "confidenceAfter", "difficulty", "reflections",
    )}
    if "learningSource" in state:
        result["learningSource"] = deepcopy(state["learningSource"])
    turns = []
    for turn in state["turns"]:
        public_turn = {key: turn[key] for key in ("id", "role", "content", "at")}
        if "citations" in turn:
            public_turn["citations"] = [{key: citation[key] for key in (
                "materialId", "revision", "pageNumber", "segmentId", "order"
            )} for citation in turn["citations"]]
        turns.append(public_turn)
    result.update(turns=turns, timeCapAt=iso_time(cap) if cap else None,
                  timeCapReached=cap is not None and parse_time(now) >= cap,
                  source=next((turn.get("source") for turn in reversed(state["turns"]) if turn["role"] == "ai"), None))
    return result


# Names retained for callers that mirror the TypeScript module terminology.
create_state = new_state
to_snapshot = snapshot
