"""E02. Exercise the writing boundary with authenticated synthetic pupils and families."""
from uuid import uuid4

import pytest

ROOT = "/api/pilot/writing"


def command(**fields):
    return {"requestId": str(uuid4()), **fields}


async def send(client, path, body):
    response = await client.post(path, json=body)
    assert response.status_code == 200, response.text
    return response.json()


async def desk(client):
    response = await client.get(ROOT)
    assert response.status_code == 200, response.text
    return response.json()


async def share_preview(teacher, work, version=1):
    item = next(w for w in (await desk(teacher))["works"] if w["id"] == work["id"])
    preview = next(v for v in item["versions"] if v["version"] == version)
    return command(submissionVersion=version, shareRevision=preview["shareRevision"],
                   shareAudience=preview["shareAudience"], shared=True)


@pytest.fixture
async def workshop(pilot_env):
    from lexiguide.extensions import set_extension
    set_extension(pilot_env.pilot, "school-one", "writing")
    return tuple([await pilot_env.client(name) for name in ("teacher-a", "student-a", "guardian-a")])


def writing(**changes):
    draft = {"step": 5, "plan": ["invite", "Friday", "hall", "ask for a reply"],
             "subject": "Come to the concert", "first": "Private rough draft",
             "final": "Hello Kit, come to the hall on Friday. Please reply. Jo",
             "checks": [True, True, True]}
    return command(expectedSeq=0, expectedVersion=0, rubricVersion=1, draft=draft | changes)


def feedback(version=1, rubric=1):
    return command(submissionVersion=version, rubricVersion=rubric,
                   lines=[{"id": key, "score": 2, "comment": note} for key, note in
                          [("content", "You gave a day."), ("organisation", "Clear ending."),
                           ("language", "Friendly tone.")]],
                   strength="You named the meeting place.", nextStep="Add a start time.")


async def assign(teacher, student):
    task = (await desk(teacher))["catalog"][0]["task"]
    data = command(classId="class-a", task=task)
    first = await send(teacher, ROOT + "/publish", data)
    assert first == await send(teacher, ROOT + "/publish", data)
    work, = (await desk(student))["works"]
    assert work["source"] == "class" and work["task"] == task
    return work


async def test_writing_uses_authenticated_feature_gate(pilot_env):
    assert (await (await pilot_env.anonymous()).get(ROOT)).status_code == 401
    student = await pilot_env.client("student-a")
    assert (await student.get(ROOT)).status_code == 404


async def test_rubric_frozen_subject_only_resubmission_and_scoped_feedback(workshop):
    teacher, student, family = workshop
    work = await assign(teacher, student)
    path = ROOT + "/" + work["id"]
    review = "/api/pilot/submissions/" + work["id"] + "/feedback"
    original = writing()
    result = await send(student, path + "/submit", original)
    assert result == {"seq": 1, "version": 1}
    assert result == await send(student, path + "/submit", original)
    assert (await student.post(path + "/submit", json=original | {"draft": writing(subject="Changed")["draft"]})).status_code == 409
    assert not (await desk(family))["works"]
    dimensions = work["task"]["dimensions"]
    dimensions[0].update(max=3, description="Give the time and place.")
    edit = command(expectedVersion=1, dimensions=dimensions)
    assert (await send(teacher, path + "/rubric", edit))["rubricVersion"] == 2
    assert (await teacher.post(path + "/rubric", json=command(expectedVersion=1, dimensions=dimensions))).status_code == 409
    changed = writing(subject="Friday concert") | {"expectedSeq": 1, "expectedVersion": 1}
    assert (await student.post(path + "/submit", json=changed)).status_code == 409
    result = await send(student, path + "/submit", changed | {"rubricVersion": 2})
    assert result == {"seq": 2, "version": 2}
    latest, previous = (await desk(teacher))["works"][0]["versions"]
    assert latest["subject"] == "Friday concert" and previous["subject"] == "Come to the concert"
    assert latest["final"] == previous["final"]
    assert previous["rubricVersion"] == 1 and previous["task"]["dimensions"][0]["max"] == 4
    assert latest["rubricVersion"] == 2 and latest["task"]["dimensions"][0]["max"] == 3
    assert "Private rough draft" not in str(await desk(teacher))
    assert previous["feedback"] is latest["feedback"] is None
    for outdated in [feedback(1, 1), feedback(2, 1)]:
        assert (await teacher.post(review, json=outdated)).status_code == 409
    for bad_score in [4, -1, True, 1.5, "2"]:
        bad = feedback(2, 2)
        bad["lines"][0]["score"] = bad_score
        assert (await teacher.post(review, json=bad)).status_code == 400
    for invalid in [[], feedback()["lines"][:2], feedback()["lines"][:1] * 3]:
        assert (await teacher.post(review, json=feedback(2, 2) | {"lines": invalid})).status_code == 400
    note = feedback(2, 2)
    assert (await student.post(review, json=note)).status_code == 404
    assert await send(teacher, review, note) == await send(teacher, review, note)
    assert (await teacher.post(review, json=feedback(2, 2) | {"strength": "Overwrite"})).status_code == 409
    work, = (await desk(student))["works"]
    assert work["versions"][0]["feedback"]["nextStep"] == "Add a start time."
    assert work["versions"][1]["feedback"] is None
    assert not (await desk(family))["works"]


