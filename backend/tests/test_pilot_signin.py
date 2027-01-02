"""The rehearsal may exercise the real Pilot APIs, but may never sign in a real user."""
from dataclasses import replace
from uuid import uuid4

import httpx
import pytest

from lexiguide.app import create_app
from lexiguide.config import get_settings
from lexiguide.errors import ApiError
from lexiguide.identity import COOKIE, issue_invitation
from lexiguide.pilot_admin import provision, provision_synthetic


@pytest.fixture
async def rehearsal(pilot_factory, round_database_url):
    async with pilot_factory(PILOT_ACCESS_MODE="rehearsal", database_url=round_database_url) as env:
        yield env


async def post(client, endpoint, data, expected=200):
    response = await client.post("/api/auth/" + endpoint, json=data)
    assert response.status_code == expected, response.text
    assert "no-store" in response.headers["cache-control"]
    if expected != 200:
        assert "set-cookie" not in response.headers
    return response.json()


async def start(client, account="teacher-a", provider="google"):
    return await post(client, "adult/start", {
        "account": account, "provider": provider, "role": account.split("-")[0],
    })


async def verify(client, account="teacher-a", provider="google"):
    first = await start(client, account, provider)
    proof = {"challenge": first["challenge"], "code": first["verificationCode"]}
    result = await post(client, "adult/verify", proof)
    await post(client, "adult/verify", proof, 401)
    return result


def test_rehearsal_needs_explicit_opt_in_and_loopback(tmp_path):
    settings = {"APP_PROFILE": "pilot", "PILOT_STORAGE": "sqlite-legacy", "PILOT_ORIGIN": "https://localhost:8443",
                "PILOT_IDENTITY_SOURCE": "school-roster", "DATA_DIR": str(tmp_path), "PILOT_SUMMARY_DAYS": "49"}
    assert get_settings(settings).pilot_access_mode == "legacy"
    settings["PILOT_ACCESS_MODE"] = "rehearsal"
    assert get_settings(settings).host == "127.0.0.1"
    for edit in ({"PILOT_ACCESS_MODE": "unknown"}, {"PILOT_ORIGIN": "https://school.example"},
                 {"HOST": "0.0.0.0"}, {"TRUST_PROXY": "1"}, {"APP_PROFILE": "demo"}):
        with pytest.raises(ValueError):
            get_settings(settings | edit)


def test_only_synthetic_ipv4_loopback_preview_can_run_without_tls(tmp_path):
    settings = {"APP_PROFILE": "pilot", "PILOT_STORAGE": "sqlite-legacy", "PILOT_ORIGIN": "http://127.0.0.1:5273",
                "PILOT_ACCESS_MODE": "rehearsal", "PILOT_IDENTITY_SOURCE": "school-roster",
                "DATA_DIR": str(tmp_path), "PILOT_SUMMARY_DAYS": "49"}
    assert get_settings(settings).pilot_origin == settings["PILOT_ORIGIN"]
    for edit in ({"PILOT_ACCESS_MODE": "legacy"}, {"PILOT_ACCESS_MODE": "school"},
                 {"PILOT_ORIGIN": "http://school.example"}, {"PILOT_ORIGIN": "http://127.0.0.1.example"},
                 {"HOST": "0.0.0.0"}, {"HOST": "localhost"}, {"TRUST_PROXY": "1"}):
        with pytest.raises(ValueError):
            get_settings(settings | edit)


async def test_synthetic_roster_has_no_code_only_or_adult_bypass(rehearsal):
    client = await rehearsal.anonymous()
    assert (await client.get("/api/auth/options")).json() == {
        "mode": "rehearsal", "providers": ["email", "google", "wechat", "phone"]}
    await post(client, "rehearsal/student", {"account": "student-a"}, 404)
    for user in ("guardian-a", "teacher-a", "student-a"):
        await post(client, "redeem", {"code": rehearsal.invite(user)}, 401)
    await post(client, "redeem", {"code": "STUDENT-A-2027"}, 401)
    assert (await client.get("/api/me")).status_code == 401
    registered = await rehearsal.client("student-a")
    assert (await registered.get("/api/me")).json() == {
        "userId": "student-a", "schoolId": "school-one", "roles": ["student"]}
    await post(registered, "logout", {})
    assert (await registered.get("/api/me")).status_code == 401


