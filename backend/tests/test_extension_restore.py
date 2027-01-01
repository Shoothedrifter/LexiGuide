"""A live extension can refer to people and classrooms outside an earlier roster."""

import sqlite3

import test_chinese as chinese
import test_exam_plans as exams
import test_games as games
import test_pdf_materials as materials
import test_rubric_versions as writing
import test_school_messages as inbox
import test_word_reviews as words

from lexiguide.extensions import FEATURES, export_records, set_extension
from lexiguide.pilot_admin import provision
from lexiguide.pilot_backup import restore, snapshot
from lexiguide.pilot_db import PilotDB
from lexiguide.retention import DAY_MS


def add_class(env):
    provision(env.pilot, {
        "schools": [{
            "id": "school-one",
            "users": [{"id": "new-student", "role": "student"}],
            "classes": [{"id": "new-class", "members": ["teacher-a", "student-a", "new-student"]}],
            "guardians": [["guardian-a", "new-student"]],
        }],
        "consents": [
            dict(learner="new-student", issuer=issuer, authority=authority, purpose=purpose,
                 version="synthetic-v1", expiresMs=env.time + DAY_MS)
            for purpose in ("reading", "evaluation", "photos")
            for issuer, authority in (("teacher-a", "school"), ("guardian-a", "guardian"))
        ],
    })


async def test_restore_skips_new_people_rooms_and_threads_but_keeps_current_private_work(pilot_env, tmp_path):
    pilot = pilot_env.pilot
    for feature in FEATURES:
        set_extension(pilot, "school-one", feature)
    sealed, recovered = tmp_path / "before.db", tmp_path / "after.db"
    snapshot(pilot, sealed)
    add_class(pilot_env)
    teacher, pupil, newcomer = [await pilot_env.client(who) for who in ("teacher-a", "student-a", "new-student")]
    for client in (pupil, newcomer):
        await chinese.send(client, chinese.choice())
        await games.finished(client)
    await games.send(teacher, games.WALL, games.wall("open", 0))
    await games.send(teacher, games.WALL, games.wall("open", 0) | {"classId": "new-class"})
    card = (await games.send(pupil))["showcase"][0]["id"]
    for room in ("class-a", "new-class"):
        await games.send(pupil, games.WALL, games.wall("share", 1, showcaseId=card) | {"classId": room})
    threads = (await teacher.get(inbox.ROOT)).json()["threads"]
    assert len(threads) == 3
    for item in threads:
        path = inbox.ROOT + "/" + item["id"]
        body = item["classId"] + "/" + item["learnerId"]
        assert (await teacher.post(path + "/messages", json=inbox.message(text=body))).is_success
        assert (await teacher.put(path + "/note", json={"text": body, "expectedVersion": 0})).is_success
    set_extension(pilot, "school-one", "chinese", False)
    restore(pilot, sealed, recovered)
    with sqlite3.connect(recovered) as db:
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        assert not db.execute("SELECT 1 FROM users WHERE id='new-student'").fetchall()
        assert not db.execute("SELECT 1 FROM classrooms WHERE id='new-class'").fetchall()
        assert not db.execute("SELECT 1 FROM pilot_extensions WHERE feature='chinese'").fetchall()
        for table in ("ec_answers", "eg_runs", "eg_showcase"):
            assert db.execute(f"SELECT learner_id FROM {table}").fetchall() == [("student-a",)]
        for table in ("eg_rooms", "eg_posts"):
            assert db.execute(f"SELECT class_id FROM {table}").fetchall() == [("class-a",)]
        for table in ("em_messages", "em_notes"):
            assert db.execute(f"SELECT body FROM {table}").fetchall() == [("class-a/student-a",)]
    assert len(pilot_env.rows("SELECT * FROM em_messages")) == 3


