import asyncio
from contextlib import AsyncExitStack
from dataclasses import replace
import time
from unittest.mock import patch

import bcrypt
import httpx
import pytest

from lexiguide.app import create_app
from lexiguide.config import get_settings
from lexiguide.team_auth import TeamGate, COOKIE, MARKER, REMEMBER, SESSION


ORIGIN = "https://team.test"
FORM = {"username": "team", "password": "test-password", "remember": True}


@pytest.fixture
def config(tmp_path):
    static = tmp_path / "static"
    static.mkdir()
    (static / "wade-demo.json").write_text("{}")
    (static / "index.html").write_text("<head></head><body>private demo</body>")
    return {"WADE_TEAM_ORIGIN": ORIGIN, "STATIC_DIR": str(static), "DATA_DIR": str(tmp_path / "data"),
            "WADE_TEAM_PASSWORD_HASH": bcrypt.hashpw(FORM["password"].encode(), bcrypt.gensalt(4)).decode()}


def test_team_settings_fail_closed(config):
    for key in ("WADE_TEAM_ORIGIN", "WADE_TEAM_PASSWORD_HASH"):
        with pytest.raises(ValueError):
            get_settings({k: v for k, v in config.items() if k != key})
    for invalid in ({"WADE_TEAM_ORIGIN": "http://localhost"}, {"WADE_TEAM_PASSWORD_HASH": "secret"},
                    {"NODE_ENV": "development"}):
        with pytest.raises(ValueError):
            get_settings(config | invalid)
    assert config["WADE_TEAM_PASSWORD_HASH"] not in repr(get_settings(config))


async def test_team_access_and_rate_limit(config):
    app = create_app(get_settings(config), limits={"team_login": 3})
    async with app.router.lifespan_context(app), httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url=ORIGIN) as client:
        page = await client.get("/")
        assert page.status_code == 200 and 'id="login-form"' in page.text and "private demo" not in page.text
        assert "no-store" in page.headers["cache-control"] and "frame-ancestors 'none'" in page.headers["content-security-policy"]
        for path in ("/api/health", "/wade-demo.json", "/api/sessions"):
            denied = await client.get(path)
            assert denied.status_code == 401 and denied.headers[MARKER] == "required"
            assert "www-authenticate" not in denied.headers
        login = "/api/team/login"
        assert (await client.post(login, json=FORM)).status_code == 403
        client.headers.update({"Origin": ORIGIN, "X-LexiGuide-Client": "web"})
        for changes in ({"username": "other"}, {"password": "wrong"}, {"password": "x" * 73}):
            failed = await client.post(login, json=FORM | changes)
            assert failed.status_code == 401 and "www-authenticate" not in failed.headers
            assert not client.cookies.get(COOKIE)
        limited = await client.post(login, json=FORM)
        assert limited.status_code == 429 and limited.headers["retry-after"] == "60"


async def test_four_teammates_can_sign_in_together_and_sign_out_independently(config):
    app = create_app(get_settings(config))
    async with app.router.lifespan_context(app), AsyncExitStack() as stack:
        clients = [await stack.enter_async_context(httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url=ORIGIN,
            headers={"X-LexiGuide-Client": "web", "Origin": ORIGIN})) for _ in range(4)]
        responses = await asyncio.gather(*(client.post("/api/team/login", json=FORM | {"remember": i != 3})
                                           for i, client in enumerate(clients)))
        assert [r.status_code for r in responses] == [200] * 4
        assert len({client.cookies[COOKIE] for client in clients}) == 4
        assert ["max-age=" in r.headers["set-cookie"].lower() for r in responses] == [True, True, True, False]
        assert all("private demo" in r.text for r in await asyncio.gather(*(c.get("/") for c in clients)))
        assert (await clients[0].post("/api/team/logout")).status_code == 200
        checks = await asyncio.gather(*(c.get("/api/health") for c in clients))
        assert [r.status_code for r in checks] == [401, 200, 200, 200]


async def test_team_cookie_rotation_logout_and_expiry(config):
    app = create_app(get_settings(config))
    async with app.router.lifespan_context(app), httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url=ORIGIN,
            headers={"X-LexiGuide-Client": "web", "Origin": ORIGIN}) as client:
        for remember, ttl in [(True, REMEMBER), (False, SESSION)]:
            login = await client.post("/api/team/login", json=FORM | {"remember": remember})
            cookie = login.headers["set-cookie"].lower()
            assert "httponly" in cookie and "secure" in cookie and "samesite=lax" in cookie
            assert ("max-age=604800" in cookie) == remember
            assert "private demo" in (await client.get("/")).text
            previous = client.cookies[COOKIE]
            with patch("lexiguide.team_auth.time.time", return_value=time.time() + ttl + 1):
                assert (await client.get("/api/health")).status_code == 401
            await client.post("/api/team/login", json=FORM)
            assert previous != client.cookies[COOKIE]
            old = {"Cookie": f"{COOKIE}={previous}"}
            assert (await client.get("/api/health", headers=old)).status_code == 401
            assert (await client.post("/api/team/logout", headers={"Origin": "https://other.test"})).status_code == 403
            assert (await client.get("/api/health")).status_code == 200
            assert (await client.post("/api/team/logout")).json() == {"ok": True}
            assert not client.cookies.get(COOKIE)


def test_session_storage_and_password_rotation(config, tmp_path):
    settings = replace(get_settings(config), data_dir=str(tmp_path))
    gate = TeamGate(settings)
    gate.initialize()
    token = gate.replace(None, REMEMBER)
    digest = gate._digest(token)
    assert token.encode() not in gate.db.read_bytes()
    assert gate.valid(digest)
    fresh = TeamGate(replace(settings, team_password_hash=bcrypt.hashpw(b"new", bcrypt.gensalt(4)).decode()))
    fresh.initialize()
    assert not fresh.valid(digest)