async def test_family_projection_frozen_withdrawal_rebinding_and_consent(workshop, pilot_env):
    teacher, student, family = workshop
    work = await assign(teacher, student)
    path = ROOT + "/" + work["id"]
    await send(student, path + "/submit", writing())
    share = await share_preview(teacher, work)
    assert (await student.post(path + "/share", json=share)).status_code == 404
    await send(teacher, path + "/share", share)
    await send(teacher, "/api/pilot/submissions/" + work["id"] + "/feedback", feedback())
    await send(student, path + "/submit", writing(subject="Private v2") | {"expectedVersion": 1, "expectedSeq": 1})
    released, = (await desk(family))["works"]
    version, = released["versions"]
    assert version["subject"] == "Come to the concert" and version["feedback"] is None
    assert all(key not in str(released) for key in ["Private", "draft", "requestId", "Add a start time.", "plan", "seq"])
    assert not (await desk(await pilot_env.client("guardian-b")))["works"]
    undo = command(submissionVersion=1, shareRevision=1, shared=False)
    await send(teacher, path + "/share", undo)
    assert (await teacher.post(path + "/share", json=share)).status_code == 409
    assert not (await desk(family))["works"]
    renewed = await share_preview(teacher, work)
    await send(teacher, path + "/share", renewed)
    assert "Add a start time." in str(await desk(family))
    pilot_env.advance(1)
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE guardians SET granted_ms=? WHERE guardian_id='guardian-a'", (pilot_env.time,))
    assert not (await desk(family))["works"]
    assert (await teacher.post(path + "/share", json=renewed)).status_code == 409
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET revoked_ms=? WHERE learner_id='student-a' AND purpose='evaluation'", (pilot_env.time,))
    assert (await student.get(ROOT)).status_code == 404
    assert (await teacher.get(ROOT)).status_code == 404
    assert (await teacher.post(path + "/share", json=undo)).status_code == 404


async def test_private_and_class_drafts_isolated_and_current_roster_checked(workshop, pilot_env):
    teacher, student, _ = workshop
    work = await assign(teacher, student)
    await send(student, ROOT + "/personal", command(genre="email"))
    own, = [w for w in (await desk(student))["works"] if w["source"] == "personal"]
    private = ROOT + "/" + own["id"]
    draft = writing(step=3, final="", first="Just for me", checks=[False] * 3)
    assert (await send(student, private + "/draft", draft))["seq"] == 1
    assert (await student.post(private + "/draft", json=writing())).status_code == 409
    assert (await student.post(private + "/submit", json=draft | {"requestId": str(uuid4()), "expectedSeq": 1})).status_code == 400
    assert (await teacher.post(private + "/share", json=command(submissionVersion=1, shareRevision=0, shared=True))).status_code == 404
    assert "Just for me" not in str(await desk(teacher))
    again = await desk(await pilot_env.client("student-a"))
    assert next(w for w in again["works"] if w["source"] == "personal")["draft"] == draft["draft"]
    assert "Just for me" not in str(next(w for w in again["works"] if w["source"] == "class"))
    path = ROOT + "/" + work["id"]
    for bad in [writing(subject=" "), writing(plan=["x"]), writing(checks=[True, True, 1]), writing(voice=True)]:
        assert (await student.post(path + "/submit", json=bad)).status_code == 400
    for other in ["student-b", "teacher-b", "guardian-a"]:
        actor = await pilot_env.client(other)
        assert (await actor.post(path + "/draft", json=writing())).status_code == 404
        assert (await actor.post(path + "/rubric", json=command(expectedVersion=1, dimensions=work["task"]["dimensions"]))).status_code == 404
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE memberships SET revoked_ms=? WHERE class_id='class-a' AND user_id='student-a'", (pilot_env.time,))
    assert (await student.post(path + "/draft", json=writing())).status_code == 404


