"""Synthetic English workshop. Only teachers can return marks or release a frozen submission."""
from hashlib import sha256
import json
from uuid import uuid4

from fastapi import APIRouter, Request

from .access_policy import audience_stamp, deny, guardian_audience
from .assignments import _member, _roster, _teacher
from .consents import is_guardian
from .contracts import is_integer, is_uuid
from .evidence_reading import invalid
from .extensions import require_extension, eligible
from .family_reports import watch_releases
from .submissions import conflict

ROOT = "/api/pilot/writing"


def _candidate(genre, title, audience, points, first, final, strength, action, *, subject=""):
    # These small, original teaching examples are visible only in teacher preview.
    # The fixed marks are part of the sample, never applied to a learner's work.
    dimensions = [
        {"id": "content", "name": "Content", "max": 4, "description": "Address each of the three required points."},
        {"id": "organisation", "name": "Organisation", "max": 3, "description": "Put ideas in a clear order with a purposeful ending."},
        {"id": "language", "name": "Language", "max": 3, "description": "Choose clear words and a tone that suits the reader."},
    ]
    task = {"genre": genre, "title": title, "audience": audience, "points": points, "words": 60, "dimensions": dimensions}
    sample = {"subject": subject, "first": first, "final": final,
              "feedback": {"strength": strength, "nextStep": action, "lines": [
                  {"id": "content", "score": 3, "comment": strength},
                  {"id": "organisation", "score": 3, "comment": "The ending follows the main idea."},
                  {"id": "language", "score": 2, "comment": "The reader can follow your short sentences."}]}}
    return {"task": task, "reviewStatus": "pending", "sample": sample}


