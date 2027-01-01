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


async def download(env, client, owner="student-a"):
    from test_data_rights import REQUESTS, request

    identifier = (await client.post(REQUESTS, json=request())).json()["id"]
    response = await client.post(f"{REQUESTS}/{identifier}/download", json={"code": env.invite(owner)})
    assert response.is_success
    return response.json().get("extensions", {})


async def test_private_pdf_respects_withdrawal_and_material_age(pilot_env, monkeypatch):
    from lexiguide.extensions import set_extension
    from lexiguide.retention import DAY_MS
    from test_pdf_materials import ROOT, pages

    async def ocr(*args):
        return {"text": "A storm broke the gate.", "quality": "needs_review", "reviewRequired": True}

    monkeypatch.setattr("lexiguide.pilot_materials._local_ocr", ocr)
    set_extension(pilot_env.pilot, "school-one", "pdf")
    a = await pilot_env.client("student-a")
    assert (await a.post(ROOT, json={"reviewedPages": pages()})).is_success
    assert "pdf_materials" in await download(pilot_env, a)
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET revoked_ms=1 WHERE learner_id='student-a' AND purpose='photos'")
    assert "pdf_materials" not in await download(pilot_env, a)
    pilot_env.advance(7 * DAY_MS + 1)
    pilot_env.app.state.reading.cleanup()
    assert not pilot_env.rows("SELECT * FROM ep_revisions")


async def test_restore_keeps_newer_submissions_only_when_still_allowed_and_erases(pilot_env, tmp_path):
    from lexiguide.extensions import FEATURES, set_extension
    from lexiguide.pilot_backup import snapshot, restore
    from test_data_rights import REQUESTS, request
    import test_chinese as zh
    import test_rubric_versions as writing
    import test_word_reviews as words
    import test_school_messages as inbox
    import test_games as games
    import test_exam_plans as exams

    pilot = pilot_env.pilot
    for key in FEATURES:
        set_extension(pilot, "school-one", key)
    student, teacher, other = [await pilot_env.client(u) for u in ("student-a", "teacher-a", "student-b")]
    await words.send(student, words.REVIEWS + "/collect", words.STORY)
    await words.send(other, words.REVIEWS + "/collect", words.STORY)
    await zh.send(student, zh.choice())
    await games.send(student, games.GAMES, games.answer())
    await exams.post(student, exams.ROOT, exams.plan())
    work = await writing.assign(teacher, student)
    path = writing.ROOT + "/" + work["id"]
    await writing.send(student, path + "/submit", writing.writing())
    await writing.send(
        teacher, path + "/share", writing.command(submissionVersion=1, shareRevision=0, shared=True)
    )
    channel = (await inbox.thread(teacher))["id"]
    assert (await teacher.post(f"{inbox.ROOT}/{channel}/messages", json=inbox.message())).is_success
    records = await download(pilot_env, student)
    assert set(records) == {"word_reviews", "rubrics", "exam_plans", "games", "chinese"}
    assert not await download(pilot_env, await pilot_env.client("guardian-a"), "guardian-a")
    seal = tmp_path / "sealed.db"
    snapshot(pilot, seal)
    await writing.send(
        teacher, path + "/share", writing.command(submissionVersion=1, shareRevision=1, shared=False)
    )
    set_extension(pilot, "school-one", "writing", False)
    assert (await student.get(writing.ROOT)).status_code == 404
    assert "rubrics" in await download(pilot_env, student)
    target = tmp_path / "after-withdrawal.db"
    restore(pilot, seal, target)
    with sqlite3.connect(target) as db:
        assert not db.execute("SELECT * FROM er_shares").fetchall()
        assert db.execute("SELECT count(*) FROM er_versions").fetchone()[0] == 1
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
    erased = await student.post(REQUESTS, json=request("erase", code=pilot_env.invite("student-a")))
    assert erased.is_success and erased.json()["status"] == "done"
    final = tmp_path / "after-erase.db"
    restore(pilot, seal, final)
    with sqlite3.connect(final) as db:
        for table in ("er_works", "er_versions", "ee_exams", "eg_runs", "em_messages", "ec_answers"):
            assert not db.execute(f"SELECT 1 FROM {table}").fetchall(), table
        assert db.execute("SELECT learner_id FROM ew_cards").fetchall() == [("student-b",)]
        assert not db.execute("PRAGMA foreign_key_check").fetchall()


