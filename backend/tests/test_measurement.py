from uuid import uuid4
from pathlib import Path
import json
import pytest

BASE = "/api/pilot/measurements"


def test_score_probe_separates_missing_accommodations_and_transfers():
    from lexiguide.measurement import score_probe
    pick = {"seq": 1, "action": "pick", "outcome": "matched"}
    wrong = dict(pick, outcome="retry")
    transfer = {"seq": 1, "action": "use-help"}
    def score(events, accommodations=()):
        return score_probe(events, accommodations)
    main = [score([pick, pick]), score([wrong, dict(pick, seq=2)]), score([transfer, dict(pick, seq=2)]),
            score([{"seq": 1, "action": "skip-check"}])]
    assert [sum(row[k] for row in main) for k in ("num", "den", "missing")] == [1, 3, 1]
    assert main[2]["transfer"] == "before-pick"
    later = score([pick, dict(transfer, seq=2)])
    assert later["num"] == 0 and later["den"] == 1 and later["transfer"] == "after-pick"
    aided = score([pick], ["listen"])
    assert (aided["num"], aided["den"], aided["cohort"]) == (1, 1, "listen")


async def test_form_is_server_owned_unseen_scoped_and_idempotent(pilot_env):
    env = pilot_env
    s, t, g, other = [await env.client(u) for u in ("student-a", "teacher-a", "guardian-a", "teacher-b")]
    data = {"learnerId": "student-a", "wave": "baseline"}
    for outsider in (s, g, other):
        assert (await outsider.post(BASE, json=data)).status_code == 404
    assert (await t.post(BASE, json={**data, "pack": "reading-01.v1"})).status_code == 400
    first = (await t.post(BASE, json=data)).json()
    assert (await t.post(BASE, json=data)).json() == first
    path = BASE + "/" + first["id"]
    assert len(env.rows("SELECT * FROM measurement_allocations")) == 3
    assert "sentences" not in str((await s.get(BASE)).json()) and "sentences" not in str(first)
    for outsider in (t, g, other):
        assert (await outsider.post(path + "/start", json={})).status_code == 404
    state = (await s.post(path + "/start", json={})).json()
    assert "evidence" not in state and "hints" not in state and "zh" not in state
    assert not state["listen"] and state["level"] == 1
    assert "sentences" not in str((await t.get(BASE)).json())
    def cmd(version, action, value=""):
        return {"requestId": str(uuid4()), "version": version, "action": action, "value": value}
    for forbidden in ("hint", "translate", "listen", "more"):
        assert (await s.post(path + "/actions", json=cmd(0, forbidden))).status_code == 400
    pick = cmd(0, "pick", "harbour-bell-s2")
    result = (await s.post(path + "/actions", json=pick)).json()
    assert result["version"] == 1 and "matched" not in str(result)
    assert (await s.post(path + "/actions", json=pick)).json() == result
    assert (await s.post(path + "/actions", json=cmd(0, "next"))).status_code == 409
    for seq, step in enumerate(["use-help", "hint", "translate", "next", "skip-check", "skip-check"], 1):
        reply = await s.post(path + "/actions", json=cmd(seq, step))
        assert reply.is_success, reply.text
    assert reply.json()["finished"] and "sentences" not in reply.json()
    assert (await s.post(path + "/start", json={})).json()["finished"]
    summary = (await t.get(BASE)).json()["forms"][0]["summary"]
    assert (summary["num"], summary["den"], summary["missing"], summary["afterPick"]) == (0, 1, 2, 1)
    assert len(env.rows("SELECT * FROM learning_facts WHERE purpose='baseline'")) == 7
    assert not env.rows("SELECT * FROM skill_progress")
    env.advance(42*86400000)
    t = await env.client("teacher-a")
    assert (await t.get(BASE)).json()["forms"][0]["summary"] == summary
    assert (await (await env.client("student-a")).post(path+"/start",json={})).status_code == 404
    env.advance(8*86400000)
    assert not (await (await env.client("teacher-a")).get(BASE)).json()["forms"]


async def test_teacher_review_is_append_only_and_first_pick_is_unchanged(pilot_env):
    env = pilot_env
    s, t, g = [await env.client(u) for u in ("student-a", "teacher-a", "guardian-a")]
    key = (await s.post("/api/pilot/attempts", json={"pack":"reading-01.v1"})).json()["attemptId"]
    for i, (action, value) in enumerate([("pick","p3s2"),("reason","not sure"),("reason","unsure still"),("next","")]):
        assert (await s.post("/api/pilot/attempts/"+key+"/actions", json={
            "version":i, "action":action, "value":value, "requestId":str(uuid4())})).is_success
    reviews = "/api/pilot/reviews"
    item = (await t.get(reviews)).json()["items"][0]
    assert item["original"] == "review" and item["reason"] == "unsure still"
    url = f"{reviews}/{key}/{item['seq']}"
    decision = {"decision":"accepted", "explanation":"Discussed evidence together"}
    for outsider in (g, s, await env.client("teacher-b")):
        assert (await outsider.post(url, json=decision)).status_code == 404
    assert (await t.post(url, json=decision)).is_success
    assert (await t.post(url, json=dict(decision, decision="needs_step"))).status_code == 409
    assert env.rows("SELECT outcome FROM events WHERE seq=3")[0][0] == "review"
    assert env.rows("SELECT first_pick FROM learning_facts WHERE seq=1")[0][0] == 1
    assert "Discussed" not in (await s.get(f"/api/pilot/attempts/{key}/report")).text


