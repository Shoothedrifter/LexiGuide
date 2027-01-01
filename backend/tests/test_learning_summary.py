"""D01 integrated receipts, Hong Kong calendar, coverage and data rights."""
from datetime import datetime, timezone
from uuid import uuid4


ME = "/api/me/"
SUMMARY = ME + "summary"
ACT = ME + "activities"
TIME = ME + "activity-time"
DAY = 86_400_000


async def respond(student, kind, action, value, state=None, *, replay=True):
    path = f"{ACT}/{kind}/responses"
    body = dict(requestId=str(uuid4()), activityId=state["activityId"] if state else None,
                expectedVersion=state["version"] if state else 0, action=action, value=value)
    reply = await student.post(path, json=body)
    assert reply.is_success, reply.text
    if replay:
        assert (await student.post(path, json=body)).json() == reply.json()
    return reply.json()


async def read_city(student):
    from lexiguide.reading_lessons import CITY
    state = (await student.post("/api/pilot/attempts", json={"pack": CITY.pack})).json()
    path = f"/api/pilot/attempts/{state['attemptId']}/actions"
    for q in CITY.questions:
        for action, value in [("pick",next(iter(q["evidence"]))), ("reason",q["reasons"][0]), ("next","")]:
            data = {"action":action, "value":value, "version":state["version"], "requestId":str(uuid4())}
            state = (await student.post(path,json=data)).json()
            assert (await student.post(path,json=data)).json() == state
    return state


async def test_summary_receipts_three_completions_five_cards_and_no_personal_text(pilot_env):
    env = pilot_env
    student, device = await env.client("student-a"), await env.client("student-a")
    assert (await student.get(ACT)).is_success
    await student.post("/api/pilot/attempts",json={"pack":"reading-01.v1"})
    empty = (await student.get(SUMMARY)).json()
    assert empty["started"] == 0 and empty["activeSeconds"] is None and not empty["skills"]
    await read_city(student)
    state = await respond(student,"writing","save","PRIVATE-DRAFT")
    synced = (await device.get(ACT)).json()["activities"]["writing"]
    assert state["activityId"] == synced["activityId"] and synced["draft"] == "PRIVATE-DRAFT"
    await respond(device,"writing","submit","I saw a quiet garden. PRIVATE-DRAFT",state)
    cards = None
    for i in range(5):
        cards = await respond(student,"cards","review","again" if i < 2 else "known",cards)
    assert cards["complete"] and cards["step"] == 5
    summary = (await student.get(SUMMARY)).json()
    assert (summary["started"],summary["completed"],summary["cardsReviewed"]) == (3,3,5)
    assert len(summary["skills"]) == 3 and summary["skills"]["explicit-evidence"]["num"] == 3
    assert "PRIVATE" not in str(summary) and summary["activeSeconds"] is None
    assert (await device.get(SUMMARY)).json() == summary
    assert (await (await env.client("student-b")).get(SUMMARY)).json()["started"] == 0
    for who in ["guardian-a","teacher-a"]:
        actor = await env.client(who)
        assert (await actor.get(SUMMARY)).status_code == 404
        assert (await actor.get(ACT)).status_code == 404
    assert (await student.get(SUMMARY+"?learnerId=student-b")).status_code == 400
    assert (await student.get(SUMMARY+"?from=2027-02-30")).status_code == 400


