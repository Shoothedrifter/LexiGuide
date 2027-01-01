"""Roster-scoped school reading. Demo roles and personal reading never confer access."""
from datetime import date, datetime
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Request

from . import submissions
from .access_policy import authorize, deny, guardian_audience
from .contracts import is_integer, iso_time
from .errors import ApiError
from .evidence_reading import invalid, question_state
from .identity import principal_for
from .pack_catalog import pilot_versions
from .reading_lessons import LESSONS
from .retention import DAY_MS
from .skill_progress import POLICY, freeze_support


def _text(data, key, size, *, optional=False):
    value = data.get(key, "" if optional else None)
    if not isinstance(value, str) or (not optional and not value.strip()) or len(value) > size:
        invalid()
    return value.strip()


def _member(db, school, classroom, user, role, now):
    return db.execute("""SELECT 1 FROM memberships m JOIN classrooms c ON c.id=m.class_id
        JOIN users u ON u.id=m.user_id AND u.school_id=c.school_id
        WHERE c.school_id=? AND c.id=? AND m.user_id=? AND u.role=? AND u.active=1
        AND m.granted_ms<=? AND m.revoked_ms IS NULL""", (school, classroom, user, role, now)).fetchone()


def _teacher(db, actor, classroom, now):
    if "teacher" not in actor.roles or not _member(db, actor.school_id, classroom, actor.user_id, "teacher", now):
        deny()


def _access(db, actor, classroom, learner, now, action):
    authorize(db, actor, action, learner, "reading", now)
    if not _member(db, actor.school_id, classroom, learner, "student", now):
        deny()
    if "teacher" in actor.roles:
        _teacher(db, actor, classroom, now)


def check_assignment(db, attempt_id, principal, now, action):
    """The general reading API cannot share a class draft or expose it to family."""
    if action not in ("read", "write", "report"):
        deny()
    row = db.execute("""SELECT a.class_id,a.support_limit,r.learner_id,r.attempt_id
        FROM attempt_context c JOIN assignments a ON a.id=c.assignment_id AND a.pack_version=c.pack_version
        JOIN assignment_recipients r ON r.assignment_id=a.id AND r.learner_id=c.learner_id
        WHERE c.attempt_id=? AND c.source='reading'""", (attempt_id,)).fetchone()
    if not row or (action == "write" and row["attempt_id"] != attempt_id):
        deny()
    _access(db, principal, row["class_id"], row["learner_id"], now, action)
    return row["support_limit"]


def _visible(db, actor, classroom, learner, now):
    try:
        _access(db, actor, classroom, learner, now, "shared" if "guardian" in actor.roles else "report")
        return True
    except ApiError as error:
        if error.status != 404:
            raise
        return False


def _roster(db, actor, classroom, now):
    _teacher(db, actor, classroom, now)
    return [r[0] for r in db.execute("SELECT user_id FROM memberships WHERE class_id=? ORDER BY user_id", (classroom,))
            if _visible(db, actor, classroom, r[0], now)]


def _classes(db, actor, now, days):
    if "teacher" not in actor.roles:
        return []
    classes = []
    for entry in db.execute("""SELECT class_id FROM memberships WHERE user_id=?
            AND granted_ms<=? AND revoked_ms IS NULL ORDER BY class_id""", (actor.user_id, now)):
        classroom = entry[0]
        members = _roster(db, actor, classroom, now)
        groups = []
        for group in db.execute("""SELECT id,name FROM class_groups
                WHERE class_id=? AND updated_ms>=? ORDER BY name,id""", (classroom, now - days * DAY_MS)):
            pupils = [r[0] for r in db.execute("""SELECT learner_id FROM class_group_members
                WHERE group_id=? ORDER BY learner_id""", (group["id"],)) if r[0] in members]
            groups.append({"id": group["id"], "name": group["name"], "members": pupils})
        classes.append({"id": classroom, "members": members, "groups": groups})
    return classes


