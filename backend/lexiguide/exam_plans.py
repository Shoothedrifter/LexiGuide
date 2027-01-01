"""Local, synthetic exam practice. Its answers never enter independent measurement."""
from collections import Counter
from datetime import date, datetime, timedelta
from hashlib import sha256
import json
from uuid import uuid4

from fastapi import APIRouter, Request

from . import assignments, daily_plan
from .access_policy import deny
from .contracts import is_integer, is_uuid
from .errors import ApiError
from .extensions import eligible, require_extension

REVISION = "en.rehearsal.v1"
DRILLS = {
    "grammar": {
        "kind": "choice", "passage": "Yesterday, the lift broke down. Mina ___ up six floors to feed her aunt’s cat.",
        "prompt": "Which verb completes the story?", "choices": ["climbs", "climbed", "will climb"],
        "correct": "b", "hint": "找出故事發生的時間，再看看動詞的形式。",
        "feedback": "Check that the verb fits the time of the first sentence."},
    "inference": {
        "kind": "choice", "passage": "Jay tested the library door. He read the sign, put his books back in his bag "
                                     "and circled Monday on his calendar.",
        "prompt": "What will Jay probably do on Monday?", "choices": ["Visit the library again", "Repair the door", "Buy a bag"],
        "correct": "a", "hint": "他收起書本後做了甚麼？把兩個動作連起來想。",
        "feedback": "Look for two actions that support the same prediction."},
    "editing": {
        "kind": "choice", "passage": "Our roof garden needs water twice a week. The chess club meets at lunch. "
                                     "Each class takes a turn with the watering cans.",
        "prompt": "Which sentence breaks the flow of the paragraph?", "choices": ["Sentence 1", "Sentence 2", "Sentence 3"],
        "correct": "b", "hint": "嘗試為整段加一個小標題，再看看哪一句偏離了主題。",
        "feedback": "Read the paragraph without the sentence you chose. Does one topic hold it together?"},
    "listening": {
        "kind": "choice", "segments": ["Our bus was going to stop at the pier.",
                                       "The road is closed, so please meet us by the pool instead."],
        "prompt": "Where should the group meet now?", "choices": ["At the pier", "By the pool", "At school"],
        "correct": "b", "hint": "分兩段聽，留意更改安排的訊號詞。",
        "feedback": "Compare the first plan with the place mentioned after the change."},
    "speaking": {
        "kind": "speaking", "prompt": "Tell a new classmate about one quiet place at school. Say where it is and "
                                     "give one reason to go there.",
        "hint": "先想一個地點，再想一個理由。可以先停一停再說。",
        "feedback": "Did you name a place and give a reason? Say it again with a short pause between them."},
}
READING = [
    {"kind": "choice", "passage": "At the Saturday repair stall, Tess wrote each broken item on a blue card. "
     "By noon a long queue had formed. Tess put the cards on a board and asked visitors to mark any repair "
     "they could teach. An hour later, a boy was showing two adults how to fix a zip. Tess had time to sit "
     "down for her first cup of tea.",
     "prompt": "Why did Tess move the cards to a board?",
     "choices": ["To find people who could share a skill", "To sell more cards", "To close the stall early"],
     "correct": "a", "feedback": "Check what Tess asked visitors to do after she moved the cards."},
    {"kind": "choice", "prompt": "Which detail best shows a visitor becoming a teacher?",
     "choices": ["A queue formed", "A boy showed adults how to fix a zip", "Tess sat down for tea"],
     "correct": "b", "feedback": "Look for an action that passes a skill from one person to another."},
]
WRITING = [{
    "kind": "writing", "prompt": "Your class plans a skill swap at lunchtime. Write a short invitation to a "
    "classmate. Describe one skill, explain how it could help someone and suggest a meeting place.",
    "feedback": "Read your invitation as a classmate. Can you find the skill, a reason to join and a place to meet?",
}]
PAPERS = {
    "reading": [
        {"kind": "choice", "passage": "Every Friday, Bo checked the water level in the school pond. "
         "He usually drew a line on a wooden post. When the post was removed, he took a photo from "
         "the same step each week. By summer he could see three extra stones above the water.",
         "prompt": "What did Bo use after the post was removed?",
         "choices": ["A series of photos", "A new wooden post", "A bag of stones"],
         "correct": "a", "feedback": "Find the change in Bo’s routine and the action that followed."},
        {"kind": "choice", "prompt": "What do the extra visible stones suggest?",
         "choices": ["The pond grew deeper", "The water level fell", "The post was put back"],
         "correct": "b", "feedback": "Imagine each stone staying in place as the water level changes."},
    ],
    "writing": [
        {"kind": "writing", "prompt": "Write a note to the library team proposing a quiet lunchtime activity. "
         "Explain what students would do, what they would need and how it would help them.",
         "feedback": "Read as a library helper. Could you prepare for the activity using your note?"},
    ],
}


