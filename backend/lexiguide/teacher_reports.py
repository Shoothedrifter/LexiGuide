"""Live, consent-scoped teacher observations and explicit classroom decisions."""
from datetime import date, timedelta
import hashlib
import json
from uuid import uuid4

from fastapi import APIRouter, Request

from . import assignments
from .access_policy import deny
from .consents import has_consent
from .contracts import is_integer, is_uuid, iso_time
from .errors import ApiError
from .evidence_reading import invalid
from .identity import principal_for
from .learning_summary import hk_day, learner_summary, reading_history
from .pack_catalog import pilot_versions
from .reading_lessons import LESSONS
from .retention import DAY_MS
from .skill_progress import SKILLS, apply_lock, skill_at, status


def _start(today, window):
    if window == "week":
        return today - timedelta(days=6)
    if window == "term":
        if today.month == 1:
            return date(today.year - 1, 9, 1)
        return date(today.year, 2 if today.month < 9 else 9, 1)
    if window == "year":
        # Rolling anniversary, inclusive of today. February 29 follows February 28.
        try:
            anniversary = today.replace(year=today.year - 1)
        except ValueError:
            anniversary = date(today.year - 1, 2, 28)
        return anniversary + timedelta(days=1)
    invalid()


def _roster(db, actor, room, now):
    return [learner for learner in assignments._roster(db, actor, room, now)
            if has_consent(db, learner, "evaluation", now)]


def _aggregate(learners, field):
    totals = {}
    for learner in learners:
        for skill, scores in learner[field].items():
            current = totals.setdefault(skill, {})
            for key in ("num", "den", "hints", "offers", "clarifications", "retries", "pauses"):
                current[key] = current.get(key, 0) + scores.get(key, 0)
    return totals


def _evidence(db, learner, reading, cutoff):
    attempt = reading["attemptId"]
    row = db.execute("""SELECT 1 FROM attempts a JOIN attempt_context c ON c.attempt_id=a.id
        WHERE a.id=? AND c.learner_id=? AND c.pack_version=a.pack AND a.updated>=?
        AND (c.assignment_id IS NULL OR EXISTS (SELECT 1 FROM assignment_recipients r
            WHERE r.assignment_id=c.assignment_id AND r.learner_id=c.learner_id))""",
        (attempt, learner, cutoff)).fetchone()
    return attempt if row else None


def _observations(db, learner, history, current, previous, now):
    """Keep absence separate. A pooled mean never decides who gets an observation."""
    for skill in SKILLS:
        score = current.get(skill)
        items = [item for item in history if skill in item["skills"]]
        if not score or not items:
            continue
        before = previous.get(skill, {})
        helped = [item for item in items[:3] if item["skills"][skill]["hints"]]
        missed = [item for item in items if item["skills"][skill]["den"] > item["skills"][skill]["num"]]
        if len(helped) >= 2:
            reason, example = "repeated-help", helped[0]
        elif (before.get("den") and score["den"] and missed
              and score["num"] * before["den"] < before["num"] * score["den"]):
            reason, example = "fewer-first-matches", missed[0]
        elif score["hints"] or score["retries"] or score["clarifications"]:
            reason = "check-strategy"
            example = next((item for item in items if any(item["skills"][skill][key]
                            for key in ("hints", "retries", "clarifications"))), items[0])
        else:
            continue
        ref = example["evidenceRef"]
        lesson = LESSONS.get(example["pack"])
        questions = [i for i in range(len(lesson.questions)) if skill_at(lesson, i) == skill] if ref and lesson else []
        setting = status(db, learner, skill, now)
        yield {"learnerId": learner, "skillId": skill, "reasonCode": reason, "evidenceRef": ref,
               "expired": ref is None, "questions": questions, "hints": score["hints"], "retries": score["retries"],
               "clarifications": score["clarifications"], "helpedReadings": len(helped),
               "support": {k: setting[k] for k in ("version", "lockedLevel")}}


def _groups(pilot, db, follow_ups):
    groups = []
    for skill in SKILLS:
        members = [i["learnerId"] for i in follow_ups if i["skillId"] == skill
                   and i["reasonCode"] == "repeated-help" and not i["expired"]]
        if len(members) < 2:
            continue
        allowed = set.intersection(*(set(pilot_versions(pilot, db, learner)) for learner in members))
        books = [{"pack": key, "title": lesson.title} for key, lesson in LESSONS.items()
                 if key in allowed and any(skill_at(lesson, i) == skill for i in range(len(lesson.questions)))]
        groups.append({"skillId": skill, "members": members, "packs": books})
    return groups


