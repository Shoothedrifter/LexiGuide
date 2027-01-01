"""Publication, old version replay, and the public projection of the reading catalogue."""
from copy import deepcopy
from dataclasses import FrozenInstanceError
from uuid import uuid4

from fastapi import FastAPI
import httpx
import pytest

from lexiguide import pack_catalog as catalog


def test_exact_resolution_is_deeply_immutable_and_preserves_legacy_version():
    city = catalog.resolve_pack("reading-01", "reading-01.v1")
    assert city == catalog.resolve_pack("reading-01.v1")
    assert city.questions[0]["id"] == "friends"
    assert city.questions[0]["skillId"] == "explicit-evidence"
    assert city.questions[0]["evidence"] == {"p3s2"}
    with pytest.raises(FrozenInstanceError):
        city.pack = "reading-01.v2"
    with pytest.raises(TypeError):
        city.questions[0]["ask"]["en"] = "replacement"
    with pytest.raises(TypeError):
        city.sentences[0]["text"] = "replacement"
    with pytest.raises(KeyError):
        catalog.resolve_pack("seed-shelf", "reading-01.v1")
    with pytest.raises(KeyError):
        catalog.resolve_pack("reading-01", "reading-01.v99")
    assert catalog.resolve_pack("seed-shelf.v1").questions[1]["skillId"] == "inference"


def signed(entry):
    # Isolated test signatures never enter the real manifest.
    return dict(entry, reviewStatus="approved", scope="school-pilot",
                blindReader="synthetic-1", reviewer="synthetic-2", reviewDate="2026-12-12")


def test_reordered_v2_does_not_change_v1_or_allow_new_work_on_a_withdrawn_version():
    v1 = signed(catalog.read_entries()[0])
    v2 = deepcopy(v1)
    v2["version"] = "reading-01.v2"
    v2["sentences"][0:2] = v2["sentences"][1::-1]
    v1["reviewStatus"] = "withdrawn"
    packs = catalog.Catalog([v1, v2])
    v2["questions"][0]["ask"]["en"] = "changed after loading"
    assert packs.practice_versions() == ("reading-01.v2",)
    assert packs.resolve_pack("reading-01.v1").sentences[0]["id"] == "p1s1"
    assert packs.resolve_pack("reading-01", "reading-01.v2").sentences[0]["id"] == "p1s2"
    assert "Leo" in packs.resolve_pack("reading-01.v2").questions[0]["ask"]["en"]
    assert [row["version"] for row in packs.public_rows()] == ["reading-01.v2"]


@pytest.mark.parametrize("mutation", [
    lambda row: row["questions"][0]["ask"].pop("zh"),
    lambda row: row["questions"][0]["rephrase"].update(zh=" "),
    lambda row: row["questions"][0].update(evidence=["missing"]),
    lambda row: row["questions"][1].update(id="friends"),
    lambda row: row["questions"][1].update(skillId="unrecognised"),
    lambda row: row["sentences"][0].update(id="p1s2"),
    lambda row: row["sentences"][0].update(evidence=True),
    lambda row: row.update(version="seed-shelf.v2"),
    lambda row: row.update(wordCount=0),
])
def test_inconsistent_pack_cannot_be_published(mutation):
    row = signed(catalog.read_entries()[0])
    mutation(row)
    with pytest.raises(ValueError):
        catalog.Catalog([row])


async def test_preview_and_filters_never_publish_questions_or_private_pools():
    app = FastAPI()
    app.include_router(catalog.pack_router())
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        rows = (await client.get("/api/packs")).json()
        assert [row["version"] for row in rows] == ["reading-01.v1", "seed-shelf.v1"]
        assert set(rows[0]) == {"packId", "title", "version", "grade", "topic", "genre", "wordCount", "skills"}
        for key in ("grade", "topic", "genre"):
            assert (await client.get("/api/packs", params={key: "unknown"})).json() == []
        selected = await client.get("/api/packs", params={"topic": rows[1]["topic"], "length": "short"})
        assert selected.json() == [rows[1]]
        assert (await client.get("/api/packs?length=long")).json() == []
        preview = (await client.get("/api/packs/reading-01/reading-01.v1")).json()
        assert set(preview) == {*rows[0], "sentences", "glosses"}
        assert preview["sentences"][0]["text"] == "Leo moved to a new city last month."
        assert set(preview["sentences"][0]) == {"id", "paragraph", "text"}
        assert preview["glosses"]["p2s2"]["term"] == "bench"
        for row in catalog.read_entries()[2:]:
            response = await client.get(f"/api/packs/{row['packId']}/{row['version']}?synthetic=true")
            assert response.status_code == 404
            assert row["title"] not in response.text


async def test_pilot_catalogue_requires_a_session_and_preview_creates_no_attempt(pilot_env):
    anonymous = await pilot_env.anonymous()
    assert (await anonymous.get("/api/packs")).status_code == 401
    client = await pilot_env.client("student-a")
    assert (await client.get("/api/packs")).status_code == 200
    assert (await client.get("/api/packs/seed-shelf/seed-shelf.v1")).status_code == 200
    assert not pilot_env.rows("SELECT id FROM attempts")


