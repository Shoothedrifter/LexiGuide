"""Browser contract and transaction integration against the actual FastAPI app."""
import asyncio
import json
from contextlib import asynccontextmanager
from pathlib import Path
from uuid import uuid4

import httpx
import pytest

from lexiguide.app import create_app
from lexiguide.config import get_settings
from lexiguide.service import timestamp


class Tutor:
    metadata = {"mode": "template", "skillCount": 1}

    def __init__(self):
        self.calls = []
        self.entered = asyncio.Event()
        self.release = None

    async def run(self, value):
        self.calls.append(value)
        self.entered.set()
        if self.release is not None:
            await self.release.wait()
        return {"text": "What clues can you find?", "assessment": "correct", "source": "fallback",
                "guard": {"at": timestamp(), "source": "fallback", "reasons": [], "attempts": 0}}


@asynccontextmanager
async def running(tmp_path, *, tutor=None, env=None, **kwargs):
    settings = get_settings({"NODE_ENV": "development", "DATA_DIR": str(tmp_path), **(env or {})})
    tutor = tutor or Tutor()
    app = create_app(settings, tutor=tutor, log=lambda value: None, **kwargs)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                                    base_url="http://localhost", headers={"X-LexiGuide-Client": "web"}) as client:
            yield app, client, tutor


def creation(**changes):
    return {"requestId": str(uuid4()), "goalType": "reading", "goalText": "Find story clues",
            "taskId": "reading-01", "confidenceBefore": 3, "studentRef": None, **changes}


async def test_full_browser_session_and_atomic_receipts(tmp_path):
    async with running(tmp_path) as (app, client, tutor):
        data = creation()
        first = await client.post("/api/sessions", json=data)
        assert first.status_code == 200, first.text
        value = first.json()
        session = value["session"]
        session_id = session["sessionId"]
        assert session["version"] == 1 and len(session["turns"]) == 1
        assert "guardLog" not in session and "receipts" not in session and "creationPayloadHash" not in session
        replay = await client.post("/api/sessions", json=dict(reversed(list(data.items()))))
        assert replay.json() == value and len(tutor.calls) == 1
        conflict = await client.post("/api/sessions", json={**data, "goalText": "Other"})
        assert conflict.status_code == 409 and conflict.json()["error"]["code"] == "IDEMPOTENCY_CONFLICT"
        path = f"/api/sessions/{session_id}"
        request_id = str(uuid4())
        turn = {"requestId": request_id, "expectedVersion": 1, "text": "I found a clue."}
        result = await client.post(path + "/turns", json=turn)
        assert result.status_code == 200, result.text
        assert result.json()["session"]["version"] == 2
        assert (await client.post(path + "/turns", json=turn)).json() == result.json()
        assert len(tutor.calls) == 2
        stale = await client.post(path + "/end", json={"requestId": str(uuid4()), "expectedVersion": 1})
        assert stale.status_code == 409 and stale.json()["currentVersion"] == 2
        recovered = (await client.get(path, params={"requestId": request_id})).json()
        assert recovered["requestStatus"]["committedVersion"] == 2
        for index in range(2):
            await client.post(path + "/turns", json={"requestId": str(uuid4()),
                              "expectedVersion": index + 2, "text": "Another clue."})
        state = (await client.get(path)).json()["session"]
        assert state["difficulty"] == "harder"
        end = await client.post(path + "/end", json={"requestId": str(uuid4()), "expectedVersion": 4})
        assert end.json()["session"]["phase"] == "reflection"
        for index in range(3):
            reply = await client.post(path + "/reflection", json={"requestId": str(uuid4()),
                "expectedVersion": 5 + index, "questionIndex": index, "answer": "I tried."})
            assert reply.status_code == 200, reply.text
        finished = await client.post(path + "/finish", json={"requestId": str(uuid4()),
                                    "expectedVersion": 8, "confidenceAfter": 4})
        assert finished.status_code == 200, finished.text
        assert finished.json()["session"]["phase"] == "done"
        assert finished.json()["record"]["completed"] is True
        persisted = json.loads((tmp_path / "sessions" / f"{session_id}.json").read_text())
        assert persisted["version"] == len(persisted["receipts"]) == 9
        deleted = await client.delete(path)
        assert deleted.status_code == 200, deleted.text
        assert (await client.get(path)).status_code == 404


