"""Frozen, non-production six-week observations and independent arithmetic checks."""

import json
import os
from pathlib import Path
import subprocess
import sys

import pytest


def test_paired_with_attrition_duplicate_import_and_clock():
    from lexiguide.pilot_metrics import replay, fixture

    sample = fixture()
    for day in (0, 14, 30):
        early = replay(sample, day)
        assert early["main"]["pairs"] == 0 and early["main"]["meanDeltaPp"] is None
        assert early["main"]["pending"] == 3
        assert early["main"]["missing"] == 0
    report = replay(sample * 2, 42)
    assert report == replay(tuple(reversed(sample)), 42)
    main = report["main"]
    assert (main["pairs"], main["enrolled"], main["missing"]) == (2, 3, 1)
    assert main["baseline"] == {"num": 2, "den": 4, "rate": 0.5}
    assert main["endline"] == {"num": 3, "den": 4, "rate": 0.75}
    assert main["meanDeltaPp"] == main["pooledDeltaPp"] == 25
    assert main["missingReasons"] == {"absent": 1}
    assert report["teacher"]["decisions"] == 2 and report["teacher"]["under30s"] == 1
    assert report["interviews"] == {"num": 1, "den": 2, "rate": 0.5, "missing": 1}
    assert report["practice"]["completed"] == 2 and report["practice"]["started"] == 3
    assert report["practice"]["hints"] == 3 and report["practice"]["unfinishedHints"] == 2
    assert report["practice"]["hintsPerArticle"] == 1.5
    assert report["practice"]["offers"] == 1 and report["practice"]["clarifications"] == 1
    assert report["practice"]["pauses"] == 1
    expired = replay(sample, 50)
    assert expired["main"]["pairs"] == 0 and expired["main"]["meanDeltaPp"] is None
    assert expired["main"]["missingReasons"] == {"expired": 3}
    assert expired["main"]["baseline"]["rate"] is None


def test_unequal_denominators_accommodations_transfers_and_exclusions():
    from lexiguide.pilot_metrics import Pair, paired

    sample = [
        Pair("a", (0, 1), (1, 1)),
        Pair("b", (3, 3), (2, 3)),
        Pair("c", (0, 0), (0, 1)),
        Pair("d", (1, 1), (1, 1), "withdrawn"),
        Pair("e", (1, 2), None, "technical-loss"),
    ]
    result = paired(sample)
    assert result["meanDeltaPp"] == pytest.approx(100 / 3)
    assert result["pooledDeltaPp"] == 0
    assert result["missingReasons"] == {"no-valid-items": 1, "withdrawn": 1, "technical-loss": 1}
    assert paired([])["baseline"]["rate"] is None
    with pytest.raises(ValueError):
        paired([Pair("a", (2, 1), None)])


def test_unseen_forms_and_conflicting_receipts_fail_closed():
    from dataclasses import replace
    from lexiguide.pilot_metrics import replay, fixture

    sample = fixture()
    first = sample[0]
    with pytest.raises(ValueError):
        replay((*sample, replace(first, action="use-help")), 42)
    invalid = tuple(replace(r, form="harbour-bell.v1") if r.wave == "endline" else r for r in sample)
    with pytest.raises(ValueError):
        replay(invalid, 42)
    listen = tuple(replace(r, cohort="listen") if r.subject == "a" else r for r in sample)
    out = replay(listen, 42)
    assert out["listen"]["pairs"] == 1 and out["main"]["pairs"] == 1
    assert out["listen"]["meanDeltaPp"] == 50 and out["main"]["meanDeltaPp"] == 0
    assert out["practice"]["hintChange"] is None  # No baseline hints, never divide by zero.


def test_cli_is_read_only_synthetic_and_timezone_independent(tmp_path):
    cmd = [
        sys.executable,
        str(Path(__file__).resolve().parents[2] / "scripts/eval-pilot.py"),
        "--fixture",
        "paired-six-weeks",
    ]
    outputs = [
        subprocess.check_output(cmd, cwd=tmp_path, env={**os.environ, "TZ": tz, "DATA_DIR": str(tmp_path)})
        for tz in ("Pacific/Honolulu", "Asia/Hong_Kong", "Europe/London")
    ]
    assert len(set(outputs)) == 1 and not list(tmp_path.iterdir())
    data = json.loads(outputs[0])
    assert data["synthetic"] and not data["readyForStudents"] and data["realParticipants"] == 0
    assert [r["day"] for r in data["checkpoints"]] == [0, 14, 30, 42, 50]
    assert data["checkpoints"][3]["main"]["meanDeltaPp"] == 25
    assert data["checkpoints"][3]["main"]["observedWeeks"] == [1, 2, 3, 4, 5]
    assert data["checkpoints"][1]["main"]["observedWeeks"] == [1, 2]
    assert len(data["assignments"]) == len({r[0] for r in data["assignments"].values()}) == 7
    assert subprocess.run(cmd[:-1] + ["live"], cwd=tmp_path, capture_output=True).returncode != 0