@pytest.mark.parametrize("account,provider,target", [
    ("teacher-a", "google", "class-a"), ("teacher-b", "wechat", "class-b"),
    ("guardian-a", "email", "student-a"), ("guardian-b", "phone", "student-b")])
async def test_adult_link_replay_return_and_provider_isolation(rehearsal, account, provider, target):
    client = await rehearsal.anonymous()
    result = await verify(client, account, provider)
    assert not result["linked"]
    assert (await client.get("/api/me")).status_code == 401
    proof = {"ticket": result["ticket"]}
    link = await post(client, "rehearsal/link-code", proof)
    assert link["target"] == target
    assert len(link["code"]) == 6
    if account.startswith("teacher"):
        assert len(result["secondCode"]) == 6
        await post(client, "adult/link", {**proof, "linkCode": link["code"]}, 401)
        proof["secondCode"] = result["secondCode"]
    else:
        assert "secondCode" not in result
    await post(client, "adult/link", proof, 401)
    proof["linkCode"] = link["code"]
    await post(client, "adult/link", {**proof, "target": "student-b"}, 400)
    user = await post(client, "adult/link", proof)
    assert user["userId"] == account
    await post(client, "adult/link", proof, 401)
    assert (await client.get("/api/me")).json() == user
    await post(client, "logout", {})
    again = await verify(client, account, provider)
    assert again["linked"] and (await client.get("/api/me")).status_code == 401
    repeated = {"ticket": again["ticket"]}
    await post(client, "rehearsal/link-code", repeated, 401)
    if account.startswith("teacher"):
        await post(client, "adult/link", repeated, 401)
        repeated["secondCode"] = again["secondCode"]
    assert await post(client, "adult/link", repeated) == user
    await post(client, "logout", {})
    other = await verify(client, account, "phone" if provider != "phone" else "email")
    assert not other["linked"]
    await post(client, "adult/link", {"ticket": other["ticket"]}, 401)


async def test_challenge_attempt_limit_expiry_and_invalid_inputs(rehearsal):
    client = await rehearsal.anonymous()
    payload = {"account": "teacher-a", "role": "teacher", "provider": "email"}
    for edit in ({"role": "student"}, {"provider": "fake"}, {"account": "guardian-a"}):
        await post(client, "adult/start", payload | edit, 401)
    for edit in ({"account": ["teacher-a"]}, {"email": "an-email"}, {"account": "测试"}):
        await post(client, "adult/start", payload | edit, 400)
    first = await start(client)
    proof = {"challenge": first["challenge"], "code": first["verificationCode"]}
    await post(client, "adult/link", {"ticket": first["challenge"]}, 401)
    for _ in range(3):
        await post(client, "adult/verify", proof | {"code": "wrong"}, 401)
    await post(client, "adult/verify", proof, 401)
    ticket = await verify(client)
    request = {"ticket": ticket["ticket"]}
    school = await post(client, "rehearsal/link-code", request)
    complete = request | {"secondCode": ticket["secondCode"], "linkCode": school["code"]}
    for _ in range(3):
        await post(client, "adult/link", complete | {"linkCode": "wrong"}, 401)
    await post(client, "adult/link", complete, 401)
    ticket = await verify(client)
    newer = await start(client, "guardian-b")
    rehearsal.advance(300000)
    await post(client, "adult/verify", {"challenge": newer["challenge"], "code": newer["verificationCode"]}, 401)
    await post(client, "rehearsal/link-code", {"ticket": ticket["ticket"]}, 401)
    assert not rehearsal.rows("SELECT 1 FROM sessions")