async def test_stale_teacher_tab_cannot_use_guardian_session(pilot_env):
    from lexiguide.extensions import set_extension
    from test_school_messages import ROOT, thread, message

    set_extension(pilot_env.pilot, "school-one", "messages")
    g = await pilot_env.client("guardian-a")
    endpoint = ROOT + "/" + (await thread(g))["id"]
    g.headers["X-LexiGuide-Owner"] = "teacher-a"
    assert (await g.get(ROOT)).status_code == 404
    assert (await g.post(endpoint + "/messages", json=message())).status_code == 404
    note = {"text": "Teacher only", "expectedVersion": 0}
    assert (await g.put(endpoint + "/note", json=note)).status_code == 404
    assert not pilot_env.rows("SELECT * FROM em_messages")
    assert not pilot_env.rows("SELECT * FROM em_notes")


async def test_wall_closes_for_everyone_when_games_disabled(pilot_env):
    from lexiguide.extensions import set_extension

    set_extension(pilot_env.pilot, "school-one", "wall")
    for actor in ("teacher-a", "student-a"):
        client = await pilot_env.client(actor)
        assert (await client.get("/api/pilot/game-wall")).status_code == 404
        assert "wall" not in (await client.get("/api/pilot/workspace")).json().get("extensions", [])


async def test_short_retention_blocks_reads_exports_and_renewal_before_cleanup(pilot_factory):
    from lexiguide.extensions import FEATURES, set_extension
    from lexiguide.retention import DAY_MS
    import test_chinese as zh
    import test_rubric_versions as writing
    import test_word_reviews as words
    import test_games as games
    import test_exam_plans as exams

    async with pilot_factory(SESSION_RETENTION_DAYS="1") as env:
        for key in FEATURES:
            set_extension(env.pilot, "school-one", key)
        a = await env.client("student-a")
        original = await words.send(a, words.REVIEWS + "/collect", words.STORY)
        await zh.send(a, zh.choice())
        await games.send(a, games.GAMES, games.answer())
        calendar = await exams.read(a)
        assert calendar["latest"] == calendar["today"]
        assert (await a.post(exams.ROOT, json=exams.plan())).status_code == 400
        await exams.post(a, exams.ROOT, exams.plan(date=calendar["today"]))
        assert (await zh.read(a))["retentionDays"] == 1
        await writing.assign(await env.client("teacher-a"), a)
        assert len(await download(env, a)) == 5
        env.advance(DAY_MS + 1)
        a = await env.client("student-a")
        assert env.rows("SELECT * FROM ew_cards")
        assert not await download(env, a)
        assert not (await a.get(words.REVIEWS)).json()["cards"]
        assert not (await a.get(games.GAMES)).json()["runs"]
        assert not (await a.get(writing.ROOT)).json()["works"]
        new = await words.send(a, words.REVIEWS + "/collect", words.STORY)
        assert new["cardId"] != original["cardId"]


async def test_switches_copied_to_a_nonlocal_host_stay_inert(pilot_factory):
    from lexiguide.extensions import FEATURES, set_extension

    async with pilot_factory(PILOT_ORIGIN="https://school.example") as env:
        for key in FEATURES:
            with pytest.raises(ValueError, match="Unsupported school preview"):
                set_extension(env.pilot, "school-one", key)
        with env.pilot.transaction(write=True) as db:
            db.executemany("INSERT INTO pilot_extensions VALUES ('school-one',?)", [(key,) for key in FEATURES])
        for role in ("teacher", "student", "guardian"):
            client = await env.client(role + "-a")
            workspace = await client.get("/api/pilot/workspace")
            assert workspace.is_success and not workspace.json().get("extensions")
            assert (await client.get("/api/pilot/writing")).status_code == 404
        set_extension(env.pilot, "school-one", "writing", False)
