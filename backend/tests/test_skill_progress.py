from uuid import uuid4

URL = "/api/pilot/attempts"
SUPPORT = "/api/pilot/learners/student-a/support/explicit-evidence"


async def act(client, state, name, value="", **extra):
    result = await client.post(f"{URL}/{state['attemptId']}/actions", json={
        "action": name, "version": state["version"], "requestId": str(uuid4()), "value": value, **extra})
    assert result.is_success, result.text
    return result.json()


async def test_confirmed_level_follows_skill_only(pilot_env):
    from lexiguide.reading_lessons import CITY, SEED_SHELF
    client = await pilot_env.client("student-a")
    state = (await client.post(URL, json={"pack": CITY.pack})).json()
    for i in range(2):
        q = CITY.questions[i]
        state = await act(client, state, "pick", next(iter(q["evidence"])))
        state = await act(client, state, "reason", q["reasons"][0])
        if not i:
            state = await act(client, state, "next")
    assert state["help"]["suggestion"]["target"] == 2
    state = await act(client, state, "accept")
    assert state["help"]["level"] == 2
    other = (await client.post(URL, json={"pack": SEED_SHELF.pack})).json()
    assert other["help"]["level"] == 2
    other = await act(client, other, "pick", "seed1")
    other = await act(client, other, "reason", "the shelf is outside their classroom")
    other = await act(client, other, "next")
    assert other["help"]["skill"] == "inference" and other["help"]["level"] == 3
    peer = await pilot_env.client("student-b")
    assert (await peer.post(URL, json={"pack": CITY.pack})).json()["help"]["level"] == 3


async def test_teacher_lock_filters_support_and_conflicts(pilot_env):
    student, teacher = await pilot_env.client("student-a"), await pilot_env.client("teacher-a")
    state = (await student.post(URL, json={"pack": "reading-01.v1"})).json()
    state = await act(student, state, "hint")
    state = await act(student, state, "translate")
    body = {"expectedVersion": 0, "level": 1}
    assert (await (await pilot_env.client("teacher-b")).put(SUPPORT, json=body)).status_code == 404
    assert (await teacher.put(SUPPORT, json=body)).status_code == 200
    assert (await teacher.put(SUPPORT, json=body)).status_code == 409
    path = URL + "/" + state["attemptId"]
    locked = (await student.get(path)).json()
    assert locked["help"]["locked"] and locked["help"]["level"] == 1
    assert not locked["hints"] and "zh" not in locked["question"]
    assert not locked["offeredHint"] and not locked["frame"] and not locked["clarification"]
    for name in ("more", "hint", "translate", "accept"):
        result = await student.post(path + "/actions", json={"action": name, "version": 2,
            "value": "", "requestId": str(uuid4()), "supportVersion": 0})
        assert result.status_code == 409
    assert (await teacher.put(SUPPORT, json={"expectedVersion": 1, "level": None})).is_success
    assert (await student.get(path)).json()["help"]["level"] == 3


async def test_initial_preview_counts_once_and_report_honours_current_policy(pilot_env):
    env = pilot_env
    teacher, student = await env.client("teacher-a"), await env.client("student-a")
    assert (await teacher.put(SUPPORT, json={"level": 4, "expectedVersion": 0})).is_success
    state = (await student.post(URL, json={"pack": "reading-01.v1"})).json()
    path = URL + "/" + state["attemptId"]
    assert state["offeredHint"] and (await student.get(path)).json()["offeredHint"]
    await act(student, state, "pick", "p3s2")
    totals = (await student.get(path + "/summary")).json()["practice"]
    assert (totals["offers"], totals["hints"], totals["numerator"]) == (1, 0, 0)
    assert (await teacher.put(SUPPORT, json={"level": 1, "expectedVersion": 1})).is_success
    report = (await student.get(path + "/report")).json()
    assert report["policyVersion"] == "reading-v2" and "zh" not in report["questions"][0]
    assert report["previews"] == [{"question": 0, "after": 0}]


async def test_no_duplicate_preview_and_no_stale_undo_across_stories(pilot_env):
    student = await pilot_env.client("student-a")
    seed = (await student.post(URL, json={"pack": "seed-shelf.v1"})).json()
    for action in ("more", "less", "more"):
        seed = await act(student, seed, action)
    assert len(pilot_env.rows("SELECT * FROM learning_facts WHERE kind='hint-offered'")) == 1
    city = (await student.post(URL, json={"pack": "reading-01.v1"})).json()
    for _ in range(2):
        city = await act(student, city, "less")
    path = URL + "/" + seed["attemptId"]
    frozen = (await student.get(path)).json()
    assert frozen["help"]["level"] == 4 and frozen["help"]["undo"] is None
    stale = await student.post(path + "/actions", json={"action": "undo", "version": seed["version"],
        "value": "", "requestId": str(uuid4()), "supportVersion": seed["help"]["supportVersion"]})
    assert stale.status_code == 409
    assert (await student.get(SUPPORT.rsplit("/", 1)[0])).json()[0]["level"] == 2


