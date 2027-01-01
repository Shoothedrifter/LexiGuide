"""E. No experiment is visible by default or outside the authorised school."""

import sqlite3

import pytest


async def test_experiments_are_opt_in_per_school_role_and_learner(pilot_env):
    from lexiguide.extensions import set_extension

    a = await pilot_env.client("student-a")
    c = await pilot_env.client("student-c")
    g = await pilot_env.client("guardian-a")

    async def visible(client):
        return (await client.get("/api/pilot/workspace")).json().get("extensions", [])

    assert not await visible(a)
    set_extension(pilot_env.pilot, "school-one", "words")
    assert await visible(a) == ["words"]
    assert not await visible(c) and not await visible(g)
    set_extension(pilot_env.pilot, "school-one", "messages")
    assert await visible(g) == ["messages"]
    set_extension(pilot_env.pilot, "school-one", "words", False)
    assert await visible(a) == []
    with pytest.raises(ValueError):
        set_extension(pilot_env.pilot, "school-one", "other")
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET revoked_ms=1 WHERE purpose='evaluation' AND learner_id='student-a'")
    assert not await visible(g)


async def test_recovery_never_turns_an_extension_back_on(pilot_env, tmp_path):
    from lexiguide.extensions import set_extension
    from lexiguide.pilot_backup import restore, snapshot

    pilot = pilot_env.pilot
    set_extension(pilot, "school-one", "writing")
    source, output = tmp_path / "snapshot.db", tmp_path / "restored.db"
    snapshot(pilot, source)
    set_extension(pilot, "school-one", "writing", False)
    restore(pilot, source, output)
    with sqlite3.connect(output) as db:
        assert not db.execute("SELECT * FROM pilot_extensions").fetchall()
        assert not db.execute("PRAGMA foreign_key_check").fetchall()


async def test_local_only_and_no_nonfixture_roster(pilot_env):
    from lexiguide.extensions import set_extension

    set_extension(pilot_env.pilot, "school-one", "exams")
    a = await pilot_env.client("student-a")
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET version='unverified' WHERE learner_id='student-a'")
    assert not (await a.get("/api/pilot/workspace")).json().get("extensions")


async def test_pdf_needs_its_own_switch_and_current_photo_permission(pilot_env):
    from lexiguide.extensions import set_extension

    set_extension(pilot_env.pilot, "school-one", "pdf")
    client = await pilot_env.client("student-a")
    assert (await client.get("/api/pilot/workspace")).json()["extensions"] == ["pdf"]
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET revoked_ms=1 WHERE learner_id='student-a' AND purpose='photos'")
    assert "pdf" not in (await client.get("/api/pilot/workspace")).json().get("extensions", [])


async def test_disabled_extensions_do_not_change_an_existing_download(pilot_env):
    from test_data_rights import REQUESTS, request

    client = await pilot_env.client("student-a")
    receipt = (await client.post(REQUESTS, json=request())).json()
    response = await client.post(
        f"{REQUESTS}/{receipt['id']}/download", json={"code": pilot_env.invite("student-a")}
    )
    assert response.is_success
    assert "extensions" not in response.json()