async def test_frozen_three_person_cohort_via_actual_probe_routes_and_retained_projection(pilot_env):
    """Separate from the two-item arithmetic example. Third synthetic item is explicitly skipped."""
    from uuid import uuid4
    from lexiguide.pack_catalog import CATALOG
    from lexiguide.projection import measurement_summary
    from lexiguide.pilot_metrics import Pair, paired
    from lexiguide.retention import DAY_MS

    env, base = pilot_env, "/api/pilot/measurements"

    async def submit(client, url, data):
        response = await client.post(url, json=data)
        assert response.is_success, response.text
        return response.json()

    async def allocate(wave, letter, absent=False):
        t, s = await env.client("teacher-" + letter), await env.client("student-" + letter)
        key = await submit(t, base, dict(wave=wave, learnerId="student-" + letter))
        if absent:
            return
        form = base + "/" + key["id"]
        await submit(s, form + "/start", {})
        lesson = CATALOG.measurement_pack(wave, synthetic=True)
        actions = []
        for i, q in enumerate(lesson.questions[:2]):
            correct = i == 0 or (letter == "a" and wave == "endline")
            choice = next(
                sentence["id"]
                for sentence in lesson.sentences
                if (sentence["id"] in q["evidence"]) == correct
            )
            actions.extend([("pick", choice), ("next", "")])
        actions.append(("skip-check", ""))
        for version, (action, value) in enumerate(actions):
            body = dict(action=action, value=value, requestId=str(uuid4()), version=version)
            receipt = await submit(s, form + "/actions", body)
            assert await submit(s, form + "/actions", body) == receipt
        assert receipt["finished"]

    async def visible(letter, day):
        s, t = await env.client("student-" + letter), await env.client("teacher-" + letter)
        forms = (await s.get(base)).json()["forms"]
        teacher = (await t.get(base)).json()["forms"]
        for f in forms:
            if f["finished"]:
                other = next(r for r in teacher if r["id"] == f["id"])
                assert f["summary"] == other["summary"]
        path = "/api/me/data-requests"
        req = await submit(
            s, path, dict(kind="export", learnerId="student-" + letter, requestId=str(uuid4()))
        )
        export = await submit(
            s, path + "/" + req["id"] + "/download", {"code": env.invite("student-" + letter)}
        )
        finished = {f["wave"]: f["summary"] for f in forms if f["finished"]}
        assert export["measurementSummaries"] == finished
        if day >= 42:
            assert not any(r["wave"] == "baseline" for r in export["checkResponses"])
        assert export["summary"]["started"] == 0
        return finished

    prior = 0
    for day in (0, 14, 30, 42, 50):
        env.advance((day - prior) * DAY_MS)
        prior = day
        env.app.state.reading.cleanup()
        if day in (0, 42):
            for letter in "abc":
                await allocate("baseline" if day == 0 else "endline", letter, day == 42 and letter == "c")
        seen = {letter: await visible(letter, day) for letter in "abc"}
        with env.pilot.transaction() as db:
            raw = measurement_summary(db, "baseline", "baseline", "main", env.time)
        if day < 50:
            assert (raw["numerator"], raw["denominator"], raw["missing"]) == (3, 6, 3)
            assert all(r["baseline"]["den"] == 2 for r in seen.values())
        else:
            assert raw is None and all("baseline" not in r for r in seen.values())
        if day == 42:

            def score(row, wave):
                if wave in row:
                    return row[wave]["num"], row[wave]["den"]

            result = paired(
                [Pair(k, score(row, "baseline"), score(row, "endline")) for k, row in seen.items()]
            )
            assert (result["pairs"], result["missing"], result["meanDeltaPp"]) == (2, 1, 25)


async def test_weekly_slots_are_distinct_and_restore_does_not_reopen_exposed_forms(pilot_env, tmp_path):
    import sqlite3
    from contextlib import closing
    from uuid import uuid4
    from lexiguide.pack_catalog import CATALOG
    from lexiguide.pilot_backup import snapshot, restore
    from lexiguide.retention import DAY_MS

    env = pilot_env
    base = "/api/pilot/measurements"
    seen = set()
    for n in range(1, 6):
        env.advance(7 * DAY_MS)
        wave = "weekly" if n == 1 else f"weekly-{n}"
        teacher, student = await env.client("teacher-a"), await env.client("student-a")
        body = {"learnerId": "student-a", "wave": wave}
        result = await teacher.post(base, json=body)
        assert result.status_code == 200, result.text
        assert (await teacher.post(base, json=body)).json() == result.json()
        path = base + "/" + result.json()["id"]
        if n == 5:
            snapshot(env.pilot, tmp_path / "before.db")
        data = (await student.post(path + "/start", json={})).json()
        assert data["level"] == 1 and not data["listen"]
        assert data["title"] not in seen
        seen.add(data["title"])
        with pytest.raises(KeyError):
            CATALOG.measurement_pack(wave)
        for i in range(3):
            response = await student.post(
                path + "/actions", json=dict(requestId=str(uuid4()), version=i, action="skip-check", value="")
            )
            assert response.is_success, response.text
        assert response.json()["finished"]
    assert len(seen) == 5
    assert len(env.rows("SELECT * FROM probe_exposure")) == 5
    assert len(env.rows("SELECT * FROM measurement_allocations")) == 15
    assert (await teacher.post(base, json=dict(body, wave="weekly-6"))).status_code == 400
    restore(env.pilot, tmp_path / "before.db", tmp_path / "after.db")
    with closing(sqlite3.connect(tmp_path / "after.db")) as db:
        assert db.execute("SELECT count(*) FROM probe_exposure").fetchone()[0] == 5
        assert db.execute("SELECT count(*) FROM learning_facts WHERE purpose='weekly-5'").fetchone()[0] == 3
        assert not db.execute("PRAGMA foreign_key_check").fetchall()


