"""Session transactions: one bounded graph invocation, then one atomic commit."""
from __future__ import annotations

import asyncio
import hashlib
import json
import time
from datetime import datetime, timezone
from typing import Any, Callable
from uuid import uuid4

from .errors import ApiError
from .state import apply_event, new_state, snapshot


def timestamp() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def digest(operation: str, session_id: str, payload: dict) -> str:
    value = {"operation": operation, "id": session_id,
             "payload": {k: v for k, v in payload.items() if k != "requestId"}}
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False,
                                    separators=(",", ":")).encode()).hexdigest()


def not_found() -> ApiError:
    return ApiError(404, "NOT_FOUND", "会话不存在或已过期")


def citations(material: dict | None) -> list[dict] | None:
    if material is None:
        return None
    values = [p["citation"] for p in material["passages"]]
    if material.get("instruction"):
        values.append(material["instruction"]["citation"])
    return values


class SessionService:
    def __init__(self, store: Any, tutor: Any, *, materials: Any = None,
                 session_cap_minutes: int = 20, max_turns: int = 60,
                 now: Callable[[], str] = timestamp, log: Callable | None = None):
        self.store, self.tutor, self.materials = store, tutor, materials
        self.session_cap_minutes, self.max_turns = session_cap_minutes, max_turns
        self.now, self.log = now, log or (lambda value: None)

    def emit(self, record: dict) -> None:
        try:
            self.log(record)
        except Exception:
            pass

    def response(self, state: dict, request_id: str | None = None) -> dict:
        result = {"session": snapshot(state, self.now())}
        if state.get("record"):
            result["record"] = state["record"]
        if request_id:
            receipt = next((r for r in state["receipts"] if r["requestId"] == request_id), None)
            result["requestStatus"] = ({"requestId": request_id,
                                       "committedVersion": receipt["committedVersion"]} if receipt else None)
        return result

    def check_access(self, state: dict, access: dict | None, write: bool = False) -> None:
        if not state.get("learningSource"):
            return
        owner = (access or {}).get("owner")
        if (not self.materials or not owner or state.get("materialOwnerId") != owner
                or not self.materials.session_available(owner, state["learningSource"])):
            raise not_found()
        if write:
            access["validate_write"]()

    async def get(self, session_id: str, request_id: str | None = None,
                  access: dict | None = None) -> dict:
        state = await self.store.get(session_id)
        if state is None:
            raise not_found()
        self.check_access(state, access)
        return self.response(state, request_id)

    async def recover_creation(self, request_id: str, access: dict | None = None) -> dict:
        owner = (access or {}).get("owner")
        if not owner or not self.materials:
            raise not_found()
        state = await self.store.find_by_creation_request_id(request_id, owner)
        if state is None:
            raise not_found()
        self.check_access(state, access)
        return self.response(state, request_id)

    async def create(self, data: dict, access: dict | None = None) -> dict:
        started = time.monotonic()
        owner = None
        if data.get("source"):
            owner = (access or {}).get("owner")
            if not self.materials or not owner:
                raise not_found()
            access["validate_write"]()

        async def transaction():
            payload_hash = digest("create", "", data)
            prior = await self.store.find_by_creation_request_id(data["requestId"], owner)
            if prior:
                self.check_access(prior, access)
                if prior["creationPayloadHash"] != payload_hash:
                    raise ApiError(409, "IDEMPOTENCY_CONFLICT", "请求标识已用于其他参数")
                self.emit({"event": "replay", "requestId": data["requestId"],
                           "sessionId": prior["sessionId"], "version": prior["version"]})
                return self.response(prior, data["requestId"])
            material = (await self.materials.load_session_evidence(owner, data["source"],
                        data.get("ocrReviewed") is True) if owner else None)
            state = new_state(data, session_id=str(uuid4()), now=self.now(),
                              time_cap_minutes=self.session_cap_minutes, max_turns=self.max_turns,
                              creation_payload_hash=payload_hash, material_owner_id=owner)
            reply = await self.tutor.run({"mode": "opening", "state": state, "material": material})
            event = {"type": "opening", "text": reply["text"], "source": reply["source"],
                     "guard": reply["guard"]}
            if material:
                event["citations"] = citations(material)
            state = apply_event(state, event, self.now())
            return await self.commit(state, "create", data["requestId"], payload_hash, started)

        lock = f"create:{owner}:{data['requestId']}" if owner else f"create:{data['requestId']}"
        return await self.store.with_lock(lock, transaction)

    async def execute(self, session_id: str, operation: str, data: dict,
                      access: dict | None = None) -> dict:
        started = time.monotonic()

        async def transaction():
            state = await self.store.get(session_id)
            if state is None:
                raise not_found()
            self.check_access(state, access, True)
            payload_hash = digest(operation, session_id, data)
            receipt = next((r for r in state["receipts"] if r["requestId"] == data["requestId"]), None)
            if receipt:
                if receipt["operation"] != operation or receipt["payloadHash"] != payload_hash:
                    raise ApiError(409, "IDEMPOTENCY_CONFLICT", "请求标识已用于其他参数")
                self.emit({"event": "replay", "requestId": data["requestId"],
                           "sessionId": session_id, "version": state["version"]})
                return self.response(state, data["requestId"])
            if state["phase"] == "done":
                raise ApiError(409, "INVALID_PHASE", "会话已经完成")
            if state["version"] != data["expectedVersion"]:
                raise ApiError(409, "VERSION_CONFLICT", "会话已更新，请重新读取", state["version"])
            now = self.now()
            if operation == "turns":
                if state["phase"] != "chat":
                    raise ApiError(409, "INVALID_PHASE", "当前阶段不能发言")
                hint = data.get("action") == "dont-understand"
                working = apply_event(state, {"type": "simplify"}, now) if hint else state
                student_text = "I don't understand." if hint else data["text"]
                context = {**working, "turns": [*working["turns"],
                           {"id": str(uuid4()), "role": "student", "content": student_text, "at": now}]}
                material = (await self.materials.load_session_evidence(
                    state["materialOwnerId"], state["learningSource"], True)
                    if state.get("learningSource") else None)
                reply = await self.tutor.run({"mode": "hint" if hint else "followup",
                                             "state": context, "studentText": student_text,
                                             "material": material})
                event = {"type": "turn", "studentText": student_text, "text": reply["text"],
                         "assessment": "unclear" if hint else reply["assessment"],
                         "source": reply["source"], "guard": reply["guard"]}
                if material:
                    event["citations"] = citations(material)
                next_state = apply_event(working, event, self.now())
            else:
                next_state = apply_event(state, {**data, "type": operation}, now)
            next_state["version"] = state["version"] + 1
            return await self.commit(next_state, operation, data["requestId"], payload_hash, started)

        return await self.store.with_lock(session_id, transaction)

    async def commit(self, state: dict, operation: str, request_id: str,
                     payload_hash: str, started: float) -> dict:
        at = self.now()
        next_state = {**state, "lastUpdatedAt": at, "receipts": [*state["receipts"],
                      {"requestId": request_id, "operation": operation, "payloadHash": payload_hash,
                       "committedVersion": state["version"], "at": at}]}

        async def save():
            await self.store.save(next_state)

        async def commit_once():
            if state.get("learningSource"):
                await self.materials.with_session_access(state["materialOwnerId"], state["learningSource"], save)
            else:
                await save()

        # Waiting for material/store locks remains cancellable. The store protects
        # only the atomic replacement after it has actually started writing.
        await commit_once()
        guard = next_state["guardLog"][-1] if operation in {"create", "turns"} and next_state["guardLog"] else None
        self.emit({"event": "committed", "at": at, "sessionId": state["sessionId"], "operation": operation,
                   "requestId": request_id, "version": state["version"],
                   "elapsedMs": round((time.monotonic() - started) * 1000),
                   **({"guard": {key: guard[key] for key in
                       ("source", "reasons", "attempts", "retries", "calls", "loadedSkills") if key in guard}} if guard else {})})
        return self.response(next_state, request_id)

    async def delete(self, session_id: str, access: dict | None = None) -> None:
        state = await self.store.get(session_id)
        if state:
            self.check_access(state, access, True)
        await self.store.delete(session_id)