async def test_refusal_undo_and_independent_check_do_not_raise_skill(pilot_env):
    student = await pilot_env.client("student-a")
    state = (await student.post(URL, json={"pack":"reading-01.v1"})).json()
    for _ in range(3):
        state = await act(student, state, "hint")
    assert state["help"]["suggestion"]["target"] == 4
    state = await act(student, state, "keep")
    assert not state["help"]["suggestion"]
    state = await act(student, state, "more")
    state = await act(student, state, "undo")
    assert state["help"]["level"] == 3 and not state["help"]["suggestion"]
    teacher = await pilot_env.client("teacher-a")
    await teacher.put(SUPPORT, json={"level":1,"expectedVersion":0})
    state = await act(student, state, "start-check")
    assert state["help"]["level"] == 1 and state["help"]["ceiling"] == 1
    assert (await student.post(URL + "/" + state["attemptId"] + "/actions", json={"action":"use-help",
        "version":state["version"], "value":"", "requestId":str(uuid4())})).status_code == 400
    assert (await student.get(SUPPORT.rsplit("/", 1)[0])).json()[0]["level"] == 3


async def test_old_seed_ids_replay_and_live_lock_applies(pilot_env):
    env = pilot_env
    student = await env.client("student-a")
    state = (await student.post(URL, json={"pack":"seed-shelf.v1"})).json()
    path = URL + "/" + state["attemptId"]
    with env.pilot.transaction(write=True) as db:
        db.execute("UPDATE attempt_context SET policy_version='reading-v1'")
        db.execute("DELETE FROM attempt_support")
    state = await act(student, state, "hint")
    teacher = await env.client("teacher-a")
    await teacher.put(SUPPORT, json={"level":1,"expectedVersion":0})
    locked = (await student.get(path)).json()
    assert locked["help"]["policyVersion"] == "reading-v1" and not locked["hints"]
    await act(student, locked, "pick", "seed1")
    assert [(r[0],r[1]) for r in env.rows("SELECT question_id,unassisted_first FROM learning_facts ORDER BY seq")] == [
        ("q1", None), ("q1", 0)]


async def test_expired_progress_cannot_be_frozen_by_new_attempt(pilot_env):
    env = pilot_env
    student = await env.client("student-a")
    city = (await student.post(URL, json={"pack":"reading-01.v1"})).json()
    await act(student, city, "less")
    env.advance(30 * 86400000 + 1)
    other = await env.client("student-a")
    assert (await other.post(URL, json={"pack":"seed-shelf.v1"})).json()["help"]["level"] == 3


async def test_unlock_requires_new_evidence_but_does_not_suppress_future_support(pilot_env):
    student, teacher = await pilot_env.client("student-a"), await pilot_env.client("teacher-a")
    state = (await student.post(URL, json={"pack":"reading-01.v1"})).json()
    state = await act(student, state, "pick", "p1s1")
    for version, level in enumerate([1,None]):
        assert (await teacher.put(SUPPORT, json={"level":level, "expectedVersion":version})).is_success
    state = await act(student, state, "pick", "p1s1")
    assert not state["help"]["suggestion"]
    state = await act(student, state, "pick", "p1s1")
    assert state["help"]["suggestion"] == {"target":4,"reason":"more-support"}


async def test_legacy_live_lock_preview_uses_old_question_id_and_never_counts_twice(pilot_env):
    env = pilot_env
    student, teacher = await env.client("student-a"), await env.client("teacher-a")
    state = (await student.post(URL, json={"pack":"seed-shelf.v1"})).json()
    path = URL + "/" + state["attemptId"]
    with env.pilot.transaction(write=True) as db:
        db.execute("UPDATE attempt_context SET policy_version='reading-v1'")
        db.execute("DELETE FROM attempt_support")
    await teacher.put(SUPPORT,json={"level":4,"expectedVersion":0})
    view = (await student.get(path)).json()
    assert view["offeredHint"] and view["help"]["policyVersion"] == "reading-v1"
    await teacher.put(SUPPORT,json={"level":None,"expectedVersion":1})
    view = await act(student, view, "more")
    await act(student, view, "pick", "seed1")
    totals = (await student.get(path + "/summary")).json()["practice"]
    assert (totals["offers"],totals["numerator"],totals["denominator"]) == (1,0,1)
    assert env.rows("SELECT question_id FROM learning_facts WHERE kind='hint-offered'")[0][0] == "q1"
    assert (await student.get(path + "/report")).json()["previews"] == [{"question":0,"after":0}]


async def test_prior_display_without_evaluation_consent_cannot_be_claimed_as_independent(pilot_env):
    from lexiguide.consents import record_consent
    env = pilot_env
    student, teacher = await env.client("student-a"), await env.client("teacher-a")
    with env.pilot.transaction(write=True) as db:
        db.execute("""UPDATE consents SET revoked_ms=? WHERE learner_id='student-a'
                      AND authority='guardian' AND purpose='evaluation'""", (env.time,))
    await teacher.put(SUPPORT, json={"level":4,"expectedVersion":0})
    view = (await student.post(URL, json={"pack":"reading-01.v1"})).json()
    assert view["offeredHint"] and not env.rows("SELECT * FROM learning_facts")
    with env.pilot.transaction(write=True) as db:
        record_consent(db, "student-a", "guardian-a", "guardian", "evaluation", "synthetic-v1",
                       env.time, env.time+86400000)
    path = URL + "/" + view["attemptId"]
    await act(student, (await student.get(path)).json(), "pick", "p3s2")
    totals = (await student.get(path + "/summary")).json()["practice"]
    assert (totals["numerator"],totals["denominator"],totals["offers"]) == (0,1,0)
    assert env.rows("SELECT unassisted_first FROM learning_facts WHERE kind='pick'")[0][0] is None