def _work_queues(db, actor, room, now, days, roster):
    pending, grading, review = [], [], []
    for row in assignments._rows(db, actor, now, days):
        if row["class_id"] != room or row["learner_id"] not in roster:
            continue
        key = (row["assignment_id"], row["learner_id"])
        base = dict(assignmentId=key[0], learnerId=key[1], title=row["title"], due=row["due"])
        if not row["version"]:
            seen = db.execute("""SELECT 1 FROM teacher_reminders WHERE assignment_id=?
                AND learner_id=? AND reminded_ms>=?""", (*key, now - days * DAY_MS)).fetchone()
            pending.append({**base, "reminded": bool(seen)})
        else:
            latest = db.execute("""SELECT s.attempt_id FROM assignment_submissions s
                JOIN attempts a ON a.id=s.attempt_id
                LEFT JOIN assignment_returns r USING(assignment_id,learner_id,version)
                WHERE s.assignment_id=? AND s.learner_id=? AND s.version=?
                  AND r.returned_ms IS NULL AND a.updated>=?""", (*key, row["version"], row["cutoff"])).fetchone()
            if latest:
                grading.append({**base, "version": row["version"], "evidenceRef": latest[0]})
    for row in db.execute("""SELECT e.attempt,e.seq,c.learner_id FROM events e
        JOIN attempts a ON a.id=e.attempt JOIN attempt_context c ON c.attempt_id=a.id
        LEFT JOIN reason_reviews r ON r.attempt=e.attempt AND r.seq=e.seq
        WHERE e.action='reason' AND e.outcome='review' AND r.decision IS NULL AND a.updated>=?
          AND (c.assignment_id IS NULL OR EXISTS (SELECT 1 FROM assignment_recipients p
            JOIN assignments w ON w.id=p.assignment_id WHERE w.class_id=? AND w.id=c.assignment_id
            AND p.learner_id=c.learner_id AND w.pack_version=c.pack_version))
        ORDER BY e.at DESC""", (iso_time(now - days * DAY_MS), room)):
        if row["learner_id"] in roster:
            review.append(dict(learnerId=row["learner_id"], evidenceRef=row["attempt"], seq=row["seq"]))
    return pending, grading, review


def _summary(pilot, db, actor, room, now, window):
    today = hk_day(now)
    start = _start(today, window)
    previous_end = start - timedelta(days=1)
    previous_start = _start(previous_end, window)
    days = pilot.settings.retention_days
    response_cutoff = now - days * DAY_MS
    cutoff = iso_time(response_cutoff)
    roster = _roster(db, actor, room, now)
    learners, follow_ups = [], []
    for learner in roster:
        current = learner_summary(db, learner, now, start, today, class_id=room, response_cutoff=response_cutoff)
        previous = learner_summary(db, learner, now, previous_start, previous_end, class_id=room,
                                   response_cutoff=response_cutoff)
        history = [item for item in reading_history(db, learner, now, class_id=room)
                   if start <= hk_day(item["startedMs"]) <= today]
        readings = []
        for item in history:
            ref = item["evidenceRef"] = _evidence(db, learner, item, cutoff)
            readings.append({"day": hk_day(item["startedMs"]), "pack": item["pack"], "kind": item["kind"],
                             "hints": item["hints"],
                             "evidenceRef": ref, "expired": ref is None})
        sample = sum(current["skills"].get(skill, {}).get("den", 0) for skill in SKILLS)
        learners.append({"learnerId": learner, "sample": sample, "readings": readings, "previousSkills": previous["skills"],
                         **{k: current[k] for k in ("started", "completed", "activeSeconds", "skills", "coverage",
                                                   "cardsReviewed", "completedEarlierStarts")}})
        follow_ups.extend(_observations(db, learner, history, current["skills"], previous["skills"], now))
    first = min((p["coverage"]["from"] for p in learners if p["coverage"]["from"]), default=None)
    last = max((p["coverage"]["to"] for p in learners if p["coverage"]["to"]), default=None)
    pending, grading, review = _work_queues(db, actor, room, now, days, roster)
    observations = [row for row in db.execute("""SELECT teacher_id,entered_ms,decided_ms FROM teacher_visits
        WHERE class_id=? AND decided_ms IS NOT NULL AND entered_ms>=? ORDER BY decided_ms""",
        (room, now - days * DAY_MS)) if start <= hk_day(row["decided_ms"]) <= today]
    counts = dict(learners=len(roster), sample=sum(p["sample"] > 0 for p in learners),
                  started=sum(p["started"] for p in learners), completed=sum(p["completed"] for p in learners),
                  completedEarlierStarts=sum(p["completedEarlierStarts"] for p in learners),
                  pending=len(pending), grading=len(grading), review=len(review), followUps=len(follow_ups))
    return {"window": window, "coverage": {"from": first, "to": last, "start": start, "end": today,
            "previousStart": previous_start, "previousEnd": previous_end}, "counts": counts,
            "skills": _aggregate(learners, "skills"), "previousSkills": _aggregate(learners, "previousSkills"),
            "learners": learners, "pending": pending, "grading": grading, "review": review,
            "followUps": follow_ups, "groups": _groups(pilot, db, follow_ups),
            "timing": {"teachers": len({o["teacher_id"] for o in observations}), "decisions": len(observations),
                       "elapsedMs": [o["decided_ms"] - o["entered_ms"] for o in observations]}}