async def test_recheck_relationship_before_and_after_signin(rehearsal):
    client = await rehearsal.anonymous()
    teacher = await verify(client)
    guardian = await verify(client, "guardian-a")
    proofs = []
    for result in (teacher, guardian):
        ticket = {"ticket": result["ticket"]}
        link = await post(client, "rehearsal/link-code", ticket)
        proofs.append({**ticket, "linkCode": link["code"]})
    await post(client, "adult/link", proofs[1])
    with rehearsal.pilot.transaction(write=True) as db:
        db.execute("UPDATE memberships SET revoked_ms=? WHERE user_id='teacher-a'", (rehearsal.time,))
        db.execute("UPDATE guardians SET revoked_ms=? WHERE guardian_id='guardian-a'", (rehearsal.time,))
    assert (await client.get("/api/me")).status_code == 401
    await post(client, "adult/link", {**proofs[0], "secondCode": teacher["secondCode"]}, 401)
    rehearsal.advance(1)
    with rehearsal.pilot.transaction(write=True) as db:
        db.execute("UPDATE guardians SET revoked_ms=NULL, granted_ms=? WHERE guardian_id='guardian-a'",
                   (rehearsal.time,))
    assert (await client.get("/api/me")).status_code == 401
    assert not (await verify(client, "guardian-a"))["linked"]


async def test_block_mixed_roster_and_nonlocal_clients(rehearsal):
    origin = rehearsal.pilot.settings.pilot_origin
    transport = httpx.ASGITransport(app=rehearsal.app, client=("192.0.2.1", 1251))
    async with httpx.AsyncClient(transport=transport, base_url=origin,
                                 headers={"Origin": origin, "X-LexiGuide-Client": "web"}) as remote:
        await post(remote, "register", {}, 403)
    client = await rehearsal.client("student-a")
    with rehearsal.pilot.transaction(write=True) as db:
        db.execute("INSERT INTO users(id,school_id,role) VALUES ('other','school-one','student')")
    assert (await client.get("/api/me")).status_code == 401
    assert (await client.get("/api/auth/options")).status_code == 401
    await post(client, "register", {"role": "student", "username": "stud-b", "password": "safe-test",
                                     "confirmPassword": "safe-test", "code": "STUDENT-B-2027"}, 401)
    await post(client, "adult/start", {"role": "guardian", "account": "guardian-a", "provider": "wechat"}, 401)


async def test_rate_limit_includes_register_and_login_but_never_blocks_logout(pilot_factory):
    async with pilot_factory(PILOT_ACCESS_MODE="rehearsal", limits={"create": 1}) as env:
        client = await env.client("student-a")
        await post(client, "login", {}, 429)
        await post(client, "logout", {})
        assert (await client.get("/api/me")).status_code == 401


