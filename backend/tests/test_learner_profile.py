"""Private, resumable starting checks never count toward an independent measure."""
import pytest

PROFILE = "/api/me/profile"
PROGRESS = "/api/me/progress/"
FORM = {"alias": "Kite", "grade": "F2", "goal": "reading", "minutes": 15,
        "interests": ["nature"], "difficulties": ["words"], "preferences": ["examples"]}


def progress(*answers, version=0, status="draft"):
    return {"expectedVersion": version, "source": "starting-check", "revision": "start.v1",
            "status": status, "step": len(answers), "responses": list(answers)}


async def test_two_devices_resume_separate_activities_and_preferences(pilot_env):
    one = await pilot_env.client("student-a")
    two = await pilot_env.client("student-a")
    initial = await one.get(PROFILE)
    assert initial.status_code == 200
    assert initial.json()["version"] == 0 and initial.json()["profile"] is None
    saved = await one.put(PROFILE, json={"expectedVersion": 0, "profile": FORM})
    assert saved.status_code == 200 and saved.json()["version"] == 1
    assert (await one.put(PROGRESS + "reading", json=progress("a", "b"))).is_success
    assert (await one.put(PROGRESS + "writing", json=progress("The pier is near my school."))).is_success
    restored = (await two.get(PROFILE)).json()
    assert restored["learnerId"] == "student-a" and restored["profile"] == FORM
    assert restored["progress"]["reading"]["step"] == 2
    assert restored["progress"]["writing"]["responses"] == ["The pier is near my school."]
    assert (await two.put(PROGRESS + "reading", json=progress("a", "b", "c", version=1))).is_success
    assert (await one.get(PROFILE)).json()["progress"]["reading"]["step"] == 3
    other = await pilot_env.client("student-b")
    private = (await other.get(PROFILE)).json()
    assert private["profile"] is None and private["progress"] == {}


async def test_student_only_with_current_reading_consent_and_session_owner(pilot_env):
    learner = await pilot_env.client("student-a")
    for actor in ("teacher-a", "guardian-a", None):
        who = await pilot_env.client(actor) if actor else await pilot_env.anonymous()
        status = 404 if actor else 401
        assert (await who.get(PROFILE)).status_code == status
        assert (await who.put(PROFILE, json={"expectedVersion": 0, "profile": FORM})).status_code == status
        assert (await who.put(PROGRESS + "words", json=progress("a"))).status_code == status
    # A tab left open during a shared-browser account change must not save into the new session.
    assert (await learner.put(PROGRESS + "reading", json=progress("a"),
                              headers={"X-LexiGuide-Owner": "student-b"})).status_code == 404
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET revoked_ms=? WHERE learner_id='student-a' AND purpose='reading'",
                   (pilot_env.time,))
    assert (await learner.get(PROFILE)).status_code == 404
    assert (await learner.put(PROGRESS + "reading", json=progress("a"))).status_code == 404
    assert not pilot_env.rows("SELECT * FROM learner_progress")


async def test_stale_device_cannot_replace_newer_profile_or_progress(pilot_env):
    one, two = [await pilot_env.client("student-a") for _ in range(2)]
    for route, original, stale in (
        (PROFILE, {"expectedVersion": 0, "profile": FORM},
         {"expectedVersion": 0, "profile": {"alias": "Cloud", "grade": "F1"}}),
        (PROGRESS + "reading", progress("a"), progress("b")),
    ):
        assert (await one.put(route, json=original)).is_success
        clash = await two.put(route, json=stale)
        assert clash.status_code == 409 and clash.json()["currentVersion"] == 1
    current = (await two.get(PROFILE)).json()
    assert current["profile"] == FORM and current["progress"]["reading"]["responses"] == ["a"]


async def test_cancel_reassessment_restores_last_submission_and_skips_are_neutral(pilot_env):
    learner = await pilot_env.client("student-a")
    basic = {"alias": "Cat", "grade": "F1"}
    assert (await learner.put(PROFILE, json={"expectedVersion": 0, "profile": basic})).is_success
    url = PROGRESS + "writing"
    first = ["A hill is nearby.", "I walk there.", "It is quiet."]
    assert (await learner.put(url, json=progress(*first, status="submitted"))).is_success
    assert (await learner.put(url, json=progress("The station is busy.", version=1))).is_success
    cancel = await learner.put(url, json=progress(version=2, status="cancel"))
    assert cancel.status_code == 200
    assert (await learner.put(PROGRESS + "reading", json=progress(status="skipped"))).is_success
    restored = (await learner.get(PROFILE)).json()
    assert restored["profile"] == basic
    assert restored["progress"]["writing"]["responses"] == first
    assert restored["progress"]["writing"]["status"] == "submitted"
    assert restored["progress"]["reading"]["suggestion"] is None
    assert not pilot_env.rows("SELECT * FROM learning_facts")
    assert not pilot_env.rows("SELECT * FROM measurement_allocations")


@pytest.mark.parametrize("bad", [
    {"diagnosis": "none"}, {"fontSize": 22}, {"ttsVoice": "ava"}, {"learnerId": "student-b"},
    {"grade": "F7"}, {"alias": "   "}, {"alias": "X" * 31}, {"minutes": True},
    {"preferences": ["diagnosis"]}, {"interests": ["nature", "nature"]}, {"difficulties": [{}]},
])
async def test_profile_whitelist_excludes_diagnoses_device_preferences_and_invalid_input(pilot_env, bad):
    learner = await pilot_env.client("student-a")
    result = await learner.put(PROFILE, json={"expectedVersion": 0, "profile": FORM | bad})
    assert result.status_code == 400
    assert not pilot_env.rows("SELECT * FROM learner_profiles")


