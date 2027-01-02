import asyncio
import sqlite3

import pytest
from lexiguide.config import get_settings


def test_pilot_needs_an_identity_source_and_a_separate_private_directory(tmp_path):
    base = {"APP_PROFILE": "pilot", "PILOT_STORAGE": "sqlite-legacy", "PILOT_SUMMARY_DAYS": "49", "PILOT_ORIGIN": "https://school.test",
            "PILOT_IDENTITY_SOURCE": "school-roster", "DATA_DIR": str(tmp_path)}
    for field in ("PILOT_ORIGIN", "PILOT_IDENTITY_SOURCE", "DATA_DIR"):
        with pytest.raises(ValueError):
            get_settings({k: v for k, v in base.items() if k != field})
    for changes in ({"PILOT_ORIGIN": "http://school.test"}, {"PILOT_IDENTITY_SOURCE": "guest"},
                    {"VITE_WADE_DEMO": "1"}, {"PILOT_SESSION_MINUTES": "0"}):
        with pytest.raises(ValueError):
            get_settings(base | changes)
    config = get_settings(base | {"SILICONFLOW_API_KEY": "unused", "MATERIAL_MODEL_ENABLED": "1",
                                  "MATERIAL_ORIGIN": "https://school.test"})
    assert not config.api_key and not config.allow_material_model and not config.material_origin
    assert config.profile == "pilot"


async def test_one_time_invite_two_devices_logout_and_expiry(pilot_env):
    env = pilot_env
    clients = [await env.anonymous(), await env.anonymous()]
    code = env.invite("student-a")
    replies = await asyncio.gather(*(c.post("/api/auth/redeem", json={"code": code}) for c in clients))
    assert sorted(r.status_code for r in replies) == [200, 401]
    i = next(i for i, r in enumerate(replies) if r.status_code == 200)
    cookie = replies[i].headers["set-cookie"].lower()
    assert all(s in cookie for s in ["__host-", "httponly", "secure", "samesite=strict", "path=/"])
    c = clients[i]
    assert (await c.get("/api/me")).json()["userId"] == "student-a"
    assert (await clients[1-i].get("/api/me")).status_code == 401
    assert not any(code in str(tuple(row)) for row in env.rows("SELECT * FROM invitations"))
    raw = c.cookies.get("__Host-lexiguide")
    assert raw and not any(raw in str(tuple(row)) for row in env.rows("SELECT * FROM sessions"))
    other = await env.client("student-a")
    assert (await other.get("/api/me")).json() == (await c.get("/api/me")).json()
    assert (await c.post("/api/auth/logout")).is_success
    c.cookies.set("__Host-lexiguide", raw)
    assert (await c.get("/api/me")).status_code == 401
    assert (await other.get("/api/me")).is_success
    env.advance(3600000)
    assert (await other.get("/api/me")).status_code == 401


async def test_redeem_requires_origin_and_expires_without_leaking_role(pilot_env):
    env = pilot_env
    c = await env.anonymous()
    code = env.invite("teacher-a")
    for origin in ("https://other.test", "null", ""):
        assert (await c.post("/api/auth/redeem", headers={"Origin": origin}, json={"code": code})).status_code == 403
    assert (await c.post("/api/auth/redeem", json={"code": code, "role": "teacher"})).status_code == 400
    env.advance(900001)
    assert (await c.post("/api/auth/redeem", json={"code": code})).status_code == 401
    assert (await c.post("/api/demo-classrooms")).status_code == 404
    health = (await c.get("/api/health")).json()
    assert "userId" not in health and health["profile"] == "pilot"


@pytest.mark.parametrize("through", [1, 4, 8, 12])
def test_repeated_migration_and_upgrade(tmp_path, through):
    from lexiguide.pilot_db import PilotDB
    db = PilotDB(get_settings({"APP_PROFILE": "pilot", "PILOT_STORAGE": "sqlite-legacy", "DATA_DIR": str(tmp_path),
                              "PILOT_ORIGIN": "https://pilot.test", "PILOT_SUMMARY_DAYS": "49",
                              "PILOT_IDENTITY_SOURCE": "school-roster"}))
    db.initialize(through=through)
    with db.transaction(write=True) as conn:
        conn.execute("INSERT INTO schools VALUES ('first')")
    db.initialize()
    db.initialize()
    with db.transaction() as conn:
        assert conn.execute("SELECT id FROM schools").fetchone()[0] == "first"
        assert conn.execute("PRAGMA foreign_keys").fetchone()[0] == 1
        assert not conn.execute("PRAGMA foreign_key_check").fetchall()
        assert conn.execute("SELECT count(*) FROM schema_migrations").fetchone()[0] >= 13
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute("INSERT INTO users(id,school_id,role) VALUES ('x','absent','student')")
    with pytest.raises(ValueError):
        get_settings({"DATA_DIR": str(tmp_path)})


async def test_proxy_does_not_pool_learners_or_block_logout_and_revocation(pilot_factory):
    async with pilot_factory(limits={"ip": 10, "session": 2, "global": 100}) as env:
        student, guardian = await env.client("student-a"), await env.client("guardian-a")
        assert (await student.get("/api/me")).is_success
        assert (await student.get("/api/me")).is_success
        assert (await student.get("/api/me")).status_code == 429
        assert (await guardian.get("/api/me")).is_success
        approval = (await guardian.get("/api/pilot/workspace")).json()["learners"][0]["approvals"][0]
        assert (await guardian.get("/api/me")).status_code == 429
        assert (await guardian.post(f"/api/consents/{approval['id']}/revoke", json={})).is_success
        assert (await student.post("/api/auth/logout", json={})).is_success
        assert (await student.get("/api/me")).status_code == 401


async def test_import_records_relationship_start(pilot_env):
    for table in ("memberships", "guardians"):
        assert {r["granted_ms"] for r in pilot_env.rows("SELECT granted_ms FROM " + table)} == {pilot_env.time}


@pytest.mark.parametrize("path", ["/api/pilot/workspace", "/api/pilot/attempts", "/api/auth/logout"])
async def test_old_tab_cannot_read_write_or_log_out_another_account(pilot_env, path):
    # A shared browser's cookie changed after the tab rendered student-a's workspace.
    client = await pilot_env.client("student-b")
    payload = {"/api/pilot/attempts": {"pack": "reading-01.v1"}, "/api/auth/logout": {}}
    response = await client.request(
        "POST" if path in payload else "GET", path, headers={"X-LexiGuide-Owner": "student-a"},
        json=payload.get(path),
    )
    assert response.status_code == 404 and "student-b" not in response.text
    assert "set-cookie" not in response.headers
    assert (await client.get("/api/me")).json()["userId"] == "student-b"
    assert not pilot_env.rows("SELECT 1 FROM attempt_context")
