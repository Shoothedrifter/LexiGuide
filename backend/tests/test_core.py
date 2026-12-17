"""Behavioral contracts shared by the Python API, agent and file repository."""
from __future__ import annotations

import asyncio
from copy import deepcopy
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch
from uuid import uuid4

from lexiguide.config import get_settings, normalize_material_origin
from lexiguide.contracts import is_material_session_source, validate_session_state
from lexiguide.errors import ApiError
from lexiguide.state import REFLECTION_QUESTIONS, apply_event, new_state, snapshot
from lexiguide.store import FileSessionStore


START = "2026-12-17T10:00:00.000Z"


def make_state(**options):
    supplied = options.pop("input", {})
    return new_state(
        {"requestId": str(uuid4()), "studentRef": "learner", "goalType": "reading",
         "goalText": "Read a short paragraph", "taskId": "reading-main-idea",
         "confidenceBefore": 3, **supplied},
        session_id=str(uuid4()), now=START, **options,
    )


def material_source():
    return {"kind": "material", "materialId": str(uuid4()), "revision": 1,
            "pageNumber": 1, "segmentIds": ["paragraph-1"],
            "instructionSegmentId": "instruction-1"}


def opening(state):
    event = {"type": "opening", "text": "What is the main idea?", "source": "fallback",
             "guard": {"at": START, "source": "fallback", "reasons": ["offline"]}}
    if state.get("learningSource"):
        source = state["learningSource"]
        event["citations"] = [{"materialId": source["materialId"], "revision": 1,
                              "pageNumber": 1, "segmentId": segment_id, "order": index + 1}
                             for index, segment_id in enumerate(
                                 source["segmentIds"] + [source["instructionSegmentId"]])]
    return apply_event(state, event, START)