async def test_synthetic_genre_candidates_and_teacher_only_samples(workshop):
    teacher, student, _ = workshop
    catalog = (await desk(teacher))["catalog"]
    assert {c["task"]["genre"] for c in catalog} == {
        "email", "narrative", "review", "letter", "diary", "speech", "report", "argument", "explanation", "blog", "proposal"}
    assert all("sample" not in c for c in (await desk(student))["catalog"])
    for item in catalog:
        task, sample = item["task"], item["sample"]
        assert item["reviewStatus"] == "pending" and task["audience"] and len(task["points"]) == 3
        assert sample["first"] and sample["first"] != sample["final"] and sample["feedback"]["nextStep"]
        assert len(sample["feedback"]["lines"]) == len(task["dimensions"])
        await send(teacher, ROOT + "/publish", command(classId="class-a", task=task))
    assert len((await desk(student))["works"]) == 11


async def test_export_erase_and_retention(workshop, pilot_env):
    from lexiguide.rubrics import cleanup, erase, export
    from lexiguide.retention import DAY_MS
    teacher, student, _ = workshop
    work = await assign(teacher, student)
    path = ROOT + "/" + work["id"]
    await send(student, path + "/submit", writing())
    await send(teacher, path + "/share", await share_preview(teacher, work))
    with pilot_env.pilot.transaction(write=True) as db:
        assert "Private rough draft" in str(export(db, "student-a", pilot_env.time))
        assert "Private rough draft" not in str(export(db, "student-b", pilot_env.time))
        assert "Private rough draft" not in str(export(db, "student-a", pilot_env.time + 31 * DAY_MS))
        erase(db, "student-a")
        assert not db.execute("SELECT * FROM er_shares").fetchall()
        assert not db.execute("SELECT * FROM er_versions").fetchall()
        assert not db.execute("SELECT * FROM er_works").fetchall()
    await send(student, ROOT + "/personal", command(genre="narrative"))
    with pilot_env.pilot.transaction(write=True) as db:
        cleanup(db, pilot_env.time + 1)
        assert not db.execute("SELECT * FROM er_works").fetchall()


async def test_reopening_a_saved_draft_remembers_which_rubric_the_student_read(workshop):
    teacher, student, _ = workshop
    work = await assign(teacher, student)
    path = ROOT + "/" + work["id"]
    await send(student, path + "/draft", writing(step=4))
    dimensions = work["task"]["dimensions"]
    dimensions[0]["max"] = 5
    await send(teacher, path + "/rubric", command(expectedVersion=1, dimensions=dimensions))
    reopened, = (await desk(student))["works"]
    assert reopened["draftRubricVersion"] == 1 and reopened["rubricVersion"] == 2
    assert reopened["draft"]["first"] == "Private rough draft"
    await send(student, path + "/draft", writing(step=4) | {"expectedSeq": 1, "rubricVersion": 2})
    assert (await desk(student))["works"][0]["draftRubricVersion"] == 2


async def test_all_candidate_pairs_can_be_returned_without_a_generated_score(workshop):
    teacher, student, family = workshop
    for candidate in (await desk(teacher))["catalog"]:
        task, sample = candidate["task"], candidate["sample"]
        publication = await send(teacher, ROOT + "/publish", command(classId="class-a", task=task))
        work = next(w for w in (await desk(student))["works"] if w["taskId"] == publication["taskId"])
        draft = writing(subject=sample["subject"], first=sample["first"], final=sample["final"], plan=[task["audience"], *task["points"]])
        await send(student, ROOT + "/" + work["id"] + "/submit", draft)
        submitted = next(w for w in (await desk(teacher))["works"] if w["id"] == work["id"])
        assert submitted["versions"][0]["feedback"] is None
        await send(teacher, "/api/pilot/submissions/" + work["id"] + "/feedback",
                   command(submissionVersion=1, rubricVersion=1, **sample["feedback"]))
    returned = (await desk(student))["works"]
    assert len(returned) == 11 and all(w["versions"][0]["feedback"]["strength"] for w in returned)
    assert not (await desk(family))["works"]


