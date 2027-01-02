"""FastAPI transport preserving the browser's existing camelCase HTTP contract."""
from __future__ import annotations

import asyncio
import base64
import json
import re
import time
from contextlib import asynccontextmanager, suppress
from pathlib import Path
from typing import Any
from urllib.parse import urljoin

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response

from .config import get_settings
from .catalog import TASKS
from .errors import ApiError
from .evidence_reading import ReadingStore, reading_router
from .demo_classroom import DemoClassrooms, demo_router
from .service import SessionService

UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$", re.I)
TASK_IDS = {task["id"]: task["type"] for tasks in TASKS.values() for task in tasks}


def check(condition: Any, message: str = "请求参数不合法") -> None:
    if not condition:
        raise ApiError(400, "BAD_REQUEST", message)


def fields(data: dict, names: set[str]) -> None:
    check(set(data) <= names)


def valid_text(value: Any, empty: bool = False) -> bool:
    return isinstance(value, str) and len(value) <= 500 and (empty or bool(value.strip()))


def integer(value: Any, low: int, high: int) -> bool:
    return type(value) is int and low <= value <= high


def validate_create(data: dict) -> dict:
    from .contracts import is_material_session_source
    check(isinstance(data.get("requestId"), str) and UUID.fullmatch(data["requestId"]))
    check(valid_text(data.get("goalText")) and integer(data.get("confidenceBefore"), 1, 5))
    check("studentRef" in data and (data["studentRef"] is None or
          isinstance(data["studentRef"], str) and re.fullmatch(r"[a-zA-Z0-9_-]{1,100}", data["studentRef"])))
    base = {"requestId", "goalType", "goalText", "confidenceBefore", "studentRef"}
    if "source" in data:
        fields(data, base | {"source", "ocrReviewed"})
        check(data.get("goalType") == "reading" and is_material_session_source(data["source"]))
        check("ocrReviewed" not in data or data["ocrReviewed"] is True)
    else:
        fields(data, base | {"taskId"})
        check(isinstance(data.get("taskId"), str) and TASK_IDS.get(data["taskId"]) == data.get("goalType"))
    return data


def validate_operation(operation: str, data: dict) -> dict:
    check(isinstance(data.get("requestId"), str) and UUID.fullmatch(data["requestId"]))
    check(integer(data.get("expectedVersion"), 1, 2**53 - 1))
    base = {"requestId", "expectedVersion"}
    if operation == "turns":
        fields(data, base | {"text", "action"})
        check((valid_text(data.get("text")) and "action" not in data) or
              (data.get("action") == "dont-understand" and "text" not in data))
    elif operation == "reflection":
        fields(data, base | {"questionIndex", "answer"})
        check(integer(data.get("questionIndex"), 0, 2) and valid_text(data.get("answer"), True))
    elif operation == "finish":
        fields(data, base | {"confidenceAfter"})
        check(integer(data.get("confidenceAfter"), 1, 5))
    elif operation == "end":
        fields(data, base)
    else:
        raise ApiError(404, "NOT_FOUND", "接口不存在")
    return data


async def read_body(request: Request, limit: int) -> bytes:
    length = request.headers.get("content-length", "")
    if length.isdigit() and int(length) > limit:
        raise ApiError(413, "PAYLOAD_TOO_LARGE", "请求体超过上限")
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > limit:
            raise ApiError(413, "PAYLOAD_TOO_LARGE", "请求体超过上限")
    return bytes(body)


async def read_json(request: Request) -> dict:
    data = await read_body(request, 64 * 1024)
    try:
        value = json.loads(data)
        if not isinstance(value, dict):
            raise ValueError()
        return value
    except (ValueError, UnicodeError):
        raise ApiError(400, "BAD_REQUEST", "请求必须是 JSON 对象") from None


class RateLimits:
    def __init__(self, limits: dict | None = None, now=time.monotonic):
        self.limits = {"global": 300, "ip": 60, "create": 20, "session": 30,
                       "materialAccess": 20, "materialUpload": 12, "materialRead": 60, **(limits or {})}
        self.buckets: dict[str, tuple[int, float]] = {}
        self.now = now

    def take(self, kind: str, key: str):
        now = self.now()
        self.buckets = {k: v for k, v in self.buckets.items() if v[1] > now}
        bucket = f"{kind}:{key}"
        count, expires = self.buckets.get(bucket, (0, now + 60))
        if count + 1 > self.limits[kind]:
            raise ApiError(429, "RATE_LIMITED", "请求过于频繁，请稍后重试")
        self.buckets[bucket] = count + 1, expires


