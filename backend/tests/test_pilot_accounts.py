"""School registration claims one roster user. Independent practice stays in a private workspace."""
import asyncio
from dataclasses import replace
import re
from uuid import uuid4

import httpx
import pytest

from lexiguide.app import create_app
from lexiguide.config import Settings, get_settings
from lexiguide.identity import COOKIE, issue_invitation
from lexiguide.pilot_accounts import issue_registration_code
from lexiguide.pilot_admin import provision
from lexiguide.retention import DAY_MS

from test_pilot_signin import post


@pytest.fixture
async def local(pilot_factory, round_database_url):
    async with pilot_factory(PILOT_ACCESS_MODE="rehearsal", database_url=round_database_url) as env:
        yield env


@pytest.fixture
async def school(tmp_path, round_database_url):
    origin = "https://school.example.org"
    settings = Settings(profile="pilot", mode="development", pilot_access_mode="school",
                        pilot_database_url=round_database_url, pilot_origin=origin, data_dir=str(tmp_path))
    app = create_app(settings)
    async with app.router.lifespan_context(app):
        pilot = app.state.pilot
        pilot.now_ms = lambda: 1_800_000_000_000
        provision(pilot, {"schools": [
            {"id": "private", "users": [{"role": role, "id": role + "-one"}
                                        for role in ("student", "guardian", "teacher")],
             "classes": [{"id": "class-one", "members": ["teacher-one", "student-one"]}],
             "guardians": [["guardian-one", "student-one"]]},
            {"id": "another", "users": [], "classes": [], "guardians": []},
        ]})
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=origin,
                                     headers={"Origin": origin, "X-LexiGuide-Client": "web"}) as client:
            yield pilot, client


def enrollment(role="student", code="STUDENT-A-2027", username="student-a", password="valid-test-pass"):
    return {"role": role, "code": code, "username": username, "password": password, "confirmPassword": password}


def login(data):
    return {key: data[key] for key in ("role", "username", "password")}


@pytest.mark.parametrize("role,prefix", [("student", "STUDENT"), ("teacher", "TEACHER"), ("guardian", "PARENT")])
async def test_claim_sign_out_and_return_all_roles(local, role, prefix):
    assert len(local.rows("SELECT digest FROM registration_codes")) == 6
    assert not local.rows("SELECT user_id FROM registration_codes WHERE expires_ms IS NOT NULL")
    user = await local.anonymous()
    registration = enrollment(role, prefix + "-A-2027", prefix.lower() + "-a")
    expected = {"userId": role + "-a", "schoolId": "school-one", "roles": [role]}
    assert await post(user, "register", registration) == expected
    assert user.cookies.get(COOKIE).startswith("pw.")
    raw = tuple(local.rows("SELECT * FROM password_accounts")[0])
    assert registration["code"] not in raw and registration["password"] not in raw
    assert re.fullmatch(r"scrypt-v1\$[0-9a-f]{64}", raw[6])
    assert len(local.rows("SELECT digest FROM registration_codes")) == 5
    assert (await user.get("/api/me")).json() == expected
    assert (await user.get("/api/pilot/workspace")).is_success
    await post(user, "logout", {})
    assert (await user.get("/api/me")).status_code == 401
    local.pilot.initialize()
    await post(user, "register", registration | {"username": "Different"}, 401)
    for change in ({"password": "incorrect"}, {"username": "unknown-user"},
                   {"role": "guardian" if role == "student" else "student"}):
        result = await post(user, "login", login(registration) | change, 401)
        assert result["error"]["code"] == "INVALID_CREDENTIALS"
    assert await post(user, "login", login(registration) | {"username": registration["username"].upper()}) == expected
    local.advance((60 if role == "student" else 120) * 60_000)
    assert (await user.get("/api/me")).status_code == 401