async def test_overlap_returns_busy_and_failed_tutor_does_not_commit(tmp_path):
    tutor = Tutor()
    tutor.release = asyncio.Event()
    async with running(tmp_path, tutor=tutor) as (app, client, _):
        data = creation()
        pending = asyncio.create_task(client.post("/api/sessions", json=data))
        await tutor.entered.wait()
        conflict = await client.post("/api/sessions", json=data)
        assert conflict.status_code == 409 and conflict.json()["error"]["code"] == "SESSION_BUSY"
        tutor.release.set()
        first = await pending
        session_id = first.json()["session"]["sessionId"]

        async def fail(value):
            raise RuntimeError("private diagnostic")
        tutor.run = fail
        response = await client.post(f"/api/sessions/{session_id}/turns", json={
            "requestId": str(uuid4()), "expectedVersion": 1, "text": "A clue."})
        assert response.status_code == 500 and "private diagnostic" not in response.text
        assert (await client.get(f"/api/sessions/{session_id}")).json()["session"]["version"] == 1


async def test_turn_limit_still_allows_receipt_replay_and_finishing(tmp_path):
    async with running(tmp_path, limits={"session": 1}) as (app, client, tutor):
        initial = (await client.post("/api/sessions", json=creation())).json()
        path = "/api/sessions/" + initial["session"]["sessionId"]
        data = {"requestId": str(uuid4()), "expectedVersion": 1, "text": "A clue."}
        first = await client.post(path + "/turns", json=data)
        assert first.status_code == 200
        assert (await client.post(path + "/turns", json=data)).json() == first.json()
        limited = await client.post(path + "/turns", json={**data, "requestId": str(uuid4()), "expectedVersion": 2})
        assert limited.status_code == 429
        end = await client.post(path + "/end", json={"requestId": str(uuid4()), "expectedVersion": 2})
        assert end.status_code == 200 and end.json()["session"]["phase"] == "reflection"


async def test_input_headers_unknown_routes_limits_and_private_paths(tmp_path):
    async with running(tmp_path) as (app, client, tutor):
        assert (await client.get("/api/health", headers={"X-LexiGuide-Client": ""})).status_code == 200
        assert (await client.post("/api/sessions", json=creation(), headers={"X-LexiGuide-Client": ""})).status_code == 403
        for extra in ({"unexpected": 1}, {"confidenceBefore": True}, {"taskId": "wrong"}, {"goalText": " "}):
            assert (await client.post("/api/sessions", json=creation(**extra))).status_code == 400
        assert (await client.post("/api/sessions", content="[]")).status_code == 400
        assert (await client.post("/api/sessions", content="x" * 65537)).status_code == 413
        assert (await client.post("/api/llm", json={})).status_code == 404
        assert (await client.get("/data/sessions/private.json")).status_code == 404
        assert not tutor.calls
    async with running(tmp_path / "limited", limits={"create": 1}) as (app, client, tutor):
        assert (await client.post("/api/sessions", json=creation())).status_code == 200
        assert (await client.post("/api/sessions", json=creation())).status_code == 429


async def test_material_source_owner_evidence_and_linked_deletion(tmp_path):
    async with running(tmp_path) as (app, client, tutor):
        assert (await client.post("/api/materials/access", headers={"Origin": "http://wrong.local"})).status_code == 403
        origin = {"Origin": "http://localhost:5273"}
        assert (await client.post("/api/materials/access", headers=origin)).status_code == 200

        async def parse(path, kind, on_page):
            page = {"pageNumber": 1, "status": "ready", "segments": [
                {"segmentId": "p1-s1", "order": 1, "text": "A cat sleeps near the window.",
                 "lang": "en", "sourceMethod": "text", "quality": "ready"}]}
            await on_page(page, 1)
            return {"pages": [page]}
        app.state.materials.parser = parse
        uploaded = await client.post("/api/materials", headers=origin, data={"requestId": str(uuid4())},
                                     files={"text": (None, "A cat sleeps near the window.")})
        assert uploaded.status_code == 202, uploaded.text
        material_id = uploaded.json()["materialId"]
        for _ in range(100):
            status = (await client.get(f"/api/materials/{material_id}")).json()
            if status["status"] not in {"queued", "processing"}:
                break
            await asyncio.sleep(.01)
        assert status["status"] == "ready", status
        source = {"kind": "material", "materialId": material_id, "revision": 1,
                  "pageNumber": 1, "segmentIds": ["p1-s1"]}
        data = creation(source=source)
        data.pop("taskId")
        created = await client.post("/api/sessions", headers=origin, json=data)
        assert created.status_code == 200, created.text
        session_id = created.json()["session"]["sessionId"]
        assert tutor.calls[-1]["material"]["passages"][0]["text"] == "A cat sleeps near the window."
        assert created.json()["session"]["turns"][0]["citations"][0]["segmentId"] == "p1-s1"
        recovered = await client.get("/api/sessions", params={"requestId": data["requestId"]})
        assert recovered.json()["session"]["sessionId"] == session_id
        unauthorized = await client.get(f"/api/sessions/{session_id}", headers={"Cookie": ""})
        assert unauthorized.status_code == 404
        denied = await client.post(f"/api/sessions/{session_id}/end", json={
            "requestId": str(uuid4()), "expectedVersion": 1})
        assert denied.status_code == 403
        removed = await client.delete(f"/api/materials/{material_id}", headers=origin)
        assert removed.status_code == 200, removed.text
        assert (await client.get(f"/api/sessions/{session_id}")).status_code == 404
        assert not (tmp_path / "sessions" / f"{session_id}.json").exists()