def _invalid():
    raise ApiError(400, "BAD_REQUEST", "Check the exam practice options.")


def _conflict():
    raise ApiError(409, "VERSION_CONFLICT", "Reload the current exam or practice attempt.")


def _day(ms):
    return datetime.fromtimestamp(ms / 1000, daily_plan.HK).date()


def _receipt(db, actor, path, data):
    if not is_uuid(data.get("requestId")):
        _invalid()
    digest = sha256(json.dumps([path, data], sort_keys=True).encode()).hexdigest()
    row = db.execute("SELECT * FROM ee_requests WHERE actor_id=? AND request_id=?",
                     (actor.user_id, data["requestId"])).fetchone()
    if row and row["digest"] != digest:
        _conflict()
    return row, digest


def _record(db, actor, data, digest, resource, version, now):
    db.execute("INSERT INTO ee_requests VALUES (?,?,?,?,?,?)",
               (actor.user_id, data["requestId"], digest, resource, version, now))
    return {"id": resource, "version": version}


def _roster(pilot, db, actor, classroom, now):
    return [learner for learner in assignments._roster(db, actor, classroom, now)
            if eligible(pilot, db, learner)]


def _active(db, actor, now):
    """Use both the publication snapshot and today's membership in the exact class."""
    today = _day(now)
    for row in db.execute("""SELECT e.* FROM ee_exams e JOIN ee_recipients r ON e.id=r.exam_id
            WHERE r.learner_id=? AND e.school_id=? AND e.withdrawn=0 AND e.created_ms BETWEEN ? AND ?
            AND e.exam_date>=? ORDER BY e.exam_date,e.created_ms,e.id""",
            (actor.user_id, actor.school_id, db.preview_cutoff(now), now, today.isoformat())):
        classroom = row["class_id"]
        if classroom and not (assignments._member(db, actor.school_id, classroom, actor.user_id, "student", now)
                              and assignments._member(db, actor.school_id, classroom, row["owner_id"], "teacher", now)):
            continue
        if row["show_before"] and (date.fromisoformat(row["exam_date"]) - today).days > row["show_before"]:
            continue
        yield row


def _details(db, row):
    return dict(id=row["id"], title=row["title"], classId=row["class_id"], topics=json.loads(row["topics"]),
                latest=(_day(row["created_ms"]) + timedelta(days=db.preview_days - 1)).isoformat(),
                date=row["exam_date"], showBefore=row["show_before"], version=row["version"])