def _group(db, actor, data, now, days):
    classroom = _text(data, "classId", 64)
    roster = _roster(db, actor, classroom, now)
    name, members = _text(data, "name", 60), data.get("members")
    if (set(data) - {"classId", "name", "id", "members"} or not isinstance(members, list) or not members
            or any(not isinstance(m, str) for m in members) or len(members) != len(set(members))):
        invalid()
    if not set(members) <= set(roster):
        deny()
    if "id" in data:
        group = _text(data, "id", 36)
        if not db.execute("""UPDATE class_groups SET name=?, updated_ms=?
                WHERE id=? AND class_id=? AND updated_ms>=?""",
                (name, now, group, classroom, now - days * DAY_MS)).rowcount:
            deny()
        db.execute("DELETE FROM class_group_members WHERE group_id=?", (group,))
    else:
        group = str(uuid4())
        db.execute("INSERT INTO class_groups VALUES (?,?,?,?)", (group, classroom, name, now))
    db.executemany("INSERT INTO class_group_members VALUES (?,?)", [(group, learner) for learner in members])
    return {"id": group}


def _publish(pilot, db, actor, data, now, days):
    from .pack_catalog import practice_versions

    classroom = _text(data, "classId", 64)
    learners = _roster(db, actor, classroom, now)
    target, pack, limit = data.get("target"), data.get("pack"), data.get("supportLimit")
    if (set(data) - {"classId", "target", "targetId", "pack", "title", "rubric", "material", "due", "supportLimit"}
            or target not in ("class", "group", "student") or (target == "class") == ("targetId" in data)
            or pack not in practice_versions() or not is_integer(limit, 1, 4)):
        invalid()
    due = _text(data, "due", 10)
    try:
        if date.fromisoformat(due).isoformat() != due:
            invalid()
    except ValueError:
        invalid()
    if target == "student":
        learner = _text(data, "targetId", 64)
        learners = [learner] if learner in learners else []
    elif target == "group":
        members = {r[0] for r in db.execute("""SELECT m.learner_id FROM class_group_members m
            JOIN class_groups g ON g.id=m.group_id WHERE g.class_id=? AND g.id=? AND g.updated_ms>=?""",
            (classroom, _text(data, "targetId", 36), now - days * DAY_MS))}
        learners = [learner for learner in learners if learner in members]
    if not learners or any(pack not in pilot_versions(pilot, db, learner) for learner in learners):
        deny()
    work = str(uuid4())
    db.execute("INSERT INTO assignments VALUES (?,?,?,?,?,?,?,?,?,?)",
               (work, classroom, actor.user_id, pack, _text(data, "title", 100),
                _text(data, "material", 4000, optional=True), _text(data, "rubric", 500), due, limit, now))
    db.executemany("INSERT INTO assignment_recipients (assignment_id, learner_id) VALUES (?,?)",
                   [(work, learner) for learner in learners])
    return {"id": work, "count": len(learners)}


def _rows(db, actor, now, days, learner=None, work=None):
    """The same eligibility and expiry rules apply to lists, writes and exports."""
    cutoff = now - days * DAY_MS
    rows = db.execute("""SELECT a.*,r.*,? AS cutoff FROM assignment_recipients r
        JOIN assignments a ON a.id=r.assignment_id JOIN classrooms c ON c.id=a.class_id
        LEFT JOIN attempts t ON t.id=r.attempt_id
        WHERE c.school_id=? AND (? IS NULL OR r.learner_id=?) AND (? IS NULL OR a.id=?)
          AND ((r.attempt_id IS NULL AND a.published_ms>=?) OR t.updated>=?)
        ORDER BY a.published_ms DESC, a.rowid DESC, r.learner_id""",
        (iso_time(cutoff), actor.school_id, learner, learner, work, work, cutoff, iso_time(cutoff)))
    for row in rows:
        if _visible(db, actor, row["class_id"], row["learner_id"], now):
            yield row


