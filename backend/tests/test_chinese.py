"""E07. Only the synthetic school may rehearse unreviewed original Chinese material."""
import asyncio
import json
from uuid import uuid4

import pytest

from lexiguide.extensions import set_extension
from lexiguide.retention import DAY_MS

PATH = "/api/me/chinese"


def choice(task="reading", version=0, answer=1, **changes):
    return dict(subject="zh-Hant", source="practice", task=task, revision=1, expectedVersion=version,
                answer=answer, requestId=str(uuid4())) | changes


async def read(client, path=PATH):
    r = await client.get(path)
    assert r.status_code == 200, r.text
    return r.json()


async def send(client, command):
    r = await client.post(PATH, json=command)
    assert r.status_code == 200, r.text
    return r.json()


@pytest.fixture
async def school(pilot_env):
    set_extension(pilot_env.pilot, "school-one", "chinese")
    return pilot_env


async def test_preview_requires_active_synthetic_student_even_for_replays(pilot_env):
    student = await pilot_env.client("student-a")
    anon = await pilot_env.anonymous()
    assert (await anon.get(PATH)).status_code == 401
    assert (await student.get(PATH)).status_code == 404
    assert (await student.post(PATH, json=choice())).status_code == 404
    set_extension(pilot_env.pilot, "school-one", "chinese")
    for user in ("student-c", "teacher-a", "guardian-a"):
        client = await pilot_env.client(user)
        assert (await client.get(PATH)).status_code == 404
        assert (await client.post(PATH, json=choice())).status_code == 404
    assert (await student.get(PATH, headers={"X-LexiGuide-Owner": "student-b"})).status_code == 404
    assert (await student.get(PATH + "?learnerId=student-b")).status_code == 400
    command = choice()
    await send(student, command)
    set_extension(pilot_env.pilot, "school-one", "chinese", False)
    assert (await student.get(PATH)).status_code == 404
    assert (await student.post(PATH, json=command)).status_code == 404
    set_extension(pilot_env.pilot, "school-one", "chinese")
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET revoked_ms=1 WHERE learner_id='student-a' AND purpose='evaluation'")
    assert (await student.get(PATH)).status_code == 404
    assert (await student.post(PATH, json=command)).status_code == 404


async def test_chinese_progress_does_not_change_english_recommendation_measurement_or_exams(school):
    set_extension(school.pilot, "school-one", "exams")
    student = await school.client("student-a")
    path = "/api/pilot/attempts"
    attempt = (await student.post(path, json={"pack": "reading-01.v1"})).json()
    path += "/" + attempt["attemptId"]
    for index, (action, value) in enumerate([("pick", "p3s2"), ("reason", "He finds it hard to make friends."), ("next", "")]):
        response = await student.post(path + "/actions", json=dict(action=action, value=value, version=index,
                                                                   requestId=str(uuid4())))
        assert response.status_code == 200, response.text
    snapshots = (path, "/api/me/plan", "/api/me/summary", "/api/pilot/measurements", "/api/me/exams",
                 "/api/pilot/learners/student-a/support")
    before = [await read(student, key) for key in snapshots]
    assert before[0]["index"] == 1
    initial = await read(student)
    assert initial["reviewStatus"] == "pending" and not initial["skills"]
    assert initial["subject"] == "zh-Hant" and initial["source"] == "practice"
    assert set(initial["tasks"]) == {"reading", "classical", "words", "writing"}
    for task in initial["tasks"].values():
        assert task["subject"] == "zh-Hant" and task["revision"] == 1
        assert task["source"] == "practice" and task["version"] == 0 and not task["history"]
        for step in task["steps"]:
            assert 1 <= len(step["hints"]) <= 4
            assert not {"correct", "answer", "feedback", "evidence"} & set(step)
            assert all(isinstance(option, str) for option in step.get("choices", []))
    await send(student, choice())
    state = await read(student)
    assert state["tasks"]["reading"]["version"] == 1
    record, = state["tasks"]["reading"]["history"]
    assert record["matched"] and record["evidence"] == state["tasks"]["reading"]["lines"][1]
    assert "雨" in record["feedback"]
    assert state["skills"] == [dict(subject="zh-Hant", skill="提取資料", attempted=1, graded=1, matched=1)]
    assert [await read(student, key) for key in snapshots] == before
    assert not school.rows("SELECT * FROM probe_events") and not school.rows("SELECT * FROM ee_attempts")