CANDIDATES = [
    _candidate("email", "Invite a friend to a concert", "Kit, a new classmate",
               ["Give the concert time and place.", "Tell Kit what to bring.", "Ask for a reply."],
               "Hi Kit, please come to our concert. Jo",
               "Hi Kit, our band plays in the hall at four on Friday. Bring your ticket. Can you let me know by Thursday if you can come? Thanks, Jo",
               "You gave Kit a clear reply date.", "Explain where to collect a ticket.", subject="Friday concert in the hall"),
    _candidate("narrative", "The missing drumstick", "The school magazine",
               ["Set the scene.", "Describe a problem.", "Show how it ended."],
               "My stick was gone. I found it.",
               "Backstage, I opened my bag. One drumstick was missing. As I bent to look under the bench, something slipped out of my sleeve. I laughed all the way to the stage.",
               "The sleeve gives the story a surprise ending.", "Describe one sound backstage."),
    _candidate("review", "Review a quiet reading corner", "Other library users",
               ["Describe the space.", "Explain one drawback.", "Say who would enjoy it."],
               "It is quiet and nice.",
               "Two soft chairs face the library garden. I could hear the rain as I read. The lamp is too dim for small print, but I recommend the corner to comic fans during daylight.",
               "The lamp explains your advice about daylight.", "Name a comic you could read there."),
    _candidate("letter", "Thank a volunteer gardener", "Ms Lau, the garden helper",
               ["Thank the helper.", "Describe a skill you learned.", "Give an update."],
               "Dear Ms Lau, thanks for helping us. Bo",
               "Dear Ms Lau, thank you for spending Saturday with us. You showed me how to loosen soil without hurting the roots. This morning I spotted two new leaves on my bean plant. Best wishes, Bo",
               "The new leaves make the update personal.", "Explain what you will try next."),
    _candidate("diary", "A first try at pottery", "Your future self",
               ["Describe what you made.", "Explain a difficulty.", "Reflect on a feeling."],
               "I made a bowl today. It went wrong.",
               "Tuesday. My first bowl folded in half when I pressed too hard. I almost gave up. Then I turned it into a little boat. I am glad I kept the clay.",
               "The boat shows how your mood changed.", "Add a detail about the wet clay."),
    _candidate("speech", "Start a lunchtime walking club", "Classmates at assembly",
               ["Greet the audience.", "Give a reason to walk together.", "Invite people to join."],
               "Please join the club. Walking is fun.",
               "Good morning, everyone. Have you ever spent lunch looking for someone to talk to? On our walks we change partners at every corner. Meet us by the clock at one tomorrow and try it.",
               "Your opening question speaks to a real worry.", "Tell listeners how long the walk takes."),
    _candidate("report", "Report on the water station", "The school council",
               ["Describe when you observed it.", "Report a finding.", "Suggest an improvement."],
               "The queue was long. We need a sign.",
               "On Monday at lunch, twelve pupils queued at the main tap. The second tap behind the stairs was free. A sign beside the main tap could direct pupils to both stations.",
               "You support your suggestion with a count.", "Compare the two taps on a second day."),
    _candidate("argument", "Should every desk have a plant?", "The class debate group",
               ["Take a position.", "Support it with an example.", "Address a different view."],
               "I disagree. Plants take up space.",
               "I would keep plants on a shared shelf. Yesterday my pot left no room for a map. Some classmates like caring for their own plants, so we could label each pot on the shelf.",
               "Labelling pots answers the other side.", "Explain how the class could share watering duties."),
    _candidate("explanation", "How a rain gauge works", "A younger science class",
               ["Identify the parts.", "Explain how water collects.", "Describe how to read the result."],
               "A jar collects rain. Look at the marks.",
               "A rain gauge has a straight tube and a scale. Rain falls through the open top and stays in the tube. Look across at the water level to find the matching mark on the scale.",
               "You connect the scale to the water level.", "Give a sample reading with units."),
    _candidate("blog", "A neighbourhood sound walk", "Readers of a nature blog",
               ["Introduce the route.", "Describe an unexpected sound.", "Invite readers to respond."],
               "I walked to the pier. A bird sang.",
               "On my walk from the market to the pier, a whistle rose above the buses. I looked up. A tiny bird on a lamp was singing louder than the traffic. What can you hear on your street?",
               "The bus noise makes the whistle stand out.", "Describe the rhythm of the whistle."),
    _candidate("proposal", "A classroom puzzle exchange", "Your form teacher",
               ["Identify a need.", "Outline a plan.", "Request specific support."],
               "We need more puzzles. Can we swap?",
               "We finish the same puzzles every rainy lunch. I propose a Friday swap. Pupils could bring a puzzle and borrow another for a week. Could we use the empty cupboard to store the boxes?",
               "You ask for a specific storage space.", "Suggest a way to track borrowed boxes."),
]
CATALOG = {item["task"]["genre"]: item for item in CANDIDATES}


def _fields(data, fields):
    if not isinstance(data, dict) or set(data) != set(fields.split()):
        invalid()


def _text(value, limit, optional=False):
    if not isinstance(value, str) or len(value) > limit or (not optional and not value.strip()):
        invalid()


def _dimensions(items):
    if not isinstance(items, list) or not 1 <= len(items) <= 6:
        invalid()
    seen = set()
    for d in items:
        _fields(d, "id name description max")
        _text(d["id"], 32)
        _text(d["name"], 60)
        _text(d["description"], 300)
        if d["id"] in seen or not is_integer(d["max"], 1, 100):
            invalid()
        seen.add(d["id"])


def _task(task):
    _fields(task, "genre title audience points words dimensions")
    _text(task["genre"], 24)
    _text(task["title"], 120)
    _text(task["audience"], 160)
    if (task["genre"] not in CATALOG or not is_integer(task["words"], 10, 1000)
            or not isinstance(task["points"], list) or len(task["points"]) != 3):
        invalid()
    for point in task["points"]:
        _text(point, 240)
    _dimensions(task["dimensions"])


def _draft(draft, email, submit):
    _fields(draft, "step plan subject first final checks")
    if (not is_integer(draft["step"], 1, 5)
            or not isinstance(draft["plan"], list) or len(draft["plan"]) != 4
            or not isinstance(draft["checks"], list) or len(draft["checks"]) != 3
            or any(type(check) is not bool for check in draft["checks"])
            or (submit and (draft["step"] != 5 or not all(draft["checks"])))
            or (not email and draft["subject"] != "")):
        invalid()
    for note in draft["plan"]:
        _text(note, 400, optional=not submit)
    _text(draft["subject"], 160, optional=not (submit and email))
    for key in ("first", "final"):
        _text(draft[key], 6000, optional=not submit)