def _recipient(db, actor, now, days, learner, work):
    row = next(_rows(db, actor, now, days, learner, work), None)
    if not row:
        deny()
    return row


def _start(db, actor, row, data, now):
    from .pack_catalog import practice_versions

    existing, pack = row["attempt_id"], row["pack_version"]
    if data:
        if set(data) != {"expectedVersion"} or not is_integer(data["expectedVersion"], 1):
            invalid()
        if data["expectedVersion"] != row["version"]:
            submissions.conflict(row["version"])
        # A new draft never rewrites the evidence behind an earlier submission.
        if db.execute("""SELECT 1 FROM assignment_submissions
                WHERE attempt_id=? AND version=?""", (existing, row["version"])).fetchone():
            existing = None
    if existing:
        return {"attemptId": existing, "pack": pack}
    if pack not in practice_versions():
        deny()
    attempt = str(uuid4())
    db.execute("INSERT INTO attempts VALUES (?,?,?,?)", (attempt, str(uuid4()), pack, iso_time(now)))
    db.execute("""INSERT INTO attempt_context(attempt_id,learner_id,source,assignment_id,pack_version,policy_version)
        VALUES (?,?,'reading',?,?,?)""", (attempt, actor.user_id, row["assignment_id"], pack, POLICY))
    freeze_support(db, attempt, LESSONS[pack], now, row["support_limit"])
    db.execute("UPDATE assignment_recipients SET attempt_id=? WHERE assignment_id=? AND learner_id=?",
               (attempt, row["assignment_id"], actor.user_id))
    return {"attemptId": attempt, "pack": pack}


def _list(db, actor, now, days, learner=None):
    today = datetime.fromtimestamp(now / 1000, ZoneInfo("Asia/Hong_Kong")).date().isoformat()
    result = {}
    guardian = actor.user_id if "guardian" in actor.roles else None
    if "student" in actor.roles:
        learner = actor.user_id
    for row in _rows(db, actor, now, days, learner):
        teacher = "teacher" in actor.roles
        audience = guardian_audience(db, row["learner_id"], now) if teacher else None
        versions = submissions.versions(db, row, guardian, teacher=teacher, audience=audience,
                                        cutoff_ms=now - days * DAY_MS)
        if guardian and not versions:
            continue
        item = {"learnerId": row["learner_id"], "versions": versions}
        if not guardian:
            attempt = row["attempt_id"]
            current = versions[0] if versions else None
            status = "returned" if current and current["feedback"] else "submitted" if current else "pending"
            item.update(version=row["version"], status=status)
            if attempt:
                events = db.execute("SELECT * FROM events WHERE attempt=? ORDER BY seq", (attempt,)).fetchall()
                done = question_state(events, LESSONS[row["pack_version"]])[1] == "done"
                item.update(attemptId=attempt, readingVersion=len(events), complete=done)
                if not done:
                    item["status"] = "in-progress"
        work = result.setdefault(row["assignment_id"], {
            "id": row["assignment_id"], "classId": row["class_id"], "title": row["title"],
            "pack": row["pack_version"], "rubric": row["rubric"], "due": row["due"],
            "overdue": today > row["due"], "recipients": []})
        if not guardian:
            work.update(supportLimit=row["support_limit"], material=row["material"])
        work["recipients"].append(item)
    return list(result.values())


def export_classwork(db, actor, learner, now, days):
    return _list(db, actor, now, days, learner)


def erase_classwork(db, learner):
    db.execute("DELETE FROM class_group_members WHERE learner_id=?", (learner,))
    db.execute("DELETE FROM assignment_recipients WHERE learner_id=?", (learner,))
    _orphans(db)


def _orphans(db):
    db.execute("DELETE FROM assignments WHERE NOT EXISTS(SELECT 1 FROM assignment_recipients WHERE assignment_id=assignments.id)")
    db.execute("DELETE FROM class_groups WHERE NOT EXISTS(SELECT 1 FROM class_group_members WHERE group_id=class_groups.id)")


