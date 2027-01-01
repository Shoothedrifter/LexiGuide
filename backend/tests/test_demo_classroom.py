from uuid import uuid4

import pytest

from lexiguide.demo_classroom import DemoClassrooms
from lexiguide.evidence_reading import ReadingStore
from lexiguide.errors import ApiError


def test_classroom_submission_and_family_projections(tmp_path):
    reading = ReadingStore(tmp_path, 30)
    reading.initialize()
    db = DemoClassrooms(tmp_path, 30)
    db.initialize()

    def room():
        return {(s["role"], s["name"]): s["token"] for s in db.create()["links"]}

    seats = room()
    teacher = seats["teacher", "Ms Lee"]
    pupil = seats["student", "Robin"]
    parent = seats["parent", "Robin"]

    def change(token, action, **kwargs):
        return db.operate(token, dict(requestId=str(uuid4()), action=action, **kwargs), reading)

    def view(token):
        return db.operate(token, None, reading)

    fields = dict(pupil="robin", title="Garden", prompt="Describe the garden.", kind="writing",
                  due="2027-01-15", rubric="Add one detail.")
    cmd = dict(requestId=str(uuid4()), action="publish", **fields)
    work = db.operate(teacher, cmd, reading)["work"][0]["id"]
    assert len(db.operate(teacher, cmd, reading)["work"]) == 1
    assert not view(room()["teacher", "Ms Lee"])["work"]
    assert view(seats["student", "Kit"])["work"] == []
    change(pupil, "submit", work=work, text="draft one")
    assert change(pupil, "submit", work=work, text="draft one")["work"][0]["pupils"]["robin"]["version"] == 1
    assert view(parent)["work"] == []
    change(teacher, "note", pupil="robin", note="A private teacher observation")
    change(teacher, "return", pupil="robin", work=work, version=1, feedback="Clear description.", share=True)
    assert view(parent)["work"][0]["pupils"]["robin"]["latest"]["text"] == "draft one"
    assert "notes" not in view(parent)
    assert view(seats["parent", "Kit"])["work"] == []
    change(pupil, "submit", work=work, text="draft two")
    assert view(parent)["work"][0]["pupils"]["robin"]["latest"]["text"] == "draft one"
    with pytest.raises(ApiError):
        change(teacher, "return", pupil="robin", work=work, version=1, feedback="Old version.", share=True)
    with pytest.raises(ApiError):
        change(parent, "publish", **fields)
    task = change(teacher, "publish", **{**fields, "kind": "reading"})["work"][-1]
    info = task["pupils"]["robin"]
    assert "attempt" not in info and reading.report(info["report"])["events"] == []
    assert "attempt" in view(pupil)["work"][-1]["pupils"]["robin"]
    with pytest.raises(ApiError):
        change(pupil, "submit", work=task["id"], text="finished")


def test_student_classroom_id_groups_assignments_without_granting_access(tmp_path):
    db = DemoClassrooms(tmp_path, 30)
    db.path.parent.mkdir()
    db.initialize()

    def views():
        return [db.operate(link["token"], None, None) for link in db.create()["links"]]

    room = views()
    ids = {view["classroomId"] for view in room if view["role"] == "student"}
    assert len(ids) == 1
    assert all("classroomId" not in view for view in room if view["role"] != "student")
    assert ids.isdisjoint(view["classroomId"] for view in views() if view["role"] == "student")
    with pytest.raises(ApiError):
        db.operate(ids.pop(), None, None)


def test_only_teacher_can_preview_the_independent_passage_without_marking_notes(tmp_path):
    reading = ReadingStore(tmp_path, 30)
    reading.initialize()
    db = DemoClassrooms(tmp_path, 30)
    db.initialize()
    seats = {(s["role"], s["name"]): s["token"] for s in db.create()["links"]}
    teacher = seats["teacher", "Ms Lee"]
    preview = db.operate(teacher, None, reading)["checkPreview"]
    assert set(preview) == {"pack", "title", "content"}
    assert preview["pack"] == "reading-01.v1"
    assert preview["title"] == "On the Ferry"
    for role in ("parent", "student"):
        assert "checkPreview" not in db.operate(seats[role, "Robin"], None, reading)

    db.operate(teacher, dict(action="publish", requestId=str(uuid4()), kind="check", pack=preview["pack"],
                             pupil="robin", title="Friday check", prompt="Read independently.",
                             rubric="Choose evidence.", due="2027-01-15"), reading)
    pupil = db.operate(seats["student", "Robin"], None, reading)
    assert "checkPreview" not in pupil
    attempt = pupil["work"][0]["pupils"]["robin"]["attempt"]
    check = reading.submit(attempt, dict(action="start-check", requestId=str(uuid4()), version=0, value=""))
    assert check["title"] == preview["title"]
    assert preview["content"].split() == " ".join(s["text"] for s in check["sentences"]).split()