async def test_validation_wrong_role_and_username_collision_do_not_consume(local):
    client = await local.anonymous()
    for edits, reason in (({"username": ".bad"}, "INVALID_USERNAME"),
                          ({"username": "ab"}, "INVALID_USERNAME"),
                          ({"password": " " * 9}, "INVALID_PASSWORD"),
                          ({"password": "tiny"}, "INVALID_PASSWORD"),
                          ({"confirmPassword": "different"}, "PASSWORD_MISMATCH"),
                          ({"role": "admin"}, "BAD_REQUEST"), ({"userId": "student-b"}, "BAD_REQUEST"),
                          ({"code": 123}, "BAD_REQUEST")):
        result = await post(client, "register", enrollment() | edits, 400)
        assert result["error"]["code"] == reason
    for edits in ({"role": "teacher"}, {"code": "STUDENT-C-2027"}, {"code": "PARENT-A-2027"},
                  {"username": "student-b"}, {"role": "teacher", "code": ""}, {"role": "guardian", "code": " "}):
        result = await post(client, "register", enrollment() | edits, 401)
        assert result["error"]["code"] == "INVALID_CODE"
    assert not local.rows("SELECT * FROM password_accounts")
    await post(client, "register", enrollment())
    await post(client, "logout", {})
    other = enrollment("teacher", "TEACHER-B-2027", "student-a")
    assert (await post(client, "register", other, 401))["error"]["code"] == "INVALID_CODE"
    collision = await post(client, "register", enrollment(code="", username="STUDENT-A"), 409)
    assert collision["error"]["code"] == "USERNAME_TAKEN"
    assert (await post(client, "register", other | {"username": "teacher-b"}))["userId"] == "teacher-b"
    credentials = local.rows("SELECT salt,password_hash FROM password_accounts")
    assert len({r["salt"] for r in credentials}) == len({r["password_hash"] for r in credentials}) == 2


async def test_only_one_claim_under_contention(local):
    left, right = await local.anonymous(), await local.anonymous()
    requests = [c.post("/api/auth/register", json=enrollment(username=name))
                for c, name in ((left, "Student-A"), (right, "student-a"))]
    assert sorted(r.status_code for r in await asyncio.gather(*requests)) == [200, 401]
    assert len(local.rows("SELECT * FROM password_accounts")) == len(local.rows("SELECT * FROM sessions")) == 1
    with pytest.raises(ValueError):
        issue_registration_code(local.pilot, "student-b")


async def test_personal_registration_has_no_roster_or_school_grants(local):
    client = await local.anonymous()
    registration = enrollment(username="Solo.Reader")
    del registration["code"]
    account = await post(client, "register", registration)
    uid = account["userId"]
    assert re.fullmatch(r"learner-[0-9a-f]{32}", uid)
    assert account == {"userId": uid, "roles": ["student"], "schoolId": None,
                       "personal": True, "username": "solo.reader"}
    await post(client, "logout", {})
    duplicate = await post(client, "register", enrollment(code=" ", username="SOLO.READER"), 409)
    assert duplicate["error"]["code"] == "USERNAME_TAKEN"
    assert dict(local.rows("SELECT user_id, school_id FROM personal_learners")) == {uid: "personal:" + uid}
    assert len(local.rows("SELECT id FROM schools WHERE id LIKE 'personal:%'")) == 1
    assert len(local.rows("SELECT digest FROM registration_codes")) == 6
    for table, field in (("roster_usernames", "user_id"), ("memberships", "user_id"),
                         ("guardians", "learner_id"), ("consents", "learner_id")):
        assert not local.rows(f"SELECT 1 FROM {table} WHERE {field}=?", (uid,))
    local.pilot.initialize()
    assert await post(client, "login", login(registration)) == account