def test_reason_evaluation_is_reproducible():
    from lexiguide.measurement import evaluate_examples
    examples = json.loads((Path(__file__).parents[2] / "eval/reading-reasons.json").read_text())
    assert len(set(e["response"] for e in examples)) >= 50
    outcome = evaluate_examples(examples)
    assert outcome["falseAccepted"] == 0 and outcome["pending"] > 0


async def test_no_score_or_private_answer_channel_before_completion(pilot_env):
    env = pilot_env
    teacher, student = await env.client("teacher-a"), await env.client("student-a")
    body = {"learnerId":"student-a","wave":"endline","listen":True}
    item = (await teacher.post(BASE,json=body)).json()["id"]
    assert (await teacher.post(BASE,json=dict(body,listen=False))).status_code == 409
    path = BASE+"/"+item
    state = (await student.post(path+"/start",json={})).json()
    assert state["cohort"] == "listen" and state["listen"] and state["level"] == 1
    for i,(kind,value) in enumerate([("listen",""),("pick","lantern-shed-s3")]):
        result = await student.post(path+"/actions",json=dict(action=kind, value=value, version=i,requestId=str(uuid4())))
        assert result.is_success
    assert (await student.get(BASE)).json()["forms"][0]["summary"] is None
    assert (await student.get("/api/pilot/attempts/"+item+"/summary")).status_code == 404
    receipt = (await student.post("/api/me/data-requests",json={"kind":"export","requestId":str(uuid4())})).json()
    download = await student.post("/api/me/data-requests/"+receipt["id"]+"/download",json={"code":env.invite("student-a")})
    assert "matched" not in download.text and "retry" not in download.text
    assert (await teacher.get(BASE)).json()["forms"][0]["cohort"] == "listen"


async def test_revoke_stops_form_and_expiry_does_not_make_exposed_text_unseen(pilot_env):
    env = pilot_env
    t, s = await env.client("teacher-a"), await env.client("student-a")
    body = {"learnerId":"student-a","wave":"weekly"}
    item = (await t.post(BASE,json=body)).json()["id"]
    assert (await s.post(BASE+"/"+item+"/start",json={})).is_success
    env.advance(50 * 86400000)
    env.app.state.reading.cleanup()
    assert (await (await env.client("teacher-a")).post(BASE,json=body)).status_code == 409


ASSIGN = {"learnerId": "student-a", "wave": "baseline"}
LOCK = "/api/pilot/learners/student-a/support/explicit-evidence"


def command(version, action, value="", **extra):
    return {"version": version, "action": action, "value": value, "requestId": str(uuid4()), **extra}


async def allocate(env):
    teacher, student = await env.client("teacher-a"), await env.client("student-a")
    response = await teacher.post(BASE, json=ASSIGN)
    assert response.is_success, response.text
    return teacher, student, BASE + "/" + response.json()["id"]


async def test_transfer_uses_current_skill_lock_and_refilters_replayed_responses(pilot_env):
    teacher, student, path = await allocate(pilot_env)
    assert (await student.post(path + "/start", json={})).is_success
    assert (await teacher.put(LOCK, json={"expectedVersion": 0, "level": 1})).is_success
    stale = await student.post(path + "/actions", json=command(0, "use-help", supportVersion=0))
    assert stale.status_code == 409
    assert (await student.post(path + "/actions", json=command(0, "use-help"))).status_code == 400
    assert not pilot_env.rows("SELECT * FROM probe_events")
    assert (await teacher.put(LOCK, json={"expectedVersion": 1, "level": 2})).is_success
    initial = (await student.post(path + "/start", json={})).json()
    assert initial["level"] == 1 and initial["canTransfer"] and initial["supportVersion"] == 2
    transfer = command(0, "use-help", supportVersion=2)
    aided = (await student.post(path + "/actions", json=transfer)).json()
    assert aided["level"] == 2 and aided["hintLimit"] == 2 and not aided["canTransfer"]
    assert pilot_env.rows("SELECT outcome_code FROM learning_facts WHERE kind='use-help'")[0][0] == "1>2"
    for version, action in enumerate(["hint", "hint", "translate"], 1):
        result = await student.post(path + "/actions", json=command(version, action))
        assert result.is_success
    assert "zh" in result.json() and len(result.json()["hints"]) == 2
    assert (await student.post(path + "/actions", json=command(4, "hint"))).status_code == 400
    assert (await teacher.put(LOCK, json={"expectedVersion": 2, "level": 1})).is_success
    for suffix, payload in (("/start", {}), ("/actions", transfer)):
        restricted = (await student.post(path + suffix, json=payload)).json()
        assert restricted["level"] == 1 and not restricted["canTransfer"]
        assert "zh" not in restricted and "hints" not in restricted
    assert (await student.post(path + "/actions", json=command(4, "pick", "harbour-bell-s2"))).is_success
    assert pilot_env.rows("SELECT unassisted_first FROM learning_facts WHERE kind='pick'")[0][0] == 0
    following = (await student.post(path + "/actions", json=command(5, "next"))).json()
    assert following["canTransfer"] and following["level"] == 1  # A different skill.
    summary = (await teacher.get(BASE)).json()["forms"][0]["summary"]
    assert (summary["num"], summary["den"], summary["beforePick"]) == (0, 1, 1)