def _calendar(pilot, db, actor, now):
    today = _day(now)
    teacher = "teacher" in actor.roles
    classes = []
    if teacher:
        classes = [r[0] for r in db.execute("""SELECT class_id FROM memberships WHERE user_id=?
                       AND granted_ms<=? AND revoked_ms IS NULL ORDER BY class_id""", (actor.user_id, now))
                   if _roster(pilot, db, actor, r[0], now)]
    owned = [_details(db, row) for row in db.execute("""SELECT * FROM ee_exams WHERE owner_id=? AND school_id=?
                AND created_ms BETWEEN ? AND ? AND withdrawn=0 AND exam_date>=? ORDER BY exam_date,created_ms,id""",
                (actor.user_id, actor.school_id, db.preview_cutoff(now), now, today.isoformat()))
             if not teacher or row["class_id"] in classes]
    result = dict(today=today.isoformat(), latest=(today + timedelta(days=db.preview_days - 1)).isoformat(),
                  classes=classes, managed=owned, exams=[], attempts=[], nowMs=now)
    if teacher:
        return result

    # Use the same daily budget and locked priorities as the learner's D02 plan.
    chosen = daily_plan.export_plan(db, actor.user_id, now, pilot.settings.retention_days)
    if not chosen or chosen["date"] != result["today"]:
        chosen = dict(date=result["today"], grade=None, topic=None, ignored=[], declined=False,
                      habitEnabled=False, habitSince=None, version=0)
    plan = daily_plan._plan(pilot, db, actor, now, chosen)
    budget = plan["budget"]
    locked = [i for i in plan["items"] if i["locked"]]
    used = Counter({today: sum(i["minutes"] for i in locked)})
    slots = Counter({today: len(locked)})
    completed = set()
    latest = set()
    for row in _history(db, actor.user_id, now):
        item = _summary(row, now)
        if row["exam_id"] and row["submitted_ms"] is not None:
            completed.add((row["exam_id"], row["paper"]))
            if _day(row["submitted_ms"]) == today:
                used[today] += 3
                slots[today] += 1
        # Show resumable work plus the latest outcome for each route. The export retains every attempt.
        key = (row["mode"], row["paper"])
        if item["status"] == "active" or key not in latest:
            result["attempts"].append(item)
        latest.add(key)
    result.update(budget=budget, availableToday=max(0, budget - used[today]) if slots[today] < 3 else 0)
    exams = list(_active(db, actor, now))
    counts = Counter(e["exam_date"] for e in exams)
    for row in exams:
        exam = _details(db, row)
        exam.update(editable=row["owner_id"] == actor.user_id, conflict=counts[row["exam_date"]] > 1,
                    completed=[], steps=[], unscheduled=[])
        # Reserve the latest free day before each test. On the test day allow a last short review.
        end = max(today, date.fromisoformat(row["exam_date"]) - timedelta(days=1))
        for topic in reversed(exam["topics"]):
            if (row["id"], topic) in completed:
                exam["completed"].insert(0, topic)
                continue
            day = end
            while day >= today and (used[day] + 3 > budget or slots[day] >= 3):
                day -= timedelta(days=1)
            if day < today:
                exam["unscheduled"].insert(0, topic)
                continue
            used[day] += 3
            slots[day] += 1
            exam["steps"].insert(0, dict(date=day.isoformat(), minutes=3, topic=topic))
        result["exams"].append(exam)
    return result


def _dates(db, data, now, created):
    show = data.get("showBefore")
    if not is_integer(show) or show not in (0, 7, 14):
        _invalid()
    try:
        day = date.fromisoformat(data.get("date"))
    except (TypeError, ValueError):
        _invalid()
    if day.isoformat() != data["date"] or not _day(now) <= day <= _day(created) + timedelta(days=db.preview_days - 1):
        _invalid()