def _rooms(pilot, db, p, now):
    rooms = []
    for row in db.execute("SELECT class_id FROM memberships WHERE user_id=? ORDER BY class_id", (p.user_id,)):
        if _member(db, p.school_id, row[0], p.user_id, "teacher", now):
            members = [s for s in _roster(db, p, row[0], now) if eligible(pilot, db, s)]
            if members:
                rooms.append({"id": row[0], "count": len(members)})
    return rooms


def _rows(db, cutoff, *, school=None, work_id=None, learner=None):
    return db.execute("""SELECT w.*, t.task,t.class_id,t.author_id,t.rubric_version,t.school_id
        FROM er_works w JOIN er_tasks t ON t.id=w.task_id
        WHERE w.updated_ms>=? AND (? IS NULL OR t.school_id=?)
        AND (? IS NULL OR w.id=?) AND (? IS NULL OR w.learner_id=?)
        ORDER BY w.rowid DESC""", (cutoff, school, school, work_id, work_id, learner, learner))


def _allowed(pilot, db, p, row, now):
    pupil, room = row["learner_id"], row["class_id"]
    if not eligible(pilot, db, pupil):
        return False
    if not room:
        return "student" in p.roles and pupil == p.user_id
    if (not _member(db, p.school_id, room, pupil, "student", now)
            or not _member(db, p.school_id, room, row["author_id"], "teacher", now)):
        return False
    return (("student" in p.roles and pupil == p.user_id)
            or ("teacher" in p.roles and row["author_id"] == p.user_id)
            or ("guardian" in p.roles and is_guardian(db, p.user_id, pupil, now)))


def _releases(db, work, version):
    return db.execute("""SELECT h.guardian_id, h.with_feedback FROM er_shares h
        JOIN er_works w ON w.id=h.work_id JOIN guardians g ON g.learner_id=w.learner_id
        AND g.guardian_id=h.guardian_id AND g.granted_ms=h.granted_ms
        JOIN users u ON u.id=h.guardian_id AND u.active=1 AND u.role='guardian'
        WHERE h.work_id=? AND h.version=? AND g.revoked_ms IS NULL""", (work, version)).fetchall()


def _project(db, row, cutoff, role, guardian=None, *, recipients=None):
    work = {"id": row["id"], "learnerId": row["learner_id"], "versions": []}
    for v in db.execute("""SELECT * FROM er_versions WHERE work_id=? AND submitted_ms>=?
                           ORDER BY version DESC""", (row["id"], cutoff)):
        audience = {r["guardian_id"]: r["with_feedback"] for r in _releases(db, row["id"], v["version"])}
        if guardian and guardian not in audience:
            continue
        draft = json.loads(v["draft"])
        version = {"version": v["version"], "rubricVersion": v["rubric_version"], "task": json.loads(v["task"]),
                   "subject": draft["subject"], "final": draft["final"],
                   "feedback": json.loads(v["feedback"]) if v["feedback"] and (not guardian or audience[guardian]) else None}
        if not guardian:
            version["shared"] = bool(audience)
        if role == "teacher":
            version["shareRevision"] = v["share_revision"]
            version["shareAudience"] = audience_stamp(row["id"], v["version"], recipients)
        if role == "student":
            version["draft"] = draft
        work["versions"].append(version)
    if guardian:
        return work if work["versions"] else None
    work.update(source="class" if row["class_id"] else "personal", task=json.loads(row["task"]),
                taskId=row["task_id"], rubricVersion=row["rubric_version"], version=row["version"])
    if role == "student":
        work.update(seq=row["seq"], draftRubricVersion=row["draft_rubric"],
                    draft=json.loads(row["draft"]) if row["draft"] else None)
    return work