@pytest.mark.parametrize("activity,body", [
    ("reading", progress("a") | {"source": "classroom"}),
    ("reading", progress("a") | {"revision": "later"}),
    ("reading", progress("a") | {"step": True}),
    ("reading", progress("a") | {"learnerId": "student-b"}),
    ("reading", progress("a") | {"expectedVersion": False}),
    ("reading", progress("a", status="submitted")),
    ("reading", progress("outside")), ("words", progress("a", "b", "c", "a", "b", "c", "a")),
    ("writing", progress(" ")), ("writing", progress("A" * 501)),
    ("writing", progress("First.", "Second.", status="submitted")),
    ("speaking", progress("a", status="submitted") | {"audio": "data:audio"}),
    ("writing", progress(version=0, status="cancel")), ("unknown", progress("a")),
])
async def test_progress_rejects_spoofing_audio_unknown_versions_and_invalid_lengths(pilot_env, activity, body):
    learner = await pilot_env.client("student-a")
    response = await learner.put(PROGRESS + activity, json=body)
    assert response.status_code == 400
    assert not pilot_env.rows("SELECT * FROM learner_progress")


async def test_starting_checks_are_synthetic_only_no_private_keys_or_grades(pilot_env):
    learner = await pilot_env.client("student-a")
    doc = (await learner.get(PROFILE)).json()
    checks = doc["checks"]
    assert {key: len(items) for key, items in checks.items()} == {
        "reading": 4, "reading-long": 6, "words": 6, "writing": 3, "speaking": 1}
    assert len({item["text"] for item in checks["reading-long"]}) == 3
    for activity, items in checks.items():
        for item in items:
            assert item["question"]["en"] and item["question"]["zh"]
            assert "answer" not in item and "correct" not in item
        answers = ["a"] * len(items) if activity != "writing" else ["Blue.", "Red.", "Green."]
        response = await learner.put(PROGRESS + activity, json=progress(*answers, status="submitted"))
        assert response.status_code == 200
        row = (await learner.get(PROFILE)).json()["progress"][activity]
        assert row["suggestion"] and "score" not in row and "grade" not in row
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET version='school-v1' WHERE learner_id='student-a'")
    blocked = (await learner.get(PROFILE)).json()
    assert not blocked["checks"] and not blocked["progress"]
    assert (await learner.put(PROGRESS + "words", json=progress("a"))).status_code == 404


async def test_export_expiry_and_erasure_cover_personal_starting_work(pilot_env):
    from uuid import uuid4

    learner, family = await pilot_env.client("student-a"), await pilot_env.client("guardian-a")
    assert (await learner.put(PROFILE, json={"expectedVersion": 0, "profile": FORM})).is_success
    assert (await learner.put(PROGRESS + "writing", json=progress("My private draft."))).is_success
    base = "/api/me/data-requests"
    for client, actor in ((learner, "student-a"), (family, "guardian-a")):
        receipt = await client.post(base, json={"kind": "export", "requestId": str(uuid4()), "learnerId": "student-a"})
        export = await client.post(f"{base}/{receipt.json()['id']}/download", json={"code": pilot_env.invite(actor)})
        assert export.status_code == 200
        assert ("My private draft." in export.text) == (client is learner)
        assert ("Kite" in export.text) == (client is learner)
    pilot_env.advance(30 * 86400000 + 1)
    learner = await pilot_env.client("student-a")
    current = (await learner.get(PROFILE)).json()
    assert current["profile"] is None and not current["progress"]
    assert (await learner.put(PROFILE, json={"expectedVersion": 0, "profile": FORM})).is_success
    assert (await learner.put(PROGRESS + "writing", json=progress("A fresh draft."))).is_success
    result = await learner.post(base, json={"kind": "erase", "requestId": str(uuid4()),
                                            "code": pilot_env.invite("student-a")})
    assert result.json()["status"] == "done"
    for table in ("learner_profiles", "learner_progress"):
        assert not pilot_env.rows(f"SELECT * FROM {table}")


def test_restore_keeps_only_current_unmodified_records_and_cleanup_expires_each_submission(tmp_path):
    import sqlite3
    from pathlib import Path
    from lexiguide.learner_profile import cleanup_profile, restore_profile

    schema = (Path(__file__).parents[1] / "lexiguide/migrations/007_profile.sql").read_text()
    db = sqlite3.connect(":memory:")
    original = 1_800_000_000_000
    now = original + 30 * 86400000 + 1
    db.executescript(schema)
    db.executemany("INSERT INTO learner_profiles VALUES (?,1,'{}',?)",
                   [("a", original), ("b", original), ("c", original)])
    db.execute("""INSERT INTO learner_progress VALUES
        ('a','writing','starting-check','start.v1',2,'draft',1,'["New."]',?,'["Old."]',?)""", (now, original))
    db.commit()
    path = tmp_path / "live.db"
    authority = sqlite3.connect(path)
    db.backup(authority)
    with authority:
        authority.execute("UPDATE learner_profiles SET version=2 WHERE learner_id='a'")
        authority.execute("DELETE FROM learner_profiles WHERE learner_id='b'")
    authority.close()
    db.execute("ATTACH DATABASE ? AS live", (str(path),))
    restore_profile(db, now)
    assert db.execute("SELECT learner_id FROM learner_profiles").fetchall() == [("c",)]
    cleanup_profile(db, now, 30)
    assert not db.execute("SELECT * FROM learner_profiles").fetchall()
    assert db.execute("SELECT responses,submitted FROM learner_progress").fetchall() == [('["New."]', None)]
    cleanup_profile(db, now + 30 * 86400000 + 1, 30)
    assert not db.execute("SELECT * FROM learner_progress").fetchall()
    db.close()
