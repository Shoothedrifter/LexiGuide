"""Integrated C03–C06 lifecycle on a synthetic school with the real B05 recovery path."""
from contextlib import closing
import sqlite3
from uuid import uuid4


async def test_confirmed_answer_resume_erasure_and_restore_across_learning_features(pilot_env, tmp_path):
    from lexiguide.pilot_backup import restore, snapshot
    env = pilot_env
    student, device, teacher = [await env.client(u) for u in ("student-a", "student-a", "teacher-a")]
    profile = {"alias":"Wren", "grade":"F1", "goal":"reading", "minutes":15,
               "interests":["nature"], "difficulties":["words"], "preferences":[]}
    assert (await student.put("/api/me/profile", json={"expectedVersion":0,"profile":profile})).is_success
    assert (await student.put("/api/me/progress/reading", json={"expectedVersion":0, "source":"starting-check",
        "revision":"start.v1", "step":1, "responses":["a"], "status":"draft"})).is_success
    assert (await device.get("/api/me/profile")).json()["profile"] == profile
    pack = {"pack":"reading-01.v1"}
    attempt = (await student.post("/api/pilot/attempts", json=pack)).json()["attemptId"]
    for seq, (action,value) in enumerate([("more",""), ("pick","p3s2"), ("reason","I need time"),
                                          ("reason","I will check"), ("next","")]):
        state = await student.post(f"/api/pilot/attempts/{attempt}/actions", json={"action":action, "value":value,
            "requestId":str(uuid4()), "version":seq})
        assert state.is_success
    resume = (await device.post("/api/pilot/attempts", json=pack)).json()
    assert (resume["attemptId"], resume["index"], resume["version"], resume["help"]["level"]) == (attempt,1,5,4)
    assert (await teacher.post(f"/api/pilot/reviews/{attempt}/4",
        json={"decision":"unsure","explanation":"Discuss this passage."})).is_success
    locks = "/api/pilot/learners/student-a/support/explicit-evidence"
    assert (await teacher.put(locks,json={"level":2, "expectedVersion":0})).is_success
    work = await teacher.post("/api/pilot/assignments",json={**pack,"target":"student","targetId":"student-a",
        "classId":"class-a","title":"One passage","rubric":"Explain your choice.","due":"2027-01-28","supportLimit":2})
    assert work.is_success
    path = "/api/pilot/assignments/" + work.json()["id"]
    assert (await device.post(path + "/start",json={})).json()["attemptId"] != attempt
    form = (await teacher.post("/api/pilot/measurements",json={"learnerId":"student-a","wave":"baseline"})).json()["id"]
    path = "/api/pilot/measurements/" + form
    assert (await device.post(path+"/start",json={})).is_success
    assert (await device.post(path+"/actions",json={"version":0,"requestId":str(uuid4()),"action":"skip-check","value":""})).is_success
    tables = ("support_displays","skill_progress","attempt_support","skill_locks","reason_reviews","assignments",
              "assignment_recipients","learner_profiles","learner_progress","probe_forms","probe_events","probe_exposure",
              "learning_facts","measurement_allocations","attempt_context")
    for table in tables:
        assert env.rows(f"SELECT 1 FROM {table}"), table
    copy, target = tmp_path/"before.db", tmp_path/"after.db"
    snapshot(env.pilot,copy)
    receipt = await student.post("/api/me/data-requests",json={"kind":"erase","requestId":str(uuid4()),
                                                                 "code":env.invite("student-a")})
    assert receipt.json()["status"] == "done"
    restore(env.pilot,copy,target)
    for path in (env.pilot.path,target):
        with closing(sqlite3.connect(path)) as db:
            assert not db.execute("PRAGMA foreign_key_check").fetchall()
            assert db.execute("SELECT active FROM users WHERE id='student-a'").fetchone() == (0,)
            assert db.execute("SELECT active FROM users WHERE id='student-b'").fetchone() == (1,)
            for table in tables:
                assert not db.execute(f"SELECT 1 FROM {table}").fetchone(), table
