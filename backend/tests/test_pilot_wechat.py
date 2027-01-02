"""Exercise the real Pilot router and session machinery; only WeChat's HTTPS transport is simulated."""
import asyncio
from contextlib import AsyncExitStack
from dataclasses import replace
import logging
import os
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest

from lexiguide import pilot_wechat as wx
from lexiguide.app import create_app
from lexiguide.config import get_settings
from lexiguide.identity import COOKIE, issue_invitation
from lexiguide.pilot_admin import provision

ORIGIN = "https://school.example.org"
API = {"X-LexiGuide-Client": "web", "Origin": ORIGIN}
START = "/api/auth/wechat/start"
LINK = "/api/auth/wechat/link"
APP = "wx0123456789abcdef"
SECRET = "0" * 32
OPENID = "teacher-placeholder-openid"
TOKEN = "placeholder-access-token"


class Provider:
    def __init__(self):
        self.calls = []
        self.openid = OPENID

    def exchange(self, request):
        assert request.method == "GET" and str(request.url).split("?")[0] == wx.EXCHANGE
        query = dict(request.url.params)
        code = query.pop("code")
        assert query == {"appid": APP, "secret": SECRET, "grant_type": "authorization_code"}
        self.calls.append(code)
        if code == "deny":
            return httpx.Response(200, json={"errcode": 40029, "errmsg": "secret error detail"})
        if code == "redirect":
            return httpx.Response(302, headers={"Location": "https://elsewhere.invalid/"})
        if code == "timeout":
            raise httpx.ReadTimeout("secret error detail")
        if code == "garbage":
            return httpx.Response(200, text="invalid")
        return httpx.Response(200, json={"openid": self.openid, "access_token": TOKEN,
                                         "scope": "snsapi_base" if code == "wrong-scope" else "snsapi_login"})


@pytest.fixture
async def school(tmp_path, monkeypatch, round_database_url):
    provider = Provider()
    monkeypatch.setattr(wx, "_transport", lambda: httpx.MockTransport(provider.exchange))
    settings = get_settings({"APP_PROFILE": "pilot", "PILOT_ORIGIN": ORIGIN, "PILOT_SUMMARY_DAYS": "49",
                             "NODE_ENV": "development", "PILOT_ACCESS_MODE": "school",
                             "PILOT_DATABASE_URL": os.getenv("LEXIGUIDE_TEST_POSTGRES_URL") or "postgresql:///wx_test",
                             "WECHAT_APP_ID": APP, "WECHAT_APP_SECRET": SECRET,
                             "PILOT_IDENTITY_SOURCE": "school-roster", "DATA_DIR": str(tmp_path)})
    # Production requires PostgreSQL; offline unit runs use the same tables in
    # a temporary SQLite file. Integration runs get their own disposable schema.
    app = create_app(replace(settings, pilot_database_url=round_database_url))
    async with app.router.lifespan_context(app), AsyncExitStack() as stack:
        pilot = app.state.pilot
        pilot.now_ms = lambda: 1800000000000
        provision(pilot, {"schools": [
            {"id": "s1", "users": [{"role": r, "id": r} for r in ("teacher", "guardian", "student")]
             + [{"id": "unassigned", "role": "teacher"}],
             "classes": [{"id": "class1", "members": ["teacher", "student"]}], "guardians": [["guardian", "student"]]},
            {"id": "s2", "users": [{"role": "teacher", "id": "teacher2"}],
             "classes": [{"id": "class2", "members": ["teacher2"]}], "guardians": []},
        ]})

        async def browser():
            return await stack.enter_async_context(httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url=ORIGIN, follow_redirects=False))
        yield pilot, provider, await browser(), await browser()