def _publish(pilot, db, p, data, now, personal):
    if personal:
        _fields(data, "genre requestId")
        _text(data["genre"], 24)
        if data["genre"] not in CATALOG:
            invalid()
        task, room, learners = CATALOG[data["genre"]]["task"], None, [p.user_id]
    else:
        _fields(data, "classId task requestId")
        task, room = data["task"], data["classId"]
        _task(task)
        _text(room, 64)
        _teacher(db, p, room, now)
        learners = [s for s in _roster(db, p, room, now) if eligible(pilot, db, s)]
        if not learners:
            deny()
    key = str(uuid4())
    db.execute("INSERT INTO er_tasks(id,school_id,class_id,author_id,task) VALUES(?,?,?,?,?)",
               (key, p.school_id, room, p.user_id, json.dumps(task)))
    db.executemany("INSERT INTO er_works(id,task_id,learner_id,updated_ms) VALUES(?,?,?,?)",
                   [(str(uuid4()), key, learner, now) for learner in learners])
    return {"taskId": key, "count": len(learners)}


def _write(db, row, data, now, submit):
    _fields(data, "expectedSeq expectedVersion rubricVersion requestId draft")
    for field in ("expectedSeq", "expectedVersion", "rubricVersion"):
        if not is_integer(data[field], 0, 2**31 - 1):
            invalid()
    if data["expectedSeq"] != row["seq"] or data["expectedVersion"] != row["version"]:
        conflict(row["seq"])
    if data["rubricVersion"] != row["rubric_version"]:
        conflict(row["rubric_version"])
    draft = data["draft"]
    _draft(draft, json.loads(row["task"])["genre"] == "email", submit)
    version, seq = row["version"], row["seq"] + 1
    if submit:
        previous = db.execute("""SELECT draft FROM er_versions WHERE work_id=? AND version=?
                              AND rubric_version=?""", (row["id"], version, row["rubric_version"])).fetchone()
        if previous and json.loads(previous[0]) == draft:
            return {"seq": row["seq"], "version": version}
        version += 1
        db.execute("""INSERT INTO er_versions(work_id,version,rubric_version,task,draft,submitted_ms)
            VALUES (?,?,?,?,?,?)""", (row["id"], version, row["rubric_version"], row["task"], json.dumps(draft), now))
    db.execute("UPDATE er_works SET draft=?,draft_rubric=?,seq=?,version=?,updated_ms=? WHERE id=?",
               (json.dumps(draft), row["rubric_version"], seq, version, now, row["id"]))
    return {"seq": seq, "version": version}


def _revise(db, row, data):
    _fields(data, "expectedVersion dimensions requestId")
    if not is_integer(data["expectedVersion"], 1):
        invalid()
    if data["expectedVersion"] != row["rubric_version"]:
        conflict(row["rubric_version"])
    _dimensions(data["dimensions"])
    task = json.loads(row["task"]) | {"dimensions": data["dimensions"]}
    db.execute("UPDATE er_tasks SET task=?,rubric_version=rubric_version+1 WHERE id=?",
               (json.dumps(task), row["task_id"]))
    return {"rubricVersion": row["rubric_version"] + 1}


def _review(db, row, data, cutoff):
    _fields(data, "submissionVersion rubricVersion lines strength nextStep requestId")
    if not is_integer(data["submissionVersion"], 1) or not is_integer(data["rubricVersion"], 1):
        invalid()
    current = db.execute("SELECT * FROM er_versions WHERE work_id=? AND version=? AND submitted_ms>=?",
                         (row["id"], row["version"], cutoff)).fetchone()
    if not current or data["submissionVersion"] != current["version"] or data["rubricVersion"] != current["rubric_version"]:
        conflict(row["version"])
    if current["feedback"]:
        conflict(row["version"])
    maxima = {d["id"]: d["max"] for d in json.loads(current["task"])["dimensions"]}
    if not isinstance(data["lines"], list) or len(data["lines"]) != len(maxima):
        invalid()
    for line in data["lines"]:
        _fields(line, "id score comment")
        _text(line["id"], 32)
        _text(line["comment"], 400)
        if not is_integer(line["score"], 0, maxima.pop(line["id"], -1)):
            invalid()
    for key in ("strength", "nextStep"):
        _text(data[key], 500)
    feedback = {k: data[k] for k in ("lines", "strength", "nextStep")}
    # A return changes the preview for an unpublished version. Invalidate pending
    # text-only confirmations, but keep an active release frozen and withdrawable.
    key = (row["id"], current["version"])
    changed_preview = not _releases(db, *key)
    db.execute("""UPDATE er_versions SET feedback=?,share_revision=share_revision+?
                  WHERE work_id=? AND version=?""", (json.dumps(feedback), int(changed_preview), *key))
    return {"version": current["version"]}