async def test_personal_practice_saves_progress_and_rejects_sharing_and_cross_account_access(local):
    owner, other = await local.anonymous(), await local.anonymous()
    registration = enrollment(code="  ", username="solo.one")
    uid = (await post(owner, "register", registration))["userId"]
    peer = await post(other, "register", enrollment(code="", username="solo.two"))
    assert uid != peer["userId"]
    learner, = (await owner.get("/api/pilot/workspace")).json()["learners"]
    assert learner["id"] == uid and learner["canRead"] and learner["availablePacks"] == ["reading-01.v1"]
    assert not learner["canPhoto"] and not learner["canMeasure"]
    assert learner["summaries"] == learner["approvals"] == []
    attempts = "/api/pilot/attempts"
    pack = {"pack": "reading-01.v1"}
    path = attempts + "/" + (await owner.post(attempts, json=pack)).json()["attemptId"]
    actions = [("pick", "p3s2"), ("reason", "He finds it hard to make friends."), ("next", "")]
    for version, (action, value) in enumerate(actions):
        command = {"requestId": str(uuid4()), "version": version, "action": action, "value": value}
        assert (await owner.post(path + "/actions", json=command)).json()["version"] == version + 1
    await post(owner, "logout", {})
    assert (await owner.get(path)).status_code == 401
    await post(owner, "login", login(registration))
    assert (await owner.get(path)).json()["index"] == 1
    events = (await owner.get(path + "/report")).json()["events"]
    assert [(e["action"], e["value"]) for e in events] == actions
    assert not local.rows("SELECT 1 FROM learning_facts WHERE learner_id=?", (uid,))
    assert (await owner.get(path + "/summary")).status_code == 404
    assert (await owner.post(path + "/share", json={"version": 3})).status_code == 404
    share = {"action": "share", "reviewed": True, "guardianId": "guardian-a", "version": 3, "reviewToken": "test"}
    assert (await owner.post(path + "/release", json=share)).status_code == 404
    student = await local.client("student-a")
    school_path = attempts + "/" + (await student.post(attempts, json=pack)).json()["attemptId"]
    assert (await owner.get(school_path)).status_code == 404
    for actor in (other, student, await local.client("teacher-a"), await local.client("guardian-a")):
        assert uid not in (await actor.get("/api/pilot/workspace")).text
        assert (await actor.get(path)).status_code == 404
        assert (await actor.get(path + "/report")).status_code == 404
        action = {"requestId": str(uuid4()), "version": 3, "action": "pick", "value": "p3s2"}
        assert (await actor.post(path + "/actions", json=action)).status_code == 404
    assert (await owner.get(path)).json()["version"] == len(actions)


async def test_school_personal_signup_never_inherits_school_materials_or_ignores_invalid_codes(school):
    pilot, client = school
    data = enrollment(code="x" * 43, username="independent")
    assert (await post(client, "register", data, 401))["error"]["code"] == "INVALID_CODE"
    with pilot.transaction() as db:
        assert not db.execute("SELECT 1 FROM personal_learners").fetchone()
    account = await post(client, "register", data | {"code": ""})
    assert account["personal"] and account["schoolId"] is None
    learner, = (await client.get("/api/pilot/workspace")).json()["learners"]
    assert learner["id"] == account["userId"] and learner["availablePacks"] == []
    assert (await client.get("/api/packs")).json() == []
    assert (await client.post("/api/pilot/attempts", json={"pack": "reading-01.v1"})).status_code == 404


@pytest.mark.parametrize("role,prefix", [("student", "STUDENT"), ("teacher", "TEACHER"), ("guardian", "PARENT")])
async def test_school_codes_never_overlap_or_stand_in_for_role_authority(school, role, prefix):
    pilot, client = school
    actor = role + "-one"
    normal = issue_invitation(pilot, actor)
    stale = issue_registration_code(pilot, actor)
    code = issue_registration_code(pilot, actor)
    for invalid in (prefix + "-A-2027", stale, normal):
        await post(client, "register", enrollment(role, invalid, actor), 401)
    await post(client, "redeem", {"code": code, "username": actor}, 401)
    data = enrollment(role, code, actor)
    result = await post(client, "register", data)
    assert result == {"userId": actor, "schoolId": "private", "roles": [role]}
    with pytest.raises(ValueError):
        issue_registration_code(pilot, actor)
    await post(client, "logout", {})
    await post(client, "redeem", {"code": normal, "username": actor}, 401)
    assert await post(client, "login", login(data)) == result
    with pilot.transaction(write=True) as db:
        if role == "student":
            db.execute("UPDATE users SET school_id='another' WHERE id=?", (actor,))
        elif role == "teacher":
            db.execute("UPDATE memberships SET revoked_ms=1 WHERE user_id=?", (actor,))
        else:
            db.execute("UPDATE guardians SET revoked_ms=1 WHERE guardian_id=?", (actor,))
    assert (await client.get("/api/me")).status_code == 401
    await post(client, "login", login(data), 401)