async def test_restore_filters_new_memberships_in_tables_without_roster_foreign_keys(pilot_env, tmp_path):
    pilot = pilot_env.pilot
    for feature in ("words", "writing", "exams"):
        set_extension(pilot, "school-one", feature)
    sealed, recovered = tmp_path / "before.db", tmp_path / "after.db"
    snapshot(pilot, sealed)
    add_class(pilot_env)
    with pilot.transaction(write=True) as db:
        db.execute("INSERT INTO memberships VALUES ('class-a','student-b',?,NULL)", (pilot_env.time,))
    teacher, pupil, peer = [await pilot_env.client(who) for who in ("teacher-a", "student-a", "student-b")]
    task = (await writing.desk(teacher))["catalog"][0]["task"]
    for room in ("class-a", "new-class"):
        await words.send(teacher, words.PACKS, words.publish(classId=room))
        await writing.send(teacher, writing.ROOT + "/publish", writing.command(classId=room, task=task))
        await exams.post(teacher, exams.ROOT, exams.plan(classId=room, showBefore=0))
    for client in (pupil, peer):
        for assignment in (await words.send(client))["assignments"]:
            await words.send(client, words.REVIEWS, words.review(assignment["cards"][0]))
        for work in (await writing.desk(client))["works"]:
            await writing.send(client, writing.ROOT + "/" + work["id"] + "/submit", writing.writing())
    exam = (await exams.read(peer))["exams"][0]
    attempt = await exams.post(peer, exams.ATTEMPTS, exams.command(
        mode="drill", paper="grammar", examId=exam["id"], examVersion=1))
    await exams.post(peer, exams.ATTEMPTS + "/" + attempt["id"],
                     exams.command(action="save", expectedVersion=0, answers=["b"]))
    await writing.send(peer, writing.ROOT + "/personal", writing.command(genre="email"))
    restore(pilot, sealed, recovered)
    with sqlite3.connect(recovered) as db:
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        for table in ("ew_packs", "ee_exams"):
            assert db.execute(f"SELECT class_id FROM {table}").fetchall() == [("class-a",)]
        for table in ("ew_cards", "ew_memory", "ew_reviews", "ee_recipients"):
            assert db.execute(f"SELECT learner_id FROM {table}").fetchall() == [("student-a",)]
        assert db.execute("""SELECT t.class_id,w.learner_id FROM er_works w JOIN er_tasks t ON t.id=w.task_id
                             ORDER BY w.learner_id""").fetchall() == [("class-a", "student-a"), (None, "student-b")]
        assert db.execute("SELECT count(*) FROM er_versions").fetchone()[0] == 1
        assert db.execute("SELECT count(*) FROM er_receipts").fetchone()[0] == 3
        assert db.execute("SELECT learner_id,answers,exam_id,exam_version FROM ee_attempts").fetchall() == [
            ("student-b", '["b"]', None, None)]
        assert db.execute("SELECT count(*) FROM ee_requests").fetchone()[0] == 3


async def test_restore_drops_a_revoked_class_without_losing_personal_work_or_a_second_class(pilot_env, tmp_path):
    pilot = pilot_env.pilot
    for feature in ("words", "writing", "messages", "games", "wall"):
        set_extension(pilot, "school-one", feature)
    add_class(pilot_env)
    teacher, pupil = [await pilot_env.client(who) for who in ("teacher-a", "student-a")]
    for room in ("class-a", "new-class"):
        await words.send(teacher, words.PACKS, words.publish(classId=room))
    await words.send(pupil, words.REVIEWS + "/collect", words.STORY)
    work = await writing.assign(teacher, pupil)
    path = writing.ROOT + "/" + work["id"]
    await writing.send(pupil, path + "/submit", writing.writing())
    await writing.send(teacher, path + "/share", writing.command(submissionVersion=1, shareRevision=0, shared=True))
    card = await games.finished(pupil)
    await games.send(teacher, games.WALL, games.wall("open", 0))
    await games.send(pupil, games.WALL, games.wall("share", 1, showcaseId=card["id"]))
    threads = (await teacher.get(inbox.ROOT)).json()["threads"]
    thread = next(c["id"] for c in threads if c["classId"] == "class-a")
    assert (await teacher.post(f"{inbox.ROOT}/{thread}/messages", json=inbox.message())).is_success
    sealed, recovered = tmp_path / "before.db", tmp_path / "after.db"
    snapshot(pilot, sealed)
    with pilot.transaction(write=True) as db:
        db.execute("UPDATE memberships SET revoked_ms=? WHERE class_id='class-a' AND user_id='student-a'",
                   (pilot_env.time,))
    restore(pilot, sealed, recovered)
    with sqlite3.connect(recovered) as db:
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        for table in ("er_works", "er_tasks", "er_receipts", "er_versions", "er_shares", "eg_posts", "em_messages"):
            assert not db.execute(f"SELECT 1 FROM {table}").fetchall(), table
        assert db.execute("SELECT class_id FROM ew_packs").fetchall() == [("new-class",)]
        assert db.execute("SELECT count(*) FROM ew_cards WHERE learner_id='student-a'").fetchone()[0] == 2
        assert db.execute("SELECT id FROM eg_showcase").fetchall() == [(card["id"],)]