async def cancellable(request: Request, coroutine):
    """Cancel graph work on disconnect; the service protects an already-started commit."""
    task = asyncio.create_task(coroutine)

    async def watch():
        while not await request.is_disconnected():
            await asyncio.sleep(.1)

    watcher = asyncio.create_task(watch())
    try:
        async with asyncio.timeout(43):
            done, _ = await asyncio.wait({task, watcher}, return_when=asyncio.FIRST_COMPLETED)
            if task in done:
                return await task
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task
            raise ApiError(499, "BAD_REQUEST", "请求已断开")
    except TimeoutError:
        raise ApiError(504, "UPSTREAM_TIMEOUT", "请求超时") from None
    finally:
        watcher.cancel()
        with suppress(asyncio.CancelledError):
            await watcher
        if not task.done():
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task


def create_app(settings=None, *, store=None, tutor=None, materials=None,
               limits=None, log=None, voice_transport=None) -> FastAPI:
    settings = settings or get_settings()
    log = log or (lambda value: print(json.dumps(value, ensure_ascii=False), flush=True))
    if settings.profile == "pilot":
        from .pilot_app import create_pilot_app
        limiter = RateLimits({"global": 3000, "ip": 240, "session": 120, "create": 90,
                              "safety": 30, **(limits or {})})
        return create_pilot_app(settings, limiter, log)
    limiter = RateLimits({"team_login": 12, "team_total": 60, **(limits or {})})
    team = None
    if settings.team_origin:
        from .team_auth import TeamGate
        team = TeamGate(settings)

    @asynccontextmanager
    async def lifespan(app):
        from .agent import create_tutor
        from .store import FileSessionStore
        from .materials import MaterialService, initialize_material_storage, validate_material_origin
        runtime_store = store or FileSessionStore(settings.data_dir, retention_days=settings.retention_days)
        runtime_tutor = tutor or create_tutor(settings)
        static = Path(settings.static_dir).resolve() if settings.static_dir else None
        if static and not (static / "index.html").is_file():
            raise RuntimeError("静态入口不可用，请先运行 npm run build")
        await runtime_store.initialize()
        await runtime_store.ensure_private([Path("public"), *([static] if static else [])])
        if team:
            team.initialize()
        app.state.reading = ReadingStore(settings.data_dir, settings.retention_days)
        app.state.reading.initialize()
        app.state.demo = DemoClassrooms(settings.data_dir, settings.retention_days)
        app.state.demo.initialize()
        runtime_materials = materials
        if settings.material_origin:
            from .material_layout import MaterialLayoutAgent

            validate_material_origin(settings.material_origin, settings.host, settings.mode == "production")
            key = initialize_material_storage(settings.data_dir, settings.static_dir)
            runtime_materials = runtime_materials or MaterialService(
                settings.data_dir, max_bytes=settings.material_max_bytes,
                retention_days=settings.material_retention_days, tesseract_path=settings.tesseract_path,
                layout_agent=MaterialLayoutAgent(settings))
            await runtime_materials.initialize()
            app.state.signing_key = key
        app.state.materials = runtime_materials
        app.state.store = runtime_store
        app.state.tutor = runtime_tutor
        app.state.service = SessionService(runtime_store, runtime_tutor, materials=runtime_materials,
            session_cap_minutes=settings.session_cap_minutes, max_turns=settings.max_turns, log=log)
        await runtime_store.cleanup()

        async def cleanup():
            ticks = 0
            while True:
                await asyncio.sleep(60)
                try:
                    if runtime_materials:
                        await runtime_materials.cleanup()
                        await runtime_store.cleanup_unavailable_materials(runtime_materials.session_available)
                    ticks += 1
                    if ticks % (24 * 60) == 0:
                        app.state.demo.cleanup()
                        app.state.reading.cleanup()
                        await runtime_store.cleanup()
                except Exception:
                    log({"event": "cleanup_failed"})

        if runtime_materials:
            await runtime_store.cleanup_unavailable_materials(runtime_materials.session_available)
        timer = asyncio.create_task(cleanup())
        try:
            yield
        finally:
            timer.cancel()
            with suppress(asyncio.CancelledError):
                await timer
            if runtime_materials:
                await runtime_materials.close()
            close = getattr(runtime_tutor, "close", None)
            if close:
                await close()

    app = FastAPI(title="LexiGuide API", version="0.2.0", lifespan=lifespan,
                  docs_url=None, redoc_url=None, openapi_url=None)

    @app.exception_handler(ApiError)
    async def api_error(request, error):
        return JSONResponse(error.body(), status_code=error.status)

    def client_ip(request):
        if settings.trust_proxy and request.headers.get("x-forwarded-for"):
            return request.headers["x-forwarded-for"].split(",")[-1].strip()
        return request.client.host if request.client else "unknown"

    @app.middleware("http")
    async def protect(request: Request, call_next):
        try:
            if request.url.path.startswith("/api/"):
                ip = client_ip(request)
                request.state.ip = ip
                limiter.take("global", "all")
                limiter.take("ip", ip)
                if not (request.method == "GET" and request.url.path == "/api/health"):
                    if request.headers.get("x-lexiguide-client") != "web":
                        raise ApiError(403, "FORBIDDEN", "缺少客户端请求头")
            response = await call_next(request)
            if request.url.path.startswith("/api/"):
                response.headers.setdefault("cache-control", "no-store")
            response.headers["x-content-type-options"] = "nosniff"
            return response
        except ApiError as error:
            return JSONResponse(error.body(), status_code=error.status)
        except Exception:
            log({"event": "http_error", "path": request.url.path})
            return JSONResponse({"error": {"code": "INTERNAL_ERROR", "message": "服务暂时不可用"}}, status_code=500)

    if team:
        @app.middleware("http")
        async def require_team(request: Request, call_next):
            return await team.handle(request, call_next, limiter, client_ip(request), read_body)

    def access(request: Request):
        if not settings.material_origin or not request.app.state.materials:
            return None
        from .materials import material_owner

        def validate():
            if request.headers.get("origin") != settings.material_origin:
                raise ApiError(403, "FORBIDDEN", "材料写操作需要配置的同源请求")
        return {"owner": material_owner(request, request.app.state.signing_key), "validate_write": validate}

    @app.get("/api/health")
    async def health():
        return {"ok": True, "mode": "model" if settings.api_key else "template",
                **({"materials": True} if settings.material_origin else {}),
                **({"materialLayoutModel": True} if settings.material_origin and
                   settings.allow_material_layout_model and settings.api_key else {})}

    @app.get("/api/sessions")
    async def recover(request: Request):
        request_id = request.query_params.get("requestId", "")
        check(UUID.fullmatch(request_id))
        return await request.app.state.service.recover_creation(request_id, access(request))

    @app.post("/api/sessions")
    async def create_session(request: Request):
        limiter.take("create", request.state.ip)
        data = validate_create(await read_json(request))
        return JSONResponse(await cancellable(request,
            request.app.state.service.create(data, access(request))), status_code=200)

    @app.get("/api/sessions/{session_id}")
    async def get_session(session_id: str, request: Request):
        if not UUID.fullmatch(session_id):
            raise ApiError(404, "NOT_FOUND", "会话不存在或已过期")
        request_id = request.query_params.get("requestId")
        if request_id is not None:
            check(UUID.fullmatch(request_id))
        return await request.app.state.service.get(session_id, request_id, access(request))

    @app.delete("/api/sessions/{session_id}")
    async def delete_session(session_id: str, request: Request):
        if not UUID.fullmatch(session_id):
            raise ApiError(404, "NOT_FOUND", "会话不存在或已过期")
        await request.app.state.service.delete(session_id, access(request))
        return {"ok": True}

    @app.post("/api/sessions/{session_id}/{operation}")
    async def operate(session_id: str, operation: str, request: Request):
        if not UUID.fullmatch(session_id):
            raise ApiError(404, "NOT_FOUND", "会话不存在或已过期")
        data = validate_operation(operation, await read_json(request))
        current = await request.app.state.service.get(session_id, data["requestId"], access(request))
        if operation == "turns" and not current.get("requestStatus"):
            limiter.take("session", session_id)
        return await cancellable(request,
            request.app.state.service.execute(session_id, operation, data, access(request)))

    @app.post("/api/tts")
    @app.post("/api/asr")
    async def voice(request: Request):
        asr = request.url.path == "/api/asr"
        api_key = settings.api_key if asr else (settings.tts_api_key or settings.api_key)
        if not api_key:
            raise ApiError(502, "UPSTREAM_ERROR", "语音服务未配置")
        body = await read_body(request, 5 * 1024 * 1024 if asr else 64 * 1024)
        if not asr:
            try:
                payload = json.loads(body)
                check(isinstance(payload, dict) and valid_text(payload.get("input")))
            except (ValueError, UnicodeError):
                raise ApiError(400, "BAD_REQUEST", "语音文本须为 1–500 字符") from None
            model = "FunAudioLLM/CosyVoice2-0.5B"
            voice_id = payload.get("voice")
            refs = {
                f"{model}:claire": ("amber.mp3", "The lighthouse keeper watched the storm roll in across the harbor, and thought about everything he had left behind.", .96),
                f"{model}:bella": ("kathleen.mp3", "I followed the line of the proposed railroad, looking for chances. A combination of Canadian capital quickly organized and petitioned for the same privileges.", .92),
            }
            if payload.get("model") == model and isinstance(voice_id, str) and voice_id in refs:
                name, text, pace = refs[voice_id]
                audio_path = Path(__file__).parent / "assets/voices" / name
                payload["voice"] = ""
                payload["references"] = [{"audio": "data:audio/mpeg;base64," + base64.b64encode(audio_path.read_bytes()).decode(), "text": text}]
                speed = payload.get("speed", 1)
                if type(speed) in (int, float) and .25 <= speed <= 4:
                    payload["speed"] = max(.25, speed * pace)
            elif payload.get("model") == model and voice_id == f"{model}:diana":
                payload["voice"] = f"{model}:claire"
                payload.pop("references", None)
            body = json.dumps(payload).encode()
        suffix = "/v1/audio/transcriptions" if asr else "/v1/audio/speech"
        target = urljoin(settings.upstream, suffix)
        if request.url.query:
            target += "?" + request.url.query
        async def forward():
            try:
                async with asyncio.timeout(30):
                    async with httpx.AsyncClient(transport=voice_transport, timeout=30, trust_env=False) as client:
                        upstream = await client.post(target, content=body, headers={
                            "authorization": f"Bearer {api_key}",
                            "content-type": request.headers.get("content-type", "application/octet-stream")})
                headers = {k: v for k, v in upstream.headers.items()
                           if k.lower() in {"content-type", "content-disposition"}}
                return Response(upstream.content, status_code=upstream.status_code, headers=headers)
            except (TimeoutError, httpx.TimeoutException):
                raise ApiError(504, "UPSTREAM_TIMEOUT", "语音服务超时") from None
            except httpx.HTTPError:
                raise ApiError(502, "UPSTREAM_ERROR", "语音上游不可用") from None
        return await cancellable(request, forward())

    # The router resolves service/key at request time, after lifespan initialization.
    from .pack_catalog import pack_router
    app.include_router(pack_router())
    app.include_router(reading_router(read_json, limiter))
    app.include_router(demo_router(read_json, limiter))
    from .materials import create_material_router
    if settings.material_origin:
        app.include_router(create_material_router(
            lambda: app.state.materials, settings.material_origin,
            lambda: app.state.signing_key,
            on_deleted=lambda material_id: app.state.store.cleanup_unavailable_materials(
                app.state.materials.session_available, material_id=material_id), limiter=limiter))

    @app.api_route("/{path:path}", methods=["GET", "HEAD", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"])
    async def static_or_missing(path: str, request: Request):
        if path.startswith("api/"):
            raise ApiError(404, "NOT_FOUND", "接口不存在")
        if settings.static_dir and request.method in {"GET", "HEAD"}:
            root = Path(settings.static_dir).resolve()
            relative_path = "index.html" if path in {"", "materials", "materials/"} else path
            target = (root / relative_path).resolve()
            if target.is_relative_to(root) and target.is_file():
                if team and target == root / "index.html":
                    return HTMLResponse(team.index)
                return FileResponse(target)
        return Response(status_code=404)

    return app