def _validate(data):
    common = {"kind", "requestId", "visitId", "confirmed"}
    fields = {
        "remind": {"learnerId", "assignmentId"},
        "support": {"window", "learnerId", "skillId", "level", "expectedVersion"},
        "publish": {"window", "members", "skillId", "title", "pack", "due", "rubric", "supportLimit"},
    }
    kind = data.get("kind")
    if (not isinstance(kind, str) or kind not in fields or set(data) != common | fields[kind]
            or data["confirmed"] is not True or not is_uuid(data["requestId"]) or not is_uuid(data["visitId"])):
        invalid()
    if kind == "remind":
        if not is_uuid(data["assignmentId"]):
            invalid()
    elif kind == "support":
        if not is_integer(data["level"], 1, 4) or not is_integer(data["expectedVersion"], 0):
            invalid()
    elif (not isinstance(data["members"], list) or not data["members"]
          or not all(isinstance(m, str) for m in data["members"]) or not isinstance(data["pack"], str)):
        invalid()


def _apply(pilot, db, actor, room, now, data):
    """Rebuild the proposed cohort under the same transaction that commits the choice."""
    days = pilot.settings.retention_days
    kind = data["kind"]
    learner = data.get("learnerId")
    work = data.get("assignmentId")
    if kind == "remind":
        row = assignments._recipient(db, actor, now, days, learner, work)
        if row["class_id"] != room or row["version"]:
            deny()
        fresh = db.execute("""INSERT INTO teacher_reminders VALUES (?,?,?)
            ON CONFLICT(assignment_id,learner_id) DO UPDATE SET reminded_ms=excluded.reminded_ms
            WHERE teacher_reminders.reminded_ms<?""", (work, learner, now, now - days * DAY_MS))
        return work, bool(fresh.rowcount)
    latest = _summary(pilot, db, actor, room, now, data["window"])
    skill = data["skillId"]
    if kind == "support":
        if not any(o["learnerId"] == learner and o["skillId"] == skill and not o["expired"]
                   for o in latest["followUps"]):
            deny()
        apply_lock(db, actor, learner, skill, now, data["level"], data["expectedVersion"])
        return None, True
    proposed = next((g for g in latest["groups"] if g["skillId"] == skill and g["members"] == data["members"]), None)
    if not proposed or data["pack"] not in [b["pack"] for b in proposed["packs"]]:
        deny()
    group = assignments._group(db, actor, {"classId": room, "name": f"{skill} · {hk_day(now)}",
                                          "members": proposed["members"]}, now, days)
    task = {key: data[key] for key in ("title", "rubric", "due", "supportLimit", "pack")}
    task.update(classId=room, target="group", targetId=group["id"])
    return assignments._publish(pilot, db, actor, task, now, days)["id"], True