def test_upgrade_keeps_existing_measurement_forms_events_and_foreign_keys(tmp_path):
    from lexiguide.pilot_admin import provision_synthetic
    from lexiguide.pilot_db import PilotDB
    from lexiguide.config import get_settings

    db = PilotDB(
        get_settings(
            {
                "APP_PROFILE": "pilot", "PILOT_STORAGE": "sqlite-legacy",
                "DATA_DIR": str(tmp_path),
                "PILOT_ORIGIN": "https://pilot.test",
                "PILOT_SUMMARY_DAYS": "49",
                "PILOT_IDENTITY_SOURCE": "school-roster",
            }
        )
    )
    db.initialize(through=12)
    provision_synthetic(db)
    with db.transaction(write=True) as tx:
        tx.execute("INSERT INTO probe_forms VALUES ('f','student-a','weekly','hill-post.v1','main',1,2,2,50)")
        tx.execute("INSERT INTO probe_events VALUES ('f',1,'r',0,'skip-check','',2)")
    db.initialize()
    db.initialize()
    with db.transaction(write=True) as tx:
        assert tx.execute("SELECT MAX(version) FROM schema_migrations").fetchone()[0] >= 13
        assert (
            tx.execute(
                "SELECT action FROM probe_events JOIN probe_forms ON id=stream WHERE wave='weekly'"
            ).fetchone()[0]
            == "skip-check"
        )
        tx.execute("DELETE FROM probe_forms")
        assert not tx.execute("SELECT * FROM probe_events").fetchall()


def test_wave_coverage_is_stratified_and_teacher_visits_expire_after_30_days():
    from dataclasses import replace
    from lexiguide.pilot_metrics import fixture, replay

    sample = tuple(
        replace(r, cohort="listen") if r.subject == "a" else r
        for r in fixture()
        if r.wave != "weekly-2" or r.subject == "a"
    )
    out = replay(sample, 42)
    assert out["main"]["waves"]["endline"] == {"num": 1, "den": 2, "rate": 0.5, "missingItems": 4}
    assert out["listen"]["waves"]["endline"] == {"num": 2, "den": 2, "rate": 1, "missingItems": 1}
    assert out["main"]["observedWeeks"] == [1, 3, 4, 5]
    assert out["listen"]["observedWeeks"] == [1, 2, 3, 4, 5]
    assert out["teacher"]["teachers"] == 1 and out["teacher"]["decisions"] == 2
    assert replay(sample, 50)["teacher"]["elapsedMs"] == [30000]


async def test_reconsent_cannot_export_withdrawn_answers_or_silently_move_an_active_cohort(pilot_env):
    from uuid import uuid4
    from lexiguide.consents import record_consent
    from test_measurement import allocate, command, BASE, ASSIGN

    env = pilot_env
    t, s, path = await allocate(env)
    assert (await s.post(path + "/start", json={})).is_success
    assert (await s.post(path + "/actions", json=command(0, "pick", "harbour-bell-s2"))).is_success
    conflict = await t.post(BASE, json=dict(ASSIGN, wave="weekly-2", listen=True))
    g = await env.client("guardian-a")
    key = env.rows("""SELECT id FROM consents WHERE learner_id='student-a'
        AND authority='guardian' AND purpose='evaluation' AND revoked_ms IS NULL""")[0][0]
    assert (await g.post(f"/api/consents/{key}/revoke", json={})).is_success
    with env.pilot.transaction(write=True) as db:
        record_consent(
            db,
            "student-a",
            "guardian-a",
            "guardian",
            "evaluation",
            "synthetic-v1",
            env.time,
            env.time + 86_400_000,
        )
    assert not (await s.get(BASE)).json()["forms"]
    root = "/api/me/data-requests"
    result = await s.post(root, json=dict(kind="export", learnerId="student-a", requestId=str(uuid4())))
    export = await s.post(
        root + "/" + result.json()["id"] + "/download", json={"code": env.invite("student-a")}
    )
    assert export.is_success and not export.json()["measurementSummaries"]
    assert not export.json()["checkResponses"]
    assert conflict.status_code == 409