async def test_school_refuses_simulation_and_legacy_credentials(pilot_env, tmp_path):
    old_client = await pilot_env.client("student-a")
    assert (await old_client.get("/api/auth/options")).json() == {"mode": "legacy", "providers": []}
    await post(old_client, "rehearsal/student", {"account": "student-a"}, 404)
    settings = replace(pilot_env.pilot.settings, pilot_access_mode="school")
    mixed = create_app(settings)
    async with mixed.router.lifespan_context(mixed):
        with pytest.raises(ApiError):
            issue_invitation(mixed.state.pilot, "student-a")
    app = create_app(replace(settings, data_dir=tmp_path / "school"))
    origin = settings.pilot_origin
    async with app.router.lifespan_context(app):
        pilot = app.state.pilot
        with pytest.raises(ValueError):
            provision_synthetic(pilot)
        provision(pilot, {"schools": [{"id": "school", "classes": [], "guardians": [],
                                      "users": [{"role": "student", "id": "enrolled"}]}]})
        # Real credential separation even if an operator points two profiles
        # at the very same database during cutover.
        previous = create_app(replace(pilot.settings, pilot_access_mode="legacy"))
        async with previous.router.lifespan_context(previous):
            prior = previous.state.pilot
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=previous), base_url=origin,
                                         headers={"Origin": origin, "X-LexiGuide-Client": "web"}) as legacy:
                await post(legacy, "redeem", {"code": issue_invitation(prior, "enrolled")})
                old_cookie = legacy.cookies.get(COOKIE)
                unused = issue_invitation(prior, "enrolled")
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=origin,
                                     headers={"Origin": origin, "X-LexiGuide-Client": "web"}) as client:
            assert (await client.get("/api/auth/options")).json() == {"mode": "school", "providers": []}
            for endpoint in ("rehearsal/student", "rehearsal/link-code", "rehearsal/reauth",
                             "adult/start", "adult/verify", "adult/link"):
                await post(client, endpoint, {}, 404)
            client.cookies.set(COOKIE, old_cookie)
            assert (await client.get("/api/me")).status_code == 401
            await post(client, "redeem", {"code": unused}, 401)
            first = issue_invitation(pilot, "enrolled")
            replacement = issue_invitation(pilot, "enrolled")
            await post(client, "redeem", {"code": first}, 401)
            await post(client, "redeem", {"code": replacement}, 401)
            await post(client, "redeem", {"code": replacement, "username": "other-user"}, 401)
            result = await post(client, "redeem", {"code": replacement, "username": "ENROLLED"})
            assert result["userId"] == "enrolled"


async def test_rehearsal_sensitive_actions_require_own_session_and_fresh_proof(rehearsal):
    endpoint = "rehearsal/reauth"
    requests = "/api/me/data-requests"
    anonymous = await rehearsal.anonymous()
    await post(anonymous, endpoint, {}, 401)
    teacher, guardian = await rehearsal.anonymous(), await rehearsal.anonymous()
    for client, account in ((teacher, "teacher-a"), (guardian, "guardian-a")):
        result = await verify(client, account)
        ticket = {"ticket": result["ticket"]}
        school = await post(client, "rehearsal/link-code", ticket)
        proof = ticket | {"linkCode": school["code"]}
        if "secondCode" in result:
            proof["secondCode"] = result["secondCode"]
        await post(client, "adult/link", proof)
    await post(teacher, endpoint, {}, 403)
    await post(guardian, endpoint, {"account": "student-a"}, 400)
    student = await rehearsal.client("student-a")
    other_device = await rehearsal.client("student-a")
    for client in (student, guardian):
        receipt = await client.post(requests, json={
            "kind": "export", "requestId": str(uuid4()), "learnerId": "student-a"})
        assert receipt.is_success, receipt.text
        download = requests + "/" + receipt.json()["id"] + "/download"
        initial = await post(client, endpoint, {})
        replacement = await post(client, endpoint, {})
        assert (await client.post(download, json=initial)).status_code == 401
        await post(anonymous, "redeem", replacement, 401)
        if client is student:
            assert (await other_device.post(download, json=replacement)).status_code == 401
            login = {"code": "STUDENT-A-2027"}
            assert (await client.post(download, json=login)).status_code == 401
        assert (await client.post(download, json=replacement)).is_success
        assert (await client.post(download, json=replacement)).status_code == 401
    proof = await post(guardian, endpoint, {})
    rehearsal.advance(300000)
    erase = {"kind": "erase", "learnerId": "student-a", "requestId": str(uuid4())}
    assert (await guardian.post(requests, json=erase | proof)).status_code == 401
    proof = await post(guardian, endpoint, {})
    assert (await guardian.post(requests, json=erase | proof)).is_success
    assert (await student.get("/api/me")).status_code == 401
    assert (await guardian.get("/api/me")).status_code == 401
    assert (await (await rehearsal.client("student-b")).get("/api/me")).is_success