async def test_restore_checks_pdf_class_and_photo_grants_separately(pilot_env, tmp_path, monkeypatch):
    async def ocr(*args):
        return {"text": "Mia fixed the gate before sunset.", "quality": "needs_review", "reviewRequired": True}

    monkeypatch.setattr("lexiguide.pilot_materials._local_ocr", ocr)
    pilot = pilot_env.pilot
    set_extension(pilot, "school-one", "pdf")
    sealed, recovered = tmp_path / "before.db", tmp_path / "after.db"
    snapshot(pilot, sealed)
    add_class(pilot_env)
    upload = {"reviewedPages": materials.pages()}
    for who in ("student-a", "student-b", "new-student"):
        owner = await pilot_env.client(who)
        assert (await owner.post(materials.ROOT, json=upload)).is_success
    teacher = await pilot_env.client("teacher-a")
    for room in ("new-class", "class-a", None):
        draft = await teacher.post(materials.ROOT, json=upload | {"license": materials.LICENSE})
        assert draft.is_success
        if room:
            path = f"{materials.ROOT}/{draft.json()['id']}/1/publish"
            assert (await teacher.post(path, json=materials.REVIEW | {"classId": room})).is_success
    with pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET revoked_ms=1 WHERE learner_id='student-b' AND purpose='photos'")
    set_extension(pilot, "school-one", "pdf", False)
    restore(pilot, sealed, recovered)
    with sqlite3.connect(recovered) as db:
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        assert db.execute("SELECT owner_id,status,class_id FROM ep_revisions ORDER BY owner_id,status").fetchall() == [
            ("student-a", "private", None), ("teacher-a", "draft", None), ("teacher-a", "published", "class-a")]


async def test_restore_detaches_expired_exam_and_keeps_recent_downloadable_answers(pilot_factory, tmp_path):
    async with pilot_factory(SESSION_RETENTION_DAYS="1") as env:
        pilot = env.pilot
        set_extension(pilot, "school-one", "exams")
        teacher = await env.client("teacher-a")
        plan = await exams.post(teacher, exams.ROOT, exams.plan(classId="class-a", date="2027-01-15", showBefore=0))
        env.advance(1000)
        pupil = await env.client("student-a")
        start = exams.command(mode="drill", paper="grammar", examId=plan["id"], examVersion=1)
        attempt = await exams.post(pupil, exams.ATTEMPTS, start)
        await exams.post(pupil, exams.ATTEMPTS + "/" + attempt["id"],
                         exams.command(action="save", expectedVersion=0, answers=["b"]))
        sealed, recovered = tmp_path / "before.db", tmp_path / "after.db"
        snapshot(pilot, sealed)
        env.advance(DAY_MS)
        restore(pilot, sealed, recovered)
        restored = PilotDB(pilot.settings, clock=pilot.now_ms)
        restored.path = recovered
        with restored.transaction() as db:
            assert not db.execute("SELECT 1 FROM ee_exams").fetchall()
            assert not db.execute("SELECT 1 FROM ee_attempts WHERE exam_id IS NOT NULL").fetchall()
            record = export_records(restored, db, "student-a", env.time)["exam_plans"]
            assert record["attempts"][0]["answers"] == ["b"]
        env.app.state.reading.cleanup()
        assert not env.rows("SELECT 1 FROM ee_exams")
        assert not env.rows("SELECT 1 FROM ee_attempts WHERE exam_id IS NOT NULL")
        assert env.rows("SELECT answers FROM ee_attempts")[0][0] == '["b"]'