def _change(pilot, db, actor, now, path, data, exam_id=None):
    replay, digest = _receipt(db, actor, path, data)
    if replay:
        return {"id": replay["resource_id"], "version": replay["version"]}
    if exam_id is None:
        teacher = "teacher" in actor.roles
        if teacher != ("classId" in data):
            deny()
        classroom, title, topics = data.get("classId"), data.get("title"), data.get("topics")
        if (set(data) - {"requestId", "classId", "title", "topics", "date", "showBefore"}
                or (teacher and not isinstance(classroom, str))
                or not isinstance(title, str) or not title.strip() or not title.isprintable() or len(title) > 80
                or not isinstance(topics, list) or not topics or len(topics) > len(DRILLS)
                or any(not isinstance(t, str) or t not in DRILLS for t in topics) or len(set(topics)) != len(topics)):
            _invalid()
        _dates(db, data, now, now)
        recipients = _roster(pilot, db, actor, classroom, now) if teacher else [actor.user_id]
        if not recipients:
            deny()
        exam_id, version = str(uuid4()), 1
        db.execute("""INSERT INTO ee_exams(id,school_id,owner_id,class_id,title,topics,exam_date,show_before,version,created_ms)
                  VALUES (?,?,?,?,?,?,?,?,?,?)""", (exam_id, actor.school_id, actor.user_id, classroom, title.strip(),
                                                    json.dumps(topics), data["date"], data["showBefore"], version, now))
        db.executemany("INSERT INTO ee_recipients VALUES (?,?)", [(exam_id, learner) for learner in recipients])
    else:
        row = db.execute("""SELECT * FROM ee_exams WHERE id=? AND owner_id=? AND school_id=?
                         AND created_ms BETWEEN ? AND ?""", (exam_id, actor.user_id, actor.school_id, db.preview_cutoff(now), now)).fetchone()
        if not row or (row["class_id"] and not _roster(pilot, db, actor, row["class_id"], now)):
            deny()
        if not is_integer(data.get("expectedVersion"), 1):
            _invalid()
        if row["withdrawn"] or row["version"] != data["expectedVersion"]:
            _conflict()
        version = row["version"] + 1
        keys = {"action", "requestId", "expectedVersion"}
        if data.get("action") == "withdraw" and set(data) == keys:
            db.execute("UPDATE ee_exams SET withdrawn=1,version=? WHERE id=?", (version, exam_id))
        elif data.get("action") == "reschedule" and set(data) == keys | {"date", "showBefore"}:
            _dates(db, data, now, row["created_ms"])
            db.execute("UPDATE ee_exams SET exam_date=?,show_before=?,version=? WHERE id=?",
                       (data["date"], data["showBefore"], version, exam_id))
        else:
            _invalid()
    return _record(db, actor, data, digest, exam_id, version, now)


def _history(db, learner, now):
    return db.execute("""SELECT * FROM ee_attempts WHERE learner_id=? AND started_ms BETWEEN ? AND ?
                         ORDER BY started_ms DESC,rowid DESC""", (learner, db.preview_cutoff(now), now))


def _attempt(db, learner, key, now):
    row = db.execute("""SELECT * FROM ee_attempts WHERE learner_id=? AND id=? AND started_ms BETWEEN ? AND ?""",
                     (learner, key, db.preview_cutoff(now), now)).fetchone()
    if not row:
        deny()
    return row


def _summary(row, now):
    deadline = row["started_ms"] + row["minutes"] * 60_000 if row["minutes"] else None
    status = "submitted" if row["submitted_ms"] is not None else "expired" if deadline and deadline <= now else "active"
    return dict(id=row["id"], mode=row["mode"], paper=row["paper"], revision=row["revision"],
                minutes=row["minutes"], startedMs=row["started_ms"], deadlineMs=deadline, status=status,
                version=row["version"], allowedTools=json.loads(row["allowed_tools"]))


def _view(row, now):
    item = _summary(row, now)
    questions, answers = json.loads(row["content"]), json.loads(row["answers"])
    item.update(nowMs=now, answers=answers, questions=[{k: q[k] for k in ("kind", "prompt", "passage", "choices")
                                                       if k in q} for q in questions])
    if item["status"] != "active":
        def outcome(q, answer):
            if not answer:
                return "unanswered"
            if q["kind"] != "choice":
                return "self-review"
            return "correct" if answer == q["correct"] else "retry"

        item["results"] = [dict(outcome=outcome(q, a), feedback=q["feedback"]) for q, a in zip(questions, answers)]
    return item


