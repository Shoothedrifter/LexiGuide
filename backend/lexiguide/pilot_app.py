"""Isolated pilot surface. No legacy sessions, demo links, providers or file-serving catch-all."""
import asyncio
import json
from contextlib import asynccontextmanager, suppress
from pathlib import Path
import re
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from starlette.datastructures import MutableHeaders
from starlette.middleware.authentication import AuthenticationMiddleware

from .access_policy import workspace_router
from .consents import consent_router
from .errors import ApiError
from .evidence_reading import ReadingStore
from .identity import RosterAuthentication, SessionCookie, auth_router
from .pilot_db import PilotDB
from .pilot_access import access_router
from .pilot_wechat import CALLBACK, wechat_router
from .measurement import measurement_router, review_router
from .assignments import assignment_router
from .daily_plan import daily_plan_router
from .teacher_reports import teacher_reports_router
from .family_reports import family_reports_router
from .activity_log import activity_router
from .learning_summary import summary_router
from .pack_catalog import pack_router
from .learner_profile import profile_router
from .skill_progress import support_router
from .pilot_reading import pilot_reading_router
from .data_rights import data_rights_router, cleanup_rights
from .pilot_materials import pilot_material_router


class PilotBoundary:
    """Keep the request and OCR in the same task, including cancellation."""
    def __init__(self, app, settings, limiter, log):
        self.app, self.settings, self.limiter, self.log = app, settings, limiter, log

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        request = Request(scope, receive)
        settings, limiter = self.settings, self.limiter
        started = False

        async def protected_send(message):
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
                MutableHeaders(scope=message).update({"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
                    "Referrer-Policy": "no-referrer", "Permissions-Policy": "microphone=(), camera=(), geolocation=()",
                    "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; "
                                               "object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"})
            await send(message)

        try:
            if request.headers.get("host", "").lower() != urlsplit(settings.pilot_origin).netloc.lower():
                raise ApiError(403, "FORBIDDEN", "Invalid host.")
            if request.url.path.startswith("/api/"):
                ip = request.client.host if request.client else "unknown"
                request.state.ip = ip
                if settings.pilot_access_mode == "rehearsal" and ip not in ("127.0.0.1", "::1"):
                    raise ApiError(403, "FORBIDDEN", "Rehearsal requires local access.")
                if (request.url.path.startswith("/api/auth/") and request.method == "POST"
                        and request.url.path not in ("/api/auth/logout", "/api/auth/session/renew")):
                    limiter.take("create", ip)
                callback = request.method == "GET" and request.url.path == CALLBACK
                if not callback and request.url.path != "/api/health" and request.headers.get("x-lexiguide-client") != "web":
                    raise ApiError(403, "FORBIDDEN", "Missing client header.")
                if request.method not in ("GET", "HEAD") and request.headers.get("origin") != settings.pilot_origin:
                    raise ApiError(403, "FORBIDDEN", "Invalid origin.")
            return await self.app(scope, receive, protected_send)
        except ApiError as error:
            response = JSONResponse(error.body(), status_code=error.status)
        except Exception:
            self.log({"event": "pilot_request_failed"})
            response = JSONResponse({"error": {"code": "INTERNAL_ERROR", "message": "Request failed."}}, status_code=500)
        if not started:
            await response(scope, receive, protected_send)


def create_pilot_app(settings, limiter, log):
    pilot = PilotDB(settings)
    root = Path(settings.static_dir) if settings.static_dir else None

    def cleanup():
        reading.cleanup()
        cleanup_rights(pilot)
        with pilot.transaction(write=True) as db:
            now = pilot.now_ms()
            db.execute("DELETE FROM registration_codes WHERE expires_ms<=?", (now,))
            db.execute("DELETE FROM wechat_flows WHERE expires_ms<=?", (now,))
            db.execute("DELETE FROM invitations WHERE expires_ms<=? OR used_ms IS NOT NULL", (now,))
            db.execute("DELETE FROM sessions WHERE expires_ms<=? OR revoked_ms IS NOT NULL", (now,))

    reading = ReadingStore(settings.data_dir, settings.retention_days, clock=lambda: pilot.now_ms(),
                           pilot_db=pilot, summary_days=settings.pilot_summary_days,
                           material_days=settings.material_retention_days)

    @asynccontextmanager
    async def lifespan(app):
        if root:
            try:
                marker = json.loads((root / "pilot.json").read_text(encoding="utf-8"))
            except (OSError, ValueError):
                marker = None
            if marker != {"profile": "pilot"} or not (root / "index.html").is_file():
                raise RuntimeError("Build the isolated pilot bundle before starting the pilot.")
        pilot.initialize()
        app.state.pilot = pilot
        app.state.reading = reading
        cleanup()

        async def periodic():
            while True:
                await asyncio.sleep(60)
                try:
                    cleanup()
                except Exception:
                    log({"event": "pilot_cleanup_failed"})

        timer = asyncio.create_task(periodic())
        try:
            yield
        finally:
            timer.cancel()
            with suppress(asyncio.CancelledError):
                await timer

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None, redirect_slashes=False)
    app.state.session_cookie = SessionCookie.for_settings(settings)
    app.add_middleware(AuthenticationMiddleware, backend=RosterAuthentication(limiter))

    @app.exception_handler(ApiError)
    async def failure(request, error):
        return JSONResponse(error.body(), status_code=error.status)

    app.add_middleware(PilotBoundary, settings=settings, limiter=limiter, log=log)

    @app.get("/api/health")
    async def health():
        return {"ok": True, "profile": "pilot", "mode": "template", "voice": False,
                "materialModes": {"photo": settings.pilot_material_mode, "pdf": False,
                                  "text": False, "remoteLayout": False}}

    app.include_router(access_router(pilot))
    app.include_router(wechat_router(pilot))

    # Keep the two rounds identical. Classroom, upload and other optional
    # modules are not part of the scoped reading exercise, even via deep links.
    if settings.pilot_access_mode == "legacy":
        from .extensions import modules
        for extension in modules():
            app.include_router(extension.router())
        for factory in (
            activity_router, summary_router, measurement_router, review_router, daily_plan_router,
            teacher_reports_router, family_reports_router, assignment_router, profile_router,
            support_router, pilot_material_router,
        ):
            app.include_router(factory())

    for factory in (pack_router, auth_router, consent_router, workspace_router, pilot_reading_router, data_rights_router):
        app.include_router(factory())

    if root:
        @app.get("/")
        async def index():
            return FileResponse(root / "index.html")

        @app.get("/assets/{name}")
        async def asset(name: str):
            path = (root / "assets" / name).resolve()
            if not re.fullmatch(r"[\w.-]+\.(js|css|svg|png|webp|woff2?)", name) or not path.is_relative_to(root / "assets") or not path.is_file():
                raise ApiError(404, "NOT_FOUND", "Not available.")
            return FileResponse(path)
    return app
