"""A registration must claim exactly the handle reserved for its roster identity."""
import sys

import pytest

from lexiguide import pilot_admin
from lexiguide.config import Settings
from lexiguide.identity import issue_invitation
from lexiguide.pilot_accounts import issue_registration_code
from lexiguide.pilot_db import PilotDB
from test_pilot_accounts import enrollment, school
from test_pilot_signin import post


def _roster(*users):
    return {"schools": [{"id": "school-extra", "users": list(users), "classes": [], "guardians": []}]}


@pytest.mark.parametrize("role", ["student", "teacher", "guardian"])
async def test_school_handles_cannot_be_substituted_or_reserved_by_personal_accounts(school, role):
    pilot, client = school
    user = role + "-one"
    code = issue_registration_code(pilot, user)
    unavailable = await post(client, "register", enrollment("student", "", user.upper()), 409)
    assert unavailable["error"]["code"] == "USERNAME_TAKEN"
    for bad_name in ("unrelated", "someone.else"):
        error = await post(client, "register", enrollment(role, code, bad_name), 401)
        assert error["error"]["code"] == "INVALID_CODE" and user not in str(error)
    assert (await post(client, "register", enrollment(role, code, " " + user.upper() + " ")))["userId"] == user


async def test_opaque_roster_id_can_use_a_distinct_username(school):
    pilot, client = school
    pilot_admin.provision(pilot, _roster({"id": "r001", "role": "student", "username": "School.Reader-1"}))
    code = issue_registration_code(pilot, "r001")
    await post(client, "register", enrollment("student", code, "r001"), 401)
    result = await post(client, "register", enrollment("student", code, "school.reader-1"))
    assert result["userId"] == "r001" and "school.reader-1" not in str(result)


async def test_name_import_is_atomic_and_rejects_invalid_or_duplicate_names(school):
    pilot, client = school
    await post(client, "register", enrollment("student", "", "personal.reader"))
    for name in ("@handle", None, "STUDENT-ONE", "FIRST", "Personal.Reader"):
        with pytest.raises(ValueError, match="username"):
            pilot_admin.provision(pilot, _roster(
                {"id": "first", "role": "teacher"}, {"id": "second", "role": "student", "username": name}))
    with pilot.transaction() as db:
        assert not db.execute("SELECT 1 FROM schools WHERE id='school-extra'").fetchone()
        assert not db.execute("SELECT 1 FROM roster_usernames WHERE user_id='first'").fetchone()


async def test_revoke_registration_command_preserves_short_invite_and_reservation(school, monkeypatch):
    pilot, client = school
    code = issue_registration_code(pilot, "teacher-one")
    issue_invitation(pilot, "teacher-one")
    monkeypatch.setattr(pilot_admin, "get_settings", lambda: pilot.settings)
    monkeypatch.setattr(sys, "argv", ["pilot_admin", "revoke-registration-code", "teacher-one"])
    pilot_admin.main()
    await post(client, "register", enrollment("teacher", code, "teacher-one"), 401)
    with pilot.transaction() as db:
        assert db.execute("SELECT 1 FROM invitations WHERE user_id='teacher-one'").fetchone()
        assert db.execute("SELECT 1 FROM roster_usernames WHERE username='teacher-one'").fetchone()
    fresh = issue_registration_code(pilot, "teacher-one")
    await post(client, "register", enrollment("teacher", fresh, "teacher-one"))


async def test_rehearsal_code_matches_only_its_fixture_name(pilot_factory, round_database_url):
    async with pilot_factory(PILOT_ACCESS_MODE="rehearsal", database_url=round_database_url) as env:
        client = await env.anonymous()
        assert dict(env.rows("SELECT user_id, username FROM roster_usernames")) == {
            "student-a": "student-a", "student-b": "student-b", "teacher-a": "teacher-a",
            "teacher-b": "teacher-b", "guardian-a": "parent-a", "guardian-b": "parent-b",
        }
        await post(client, "register", enrollment("student", "", "PARENT-A"), 409)
        await post(client, "register", enrollment("guardian", "PARENT-A-2027", "parent-b"), 401)
        parent = await post(client, "register", enrollment("guardian", "PARENT-A-2027", "PARENT-A"))
        assert parent["userId"] == "guardian-a"


def test_upgrade_preserves_existing_accounts_and_rejects_ambiguous_fallbacks(tmp_path, round_database_url):
    pilot = PilotDB(Settings(profile="pilot", pilot_access_mode="school", data_dir=str(tmp_path),
                             pilot_database_url=round_database_url))
    pilot.initialize(through=25)
    users = ("old-reader", "occupied", "Alice", "alice", "x", "available")
    pilot_admin.provision(pilot, _roster(*({"id": uid, "role": "student"} for uid in users)))
    with pilot.transaction(write=True) as db:
        db.execute("""INSERT INTO password_accounts VALUES
            ('old-reader','school-extra','student','school','occupied',?,?,1)""",
            ("a" * 32, "scrypt-v1$" + "b" * 64))
    pilot.initialize()
    pilot.initialize()
    with pilot.transaction() as db:
        assert dict(db.execute("SELECT user_id, username FROM roster_usernames")) == {
            "old-reader": "occupied", "available": "available"}
        assert db.execute("SELECT username FROM password_accounts").fetchone()[0] == "occupied"
    for uid in users[:-1]:
        with pytest.raises(ValueError):
            issue_registration_code(pilot, uid)
    assert issue_registration_code(pilot, "available")