async def test_midnight_union_idle_cap_playback_and_consent(pilot_env):
    env = pilot_env
    # Keep the roster grants in force, then move to a Hong Kong midnight.
    now = datetime.fromtimestamp(env.time/1000, timezone.utc)
    boundary = int(now.replace(hour=16, minute=0, second=0, microsecond=0).timestamp()*1000)
    if boundary - 120_000 < env.time:
        boundary += DAY
    env.advance(boundary - 120_000 - env.time)
    student = await env.client("student-a")
    state = await respond(student,"writing","save","A private sentence.")
    env.advance(160_000)
    def span(left,right,**extras):
        return dict(requestId=str(uuid4()),activityId=state["activityId"],startMs=boundary+left*1000,
                    endMs=boundary+right*1000,mode="interaction") | extras
    for item in [span(-110,-30), span(-60,-15), span(-25,10),span(5,20),span(20,40,mode="playback",progressMs=2500)]:
        for _ in range(2):
            assert (await student.post(TIME,json=item)).is_success
    from lexiguide.learning_summary import hk_day
    before = hk_day(boundary-1).isoformat()
    after = hk_day(boundary).isoformat()
    async def query(a,b):
        return (await student.get(SUMMARY,params={"from":a,"to":b})).json()
    assert (await query(before,before))["activeSeconds"] == 110
    assert (await query(after,after))["activeSeconds"] == 22
    assert (await query(before,after))["activeSeconds"] == 132
    assert (await student.post(TIME,json=span(0,30,mode="background"))).status_code==400
    assert (await student.post(TIME,json=span(0,30,privateText="mood"))).status_code==400
    assert (await (await env.client("student-b")).post(TIME,json=span(0,30))).status_code==404
    with env.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET revoked_ms=? WHERE learner_id='student-a' AND purpose='evaluation'",(env.time,))
    assert (await student.get(SUMMARY)).status_code==404
    assert (await student.post(TIME,json=span(0,30))).status_code==404


async def test_starting_check_and_structured_practice_are_counted_once(pilot_env):
    student = await pilot_env.client("student-a")
    base = {"expectedVersion":0,"source":"starting-check","revision":"start.v1","status":"skipped","step":0,"responses":[]}
    assert (await student.put(ME+"progress/reading",json=base)).is_success
    assert (await student.get(SUMMARY)).json()["started"] == 0
    for v, status, replies in [(1,"draft",["a"]), (2,"submitted",["a","b","a","b"])]:
        data = dict(base,expectedVersion=v,status=status,responses=replies,step=len(replies))
        assert (await student.put(ME+"progress/reading",json=data)).is_success
    for kind in ["practice","srl"]:
        state = await respond(student,kind,"answer","a")
        state = await respond(student,kind,"answer","b",state)
        assert state["complete"]
    stats = (await student.get(SUMMARY)).json()
    assert stats["completed"] == stats["started"] == 3
    assert not pilot_env.rows("SELECT * FROM measurement_allocations")


async def test_invalid_receipts_do_not_create_tasks(pilot_env):
    student = await pilot_env.client("student-a")
    body = dict(requestId=str(uuid4()),activityId=None,expectedVersion=0,action="review",value="known")
    path = ACT+"/cards/responses"
    for bad in [dict(body,complete=True),dict(body,value="unconstrained"),dict(body,expectedVersion=True),
                dict(body,learnerId="student-b"),dict(body,action="complete")]:
        assert (await student.post(path,json=bad)).status_code==400
    assert (await student.post(path,json=body,headers={"X-LexiGuide-Owner":"student-b"})).status_code == 404
    state = (await student.post(path,json=body)).json()
    assert (await student.post(path,json=dict(body,value="again"))).status_code==409
    assert (await student.post(path,json=dict(body,requestId=str(uuid4())))).status_code==409
    assert (await student.get(SUMMARY)).json()["cardsReviewed"] == 1
    assert state["step"] == 1


async def test_one_assignment_revised_is_one_task_and_one_first_choice_per_question(pilot_env):
    from test_pilot_assignments import WORK, ROOT, finish, post
    student, teacher = await pilot_env.client("student-a"), await pilot_env.client("teacher-a")
    path = ROOT + "/" + (await post(teacher,ROOT,WORK))["id"]
    initial = (await post(student,path+"/start",{}))["attemptId"]
    await post(student,path+"/submissions",await finish(student,initial))
    pilot_env.advance(1000)
    revision = (await post(student,path+"/start",{"expectedVersion":1}))["attemptId"]
    assert revision != initial
    await finish(student,revision)
    stats = (await student.get(SUMMARY)).json()
    assert stats["byKind"]["classwork"] == {"completed":1,"started":1}
    assert stats["skills"]["explicit-evidence"]["den"] == 3
    assert stats["practice"]["articles"] == 1