async def test_overlapping_devices_resume_correct_revision_and_replay_once(school):
    first = await school.client("student-a")
    other = await school.client("student-a")
    sibling = await school.client("student-b")
    command = choice()
    receipt, replay = await asyncio.gather(send(first, command), send(other, command))
    assert receipt == replay and receipt["version"] == 1
    assert (await read(other))["tasks"]["reading"]["version"] == 1
    assert not (await read(sibling))["skills"]
    for conflict in (command | {"answer": 0}, command | {"task": "words"}, choice(),
                     choice(version=1, revision=2), choice("classical", 1)):
        assert (await other.post(PATH, json=conflict)).status_code == 409
    await send(other, choice(version=1, answer=0))
    assert await send(first, command) == receipt
    assert (await read(first))["tasks"]["reading"]["version"] == 2
    assert (await first.post(PATH, json=choice(version=2))).status_code == 409
    assert (await read(first))["tasks"]["classical"]["version"] == 0
    await send(sibling, command)
    assert (await read(sibling))["tasks"]["reading"]["version"] == 1


async def test_untrusted_subject_scores_and_unavailable_choices_cannot_be_saved(school):
    student = await school.client("student-a")
    for patch in [dict(learnerId="student-b"), dict(source="measurement"), dict(subject="en"), dict(task="unknown"),
                  dict(task=[]), dict(expectedVersion=True), dict(revision=True), dict(requestId="x"),
                  dict(matched=True), dict(answer=False), dict(answer=-1), dict(answer=3), dict(answer="1")]:
        assert (await student.post(PATH, json=choice(**patch))).status_code == 400
    assert not (await read(student))["skills"]


async def test_classical_annotations_character_form_meaning_and_rewrite_feedback(school):
    student = await school.client("student-a")
    initial = await read(student)
    classical = initial["tasks"]["classical"]
    assert classical["notes"] and "自編" in classical["origin"]
    for task, options in [("classical", [0, 1]), ("words", [1, 2]), ("writing", [0])]:
        for step, option in enumerate(options):
            await send(student, choice(task, step, option))
        task_data = (await read(student))["tasks"][task]
        assert all(row["feedback"] and row["evidence"] in task_data["lines"] for row in task_data["history"])
        if task == "writing":
            record, = task_data["history"]
            assert not record["matched"] and "口語" in record["feedback"]
        else:
            assert all(row["matched"] for row in task_data["history"])
    skills = {row["skill"] for row in (await read(student))["skills"]}
    assert {"文言字義", "理解因果", "辨形", "辨義", "口語轉書面語"} <= skills


async def test_private_writing_has_explicit_revision_and_self_check_without_grading(school):
    student = await school.client("student-a")
    await send(student, choice("writing", 0, 2))
    for value in ("  ", "字" * 501, True, ["段落"], "\ud800"):
        assert (await student.post(PATH, content=json.dumps(choice("writing", 1, value)))).status_code == 400
    plan = "時間、集合地點和雨天安排"
    draft = "明天下午三時到操場集合。"
    revision = "各位同學，請於明天下午三時在操場集合。如遇下雨，請到禮堂。"
    for index, text in enumerate((plan, draft, revision), 1):
        await send(student, choice("writing", index, text))
    second = await school.client("student-a")
    history = (await read(second))["tasks"]["writing"]["history"]
    assert [r["answer"] for r in history[1:]] == [plan, draft, revision]
    assert all(r["matched"] is None for r in history[1:])
    for value in ([0, 1], [0, 1, 1], [False, 1, 2], True):
        assert (await second.post(PATH, json=choice("writing", 4, value))).status_code == 400
    await send(second, choice("writing", 4, [0, 1, 2]))
    result = await read(student)
    assert result["tasks"]["writing"]["version"] == 5
    assert sum(skill["graded"] for skill in result["skills"]) == 1
    assert sum(skill["matched"] for skill in result["skills"]) == 1
    assert draft not in str(await read(await school.client("student-b")))
    assert draft not in str(await read(student, "/api/me/summary"))