async def test_download_excludes_no_longer_authorised_class(workshop, pilot_env):
    from test_data_rights import REQUESTS, request
    teacher, student, _ = workshop
    work = await assign(teacher, student)
    await send(student, ROOT + '/' + work['id'] + '/submit', writing(first='Withdrawal sensitive text'))
    receipt = (await student.post(REQUESTS, json=request())).json()
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE memberships SET revoked_ms=? WHERE class_id='class-a' AND user_id='student-a'", (pilot_env.time,))
        # Keep reading/evaluation consent live under a different class with the same teacher.
        db.execute("INSERT INTO classrooms VALUES ('class-new','school-one')")
        db.executemany("INSERT INTO memberships VALUES ('class-new',?,?,NULL)",
                       [('teacher-a',pilot_env.time),('student-a',pilot_env.time)])
    response = await student.post(f"{REQUESTS}/{receipt['id']}/download",json={'code':pilot_env.invite('student-a')})
    assert response.is_success
    assert 'Withdrawal sensitive text' not in response.text and work['id'] not in response.text


async def test_text_only_preview_cannot_release_feedback_returned_on_another_device(workshop, pilot_env):
    teacher, student, family = workshop
    second_device = await pilot_env.client("teacher-a")
    work = await assign(teacher, student)
    path = ROOT + "/" + work["id"]
    await send(student, path + "/submit", writing())
    preview, = (await desk(teacher))["works"][0]["versions"]
    assert preview["feedback"] is None
    old = command(submissionVersion=1, shareRevision=preview["shareRevision"],
                  shareAudience=preview["shareAudience"], shared=True)
    note = feedback()
    review = "/api/pilot/submissions/" + work["id"] + "/feedback"
    # Hold the first device's text-only confirmation until device two commits a return.
    await send(second_device, review, note)
    assert (await teacher.post(path + "/share", json=old)).status_code == 409
    assert not (await desk(family))["works"]
    confirmed, = (await desk(teacher))["works"][0]["versions"]
    assert confirmed["feedback"]["nextStep"] == "Add a start time."
    fresh = command(submissionVersion=1, shareRevision=confirmed["shareRevision"],
                    shareAudience=confirmed["shareAudience"], shared=True)
    release = await send(teacher, path + "/share", fresh)
    assert "Add a start time." in str(await desk(family))
    await send(second_device, review, note)
    assert await send(teacher, path + "/share", fresh) == release
    undo = command(submissionVersion=1, shareRevision=release["shareRevision"], shared=False)
    await send(teacher, path + "/share", undo)
    assert (await second_device.post(path + "/share", json=fresh)).status_code == 409
    assert not (await desk(family))["works"]


async def test_publishing_teacher_revises_class_criteria_without_altering_another_submission(workshop, pilot_env):
    teacher, student, _ = workshop
    peer = await pilot_env.client("student-b")
    other_teacher = await pilot_env.client("teacher-b")
    with pilot_env.pilot.transaction(write=True) as db:
        db.executemany("INSERT INTO memberships VALUES ('class-a',?,?,NULL)",
                       [("student-b", pilot_env.time), ("teacher-b", pilot_env.time)])
    work = await assign(teacher, student)
    other, = (await desk(peer))["works"]
    assert other["taskId"] == work["taskId"] and other["id"] != work["id"]
    peer_path = ROOT + "/" + other["id"]
    await send(peer, peer_path + "/submit", writing(subject="Peer's own concert"))
    await send(teacher, "/api/pilot/submissions/" + other["id"] + "/feedback", feedback())
    original = (await desk(peer))["works"][0]["versions"][0]
    dimensions = work["task"]["dimensions"]
    dimensions[0]["max"] = 1
    change = command(expectedVersion=1, dimensions=dimensions)
    for stranger in (other_teacher, student):
        assert (await stranger.post(peer_path + "/rubric", json=change)).status_code == 404
    assert not (await desk(other_teacher))["works"]
    await send(teacher, ROOT + "/" + work["id"] + "/rubric", change)
    updated, = (await desk(peer))["works"]
    assert updated["rubricVersion"] == 2 and updated["task"]["dimensions"][0]["max"] == 1
    assert updated["versions"] == [original] and original["feedback"]["lines"][0]["score"] == 2
    assert "Peer's own concert" not in str(await desk(student))
