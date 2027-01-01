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
