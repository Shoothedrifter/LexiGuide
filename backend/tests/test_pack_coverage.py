"""The candidate inventory and the count actually cleared by two educators must stay separate."""
from collections import Counter
import json
from pathlib import Path
import subprocess
import sys

import pytest

from lexiguide import pack_catalog as catalog


def test_candidates_have_bilingual_support_and_independent_parallel_forms():
    entries = catalog.read_entries()
    practice = [row for row in entries if row["purpose"] == "practice"]
    assert len(practice) == 12
    assert Counter(row["grade"] for row in practice) == {"F1": 4, "F2": 4, "F3": 4}
    assert sum(len(row["questions"]) for row in practice) >= 36
    assert not [row for row in entries if row["reviewStatus"] == "approved"]
    assert catalog.practice_versions() == ("reading-01.v1", "seed-shelf.v1")
    skills = {"explicit-evidence", "context-meaning", "inference"}
    for row in practice[2:]:
        assert {q["skillId"] for q in row["questions"]} == skills
        with pytest.raises(KeyError):
            catalog.resolve_pack(row["version"])
    probes = []
    for purpose in ("baseline", "weekly", "endline"):
        with pytest.raises(KeyError):
            catalog.measurement_pack(purpose)
        probe = catalog.measurement_pack(purpose, synthetic=True)
        assert {q["skillId"] for q in probe.questions} == skills
        assert len(probe.questions) == 3
        assert probe.pack not in catalog.practice_versions()
        with pytest.raises(KeyError):
            catalog.resolve_pack(probe.pack)
        probes.append(probe)
    assert len({s["text"] for probe in probes for s in probe.sentences}) == sum(len(p.sentences) for p in probes)
    assert len({q["id"] for probe in probes for q in probe.questions}) == 9
    assert abs(len(" ".join(s["text"] for s in probes[0].sentences).split()) -
               len(" ".join(s["text"] for s in probes[2].sentences).split())) <= 8
    assert len(probes[0].sentences) == len(probes[2].sentences)
    for row in entries:
        for question in row["questions"]:
            assert len(question["hints"]) == 4
            assert all(h["en"] and h["zh"] for h in question["hints"])
            assert question["ask"]["zh"] and question["rephrase"]["zh"]


@pytest.mark.parametrize("defect", [
    {"reviewer": ""}, {"reviewDate": ""}, {"reviewDate": "2026-14-41"},
    {"reviewer": "first"}, {"scope": "synthetic-only"}, {"rightsSource": ""},
])
def test_publication_requires_distinct_reviewers_scope_date_and_provenance(defect):
    row = next(r for r in catalog.read_entries() if r["purpose"] == "practice" and r["reviewStatus"] == "draft")
    row.update(reviewStatus="approved", blindReader="first", reviewer="second", reviewDate="2026-12-10",
               scope="school-pilot")
    assert catalog.Catalog([row]).practice_versions() == (row["version"],)
    row.update(defect)
    with pytest.raises(ValueError):
        catalog.Catalog([row])


@pytest.mark.parametrize("defect", ["hint", "example", "passage", "question", "id", "legacy", "pool"])
def test_reject_malformed_drafts_and_cross_pool_exposure(defect):
    entries = catalog.read_entries()
    probe = next(r for r in entries if r["purpose"] == "baseline")
    draft = next(r for r in entries if r["purpose"] == "practice" and r["reviewStatus"] == "draft")
    if defect == "hint":
        draft["questions"][0]["hints"].pop()
    elif defect == "example":
        draft["questions"][0]["hints"][-1].pop("zh")
    elif defect == "passage":
        draft["sentences"] = probe["sentences"]
        draft["wordCount"] = probe["wordCount"]
        draft["glosses"] = probe["glosses"]
        for dq, pq in zip(draft["questions"], probe["questions"]):
            dq["evidence"] = pq["evidence"]
    elif defect == "question":
        draft["questions"][0]["ask"]["en"] = probe["questions"][0]["ask"]["en"].upper()
    elif defect == "id":
        draft["questions"][0]["id"] = probe["questions"][0]["id"]
    elif defect == "legacy":
        draft["reviewStatus"] = "legacy"
    elif defect == "pool":
        probe["purpose"] = "practice"
    with pytest.raises(ValueError):
        catalog.Catalog(entries)


def test_batch_audit_reports_hold_reasons_and_strict_release_fails():
    script = Path(__file__).resolve().parents[2] / "scripts" / "validate-packs.py"
    assert script.is_file(), "missing publication checker"
    result = subprocess.run([sys.executable, script], text=True, capture_output=True)
    assert result.returncode == 0, result.stderr
    report = json.loads(result.stdout)
    assert [row["candidates"] for row in report["batches"]] == [2, 6, 12]
    assert all(row["approved"] == 0 and row["held"] for row in report["batches"])
    assert report["crossPoolDuplicates"] == 0
    assert report["releaseReady"] is False
    strict = subprocess.run([sys.executable, script, "--release"], text=True, capture_output=True)
    assert strict.returncode != 0
    assert json.loads(strict.stdout)["releaseReady"] is False


def test_static_audit_rejects_private_material_even_in_an_unreferenced_chunk(tmp_path):
    script = Path(__file__).resolve().parents[2] / "scripts" / "validate-packs.py"
    probe = catalog.measurement_pack("baseline", synthetic=True)
    for secret in [probe.sentences[0]["text"], probe.questions[0]["ask"]["en"],
                   catalog.resolve_pack("reading-01.v1").questions[0]["reasons"][0],
                   catalog.resolve_pack("seed-shelf.v1").questions[0]["hints"][2]["zh"]]:
        (tmp_path / "chunk.js").write_text(json.dumps(secret, ensure_ascii=False), encoding="utf-8")
        check = subprocess.run([sys.executable, script, "--dist", tmp_path], text=True, capture_output=True)
        assert check.returncode == 1
        assert "chunk.js" in check.stdout and secret not in check.stdout


def test_release_report_counts_only_distinct_approved_articles_and_separate_forms():
    rows = catalog.read_entries()
    for row in rows:
        if row["pool"] != "legacy-check":
            row.update(reviewStatus="approved", blindReader="reader", reviewer="reviewer",
                       reviewDate="2026-12-27", scope="school-pilot")
    assert catalog.Catalog(rows).audit()["releaseReady"] is True
    rows[-1].update(reviewStatus="withdrawn")
    assert catalog.Catalog(rows).audit()["releaseReady"] is False
    rows[-1].update(reviewStatus="approved")
    next(r for r in rows if r["purpose"] == "endline").update(reviewStatus="withdrawn")
    assert catalog.Catalog(rows).audit()["releaseReady"] is False