@pytest.mark.parametrize("status,field", [("technical-loss", "technicalLoss"), ("withdrawn", "withdrawn")])
async def test_partial_loss_disables_stream_and_excludes_item_from_score_and_help(pilot_env, status, field):
    teacher, student, path = await allocate(pilot_env)
    assert (await student.post(path + "/start", json={})).is_success
    for version, action in enumerate(("use-help", "hint", "translate")):
        assert (await student.post(path + "/actions", json=command(version, action))).is_success
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE measurement_allocations SET status=? WHERE item_version=?",
                   (status, "harbour-bell.v1:harbour-bell-fact"))
    assert (await student.post(path + "/actions", json=command(3, "pick", "harbour-bell-s2"))).status_code == 404
    assert (await student.post(path + "/start", json={})).status_code == 404
    assert (await teacher.post(BASE, json=ASSIGN)).status_code == 409
    form, = (await teacher.get(BASE)).json()["forms"]
    assert not form["available"]
    summary = form["summary"]
    assert summary[field] == 1 and summary["missing"] == 2 and summary["den"] == 0
    assert summary["hints"] == summary["translations"] == summary["beforePick"] == 0
    assert len(pilot_env.rows("SELECT * FROM probe_events")) == 3


def replace_baseline(monkeypatch):
    from lexiguide import pack_catalog
    # Simulate a redeployment with a signed replacement. No live manifest is edited.
    old = next(row for row in pack_catalog.read_entries() if row["version"] == "harbour-bell.v1")
    old.update(reviewStatus="withdrawn", scope="school-pilot", blindReader="test-one",
               reviewer="test-two", reviewDate="2026-12-12")
    new = dict(old, version="harbour-bell.v2", reviewStatus="approved")
    monkeypatch.setattr(pack_catalog, "CATALOG", pack_catalog.Catalog([old, new]))


@pytest.mark.parametrize("opened", [False, True])
async def test_withdrawn_pack_can_be_replaced_only_before_exposure(pilot_env, monkeypatch, opened):
    teacher, student, path = await allocate(pilot_env)
    if opened:
        assert (await student.post(path + "/start", json={})).is_success
    replace_baseline(monkeypatch)
    form, = (await student.get(BASE)).json()["forms"]
    assert not form["available"]
    assert (await student.post(path + "/start", json={})).status_code == 404
    changed = await teacher.post(BASE, json=ASSIGN)
    if opened:
        assert changed.status_code == 409
        assert len(pilot_env.rows("SELECT * FROM probe_exposure")) == 1
        return
    assert changed.is_success
    new_path = BASE + "/" + changed.json()["id"]
    assert new_path != path and (await student.post(new_path + "/start", json={})).is_success
    assert pilot_env.rows("SELECT pack_version FROM probe_forms")[0][0] == "harbour-bell.v2"
    assert len(pilot_env.rows("SELECT * FROM measurement_allocations WHERE status='assigned'")) == 3


async def test_reissued_form_restore_keeps_active_and_withdrawn_allocations(pilot_env, monkeypatch, tmp_path):
    import sqlite3
    from contextlib import closing
    from lexiguide.pilot_backup import snapshot, restore

    teacher, _, path = await allocate(pilot_env)
    backup, output = tmp_path / "before-replacement.db", tmp_path / "restored.db"
    snapshot(pilot_env.pilot, backup)
    replace_baseline(monkeypatch)
    replacement = (await teacher.post(BASE, json=ASSIGN)).json()["id"]
    restore(pilot_env.pilot, backup, output)
    with closing(sqlite3.connect(output)) as db:
        assert db.execute("SELECT id FROM probe_forms").fetchall() == [(replacement,)]
        coverage = db.execute("""SELECT stream_id,status,count(*) FROM measurement_allocations
            GROUP BY stream_id,status ORDER BY status""").fetchall()
        assert coverage == [(replacement, "assigned", 3), (path.rsplit("/", 1)[1], "withdrawn", 3)]