async def test_voice_forwards_only_required_headers_and_character_reference(tmp_path):
    captured = []
    def upstream(request):
        captured.append(request)
        return httpx.Response(200, content=b"audio", headers={"Content-Type": "audio/mpeg", "Set-Cookie": "bad=1", "Access-Control-Allow-Origin": "*"})
    async with running(tmp_path, env={"SILICONFLOW_API_KEY": "test-key", "UPSTREAM": "https://provider.test/base/path"},
                       voice_transport=httpx.MockTransport(upstream)) as (app, client, tutor):
        response = await client.post("/api/tts", json={"model": "FunAudioLLM/CosyVoice2-0.5B",
            "voice": "FunAudioLLM/CosyVoice2-0.5B:claire", "input": "Hello.", "speed": 1},
            headers={"Cookie": "private=secret", "Authorization": "Bearer browser", "X-Forwarded-For": "private"})
        assert response.status_code == 200 and response.content == b"audio"
        assert "set-cookie" not in response.headers and "access-control-allow-origin" not in response.headers
        request = captured[0]
        assert request.url.path == "/v1/audio/speech"
        assert request.headers["authorization"] == "Bearer test-key"
        assert not {"cookie", "x-forwarded-for", "x-lexiguide-client"} & set(request.headers)
        body = json.loads(request.content)
        assert body["voice"] == "" and body["speed"] == .96
        assert body["references"][0]["audio"].startswith("data:audio/mpeg;base64,")


async def test_tts_can_be_configured_in_template_mode_without_enabling_asr(tmp_path):
    captured = []

    def upstream(request):
        captured.append(request)
        return httpx.Response(200, content=b"audio", headers={"Content-Type": "audio/mpeg"})

    async with running(tmp_path, env={"SILICONFLOW_TTS_API_KEY": "tts-only-key"},
                       voice_transport=httpx.MockTransport(upstream)) as (_, client, _):
        assert (await client.get("/api/health")).json()["mode"] == "template"
        response = await client.post("/api/tts", json={"input": "Hello."})
        assert response.status_code == 200 and response.content == b"audio"
        assert (await client.post("/api/asr", content=b"audio")).status_code == 502
        assert [(request.url.path, request.headers["authorization"]) for request in captured] == [
            ("/v1/audio/speech", "Bearer tts-only-key"),
        ]


async def test_production_static_serving_handles_app_routes_and_rejects_symlink_escape(tmp_path):
    static = tmp_path / "dist"
    static.mkdir()
    (static / "index.html").write_text("<html>LexiGuide</html>")
    secret = tmp_path / "secret.txt"
    secret.write_text("private")
    (static / "escape.txt").symlink_to(secret)
    async with running(tmp_path / "private", env={"NODE_ENV": "production", "STATIC_DIR": str(static)}) as (app, client, tutor):
        for path in ("/", "/materials", "/materials/"):
            response = await client.get(path, params={"from": "demo"})
            assert response.status_code == 200
            assert response.text == "<html>LexiGuide</html>"
        assert (await client.get("/materials/missing")).status_code == 404
        assert (await client.get("/escape.txt")).status_code == 404