def cleanup_classwork(db, now, days):
    cutoff = now - days * DAY_MS
    db.execute("DELETE FROM class_groups WHERE updated_ms<?", (cutoff,))
    db.execute("""DELETE FROM assignment_recipients WHERE attempt_id IS NULL AND
        assignment_id IN (SELECT id FROM assignments WHERE published_ms<?)""", (cutoff,))
    _orphans(db)


def restore_classwork(db, now):
    # A recovered copy may lose grants, submissions and groups but can never re-create
    # a withdrawn share or a removed recipient. Compare immutable records in full.
    revision = "assignment_id,learner_id,version"
    for table, keys in (("class_groups", "id"), ("class_group_members", "group_id,learner_id"),
                        ("assignments", "id"), ("assignment_submissions", revision),
                        ("assignment_returns", revision)):
        db.execute(f"""DELETE FROM main.{table} WHERE ({keys}) IN (
            SELECT {keys} FROM (SELECT * FROM main.{table} EXCEPT SELECT * FROM live.{table}))""")
    db.execute("""DELETE FROM main.assignment_recipients AS old WHERE NOT EXISTS (
        SELECT 1 FROM live.assignment_recipients AS current
        WHERE current.assignment_id=old.assignment_id AND current.learner_id=old.learner_id)""")
    _orphans(db)


def assignment_router():
    from .app import read_json

    router = APIRouter(prefix="/api/pilot/assignments")

    @router.get("")
    async def listing(request: Request):
        from .family_reports import watch_releases

        def project(db, actor, now, days):
            return {"userId": actor.user_id, "classes": _classes(db, actor, now, days),
                    "assignments": _list(db, actor, now, days)}
        return await watch_releases(request, project)

    async def change(request, operation, work=None):
        data, pilot = await read_json(request), request.app.state.pilot
        with pilot.transaction(write=True) as db:
            actor, now, days = principal_for(request, db), pilot.now_ms(), pilot.settings.retention_days
            if operation == "group":
                return _group(db, actor, data, now, days)
            if operation == "publish":
                return _publish(pilot, db, actor, data, now, days)
            if operation in ("share", "unshare", "return"):
                if "teacher" not in actor.roles:
                    deny()
                row = _recipient(db, actor, now, days, _text(data, "learnerId", 64), work)
                if operation == "unshare":
                    return submissions.unshare(db, row, data)
                if row["pack_version"] not in pilot_versions(pilot, db, row["learner_id"]):
                    deny()
                return submissions.review(db, row, actor, data, now, share=operation == "share",
                                          cutoff_ms=now - days * DAY_MS)
            if "student" not in actor.roles:
                deny()
            row = _recipient(db, actor, now, days, actor.user_id, work)
            if row["pack_version"] not in pilot_versions(pilot, db, actor.user_id):
                deny()
            if operation == "start":
                return _start(db, actor, row, data, now)
            return submissions.submit(db, row, data, now)

    @router.post("/groups")
    async def group(request: Request):
        return await change(request, "group")

    @router.post("")
    async def publish(request: Request):
        return await change(request, "publish")

    @router.post("/{work}/start")
    async def start(work: str, request: Request):
        return await change(request, "start", work)

    @router.post("/{work}/submissions")
    async def submit(work: str, request: Request):
        return await change(request, "submit", work)

    @router.post("/{work}/return")
    async def feedback(work: str, request: Request):
        return await change(request, "return", work)

    @router.post("/{work}/share")
    async def share(work: str, request: Request):
        result = await change(request, "share", work)
        request.app.state.reading.notify()
        return result

    @router.post("/{work}/unshare")
    async def unshare(work: str, request: Request):
        result = await change(request, "unshare", work)
        request.app.state.reading.notify()
        return result

    return router