class SettingsTests(unittest.TestCase):
    def test_defaults_and_independent_model_pools(self):
        config = get_settings({})
        self.assertEqual(config.port, 3001)
        self.assertEqual(config.tutor_model, "Qwen/Qwen3.8-27B")
        self.assertEqual(config.tutor_fallback_models, ["deepseek-ai/DeepSeek-V4.1-Flash"])
        self.assertFalse(config.allow_material_model)
        self.assertIsNone(config.api_key)
        self.assertIsNone(get_settings({"NODE_ENV": "development"}).static_dir)
        self.assertEqual(get_settings({"TUTOR_MODEL": "first", "TUTOR_FALLBACK_MODELS": "second,second,first"}).tutor_fallback_models, ["second"])
        self.assertEqual(get_settings({"UPSTREAM": "http://localhost:9000"}).tutor_fallback_models, [])

    def test_invalid_configuration_fails_at_startup(self):
        for env in ({"PORT": "-1"}, {"PORT": "65536"}, {"PORT": ""},
                    {"MAX_TURNS": "1.5"}, {"TRUST_PROXY": "yes"},
                    {"UPSTREAM": "https://name:secret@example.com"},
                    {"MODEL_ATTEMPT_TIMEOUT_MS": "0"}, {"TUTOR_FALLBACK_MODELS": "a,,b"},
                    {"MATERIAL_MODEL_ENABLED": "yes"}, {"TURN_TIMEOUT_MS": "2000"}):
            with self.subTest(env=env), self.assertRaises(ValueError):
                get_settings(env)

    def test_material_origin_is_an_origin_with_safe_scheme(self):
        self.assertEqual(normalize_material_origin("http://127.0.0.1:8080/"), "http://127.0.0.1:8080")
        self.assertEqual(normalize_material_origin("https://example.com:443/"), "https://example.com")
        for value in ("http://example.com", "https://example.com/path", "https://example.com/?x=1", "https://a:b@example.com", "https://example.com/#fragment"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                normalize_material_origin(value)


class StateTests(unittest.TestCase):
    def test_reducer_is_immutable_and_service_owns_version(self):
        state = make_state()
        before = deepcopy(state)
        next_state = opening(state)
        self.assertEqual(state, before)
        self.assertEqual(next_state["version"], 1)
        self.assertEqual(next_state["receipts"], [])
        self.assertEqual(next_state["turns"][0]["id"], f"{state['sessionId']}:opening")

    def test_difficulty_requires_three_consecutive_assessments(self):
        state = opening(make_state())
        for assessment in ["correct", "correct", "unclear", "correct"]:
            state = apply_event(state, {"type": "turn", "studentText": "My answer", "text": "Next?", "source": "model", "assessment": assessment}, START)
        self.assertEqual((state["difficulty"], state["streak"]), ("harder", 0))
        for assessment in ["incorrect", "incorrect", "correct"]:
            state = apply_event(state, {"type": "turn", "studentText": "My answer", "text": "Next?", "source": "model", "assessment": assessment}, START)
        self.assertEqual(state["streak"], 1)
        self.assertEqual(apply_event(state, {"type": "simplify"}, START)["difficulty"], "standard")

    def test_max_turns_ends_chat_and_rejects_more_turns(self):
        state = opening(make_state(max_turns=1))
        event = {"type": "turn", "studentText": "Answer", "text": "Good.", "source": "model", "assessment": "correct"}
        state = apply_event(state, event, "2026-12-17T10:02:00.000Z")
        self.assertEqual(state["phase"], "reflection")
        with self.assertRaises(ApiError) as ctx:
            apply_event(state, event, START)
        self.assertEqual(ctx.exception.code, "INVALID_PHASE")

    def test_completion_duration_excludes_reflection_and_rounds_like_javascript(self):
        state = apply_event(opening(make_state()), {"type": "end"}, "2026-12-17T10:02:30.000Z")
        with self.assertRaises(ApiError):
            apply_event(state, {"type": "reflection", "questionIndex": 1, "answer": "x"}, START)
        for index in range(3):
            state = apply_event(state, {"type": "reflection", "questionIndex": index, "answer": "  Done  "}, START)
        state = apply_event(state, {"type": "finish", "confidenceAfter": 5}, "2026-12-17T11:00:00.000Z")
        self.assertEqual(state["record"]["duration"], 3)
        self.assertEqual(state["record"]["studentId"], "learner")
        self.assertEqual(state["reflections"][0]["question"], REFLECTION_QUESTIONS[0])
        self.assertEqual(state["reflections"][0]["answer"], "Done")
        validate_session_state(state)

    def test_snapshot_whitelists_internal_state_and_citations(self):
        state = opening(make_state(input={"source": material_source()}, material_owner_id=str(uuid4())))
        state["turns"][0]["assessment"] = "correct"
        state["turns"][0]["citations"][0]["privateText"] = "secret"
        public = snapshot(state, "2026-12-17T10:20:00.000Z")
        self.assertTrue(public["timeCapReached"])
        self.assertEqual(public["timeCapAt"], "2026-12-17T10:20:00.000Z")
        for key in ("guardLog", "receipts", "materialOwnerId", "creationPayloadHash"):
            self.assertNotIn(key, public)
        self.assertNotIn("assessment", public["turns"][0])
        self.assertNotIn("privateText", public["turns"][0]["citations"][0])
        self.assertEqual(public["source"], "fallback")

    def test_material_source_rejects_ambiguous_references(self):
        source = material_source()
        self.assertTrue(is_material_session_source(source))
        for invalid in ({**source, "segmentIds": ["a", "a"]},
                        {**source, "instructionSegmentId": "paragraph-1"},
                        {**source, "pageNumber": 11}, {**source, "revision": True},
                        {**source, "extra": "not accepted"}):
            self.assertFalse(is_material_session_source(invalid))

    def test_persistence_rejects_broken_schema_and_material_citations(self):
        state = opening(make_state(input={"source": material_source()}, material_owner_id=str(uuid4())))
        validate_session_state(state)
        for key, value in (("schemaVersion", 3), ("confidenceBefore", True),
                           ("phase", "done"), ("materialOwnerId", "invalid")):
            with self.subTest(key=key), self.assertRaises(ValueError):
                validate_session_state({**state, key: value})
        state["turns"][0]["citations"][0]["materialId"] = str(uuid4())
        with self.assertRaises(ValueError):
            validate_session_state(state)


class FileStoreTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.store = FileSessionStore(self.root)
        await self.store.initialize()

    async def test_round_trip_existing_json_restart_and_independent_reads(self):
        state = opening(make_state())
        path = self.root / "sessions" / f"{state['sessionId']}.json"
        path.write_text(json.dumps(state), encoding="utf-8")
        store = FileSessionStore(self.root)
        await store.initialize()
        found = await store.find_by_creation_request_id(state["creationRequestId"])
        self.assertEqual(found, state)
        found["turns"][0]["content"] = "changed in caller"
        self.assertEqual(await store.get(state["sessionId"]), state)

    async def test_material_creation_keys_are_owner_scoped(self):
        source = material_source()
        first = opening(make_state(input={"source": source}, material_owner_id=str(uuid4())))
        second = opening(make_state(input={"source": source, "requestId": first["creationRequestId"]}, material_owner_id=str(uuid4())))
        await self.store.save(first)
        await self.store.save(second)
        await self.store.initialize()
        self.assertIsNone(await self.store.find_by_creation_request_id(first["creationRequestId"]))
        self.assertEqual((await self.store.find_by_creation_request_id(first["creationRequestId"], first["materialOwnerId"]))["sessionId"], first["sessionId"])

    async def test_duplicate_creation_and_changed_material_source_are_rejected(self):
        state = opening(make_state())
        await self.store.save(state)
        duplicate = {**state, "sessionId": str(uuid4())}
        with self.assertRaises(ApiError) as ctx:
            await self.store.save(duplicate)
        self.assertEqual(ctx.exception.code, "IDEMPOTENCY_CONFLICT")
        with self.assertRaises(ValueError):
            await self.store.save({**state, "creationRequestId": str(uuid4())})

    async def test_atomic_replace_failure_preserves_previous_state_and_index(self):
        state = opening(make_state())
        await self.store.save(state)
        changed = {**state, "version": 2}
        with patch("lexiguide.store.os.replace", side_effect=OSError("disk unavailable")):
            with self.assertRaises(OSError):
                await self.store.save(changed)
        self.assertEqual(await self.store.get(state["sessionId"]), state)
        self.assertEqual(list((self.root / "sessions").glob("*.tmp")), [])

    async def test_cancelled_commit_still_finishes_and_releases_session_lock(self):
        state = opening(make_state())
        entered, release = threading.Event(), threading.Event()
        write = self.store._write_atomic

        def delayed_write(session_id, serialized):
            entered.set()
            release.wait(timeout=5)
            write(session_id, serialized)

        with patch.object(self.store, "_write_atomic", side_effect=delayed_write):
            running = asyncio.create_task(self.store.with_lock(state["sessionId"], lambda: self.store.save(state)))
            await asyncio.to_thread(entered.wait, 5)
            running.cancel()
            release.set()
            with self.assertRaises(asyncio.CancelledError):
                await running
        self.assertEqual(await self.store.find_by_creation_request_id(state["creationRequestId"]), state)
        await self.store.delete(state["sessionId"])

    async def test_overlapping_saves_cannot_publish_duplicate_creation_keys(self):
        first = opening(make_state())
        second = opening(make_state(input={"requestId": first["creationRequestId"]}))
        results = await asyncio.gather(self.store.save(first), self.store.save(second), return_exceptions=True)
        self.assertEqual(sum(isinstance(result, ApiError) for result in results), 1)
        restarted = FileSessionStore(self.root)
        await restarted.initialize()
        self.assertIsNotNone(await restarted.find_by_creation_request_id(first["creationRequestId"]))

    async def test_busy_lock_is_immediate_and_released_after_failure(self):
        entered, release = asyncio.Event(), asyncio.Event()
        async def hold():
            entered.set()
            await release.wait()
        running = asyncio.create_task(self.store.with_lock("key", hold))
        await entered.wait()
        with self.assertRaises(ApiError) as ctx:
            await self.store.with_lock("key", hold)
        self.assertEqual(ctx.exception.code, "SESSION_BUSY")
        release.set()
        await running
        async def fail():
            raise RuntimeError("test")
        with self.assertRaises(RuntimeError):
            await self.store.with_lock("key", fail)
        self.assertEqual(await self.store.with_lock("key", lambda: asyncio.sleep(0, result="ok")), "ok")

    async def test_corrupt_file_stops_initialization(self):
        (self.root / "sessions" / f"{uuid4()}.json").write_text("{broken", encoding="utf-8")
        with self.assertRaises(ValueError):
            await self.store.initialize()
        with self.assertRaises(RuntimeError):
            await self.store.get(str(uuid4()))

    async def test_cleanup_skips_locked_sessions_and_removes_creation_index(self):
        state = opening(make_state())
        await self.store.save(state)
        store = FileSessionStore(self.root, retention_days=1,
                                 now=lambda: datetime(2026, 12, 20, tzinfo=timezone.utc))
        await store.initialize()
        self.assertEqual(await store.with_lock(state["sessionId"], store.cleanup), 0)
        self.assertEqual(await store.cleanup(), 1)
        self.assertIsNone(await store.find_by_creation_request_id(state["creationRequestId"]))

    async def test_material_expiration_cleanup_keeps_available_owner(self):
        state = opening(make_state(input={"source": material_source()}, material_owner_id=str(uuid4())))
        await self.store.save(state)
        await self.store.cleanup_unavailable_materials(lambda owner, source: owner == state["materialOwnerId"])
        self.assertIsNotNone(await self.store.get(state["sessionId"]))
        await self.store.cleanup_unavailable_materials(lambda owner, source: False)
        self.assertIsNone(await self.store.get(state["sessionId"]))

    async def test_private_storage_path_and_uuid_guards(self):
        with self.assertRaises(ValueError):
            await self.store.ensure_private([self.root])
        await self.store.ensure_private([self.root / "public"])
        with self.assertRaises(ApiError):
            await self.store.get("../../secret")
        with self.assertRaises(ApiError):
            await self.store.delete("../../secret")
        directory = self.root / "sessions"
        self.assertEqual(directory.stat().st_mode & 0o777, 0o700)


if __name__ == "__main__":
    unittest.main()