def test_legacy_withdrawal_does_not_require_invented_signatures_or_orphan_the_check():
    rows = catalog.read_entries()
    ferry = next(row for row in rows if row["version"] == "ferry.v1")
    ferry.update(reviewStatus="withdrawn")
    retired = catalog.Catalog(rows)
    assert not retired.resolve_pack("reading-01.v1").lesson().has_check
    ferry.update(signed(ferry), reviewStatus="withdrawn")
    assert not catalog.Catalog(rows).resolve_pack("reading-01.v1").lesson().has_check
    rows[0].update(reviewStatus="withdrawn")
    retired = catalog.Catalog(rows)
    assert retired.practice_versions() == ("seed-shelf.v1",)
    assert retired.resolve_pack("reading-01.v1").title == "A New City"


def _live_consent(env, learner="student-a"):
    with env.pilot.transaction(write=True) as db:
        assert db.execute("""UPDATE consents SET version='school-live-v1'
            WHERE purpose='reading' AND learner_id=? AND revoked_ms IS NULL""", (learner,)).rowcount == 2


WORK = {"classId": "class-a", "target": "class", "pack": "reading-01.v1", "title": "City",
        "rubric": "Explain your evidence.", "due": "2027-02-01", "supportLimit": 3}
ATTEMPTS = "/api/pilot/attempts"
CLASSWORK = "/api/pilot/assignments"


@pytest.mark.parametrize("origin,live", [("https://pilot.test", True), ("https://school.example", False)])
async def test_non_fixture_rosters_do_not_inherit_legacy_practice_or_publication(pilot_factory, origin, live):
    async with pilot_factory(PILOT_ORIGIN=origin) as env:
        if live:
            _live_consent(env)
        teacher = await env.client("teacher-a")
        student = await env.client("student-a")
        for actor in (student, teacher):
            assert (await actor.get("/api/packs?synthetic=true")).json() == []
            assert (await actor.get("/api/packs/seed-shelf/seed-shelf.v1")).status_code == 404
            workspace = (await actor.get("/api/pilot/workspace")).json()["learners"][0]
            assert workspace["canRead"] and workspace["availablePacks"] == []
        for pack in ("reading-01.v1", "seed-shelf.v1"):
            assert (await student.post(ATTEMPTS, json={"pack": pack})).status_code == 404
            assert (await teacher.post(CLASSWORK, json={**WORK, "pack": pack})).status_code == 404
        assert not env.rows("SELECT * FROM assignments")
        assert not env.rows("SELECT * FROM attempts")


async def test_school_approval_allows_only_the_reviewed_pack_not_its_unreviewed_check(pilot_env, monkeypatch):
    _live_consent(pilot_env)
    rows = catalog.read_entries()
    rows[0] = signed(rows[0])
    approved = catalog.Catalog(rows)
    monkeypatch.setattr(catalog, "CATALOG", approved)
    teacher = await pilot_env.client("teacher-a")
    student = await pilot_env.client("student-a")
    assert [p["version"] for p in (await teacher.get("/api/packs")).json()] == ["reading-01.v1"]
    open_view = (await student.post(ATTEMPTS, json={"pack": WORK["pack"]})).json()
    assert open_view["checkAvailable"] is False
    assert (await teacher.post(CLASSWORK, json=WORK)).status_code == 200
    assert (await student.post(ATTEMPTS + "/" + open_view["attemptId"] + "/actions",
        json={"requestId": str(uuid4()), "version": 0, "action": "start-check", "value": ""})).status_code == 404


async def test_practice_and_assignment_recheck_scope_on_transition_to_a_live_roster(pilot_env):
    student = await pilot_env.client("student-a")
    teacher = await pilot_env.client("teacher-a")
    personal = (await student.post(ATTEMPTS, json={"pack": WORK["pack"]})).json()["attemptId"]
    path = ATTEMPTS + "/" + personal
    hint = {"requestId": str(uuid4()), "version": 0, "action": "hint", "value": ""}
    assert (await student.post(path + "/actions", json=hint)).status_code == 200
    work = (await teacher.post(CLASSWORK, json=WORK)).json()["id"]
    _live_consent(pilot_env)
    assert (await student.get(path)).status_code == 200
    assert (await teacher.get(path + "/report")).status_code == 200
    assert (await student.post(path + "/actions", json={**hint, "requestId": str(uuid4()), "version": 1})).status_code == 404
    assert (await student.post(path + "/share", json={"version": 1})).status_code == 404
    assert (await student.post(CLASSWORK + "/" + work + "/start", json={})).status_code == 404
    assert len(pilot_env.rows("SELECT * FROM attempts")) == 1
    assert len(pilot_env.rows("SELECT * FROM events")) == 1


async def test_mixed_class_cannot_publish_legacy_content_to_a_live_recipient(pilot_env):
    teacher = await pilot_env.client("teacher-a")
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("INSERT INTO memberships VALUES ('class-a','student-b',?,NULL)", (pilot_env.time,))
    _live_consent(pilot_env, "student-b")
    assert (await teacher.post(CLASSWORK, json=WORK)).status_code == 404
    assert not pilot_env.rows("SELECT * FROM assignments")
    assert (await teacher.post(CLASSWORK, json={**WORK, "target": "student", "targetId": "student-a"})).status_code == 200