async def start(client):
    response = await client.post(START, headers=API, json={})
    assert response.status_code == 200, response.text
    assert "no-store" in response.headers["cache-control"] and SECRET not in response.text
    cookie = response.headers["set-cookie"].lower()
    assert all(item in cookie for item in ("secure", "httponly", "samesite=lax", "path=/", "max-age=300"))
    url = urlsplit(response.json()["url"])
    # Simulate the sessionStorage value of the tab issuing this request.
    client.pairing = response.json()["pairing"]
    assert len(client.pairing) == 43 and client.pairing not in url.geturl()
    assert client.pairing not in response.headers["set-cookie"]
    assert url.geturl().split("?")[0] == wx.AUTHORIZE and url.fragment == "wechat_redirect"
    params = parse_qs(url.query)
    state, = params.pop("state")
    assert params == {"appid": [APP], "scope": ["snsapi_login"], "response_type": ["code"],
                      "redirect_uri": [ORIGIN + wx.CALLBACK]}
    assert len(state) >= 32 and state != client.cookies[wx.FLOW_COOKIE]
    return state


async def callback(client, state, *, code="accepted", target="link"):
    params = {"state": state}
    if code is not None:
        params["code"] = code
    response = await client.get(wx.CALLBACK, params=params)
    assert response.status_code == 303, response.text
    assert response.headers["location"] == ("/?wechat=" + target if target else "/")
    assert response.headers["referrer-policy"] == "no-referrer"
    assert "no-store" in response.headers["cache-control"]
    return response


async def link(client, code, status=200):
    response = await client.post(LINK, headers=API, json={"code": code, "pairing": getattr(client, "pairing", "")})
    assert response.status_code == status, response.text
    assert code not in response.text
    if status != 200:
        assert COOKIE not in client.cookies
    return response.json()


async def bind(pilot, client):
    await callback(client, await start(client))
    return await link(client, issue_invitation(pilot, "teacher"))


async def test_teacher_scan_link_return_and_logout(school, caplog):
    pilot, provider, client, second = school
    caplog.set_level(logging.INFO)
    assert (await client.get("/api/auth/options", headers=API)).json() == {"mode": "school", "providers": ["wechat"]}
    assert (await client.post(START, json={})).status_code == 403
    assert (await client.post(START, headers=API, json={"role": "teacher"})).status_code == 400
    code = issue_invitation(pilot, "teacher")
    assert (await client.post("/api/auth/redeem", headers=API, json={"code": code})).status_code == 401
    state = await start(client)
    nonce = client.cookies[wx.FLOW_COOKIE]
    with pilot.transaction() as db:
        stored = str(tuple(db.execute("SELECT * FROM wechat_flows").fetchone()))
        assert state not in stored and nonce not in stored and client.pairing not in stored
    await callback(client, state)
    assert client.cookies[wx.FLOW_COOKIE] != nonce
    assert (await client.get("/api/me", headers=API)).status_code == 401
    assert (await client.post(LINK, headers=API, json={
        "code": code, "pairing": client.pairing, "teacherId": "teacher2"})).status_code == 400
    await link(second, code, 401)
    user = await link(client, code)
    assert user == {"userId": "teacher", "roles": ["teacher"], "schoolId": "s1"}
    assert COOKIE in client.cookies and wx.FLOW_COOKIE not in client.cookies
    assert (await client.get("/api/me", headers=API)).json() == user
    assert [x["id"] for x in (await client.get("/api/pilot/workspace", headers=API)).json()["learners"]] == ["student"]
    with pilot.transaction() as db:
        stored = str(tuple(db.execute("SELECT * FROM wechat_teachers").fetchone()))
        assert not db.execute("SELECT 1 FROM wechat_flows").fetchone()
        assert all(value not in stored for value in (TOKEN, OPENID, SECRET, code))
    await callback(second, await start(second), target=None)
    assert (await second.get("/api/me", headers=API)).json() == user
    assert (await client.post("/api/auth/logout", headers=API, json={})).is_success
    assert (await client.get("/api/me", headers=API)).status_code == 401
    assert (await second.get("/api/me", headers=API)).is_success
    assert provider.calls == ["accepted", "accepted"]
    assert all(value not in caplog.text for value in (SECRET, TOKEN, OPENID, code))