def _share_audience(db, row, data, now):
    fields = "submissionVersion shareRevision shared requestId"
    if "shareAudience" in data:
        if data.get("shared") is not True or not isinstance(data["shareAudience"], str):
            invalid()
        fields += " shareAudience"
    _fields(data, fields)
    if (not is_integer(data["submissionVersion"], 1, 2**31 - 1)
            or not is_integer(data["shareRevision"], 0) or type(data["shared"]) is not bool):
        invalid()
    if not data["shared"]:
        return []
    audience = guardian_audience(db, row["learner_id"], now)
    if not audience:
        deny()
    if data.get("shareAudience") != audience_stamp(row["id"], data["submissionVersion"], audience):
        conflict(row["version"])
    return audience


def _share(db, row, data, audience, cutoff):
    key = (row["id"], data["submissionVersion"])
    version = db.execute("SELECT * FROM er_versions WHERE work_id=? AND version=? AND submitted_ms>=?",
                         (*key, cutoff)).fetchone()
    if not version:
        deny()
    if data["shareRevision"] != version["share_revision"] or bool(_releases(db, *key)) == data["shared"]:
        conflict(version["share_revision"])
    db.execute("DELETE FROM er_shares WHERE work_id=? AND version=?", key)
    if audience:
        db.executemany("INSERT INTO er_shares VALUES (?,?,?,?,?)",
                       [(*key, guardian, granted, int(bool(version["feedback"]))) for guardian, granted in audience])
    db.execute("UPDATE er_versions SET share_revision=share_revision+1 WHERE work_id=? AND version=?", key)
    return {"shareRevision": version["share_revision"] + 1}


def _orphans(db):
    db.execute("DELETE FROM er_tasks WHERE NOT EXISTS (SELECT 1 FROM er_works WHERE task_id=er_tasks.id)")


def erase(db, learner):
    db.execute("DELETE FROM er_works WHERE learner_id=?", (learner,))
    _orphans(db)


def cleanup(db, cutoff):
    db.execute("DELETE FROM er_works WHERE updated_ms<?", (cutoff,))
    db.execute("DELETE FROM er_versions WHERE submitted_ms<?", (cutoff,))
    db.execute("DELETE FROM er_receipts WHERE created_ms<?", (cutoff,))
    db.execute("""DELETE FROM er_shares AS h WHERE NOT EXISTS (
        SELECT 1 FROM guardians g JOIN er_works w ON g.learner_id=w.learner_id
        WHERE w.id=h.work_id AND g.guardian_id=h.guardian_id AND g.granted_ms=h.granted_ms AND g.revoked_ms IS NULL)""")
    _orphans(db)


def export(db, learner, now):
    cutoff = db.preview_cutoff(now)
    return [_project(db, row, cutoff, "student") for row in _rows(db, cutoff, learner=learner)
            if not row["class_id"] or (
                _member(db, row["school_id"], row["class_id"], learner, "student", now)
                and _member(db, row["school_id"], row["class_id"], row["author_id"], "teacher", now))]


