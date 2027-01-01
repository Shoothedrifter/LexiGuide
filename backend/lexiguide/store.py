"""Private, restart-safe JSON sessions with atomic commits and immediate locks.

The repository deliberately supports one API process. Per-session locks reject
overlapping writes rather than letting a slow model call queue stale requests.
"""
from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from copy import deepcopy
from datetime import datetime
import inspect
import json
import os
from pathlib import Path
import re
import time
from typing import Any, TypeVar
from uuid import uuid4

from .contracts import is_uuid, iso_time, parse_time, validate_session_state
from .errors import ApiError
from .retention import is_expired


T = TypeVar("T")
TEMPORARY_PATTERN = re.compile(r"^\.([0-9a-f-]+)\.([0-9a-f-]+)\.tmp$", re.I)


class FileSessionStore:
    def __init__(self, data_dir: str | Path, *, retention_days: int = 30,
                 now: Callable[[], str | datetime | int | float] | None = None) -> None:
        if type(retention_days) is not int or retention_days < 0:
            raise ValueError("retention_days 必须是非负整数")
        # Do not resolve the final component: ensure_private must detect symlinks.
        self.directory = Path(data_dir).resolve() / "sessions"
        self.retention_days = retention_days
        self.now = now or (lambda: time.time() * 1000)
        self._creation_index: dict[str, str] = {}
        self._material_sessions: dict[str, str] = {}
        self._locks: set[str] = set()
        self._mutation_lock = asyncio.Lock()
        self._ready = False

    def _path(self, session_id: str) -> Path:
        if not is_uuid(session_id):
            raise ApiError(400, "BAD_REQUEST", "会话标识必须是 UUID")
        return self.directory / f"{session_id}.json"

    def _check_ready(self) -> None:
        if not self._ready:
            raise RuntimeError("会话存储尚未初始化")

    @staticmethod
    def _creation_key(request_id: str, material_owner_id: str | None = None) -> str:
        return f"{material_owner_id}:{request_id}" if material_owner_id else request_id

    def _read_file(self, session_id: str) -> dict[str, Any] | None:
        path = self._path(session_id)
        try:
            if path.is_symlink():
                raise ValueError("会话文件不能使用符号链接")
            with path.open("r", encoding="utf-8") as stream:
                state = json.load(stream)
        except FileNotFoundError:
            return None
        validate_session_state(state)
        if state["sessionId"] != session_id:
            raise ValueError("会话文件名与内容标识不一致")
        return state

    async def ensure_private(self, public_directories: list[str | Path]) -> None:
        if self.directory.is_symlink():
            raise ValueError("会话目录不能使用符号链接")
        directory = self.directory.resolve()
        for name in public_directories:
            root = Path(name).resolve()
            if directory.is_relative_to(root) or root.is_relative_to(directory):
                raise ValueError("会话目录必须位于静态文件目录之外")

    async def initialize(self) -> None:
        self._ready = False

        def scan() -> tuple[dict[str, str], dict[str, str]]:
            if self.directory.is_symlink():
                raise ValueError("会话目录不能使用符号链接")
            self.directory.mkdir(parents=True, mode=0o700, exist_ok=True)
            if not os.access(self.directory, os.R_OK | os.W_OK):
                raise PermissionError("会话目录必须可读写")
            index: dict[str, str] = {}
            materials: dict[str, str] = {}
            for path in self.directory.iterdir():
                match = TEMPORARY_PATTERN.fullmatch(path.name)
                if match and all(is_uuid(part) for part in match.groups()):
                    path.unlink(missing_ok=True)
                    continue
                if path.suffix != ".json":
                    continue
                state = self._read_file(path.stem)
                if state is None:
                    continue
                key = self._creation_key(state["creationRequestId"], state.get("materialOwnerId"))
                if key in index:
                    raise ValueError(f"会话索引冲突：{path.name}")
                index[key] = state["sessionId"]
                if state.get("learningSource"):
                    materials[state["sessionId"]] = state["learningSource"]["materialId"]
            return index, materials

        self._creation_index, self._material_sessions = await asyncio.to_thread(scan)
        self._ready = True

    async def get(self, session_id: str) -> dict[str, Any] | None:
        self._check_ready()
        self._path(session_id)
        return await asyncio.to_thread(self._read_file, session_id)

    def _write_atomic(self, session_id: str, serialized: str) -> None:
        target = self._path(session_id)
        temporary = self.directory / f".{session_id}.{uuid4()}.tmp"
        try:
            descriptor = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(descriptor, "w", encoding="utf-8") as stream:
                stream.write(serialized)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temporary, target)
        finally:
            temporary.unlink(missing_ok=True)

    async def save(self, state: dict[str, Any]) -> None:
        self._check_ready()
        saved = deepcopy(state)
        validate_session_state(saved)
        async with self._mutation_lock:
            await self._save(saved)

    async def _save(self, saved: dict[str, Any]) -> None:
        session_id = saved["sessionId"]
        self._path(session_id)
        key = self._creation_key(saved["creationRequestId"], saved.get("materialOwnerId"))
        existing = self._creation_index.get(key)
        if existing is not None and existing != session_id:
            raise ApiError(409, "IDEMPOTENCY_CONFLICT", "创建请求已存在")
        previous = await self.get(session_id)
        if previous is not None and (
                key != self._creation_key(previous["creationRequestId"], previous.get("materialOwnerId"))
                or previous.get("learningSource") != saved.get("learningSource")):
            raise ValueError("不允许修改会话创建标识或材料来源")
        serialized = json.dumps(saved, ensure_ascii=False, separators=(",", ":"), allow_nan=False)

        async def commit() -> None:
            await asyncio.to_thread(self._write_atomic, session_id, serialized)
            self._creation_index[key] = session_id
            if saved.get("learningSource"):
                self._material_sessions[session_id] = saved["learningSource"]["materialId"]

        # A client disconnect must not interrupt a replacement already in progress.
        task = asyncio.create_task(commit())
        try:
            await asyncio.shield(task)
        except asyncio.CancelledError:
            await task
            raise

    async def find_by_creation_request_id(self, request_id: str,
                                          material_owner_id: str | None = None) -> dict[str, Any] | None:
        self._check_ready()
        session_id = self._creation_index.get(self._creation_key(request_id, material_owner_id))
        return await self.get(session_id) if session_id else None

    async def with_lock(self, key: str, function: Callable[[], Awaitable[T]]) -> T:
        if key in self._locks:
            raise ApiError(409, "SESSION_BUSY", "会话正在处理中，请稍后重试")
        self._locks.add(key)
        try:
            return await function()
        finally:
            self._locks.discard(key)

    async def _remove(self, session_id: str) -> None:
        async with self._mutation_lock:
            await self._remove_locked(session_id)

    async def _remove_locked(self, session_id: str) -> None:
        state = await self.get(session_id)
        await asyncio.to_thread(self._path(session_id).unlink, missing_ok=True)
        if state is not None:
            key = self._creation_key(state["creationRequestId"], state.get("materialOwnerId"))
            self._creation_index.pop(key, None)
        else:
            self._creation_index = {key: value for key, value in self._creation_index.items() if value != session_id}
        self._material_sessions.pop(session_id, None)

    async def delete(self, session_id: str) -> None:
        self._path(session_id)
        await self.with_lock(session_id, lambda: self._remove(session_id))

    async def cleanup_unavailable_materials(self, available: Callable[[str, dict[str, Any]], bool | Awaitable[bool]],
                                            material_id: str | None = None) -> None:
        self._check_ready()
        for session_id, source_id in list(self._material_sessions.items()):
            if (material_id and source_id != material_id) or session_id in self._locks:
                continue

            async def clean(identifier: str = session_id) -> None:
                state = await self.get(identifier)
                if state is None:
                    await self._remove(identifier)
                    return
                found = available(state["materialOwnerId"], state["learningSource"])
                if inspect.isawaitable(found):
                    found = await found
                if not found:
                    await self._remove(identifier)

            await self.with_lock(session_id, clean)

    async def cleanup(self) -> int:
        self._check_ready()
        if not self.retention_days:
            return 0
        now = round(parse_time(iso_time(self.now())).timestamp() * 1000)
        count = 0
        for session_id in set(self._creation_index.values()):
            if session_id in self._locks:
                continue

            async def clean(identifier: str = session_id) -> bool:
                state = await self.get(identifier)
                if state is not None and is_expired(round(parse_time(state["lastUpdatedAt"]).timestamp() * 1000), now, self.retention_days):
                    await self._remove(identifier)
                    return True
                return False

            count += await self.with_lock(session_id, clean)
        return count