def _begin(db, actor, now, path, data):
    replay, digest = _receipt(db, actor, path, data)
    if replay:
        return _view(_attempt(db, actor.user_id, replay["resource_id"], now), now)
    mode, paper, minutes = data.get("mode"), data.get("paper"), data.get("minutes", 0)
    exam_id, exam_version = data.get("examId"), data.get("examVersion")
    if (set(data) - {"requestId", "mode", "paper", "minutes", "examId", "examVersion"}
            or not is_integer(minutes) or minutes not in (0, 20, 25)
            or ("examId" in data or "examVersion" in data) and (
                mode != "drill" or not is_uuid(exam_id) or not is_integer(exam_version, 1))):
        _invalid()
    if mode == "drill" and isinstance(paper, str) and paper in DRILLS and not minutes:
        questions, tools = [DRILLS[paper]], ["listen", "chinese"]
    elif mode == "paper" and paper in ("reading", "writing") and not minutes:
        questions, tools = PAPERS[paper], []
    elif mode == "mock" and paper == "both":
        questions, tools = READING + WRITING, []
    else:
        _invalid()
    if exam_id:
        exam = next((row for row in _active(db, actor, now) if row["id"] == exam_id), None)
        if not exam:
            deny()
        if exam["version"] != exam_version:
            _conflict()
        if paper not in json.loads(exam["topics"]):
            _invalid()
    # Concurrent starts and a second device resume the same open route without extending time.
    for row in db.execute("""SELECT * FROM ee_attempts WHERE learner_id=? AND mode=? AND paper=?
                  AND exam_id IS ? AND submitted_ms IS NULL AND started_ms BETWEEN ? AND ?""",
                  (actor.user_id, mode, paper, exam_id, db.preview_cutoff(now), now)):
        if _summary(row, now)["status"] == "active":
            if minutes != row["minutes"]:
                _conflict()
            _record(db, actor, data, digest, row["id"], row["version"], now)
            return _view(row, now)
    key = str(uuid4())
    db.execute("""INSERT INTO ee_attempts(id,learner_id,exam_id,exam_version,mode,paper,revision,content,
                 allowed_tools,minutes,started_ms,answers) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
               (key, actor.user_id, exam_id, exam_version, mode, paper, REVISION, json.dumps(questions),
                json.dumps(tools), minutes, now, json.dumps([""] * len(questions))))
    _record(db, actor, data, digest, key, 0, now)
    return _view(_attempt(db, actor.user_id, key, now), now)


def _respond(db, actor, now, path, data, key):
    row = _attempt(db, actor.user_id, key, now)
    action = data.get("action")
    if action not in ("submit", "save") and action not in json.loads(row["allowed_tools"]):
        deny()
    replay, digest = _receipt(db, actor, path, data)
    if replay:
        # The receipt acknowledges only its own answers. A later write may have
        # changed them on another device while this response was in flight.
        if row["version"] != replay["version"]:
            _conflict()
        return _view(row, now)
    fields = {"requestId", "action", "expectedVersion"}
    if not is_integer(data.get("expectedVersion"), 0):
        _invalid()
    if row["version"] != data["expectedVersion"] or _summary(row, now)["status"] != "active":
        _conflict()
    questions = json.loads(row["content"])
    if action in ("listen", "chinese"):
        if set(data) != fields:
            _invalid()
        question = questions[0]
        if action == "chinese":
            return {"hint": question["hint"]}
        return {"segments": question.get("segments") or
                [q for q in (question.get("passage"), question["prompt"]) if q]}
    answers = data.get("answers")
    if set(data) != fields | {"answers"} or not isinstance(answers, list) or len(answers) != len(questions):
        _invalid()
    for q, answer in zip(questions, answers):
        if not isinstance(answer, str) or (action == "submit" and not answer.strip()):
            _invalid()
        if not answer:
            continue
        if ((q["kind"] == "choice" and answer not in ("a", "b", "c"))
                or (q["kind"] == "speaking" and answer != "tried")
                or (q["kind"] == "writing" and (len(answer) > 3000 or not answer.replace("\n", " ").isprintable()))):
            _invalid()
    version = row["version"] + 1
    db.execute("UPDATE ee_attempts SET version=?,answers=?,submitted_ms=? WHERE id=?",
               (version, json.dumps(answers), now if action == "submit" else None, key))
    _record(db, actor, data, digest, key, version, now)
    return _view(_attempt(db, actor.user_id, key, now), now)


def erase(db, learner):
    db.execute("DELETE FROM ee_requests WHERE actor_id=?", (learner,))
    db.execute("DELETE FROM ee_attempts WHERE learner_id=?", (learner,))
    db.execute("DELETE FROM ee_recipients WHERE learner_id=?", (learner,))
    db.execute("""DELETE FROM ee_exams WHERE owner_id=? OR NOT EXISTS
                  (SELECT 1 FROM ee_recipients WHERE exam_id=ee_exams.id)""", (learner,))


def cleanup(db, cutoff):
    db.execute("DELETE FROM ee_requests WHERE created_ms<?", (cutoff,))
    db.execute("DELETE FROM ee_attempts WHERE started_ms<?", (cutoff,))
    db.execute("DELETE FROM ee_exams WHERE created_ms<?", (cutoff,))
    # A later practice attempt can outlive its calendar entry.
    db.execute("""UPDATE ee_attempts SET exam_id=NULL, exam_version=NULL WHERE exam_id IS NOT NULL
                  AND (exam_id,learner_id) NOT IN (SELECT exam_id,learner_id FROM ee_recipients)""")
    db.execute("""DELETE FROM ee_requests WHERE resource_id NOT IN (
                  SELECT id FROM ee_exams UNION ALL SELECT id FROM ee_attempts)""")


def export(db, learner, now):
    data = {"plans": [dict(_details(db, row), withdrawn=bool(row["withdrawn"])) for row in db.execute(
        "SELECT * FROM ee_exams WHERE owner_id=? AND class_id IS NULL AND created_ms BETWEEN ? AND ?",
        (learner, db.preview_cutoff(now), now))],
            "attempts": [_view(row, now) for row in _history(db, learner, now)]}
    return data if any(data.values()) else {}


def router():
    from .app import read_json
    routes = APIRouter(prefix="/api/me/exams")

    async def access(request, operation, resource=None):
        data = await read_json(request) if request.method == "POST" else None
        pilot = request.app.state.pilot
        with pilot.transaction(write=data is not None) as db:
            actor = require_extension(request, db, "exams")
            if request.query_params:
                _invalid()
            now = pilot.now_ms()
            if operation == "calendar":
                return _calendar(pilot, db, actor, now)
            if operation == "change":
                return _change(pilot, db, actor, now, request.url.path, data, resource)
            if "student" not in actor.roles:
                deny()
            if operation == "begin":
                return _begin(db, actor, now, request.url.path, data)
            if operation == "read":
                return _view(_attempt(db, actor.user_id, resource, now), now)
            return _respond(db, actor, now, request.url.path, data, resource)

    @routes.get("")
    async def listing(request: Request):
        return await access(request, "calendar")

    @routes.post("")
    async def create(request: Request):
        return await access(request, "change")

    @routes.post("/attempts")
    async def start(request: Request):
        return await access(request, "begin")

    @routes.get("/attempts/{key}")
    async def resume(key: str, request: Request):
        return await access(request, "read", key)

    @routes.post("/attempts/{key}")
    async def respond(key: str, request: Request):
        return await access(request, "respond", key)

    @routes.post("/{exam}")
    async def edit(exam: str, request: Request):
        return await access(request, "change", exam)

    return routes