async def test_midnight_finish_reported_separately_and_only_due_cards_reappear(pilot_env):
    from lexiguide.learning_summary import hk_day
    env = pilot_env
    student = await env.client("student-a")
    before = hk_day(env.time).isoformat()
    state = await respond(student,"writing","save","Private.")
    cards = None
    for i in range(5):
        cards = await respond(student,"cards","review","known" if i<3 else "again",cards)
    env.advance(DAY)
    device = await env.client("student-a")
    await respond(device,"writing","submit","My completed story.",state)
    stats = (await device.get(SUMMARY)).json()
    assert stats["completedEarlierStarts"] == 1 and stats["started"] == stats["completed"] == 0
    history = (await device.get(SUMMARY,params={"from":before,"to":before})).json()
    assert (history["started"],history["completed"],history["completedEarlierStarts"]) == (2,1,0)
    cards = (await device.get(ACT)).json()["activities"]["cards"]
    assert [r["word"] for r in cards["items"]] == ["path","notice"]
    cards = await respond(device,"cards","review","known")
    env.advance(DAY)
    device = await env.client("student-a")
    assert (await device.get(ACT)).json()["activities"]["cards"] == cards
    assert (await respond(device,"cards","review","again",cards))["complete"]
    assert len(env.rows("SELECT * FROM review_receipts")) == 7


async def test_export_erase_restore_and_expiry_are_bound_to_current_learner(pilot_env,tmp_path):
    import sqlite3
    from contextlib import closing
    from lexiguide.pilot_backup import restore, snapshot
    env = pilot_env
    a, b = await env.client("student-a"),await env.client("student-b")
    draft = await respond(a,"writing","save","PRIVATE-ONE")
    await respond(b,"writing","save","PRIVATE-TWO")
    await read_city(a)
    await respond(a,"cards","review","known")
    env.advance(1000)
    assert (await a.post(TIME,json=dict(requestId=str(uuid4()),activityId=draft["activityId"],mode="interaction",
                                       startMs=env.time-1000,endMs=env.time))).is_success
    stats = (await a.get(SUMMARY)).json()
    t = await env.client("teacher-a")
    teacher = (await t.get("/api/pilot/classes/class-a/summary?window=week")).json()["learners"][0]
    assert all(stats[k]==teacher[k] for k in ("started","completed","activeSeconds","cardsReviewed","skills","coverage"))
    assert "PRIVATE" not in str(teacher)
    assert len(env.rows("SELECT * FROM events")) == 9 and stats["started"]==3
    sealed,recovered = tmp_path/"sealed.db",tmp_path/"restored.db"
    snapshot(env.pilot,sealed)
    base = "/api/me/data-requests"
    rid = (await a.post(base,json=dict(kind="export",learnerId="student-a",requestId=str(uuid4())))).json()["id"]
    data = (await a.post(base+"/"+rid+"/download",json={"code":env.invite("student-a")})).json()
    assert data["summary"]==stats and "PRIVATE-ONE" in str(data) and "PRIVATE-TWO" not in str(data)
    erased = await a.post(base,json=dict(kind="erase",learnerId="student-a",requestId=str(uuid4()),code=env.invite("student-a")))
    assert erased.json()["status"]=="done"
    restore(env.pilot,sealed,recovered)
    for path in (env.pilot.path,recovered):
        with closing(sqlite3.connect(path)) as db:
            assert not db.execute("PRAGMA foreign_key_check").fetchall()
            for table in ("activity_intervals","review_receipts","reading_scopes"):
                assert not db.execute("SELECT * FROM "+table).fetchall()
            assert db.execute("SELECT response FROM activity_responses").fetchall()==[("PRIVATE-TWO",)]
    env.advance(30*DAY+1)
    env.app.state.reading.cleanup()
    assert not env.rows("SELECT * FROM activity_responses")
    assert len(env.rows("SELECT * FROM study_activities"))==1
    env.advance(19*DAY)
    env.app.state.reading.cleanup()
    assert not env.rows("SELECT * FROM study_activities")