def _decision(pilot, db, actor, room, now, data):
    _validate(data)
    roster = _roster(db, actor, room, now)
    if not all(m in roster for m in data.get("members", [data.get("learnerId")])):
        deny()
    visit = db.execute("""SELECT * FROM teacher_visits WHERE id=? AND teacher_id=? AND class_id=?
        AND entered_ms BETWEEN ? AND ?""", (data["visitId"], actor.user_id, room,
                                           now - pilot.settings.retention_days * DAY_MS, now)).fetchone()
    if not visit:
        deny()
    digest = hashlib.sha256(json.dumps(data, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    prior = db.execute("SELECT * FROM teacher_receipts WHERE request_id=?", (data["requestId"],)).fetchone()
    decided = visit["decided_ms"]
    if prior:
        if prior["visit_id"] != visit["id"] or prior["fingerprint"] != digest:
            raise ApiError(409, "IDEMPOTENCY_CONFLICT", "Request already used.")
        return {"assignmentId": prior["assignment_id"], "elapsedMs": prior["elapsed_ms"]}
    work, changed = _apply(pilot, db, actor, room, now, data)
    if changed and decided is None:
        decided = now
        db.execute("UPDATE teacher_visits SET decided_ms=? WHERE id=?", (now, visit["id"]))
    elapsed = decided - visit["entered_ms"] if decided is not None else None
    db.execute("INSERT INTO teacher_receipts VALUES (?,?,?,?,?,?)",
               (data["requestId"], visit["id"], digest, data.get("learnerId"), work, elapsed))
    return {"assignmentId": work, "elapsedMs": elapsed}


def erase_teacher_records(db, learner):
    db.execute("DELETE FROM teacher_reminders WHERE learner_id=?", (learner,))
    db.execute("""DELETE FROM teacher_receipts WHERE learner_id=? OR (learner_id IS NULL AND assignment_id IN
        (SELECT assignment_id FROM assignment_recipients WHERE learner_id=?))""", (learner, learner))


def cleanup_teacher_records(db, now, days):
    cutoff = now - days * DAY_MS
    db.execute("DELETE FROM teacher_visits WHERE entered_ms<?", (cutoff,))
    db.execute("DELETE FROM teacher_reminders WHERE reminded_ms<?", (cutoff,))


def restore_teacher_records(db, now):
    for table, keys in (("teacher_visits", "id"), ("teacher_receipts", "request_id"),
                        ("teacher_reminders", "assignment_id,learner_id")):
        db.execute(f"""DELETE FROM main.{table} WHERE ({keys}) IN
            (SELECT {keys} FROM (SELECT * FROM main.{table} EXCEPT SELECT * FROM live.{table}))""")


def teacher_reports_router():
    from .app import read_json
    router = APIRouter(prefix="/api/pilot")

    @router.get("/classes/{room}/summary")
    async def report(room: str, request: Request, window: str = "week"):
        pilot = request.app.state.pilot
        if list(request.query_params) not in ([], ["window"]) or len(request.query_params.getlist("window")) > 1:
            invalid()
        with pilot.transaction() as db:
            return _summary(pilot, db, principal_for(request, db), room, pilot.now_ms(), window)

    @router.post("/classes/{room}/visits")
    async def visits(room: str, request: Request):
        pilot = request.app.state.pilot
        if await read_json(request):
            invalid()
        with pilot.transaction(write=True) as db:
            actor, now = principal_for(request, db), pilot.now_ms()
            assignments._teacher(db, actor, room, now)
            key = str(uuid4())
            db.execute("INSERT INTO teacher_visits VALUES (?,?,?,?,NULL)", (key, actor.user_id, room, now))
            return {"visitId": key}

    @router.post("/classes/{room}/interventions")
    async def intervene(room: str, request: Request):
        pilot, data = request.app.state.pilot, await read_json(request)
        with pilot.transaction(write=True) as db:
            return _decision(pilot, db, principal_for(request, db), room, pilot.now_ms(), data)

    @router.get("/me/reminders")
    async def inbox(request: Request):
        pilot = request.app.state.pilot
        with pilot.transaction() as db:
            actor, now, days = principal_for(request, db), pilot.now_ms(), pilot.settings.retention_days
            if "student" not in actor.roles:
                deny()
            if not has_consent(db, actor.user_id, "evaluation", now):
                return {"items": []}
            ids = {r[0] for r in db.execute("""SELECT assignment_id FROM teacher_reminders
                WHERE learner_id=? AND reminded_ms>=?""", (actor.user_id, now - days * DAY_MS))}
            return {"items": [dict(assignmentId=r["assignment_id"], title=r["title"], due=r["due"])
                              for r in assignments._rows(db, actor, now, days, actor.user_id)
                              if r["assignment_id"] in ids and not r["version"]]}

    return router