async def test_private_export_expiry_erasure_and_age_boundary(school):
    from lexiguide import chinese
    student = await school.client("student-a")
    second = await school.client("student-b")
    await send(student, choice("writing", 0, 2))
    school.advance(DAY_MS)
    student = await school.client("student-a")
    second = await school.client("student-b")
    await send(student, choice("writing", 1, "合成備忘文字"))
    await send(second, choice("words"))
    with school.pilot.transaction(write=True) as db:
        assert "合成備忘文字" in str(chinese.export(db, "student-a", school.time))
        assert "合成備忘文字" not in str(chinese.export(db, "student-b", school.time))
        assert not chinese.export(db, "student-c", school.time)
    school.advance(29 * DAY_MS)
    student = await school.client("student-a")
    assert (await read(student))["tasks"]["writing"]["version"] == 2
    school.advance(1)
    assert not (await read(student))["skills"]
    with school.pilot.transaction(write=True) as db:
        assert not chinese.export(db, "student-a", school.time)
        chinese.cleanup(db, school.time - 30 * DAY_MS)
        assert not db.execute("SELECT 1 FROM ec_answers WHERE learner_id='student-a'").fetchone()
        assert chinese.export(db, "student-b", school.time)
        chinese.erase(db, "student-b")
        assert not db.execute("SELECT 1 FROM ec_answers").fetchone()


async def test_preview_rejects_unexpected_editions_and_unsafe_support(school, monkeypatch):
    from lexiguide import chinese
    student = await school.client("student-a")
    for key, value in (("subject", "en"), ("source", "assessment"), ("scope", "school-pilot"),
                       ("reviewStatus", "approved"), ("revision", 2)):
        with monkeypatch.context() as patch:
            patch.setitem(chinese.BOOK, key, value)
            assert (await student.get(PATH)).status_code == 404
            assert (await student.post(PATH, json=choice())).status_code == 404
    for key, value in (("hints", ["提示"] * 5), ("evidence", 0), ("correct", 3), ("feedback", [])):
        with monkeypatch.context() as patch:
            patch.setitem(chinese.BOOK["tasks"]["reading"]["steps"][0], key, value)
            assert (await student.get(PATH)).status_code == 404
            assert (await student.post(PATH, json=choice())).status_code == 404
    assert not (await read(student))["skills"]


async def test_private_drafts_export_when_disabled_and_cannot_be_restored_after_erasure(school, tmp_path):
    import sqlite3
    from lexiguide.pilot_backup import restore, snapshot
    student = await school.client("student-a")
    family = await school.client("guardian-a")
    await send(student, choice("writing", 0, 2))
    await send(student, choice("writing", 1, "不向家長分享的虛構草稿"))
    saved, recovered = tmp_path / "copy.db", tmp_path / "result.db"
    snapshot(school.pilot, saved)
    set_extension(school.pilot, "school-one", "chinese", False)
    root = "/api/me/data-requests"

    async def download(client, user):
        request = {"kind": "export", "learnerId": "student-a", "requestId": str(uuid4())}
        token = (await client.post(root, json=request)).json()["id"]
        response = await client.post(root + "/" + token + "/download", json={"code": school.invite(user)})
        assert response.status_code == 200
        return response.json()

    mine = (await download(student, "student-a"))["extensions"]["chinese"]
    assert mine[1]["answer"] == "不向家長分享的虛構草稿" and "requestId" not in str(mine)
    assert "chinese" not in (await download(family, "guardian-a")).get("extensions", {})
    erased = await student.post(root, json={"kind": "erase", "learnerId": "student-a", "requestId": str(uuid4()),
                                            "code": school.invite("student-a")})
    assert erased.json()["status"] == "done" and not school.rows("SELECT * FROM ec_answers")
    restore(school.pilot, saved, recovered)
    with sqlite3.connect(recovered) as db:
        assert not db.execute("SELECT * FROM ec_answers").fetchall()
