"""Cookie gate for the shared Wade rehearsal only. No credentials in browser storage."""
from __future__ import annotations

import asyncio
from contextlib import closing
from hashlib import sha256
import json
from pathlib import Path
import re
import secrets
import sqlite3
import time

import bcrypt
from fastapi import Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse

from .errors import ApiError


COOKIE = "__Host-lexiguide_team"
MARKER = "X-LexiGuide-Team-Auth"
REMEMBER = 7 * 86400
SESSION = 12 * 3600
FILES = Path(__file__).parent
PUBLIC = {"/team-login.css": "team_login.css", "/team-login.js": "team_login.js"}
ENTRY = {"/", "/index.html", "/materials", "/materials/"}
LOGIN_CSP = ("default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self' data:; "
             "connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'")


class TeamGate:
    def __init__(self, settings):
        self.origin = settings.team_origin
        self.password_hash = settings.team_password_hash.encode("ascii")
        self.version = sha256(self.password_hash).digest()
        self.db = Path(settings.data_dir) / "team-sessions.sqlite3"
        self.workers = asyncio.Semaphore(2)
        self.page = (FILES / "team_login.html").read_text(encoding="utf-8")
        for filename in PUBLIC.values():
            if not (FILES / filename).is_file():
                raise RuntimeError("团队登录页面资源缺失")
        app_html = (Path(settings.static_dir) / "index.html").read_text(encoding="utf-8")
        if "<head>" not in app_html:
            raise RuntimeError("团队演示页面缺少 head")
        self.index = app_html.replace("<head>", '<head><meta name="lexiguide-team" content="enabled">', 1)

    def initialize(self):
        self.db.touch(mode=0o600, exist_ok=True)
        with closing(sqlite3.connect(self.db)) as conn, conn:
            conn.execute("CREATE TABLE IF NOT EXISTS sessions (digest BLOB PRIMARY KEY, "
                         "version BLOB NOT NULL, expires INTEGER NOT NULL)")
            self._prune(conn)

    def _prune(self, conn):
        conn.execute("DELETE FROM sessions WHERE expires <= ? OR version != ?", (int(time.time()), self.version))

    @staticmethod
    def _digest(token):
        if not token or not re.fullmatch(r"[A-Za-z0-9_-]{43}", token):
            return None
        return sha256(token.encode("ascii")).digest()

    def valid(self, digest):
        with closing(sqlite3.connect(self.db)) as conn:
            return conn.execute("SELECT 1 FROM sessions WHERE digest=? AND version=? AND expires>?",
                                (digest, self.version, int(time.time()))).fetchone() is not None

    def replace(self, previous, lifetime=None):
        with closing(sqlite3.connect(self.db)) as conn, conn:
            self._prune(conn)
            if previous:
                conn.execute("DELETE FROM sessions WHERE digest=?", (previous,))
            if lifetime:
                token = secrets.token_urlsafe(32)
                conn.execute("INSERT INTO sessions VALUES(?,?,?)",
                             (self._digest(token), self.version, int(time.time()) + lifetime))
                return token

    async def authenticate(self, request, previous, limiter, ip, read_body):
        if request.headers.get("origin") != self.origin or request.headers.get("x-lexiguide-client") != "web":
            raise ApiError(403, "FORBIDDEN", "请从团队登录页提交")
        response = JSONResponse({"ok": True})
        if request.url.path == "/api/team/logout":
            if previous:
                await asyncio.to_thread(self.replace, previous)
            response.delete_cookie(COOKIE, secure=True, httponly=True, samesite="lax")
            return response
        limiter.take("team_login", ip)
        limiter.take("team_total", "all")
        if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
            raise ApiError(400, "BAD_REQUEST", "请使用 JSON 提交登录信息")
        try:
            data = json.loads(await read_body(request, 2048))
            if (not isinstance(data, dict) or not isinstance(data.get("username"), str)
                    or not isinstance(data.get("password"), str) or type(data.get("remember")) is not bool):
                raise ValueError()
            password = data["password"].encode("utf-8")
        except (ValueError, RecursionError):
            raise ApiError(400, "BAD_REQUEST", "登录信息格式有误") from None
        # Let a team sign in together without running more than two bcrypt checks at once.
        try:
            async with asyncio.timeout(6):
                await self.workers.acquire()
        except TimeoutError:
            raise ApiError(429, "RATE_LIMITED", "请稍后再试") from None
        try:
            # bcrypt accepts a maximum of 72 bytes. Never silently truncate.
            valid = 0 < len(password) <= 72 and await asyncio.to_thread(bcrypt.checkpw, password, self.password_hash)
        finally:
            self.workers.release()
        if not valid or data["username"] != "team":
            raise ApiError(401, "INVALID_LOGIN", "用户名或密码错误，请检查后重试。")
        remember = data["remember"]
        token = await asyncio.to_thread(self.replace, previous, REMEMBER if remember else SESSION)
        response.set_cookie(COOKIE, token, max_age=REMEMBER if remember else None,
                            secure=True, httponly=True, samesite="lax")
        return response

    async def handle(self, request: Request, call_next, limiter, ip, read_body):
        path = request.url.path
        read = request.method in {"GET", "HEAD"}
        digest = self._digest(request.cookies.get(COOKIE))
        marker = "required"
        if read and path in PUBLIC:
            response = FileResponse(FILES / PUBLIC[path])
        elif request.method == "POST" and path in {"/api/team/login", "/api/team/logout"}:
            try:
                response = await self.authenticate(request, digest, limiter, ip, read_body)
                marker = "enabled"
            except ApiError as error:
                response = JSONResponse(error.body(), status_code=error.status)
                if error.status == 429:
                    response.headers["retry-after"] = "60"
        elif digest and await asyncio.to_thread(self.valid, digest):
            marker = "enabled"
            response = await call_next(request)
        elif read and path in ENTRY:
            response = HTMLResponse(self.page, headers={"Content-Security-Policy": LOGIN_CSP})
        else:
            response = JSONResponse(ApiError(401, "LOGIN_REQUIRED", "请先登录").body(), status_code=401)
        response.headers[MARKER] = marker
        response.headers["cache-control"] = "private, no-store"
        response.headers["referrer-policy"] = "no-referrer"
        response.headers["x-content-type-options"] = "nosniff"
        response.headers["x-frame-options"] = "DENY"
        return response