async def test_old_tab_cannot_pair_with_a_new_scan_or_cancel_it(school):
    pilot, provider, browser, other = school
    await callback(browser, await start(browser))
    first_tab = browser.pairing
    first_code = issue_invitation(pilot, "teacher")
    # A second tab scans a different WeChat account in the same browser.
    provider.openid = "new-wechat-account"
    await callback(browser, await start(browser))
    cookie = browser.cookies[wx.FLOW_COOKIE]
    assert first_tab != browser.pairing
    for stale in [first_tab, None, "bad", 123]:
        result = await browser.post(LINK, headers=API, json={"code": first_code, "pairing": stale})
        assert result.status_code == 401 and "set-cookie" not in result.headers
        assert browser.cookies[wx.FLOW_COOKIE] == cookie
    assert (await browser.post(LINK, headers=API, json={"code": first_code})).status_code == 400
    with pilot.transaction() as db:
        assert not db.execute("SELECT 1 FROM wechat_teachers").fetchone()
        assert db.execute("SELECT count(*) FROM wechat_flows").fetchone()[0] == 1
    second_user = await link(browser, issue_invitation(pilot, "teacher2"))
    assert second_user["userId"] == "teacher2" and second_user["schoolId"] == "s2"
    # The original invitation was never consumed by the stale submission.
    provider.openid = OPENID
    await callback(other, await start(other))
    assert (await link(other, first_code))["userId"] == "teacher"


async def test_browser_state_single_use_cancel_expire_and_logout(school):
    pilot, provider, client, stranger = school
    state = await start(client)
    nonce = client.cookies[wx.FLOW_COOKIE]
    await callback(stranger, state, target="error")
    await callback(client, "e" * 48, target="error")
    await callback(client, state, code=None, target="cancelled")
    stranger.cookies.set(wx.FLOW_COOKIE, nonce)
    await callback(stranger, state, target="error")
    state = await start(client)
    pilot.now_ms = lambda: 1800000300000
    await callback(client, state, target="error")
    state = await start(client)
    nonce = client.cookies[wx.FLOW_COOKIE]
    assert (await client.post("/api/auth/logout", headers=API, json={})).is_success
    stranger.cookies.set(wx.FLOW_COOKIE, nonce)
    await callback(stranger, state, target="error")
    assert not provider.calls
    state = await start(client)
    stranger.cookies.set(wx.FLOW_COOKIE, client.cookies[wx.FLOW_COOKIE])
    await callback(client, state)
    await callback(stranger, state, target="error")
    assert provider.calls == ["accepted"]
    pilot.now_ms = lambda: 1800000600000
    await link(client, issue_invitation(pilot, "teacher"), 401)


async def test_exchange_errors_cannot_start_sessions_or_leak_details(school):
    pilot, provider, client, _ = school
    for code in ("deny", "redirect", "garbage", "wrong-scope", "timeout"):
        result = await callback(client, await start(client), code=code, target="error")
        assert "secret error detail" not in result.text and COOKIE not in client.cookies
        assert wx.FLOW_COOKIE not in client.cookies
    assert provider.calls == ["deny", "redirect", "garbage", "wrong-scope", "timeout"]
    with pilot.transaction() as db:
        assert not db.execute("SELECT 1 FROM sessions").fetchone()
        assert not db.execute("SELECT 1 FROM wechat_teachers").fetchone()