def test_material_and_rubric_versions_are_frozen_on_publish(tmp_path):
    reading = ReadingStore(tmp_path, 30)
    reading.initialize()
    db = DemoClassrooms(tmp_path, 30)
    db.initialize()
    teacher = db.create()["links"][0]["token"]

    def change(action, **fields):
        return db.operate(teacher, dict(action=action, requestId=str(uuid4()), **fields), reading)

    material = change("material", title="Bus timetable", text="Meet at noon.")["materials"][0]
    rubric = change("rubric", title="Details", text="Give one detail.")["rubrics"][0]
    work = change("publish", kind="writing", pupil="all", title="A note", prompt="Leave a note.",
                  rubric=rubric["text"], due="2027-01-15", materialId=material["id"], rubricId=rubric["id"])["work"][0]
    change("rubric", title="Details (copy)", text="Give two details.")
    assert work["material"] == material and work["rubricSource"] == rubric
    assert db.operate(teacher, None, reading)["work"][0] == work


def test_assigned_story_keeps_its_pack_when_the_teacher_renames_work(tmp_path):
    reading = ReadingStore(tmp_path, 30)
    reading.initialize()
    db = DemoClassrooms(tmp_path, 30)
    db.initialize()
    seats = {(s["role"], s["name"]): s["token"] for s in db.create()["links"]}
    teacher = seats["teacher", "Ms Lee"]
    reference = db.operate(teacher, dict(action="material", requestId=str(uuid4()), title="班級野餐",
                                         text="Meet in the park at noon."), reading)["materials"][0]
    command = dict(action="publish", requestId=str(uuid4()), kind="reading", pack="seed-shelf.v1",
                   materialId=reference["id"],
                   pupil="all", title="Friday reading", prompt="Choose evidence.", rubric="Explain why.", due="2027-01-15")
    work = db.operate(teacher, command, reading)["work"][0]
    assert work["pack"] == "seed-shelf.v1"
    tokens = []
    for name in ("Robin", "Kit"):
        pupil_work = db.operate(seats["student", name], None, reading)["work"][0]
        row = pupil_work["pupils"][name.lower()]
        view = reading.open(row["attempt"])
        tokens.append(view["report"])
        assert work["material"] == pupil_work["material"] == reference
        assert pupil_work["title"] == "Friday reading"
        assert pupil_work["pack"] == view["pack"] == work["pack"]
        assert view["title"] == "The Seed Shelf"
        assert view["sentences"][0]["text"] == "Bea and Tom put a seed shelf outside their classroom."
        assert reference["text"] not in str(view["sentences"])
        assert reading.report(work["pupils"][name.lower()]["report"])["pack"] == work["pack"]
    assert tokens[0] != tokens[1]
    for kind, pack in [("reading", "unknown"), ("check", "seed-shelf.v1")]:
        with pytest.raises(ApiError):
            db.operate(teacher, {**command, "requestId": str(uuid4()), "kind": kind, "pack": pack}, reading)
    assert len(db.operate(teacher, None, reading)["work"]) == 1


def test_email_snapshots_preserve_subject_body_and_version_history(tmp_path):
    db = DemoClassrooms(tmp_path, 30)
    db.path.parent.mkdir()
    db.initialize()
    seats = {(s["role"], s["name"]): s["token"] for s in db.create()["links"]}
    teacher, pupil, parent = (seats["teacher", "Ms Lee"], seats["student", "Robin"], seats["parent", "Robin"])

    def change(token, action, **fields):
        return db.operate(token, dict(action=action, requestId=str(uuid4()), **fields), None)

    def view(token):
        return db.operate(token, None, None)["work"]

    fields = dict(kind="writing", pupil="robin", title="Friday email", prompt="Invite Sam.",
                  due="2027-02-05", rubric="Include the meeting place.")
    with pytest.raises(ApiError):
        change(teacher, "publish", **fields, writingTask="unknown")
    work = change(teacher, "publish", **fields, writingTask="seed-swap-email.v1")["work"][0]
    assert view(pupil)[0]["writingTask"] == work["writingTask"]
    assert view(seats["student", "Kit"]) == []
    first = dict(work=work["id"], subject="Friday seed swap", text="Dear Sam,\n\nCome to the garden on Friday.\n\nRobin\n",
                 expectedVersion=0)
    for bad_subject in ("", " \t", "one\ntwo", "one\n", "s" * 121):
        with pytest.raises(ApiError):
            change(pupil, "submit", **{**first, "subject": bad_subject})
    receipt = dict(action="submit", requestId=str(uuid4()), **first)
    db.operate(pupil, receipt, None)
    db.operate(pupil, receipt, None)
    change(pupil, "submit", **first)
    assert view(teacher)[0]["pupils"]["robin"]["version"] == 1
    change(teacher, "return", work=work["id"], pupil="robin", version=1, feedback="Clear invitation.", share=True)
    with pytest.raises(ApiError, match="latest submission"):
        change(pupil, "submit", **{**first, "text": "This tab still has the old version."})
    second = {**first, "subject": "Meet by the garden gate", "expectedVersion": 1}
    change(pupil, "submit", **second)
    third = {**second, "text": first["text"].replace("Friday.", "Friday at two."), "expectedVersion": 2}
    change(pupil, "submit", **third)
    db = DemoClassrooms(tmp_path, 30)
    teacher_row = view(teacher)[0]["pupils"]["robin"]
    versions = [*teacher_row["history"], teacher_row["latest"]]
    assert teacher_row["version"] == len(versions) == 3
    assert [(v["subject"], v["text"]) for v in versions] == [(v["subject"], v["text"]) for v in (first, second, third)]
    family = view(parent)[0]["pupils"]["robin"]
    assert family["version"] == 1 and family["latest"] == versions[0]
