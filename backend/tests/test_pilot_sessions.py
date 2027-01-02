"""Server clock boundaries for active, sleeping and shared-device Pilot clients."""
import pytest

from lexiguide.identity import COOKIE
from test_pilot_signin import post

MINUTE = 60_000
STATUS = "/api/auth/session"


@pytest.fixture
async def env(pilot_factory, round_database_url):
    async with pilot_factory(PILOT_ACCESS_MODE="rehearsal", database_url=round_database_url) as current:
        yield current


@pytest.mark.parametrize("uid,idle", [("student-a", 60), ("teacher-a", 120), ("guardian-a", 120)])
async def test_only_activity_renews_and_expiry_cannot_be_undone(env, uid, idle):
    client = await env.client(uid)
    start = env.time
    limit = None if uid == "student-a" else start + 480 * MINUTE
    env.advance((idle - 1) * MINUTE)
    assert (await client.get("/api/me")).status_code == 200
    clock = await client.get(STATUS)
    assert "set-cookie" not in clock.headers
    assert clock.json() == {"nowMs": env.time, "expiresMs": start + idle * MINUTE, "absoluteExpiresMs": limit}
    renewed = await client.post(STATUS + "/renew", json={}, headers={"X-LexiGuide-Owner": uid})
    assert renewed.json() == {"nowMs": env.time, "expiresMs": env.time + idle * MINUTE, "absoluteExpiresMs": limit}
    assert all(flag in renewed.headers["set-cookie"].lower() for flag in
               ("samesite=strict", "secure", "httponly", f"max-age={idle * 60}"))
    env.advance(idle * MINUTE - 1)
    assert (await client.get(STATUS)).status_code == 200
    env.advance(1)
    await post(client, "session/renew", {}, 401)
    assert (await client.get(STATUS)).status_code == (await client.get("/api/me")).status_code == 401
    assert env.rows("SELECT authenticated_ms FROM sessions")[0][0] == start


@pytest.mark.parametrize("uid", ["teacher-a", "guardian-a"])
async def test_active_adult_cannot_extend_past_eight_hours(env, uid):
    client = await env.client(uid)
    start = env.time
    end = start + 480 * MINUTE
    for hour in range(1, 8):
        env.advance(60 * MINUTE)
        clock = await post(client, "session/renew", {})
        assert clock["absoluteExpiresMs"] == end
        assert clock["expiresMs"] == min(end, start + (hour + 2) * 60 * MINUTE)
    env.advance(55 * MINUTE)
    last = await client.post(STATUS + "/renew", json={})
    assert last.json()["expiresMs"] == end and "Max-Age=300" in last.headers["set-cookie"]
    assert env.rows("SELECT authenticated_ms FROM sessions")[0][0] == start
    # Even a stale row with a later expiry may not bypass the absolute check.
    with env.pilot.transaction(write=True) as db:
        db.execute("UPDATE sessions SET expires_ms=?", (end + MINUTE,))
    env.advance(5 * MINUTE)
    assert (await client.get("/api/me")).status_code == 401
    await post(client, "session/renew", {}, 401)
    again = await env.client(uid)
    assert (await again.get(STATUS)).json()["absoluteExpiresMs"] == end + 480 * MINUTE


async def test_renewal_respects_owner_revocation_and_rate_limit(env):
    client = await env.client("student-a")
    cookie = client.cookies.get(COOKIE)
    env.advance(2 * MINUTE)
    before = (await client.get(STATUS)).json()
    await post(client, "session/renew", {"expiresMs": env.time + 1000}, 400)
    wrong = await client.post(STATUS + "/renew", json={}, headers={"X-LexiGuide-Owner": "student-b"})
    assert wrong.status_code == 404
    assert (await client.get(STATUS)).json() == before
    await post(client, "logout", {})
    client.cookies.set(COOKIE, cookie)
    await post(client, "session/renew", {}, 401)


async def test_renewal_does_not_charge_registration_quota(pilot_factory):
    async with pilot_factory(PILOT_ACCESS_MODE="rehearsal", limits={"create": 1}) as env:
        client = await env.client("student-a")
        await post(client, "session/renew", {})
        await post(client, "login", {}, 429)


async def test_legacy_retains_fixed_lifetime(pilot_env):
    client = await pilot_env.client("student-a")
    assert (await client.get(STATUS)).status_code == 404
    await post(client, "session/renew", {}, 404)
    pilot_env.advance(60 * MINUTE)
    assert (await client.get("/api/me")).status_code == 401


async def test_http_rehearsal_can_keep_session_without_secure_cookie_exception(pilot_factory, round_database_url):
    async with pilot_factory(PILOT_ACCESS_MODE="rehearsal", PILOT_ORIGIN="http://127.0.0.1:58497",
                             database_url=round_database_url) as env:
        client = await env.client("student-a")
        cookie, = client.cookies.jar
        assert cookie.name == "lexiguide_rehearsal_58497" and not cookie.secure
        assert cookie.path == "/api" and not cookie.domain_specified and cookie.domain == "127.0.0.1"
        assert cookie.has_nonstandard_attr("HttpOnly") and cookie.get_nonstandard_attr("SameSite") == "strict"
        assert (await client.get(STATUS)).status_code == 200
        other = await env.anonymous()
        for name in (COOKIE, "lexiguide_rehearsal_58498"):
            other.cookies.set(name, cookie.value)
        assert (await other.get("/api/me")).status_code == 401
        env.advance(MINUTE)
        renewal = await client.post(STATUS + "/renew", json={})
        assert renewal.status_code == 200 and "secure" not in renewal.headers["set-cookie"].lower()
        assert renewal.json()["expiresMs"] == env.time + 60 * MINUTE
        await post(client, "logout", {})
        assert not client.cookies and (await client.get(STATUS)).status_code == 401
        other.cookies.set(cookie.name, cookie.value)
        assert (await other.get("/api/me")).status_code == 401


async def test_https_rehearsal_never_uses_http_cookie_even_on_loopback(pilot_factory):
    async with pilot_factory(PILOT_ACCESS_MODE="rehearsal", PILOT_ORIGIN="https://127.0.0.1:58497") as env:
        client = await env.client("student-a")
        cookie, = client.cookies.jar
        assert cookie.name == COOKIE and cookie.secure and cookie.path == "/"
        client.cookies.clear()
        client.cookies.set("lexiguide_rehearsal_58497", cookie.value)
        assert (await client.get("/api/me")).status_code == 401