async def test_inflight_exchange_is_cancelled_by_logout_or_another_role(school, monkeypatch):
    pilot, provider, client, second = school
    await bind(pilot, client)
    await client.post("/api/auth/logout", headers=API, json={})
    for endpoint in ("/api/auth/logout", "/api/auth/redeem"):
        waiting, finish = asyncio.Event(), asyncio.Event()

        async def delayed(request):
            waiting.set()
            await finish.wait()
            return provider.exchange(request)

        monkeypatch.setattr(wx, "_transport", lambda: httpx.MockTransport(delayed))
        state = await start(client)
        second.cookies.clear()
        second.cookies.set(wx.FLOW_COOKIE, client.cookies[wx.FLOW_COOKIE])
        exchange = asyncio.create_task(callback(client, state, target="error"))
        await asyncio.wait_for(waiting.wait(), 2)
        try:
            # A duplicate callback cannot trigger a second provider exchange.
            await asyncio.wait_for(callback(second, state, target="error"), 2)
            data = {"code": issue_invitation(pilot, "student"), "username": "student"} if endpoint.endswith("redeem") else {}
            assert (await second.post(endpoint, headers=API, json=data)).is_success
        finally:
            finish.set()
        result = await asyncio.wait_for(exchange, 2)
        assert "set-cookie" not in result.headers
        assert (await client.get("/api/me", headers=API)).status_code == 401
    assert provider.calls == ["accepted"] * 3


@pytest.mark.parametrize("mode", ["legacy", "rehearsal"])
async def test_wechat_provider_never_installed_for_local_or_legacy_profiles(pilot_factory, mode):
    async with pilot_factory(PILOT_ACCESS_MODE=mode) as env:
        browser = await env.anonymous()
        assert (await browser.post(START, json={})).status_code == 404
        assert (await browser.get(wx.CALLBACK)).status_code == 404
        assert (await browser.post(LINK, json={"code": "x"})).status_code == 404


async def test_scoped_school_code_and_link_replay(school):
    pilot, provider, client, other = school
    for account in ("student", "guardian", "unassigned"):
        await callback(client, await start(client))
        await link(client, issue_invitation(pilot, account), 401)
        await link(client, issue_invitation(pilot, "teacher"), 401)
    obsolete = issue_invitation(pilot, "teacher")
    current = issue_invitation(pilot, "teacher")
    await callback(client, await start(client))
    await link(client, obsolete, 401)
    await callback(client, await start(client))
    other.cookies.set(wx.FLOW_COOKIE, client.cookies[wx.FLOW_COOKIE])
    other.pairing = client.pairing
    await link(client, current)
    await link(other, issue_invitation(pilot, "teacher2"), 401)
    provider.openid = "other-openid"
    await callback(client, "0" * 48, target="error")
    other.cookies.clear()
    await callback(other, await start(other))
    await link(other, issue_invitation(pilot, "teacher"), 401)
    with pilot.transaction() as db:
        assert db.execute("SELECT count(*) FROM wechat_teachers").fetchone()[0] == 1


async def test_school_scope_frozen_at_invitation_time(school):
    pilot, _, client, _ = school
    code = issue_invitation(pilot, "teacher")
    await callback(client, await start(client))
    with pilot.transaction(write=True) as db:
        db.execute("UPDATE users SET school_id='s2' WHERE id='teacher'")
        db.execute("INSERT INTO memberships VALUES ('class2','teacher',?,NULL)", (pilot.now_ms(),))
    await link(client, code, 401)


@pytest.mark.parametrize("change", [
    "UPDATE users SET active=0 WHERE id='teacher'",
    "UPDATE users SET role='student' WHERE id='teacher'",
    "UPDATE users SET school_id='s2' WHERE id='teacher'",
    "UPDATE memberships SET revoked_ms=1 WHERE user_id='teacher'",
    "UPDATE wechat_teachers SET revoked_ms=1",
])
async def test_live_authority_applies_to_scan_and_existing_session(school, change):
    pilot, _, client, other = school
    await bind(pilot, client)
    with pilot.transaction(write=True) as db:
        db.execute(change)
    assert (await client.get("/api/me", headers=API)).status_code == 401
    await callback(other, await start(other), target="error")
    assert COOKIE not in other.cookies