def router():
    from .app import read_json
    routes = APIRouter()

    @routes.get(ROOT)
    async def listing(request: Request):
        pilot = request.app.state.pilot

        def project(db, actor, now, days):
            p = require_extension(request, db, "writing")
            role = next(iter(p.roles))
            guardian = p.user_id if role == "guardian" else None
            cutoff = db.preview_cutoff(now)
            works = []
            for row in _rows(db, cutoff, school=p.school_id, learner=p.user_id if role == "student" else None):
                if _allowed(pilot, db, p, row, now):
                    recipients = guardian_audience(db, row["learner_id"], now) if role == "teacher" else None
                    item = _project(db, row, cutoff, role, guardian, recipients=recipients)
                    if item:
                        works.append(item)
            catalog = CANDIDATES if role == "teacher" else [
                {"task": c["task"], "reviewStatus": "pending"} for c in CANDIDATES] if role == "student" else []
            return {"userId": p.user_id, "works": works, "catalog": catalog,
                    "classes": _rooms(pilot, db, p, now) if role == "teacher" else []}

        return await watch_releases(request, project)

    async def mutate(request, action, work_id=None):
        pilot, data = request.app.state.pilot, await read_json(request)
        with pilot.transaction(write=True) as db:
            p = require_extension(request, db, "writing")
            now = pilot.now_ms()
            cutoff = db.preview_cutoff(now)
            if ("student" if action in ("personal", "draft", "submit") else "teacher") not in p.roles:
                deny()
            if work_id:
                row = next(_rows(db, cutoff, school=p.school_id, work_id=work_id), None)
                if not row or not _allowed(pilot, db, p, row, now):
                    deny()
            if action == "publish":
                _text(data.get("classId"), 64)
                _teacher(db, p, data["classId"], now)
            if not is_uuid(data.get("requestId")):
                invalid()
            receipt_key = (p.user_id, data["requestId"])
            digest = sha256(json.dumps([action, work_id, data], sort_keys=True).encode()).hexdigest()
            prior = db.execute("SELECT * FROM er_receipts WHERE actor_id=? AND request_id=?", receipt_key).fetchone()
            if prior and prior["digest"] != digest:
                conflict(0)
            if action == "share":
                audience = _share_audience(db, row, data, now)
            if prior:
                result = json.loads(prior["result"])
                if action == "share":
                    key = (work_id, data["submissionVersion"])
                    current = db.execute("""SELECT share_revision FROM er_versions
                                            WHERE work_id=? AND version=? AND submitted_ms>=?""",
                                         (*key, cutoff)).fetchone()
                    if (not current or current[0] != result["shareRevision"]
                            or bool(_releases(db, *key)) != data["shared"]):
                        conflict(current[0] if current else 0)
                return result
            if action in ("personal", "publish"):
                result = _publish(pilot, db, p, data, now, action == "personal")
            elif action in ("draft", "submit"):
                result = _write(db, row, data, now, action == "submit")
            elif action == "rubric":
                result = _revise(db, row, data)
            elif action == "feedback":
                result = _review(db, row, data, cutoff)
            else:
                result = _share(db, row, data, audience, cutoff)
            task_id = row["task_id"] if work_id else result["taskId"]
            db.execute("INSERT INTO er_receipts VALUES (?,?,?,?,?,?,?)",
                       (*receipt_key, digest, task_id, work_id, json.dumps(result), now))
        request.app.state.reading.notify()
        return result

    @routes.post(ROOT + "/publish")
    async def publish(request: Request):
        return await mutate(request, "publish")

    @routes.post(ROOT + "/personal")
    async def personal(request: Request):
        return await mutate(request, "personal")

    @routes.post(ROOT + "/{work_id}/draft")
    async def save(work_id: str, request: Request):
        return await mutate(request, "draft", work_id)

    @routes.post(ROOT + "/{work_id}/submit")
    async def submit(work_id: str, request: Request):
        return await mutate(request, "submit", work_id)

    @routes.post(ROOT + "/{work_id}/rubric")
    async def rubric(work_id: str, request: Request):
        return await mutate(request, "rubric", work_id)

    @routes.post("/api/pilot/submissions/{work_id}/feedback")
    async def feedback(work_id: str, request: Request):
        return await mutate(request, "feedback", work_id)

    @routes.post(ROOT + "/{work_id}/share")
    async def share(work_id: str, request: Request):
        return await mutate(request, "share", work_id)

    return routes