async def test_new_version_of_exposed_article_is_not_unseen_even_after_retention(pilot_env, monkeypatch):
    _, student, path = await allocate(pilot_env)
    assert (await student.post(path + "/start", json={})).is_success
    pilot_env.advance(50 * 86400000)
    pilot_env.app.state.reading.cleanup()
    assert not pilot_env.rows("SELECT * FROM probe_forms")
    replace_baseline(monkeypatch)
    teacher = await pilot_env.client("teacher-a")
    assert (await teacher.post(BASE, json=ASSIGN)).status_code == 409
    assert not pilot_env.rows("SELECT * FROM measurement_allocations")


async def test_reactivating_a_previously_withdrawn_version_cannot_overwrite_coverage(pilot_env, monkeypatch):
    from lexiguide import pack_catalog
    teacher, _, _ = await allocate(pilot_env)
    replace_baseline(monkeypatch)
    assert (await teacher.post(BASE, json=ASSIGN)).is_success
    row = next(r for r in pack_catalog.read_entries() if r["version"] == "harbour-bell.v1")
    row.update(reviewStatus="approved", scope="school-pilot", blindReader="test-one",
               reviewer="test-two", reviewDate="2026-12-12")
    retired = dict(row, version="harbour-bell.v2", reviewStatus="withdrawn")
    monkeypatch.setattr(pack_catalog, "CATALOG", pack_catalog.Catalog([row, retired]))
    assert (await teacher.post(BASE, json=ASSIGN)).status_code == 409
    assert len(pilot_env.rows("SELECT * FROM measurement_allocations WHERE status='withdrawn'")) == 3
    assert pilot_env.rows("SELECT pack_version FROM probe_forms")[0][0] == "harbour-bell.v2"


@pytest.mark.parametrize("purpose", ["reading", "evaluation"])
async def test_synthetic_probes_need_both_synthetic_permissions(pilot_env, purpose):
    teacher, student, path = await allocate(pilot_env)
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET version='school-v1' WHERE learner_id='student-a' AND purpose=?", (purpose,))
    assert (await student.post(path + "/start", json={})).status_code == 404
    assert (await teacher.post(BASE, json=dict(ASSIGN, wave="endline"))).status_code == 404
    assert not pilot_env.rows("SELECT * FROM probe_exposure")


async def test_restore_keeps_first_pick_exposure_and_revocation_even_after_reconsent(pilot_env, tmp_path):
    import sqlite3
    from contextlib import closing
    from lexiguide.consents import record_consent
    from lexiguide.pilot_backup import snapshot, restore

    teacher, student, path = await allocate(pilot_env)
    guardian = await pilot_env.client("guardian-a")
    backup = tmp_path / "before-open.db"
    snapshot(pilot_env.pilot, backup)
    assert (await student.post(path + "/start", json={})).is_success
    pick = command(0, "pick", "harbour-bell-s2")
    assert (await student.post(path + "/actions", json=pick)).is_success
    assert (await student.post(path + "/actions", json=command(1, "use-help"))).is_success
    consent = pilot_env.rows("""SELECT id FROM consents WHERE learner_id='student-a'
        AND authority='guardian' AND purpose='evaluation' AND revoked_ms IS NULL""")[0][0]
    assert (await guardian.post(f"/api/consents/{consent}/revoke", json={})).is_success
    assert not (await teacher.get(BASE)).json()["forms"]
    with pilot_env.pilot.transaction(write=True) as db:
        record_consent(db, "student-a", "guardian-a", "guardian", "evaluation",
                       "synthetic-v1", pilot_env.time, pilot_env.time + 86400000)
    assert not (await student.get(BASE)).json()["forms"]
    assert (await student.post(path + "/start", json={})).status_code == 404
    assert (await student.post(path + "/actions", json=pick)).status_code == 404
    assert (await teacher.post(BASE, json=ASSIGN)).status_code == 409
    output = tmp_path / "restored.db"
    restore(pilot_env.pilot, backup, output)
    with closing(sqlite3.connect(output)) as db:
        assert db.execute("SELECT count(*) FROM probe_exposure").fetchone()[0] == 1
        assert db.execute("SELECT status FROM measurement_allocations").fetchall() == [("withdrawn",)] * 3
        assert db.execute("SELECT first_pick,transfer FROM learning_facts ORDER BY seq").fetchall() == [
            (1, None), (None, "after-pick")]
        assert db.execute("SELECT revoked_ms FROM consents WHERE id=?", (consent,)).fetchone()[0] is not None