async def test_voice_disconnect_cancels_upstream_request(tmp_path, monkeypatch):
    from starlette.requests import Request
    entered, disconnected, cancelled = asyncio.Event(), asyncio.Event(), asyncio.Event()

    async def is_disconnected(self):
        return disconnected.is_set()

    async def upstream(request):
        entered.set()
        try:
            await asyncio.sleep(10)
        except asyncio.CancelledError:
            cancelled.set()
            raise
        raise AssertionError("上游请求应被取消")

    monkeypatch.setattr(Request, "is_disconnected", is_disconnected)
    async with running(tmp_path, env={"SILICONFLOW_API_KEY": "test-key"},
                       voice_transport=httpx.MockTransport(upstream)) as (app, client, tutor):
        pending = asyncio.create_task(client.post("/api/tts", json={"input": "Hello."}))
        await entered.wait()
        disconnected.set()
        response = await asyncio.wait_for(pending, 2)
        assert response.status_code == 499
        assert cancelled.is_set()


async def test_cancel_while_waiting_for_material_commit_does_not_write_receipt(tmp_path):
    from lexiguide.service import SessionService
    from lexiguide.state import new_state
    from lexiguide.store import FileSessionStore

    class Gate:
        def __init__(self):
            self.entered, self.release = asyncio.Event(), asyncio.Event()

        async def with_session_access(self, owner, source, save):
            self.entered.set()
            await self.release.wait()
            await save()

    store, gate = FileSessionStore(tmp_path), Gate()
    await store.initialize()
    data = creation(source={"kind": "material", "materialId": str(uuid4()),
                    "revision": 1, "pageNumber": 1, "segmentIds": ["p1-s1"]})
    data.pop("taskId")
    state = new_state(data, session_id=str(uuid4()), now=timestamp(),
                      creation_payload_hash="hash", material_owner_id=str(uuid4()))
    service = SessionService(store, Tutor(), materials=gate)
    task = asyncio.create_task(service.commit(state, "create", data["requestId"], "hash", 0))
    await gate.entered.wait()
    task.cancel()
    await asyncio.sleep(0)
    gate.release.set()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert await store.get(state["sessionId"]) is None
    assert await store.find_by_creation_request_id(data["requestId"], state["materialOwnerId"]) is None


async def test_wade_demo_blocks_materials_and_cloud_even_with_normal_credentials(tmp_path):
    env = {"VITE_WADE_DEMO": "1", "MATERIAL_ORIGIN": "http://localhost:5273",
           "MATERIAL_MODEL_ENABLED": "1", "MATERIAL_LAYOUT_MODEL_ENABLED": "1",
           "SILICONFLOW_API_KEY": "synthetic", "SILICONFLOW_TTS_API_KEY": "synthetic"}
    async with running(tmp_path, env=env) as (app, client, _):
        assert (await client.get("/api/health")).json() == {"ok": True, "mode": "template"}
        assert app.state.materials is None
        assert app.state.reading.path.is_relative_to(tmp_path / "wade-demo")
        for endpoint in ("/api/materials/access", "/api/materials"):
            response = await client.post(endpoint, headers={"origin": env["MATERIAL_ORIGIN"]}, content=b"synthetic")
            assert response.status_code == 404
        for endpoint in ("/api/tts", "/api/asr"):
            assert (await client.post(endpoint, json={})).status_code == 502
        assert (await client.post("/api/evidence-reading/open", json={"attempt": str(uuid4())})).status_code == 200


def test_wade_build_marker_is_enforced_even_without_runtime_flag(tmp_path):
    settings = {"STATIC_DIR": str(tmp_path), "SILICONFLOW_API_KEY": "synthetic",
                "MATERIAL_ORIGIN": "http://localhost:5273"}
    assert get_settings(settings).material_origin
    (tmp_path / "wade-demo.json").write_text('{"demo":true}')
    demo = get_settings(settings)
    assert demo.material_origin is None and demo.api_key is None


def test_demo_flag_cannot_start_with_an_ordinary_bundle(tmp_path):
    (tmp_path / "index.html").write_text("<main></main>")
    with pytest.raises(ValueError, match="VITE_WADE_DEMO"):
        get_settings({"VITE_WADE_DEMO": "1", "STATIC_DIR": str(tmp_path)})