def test_school_registration_days_config_is_bounded_and_independent(tmp_path):
    env = {"APP_PROFILE": "pilot", "PILOT_ACCESS_MODE": "school", "PILOT_STORAGE": "sqlite-legacy",
           "PILOT_IDENTITY_SOURCE": "school-roster", "PILOT_ORIGIN": "https://school.example.org",
           "PILOT_SUMMARY_DAYS": "49", "DATA_DIR": str(tmp_path)}
    settings = get_settings(env)
    assert settings.pilot_registration_days == 365
    shorter = get_settings(env | {"PILOT_REGISTRATION_DAYS": "1", "PILOT_INVITE_MINUTES": "5"})
    assert (shorter.pilot_registration_days, shorter.pilot_invite_minutes, shorter.pilot_session_minutes) == (1, 5, 60)
    for invalid in ("0", "1.5", "366"):
        with pytest.raises(ValueError, match="PILOT_REGISTRATION_DAYS"):
            get_settings(env | {"PILOT_REGISTRATION_DAYS": invalid})


async def test_school_registration_last_millisecond_and_separate_time_limits(school):
    pilot, client = school
    issued = pilot.now_ms()
    issue_invitation(pilot, "teacher-one")
    code = issue_registration_code(pilot, "teacher-one")
    with pilot.transaction() as db:
        assert db.execute("SELECT expires_ms FROM invitations").fetchone()[0] == issued + 15 * 60_000
        assert db.execute("SELECT expires_ms FROM registration_codes").fetchone()[0] == issued + 365 * DAY_MS
    # A shorter policy affects newly issued codes only.
    pilot.settings = replace(pilot.settings, pilot_registration_days=7)
    issue_registration_code(pilot, "student-one")
    with pilot.transaction() as db:
        student = db.execute("SELECT expires_ms FROM registration_codes WHERE user_id='student-one'").fetchone()
        assert student[0] == issued + 7 * DAY_MS
    pilot.now_ms = lambda: issued + 365 * DAY_MS - 1
    assert (await post(client, "register", enrollment("teacher", code, "teacher-one")))["userId"] == "teacher-one"
    with pilot.transaction() as db:
        assert db.execute("SELECT expires_ms FROM sessions").fetchone()[0] == pilot.now_ms() + 120 * 60_000


async def test_school_expiry_and_role_change_are_fail_closed(school):
    pilot, client = school
    prior = issue_registration_code(pilot, "student-one")
    clock = pilot.now_ms() + 365 * DAY_MS
    pilot.now_ms = lambda: clock
    await post(client, "register", enrollment(code=prior, username="student-one"), 401)
    active = issue_registration_code(pilot, "teacher-one")
    with pilot.transaction(write=True) as db:
        db.execute("UPDATE users SET role='student' WHERE id='teacher-one'")
    for role in ("student", "teacher"):
        await post(client, "register", enrollment(role, active, "teacher-one"), 401)
    with pilot.transaction() as db:
        assert not db.execute("SELECT * FROM password_accounts").fetchone()


async def test_legacy_does_not_mount_account_routes(pilot_env):
    client = await pilot_env.anonymous()
    await post(client, "register", enrollment(), 404)
    await post(client, "login", login(enrollment()), 404)
