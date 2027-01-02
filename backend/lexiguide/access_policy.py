"""Capability checks use only verified principals and current relationships."""
from hashlib import sha256
import json

from fastapi import APIRouter, Request

from .consents import has_consent, is_guardian, is_teacher
from .errors import ApiError
from .identity import principal_for
from .pack_catalog import pilot_versions
from .reading_lessons import LESSONS
from .retention import DAY_MS
from .contracts import iso_time

ACTIONS = {
    "read": ("reading", {"student"}), "write": ("reading", {"student"}),
    "report": ("reading", {"student", "teacher"}), "shared": ("reading", {"guardian"}),
    "share": ("reading", {"student"}), "photo": ("photos", {"student"}),
    "summary": ("evaluation", {"student", "teacher"}),
    "export": ("reading", {"student", "guardian"}), "erase": ("reading", {"student", "guardian"}),
}


def deny():
    raise ApiError(404, "NOT_FOUND", "Not available.")


def guardian_audience(db, learner, now):
    return [(row[0], row[1]) for row in db.execute("""SELECT guardian_id,granted_ms FROM guardians
        WHERE learner_id=? AND revoked_ms IS NULL ORDER BY guardian_id""", (learner,))
        if is_guardian(db, row[0], learner, now)]


def audience_stamp(resource, version, audience):
    # An optimistic concurrency check, never a substitute for live authorisation.
    return sha256(json.dumps([resource, version, audience]).encode()).hexdigest()


def reading_completed(db, attempt, pack, version):
    # Matches the practice completion event, independent of the optional check.
    return bool(db.execute("""SELECT 1 FROM events WHERE attempt=? AND seq<=?
        AND question=? AND action='next'""", (attempt, version, len(LESSONS[pack].questions) - 1)).fetchone())


def grant_matches_mode(report, mode):
    # Pre-existing student grants do not prove teacher review, and a reviewed
    # release must never grant access to the full legacy event timeline.
    if mode == "legacy":
        return not report.startswith("reviewed-")
    return report.startswith(f"reviewed-{mode}:")


def reading_shared_with(db, attempt, guardian, mode="legacy"):
    row = db.execute("""SELECT a.report FROM active_reading_shares h JOIN attempts a ON a.id=h.attempt_id
        WHERE h.attempt_id=? AND h.guardian_id=?""", (attempt, guardian)).fetchone()
    return bool(row and grant_matches_mode(row["report"], mode))


def authorize(db, p, action, learner_id, purpose, now_ms):
    rule = ACTIONS.get(action)
    if not rule or purpose != rule[0] or not (p.roles & rule[1]):
        deny()
    valid = db.execute("""SELECT 1 FROM users u JOIN users s ON u.school_id=s.school_id
        WHERE u.id=? AND u.active=1 AND u.role=? AND s.id=? AND s.active=1 AND s.role='student'
        AND NOT EXISTS(SELECT 1 FROM erasure_ledger WHERE learner_id=s.id)""",
                       (p.user_id, next(iter(p.roles)), learner_id)).fetchone()
    if not valid:
        deny()
    if "student" in p.roles and learner_id != p.user_id:
        deny()
    # Personal practice is strictly self-service. It carries no school consent,
    # measurement, sharing, photo or class permissions.
    if p.personal_username is not None:
        if (p.roles != {"student"} or p.user_id != learner_id or purpose != "reading"
                or action not in {"read", "write", "report", "export", "erase"}):
            deny()
        return
    if "guardian" in p.roles and not is_guardian(db, p.user_id, learner_id, now_ms):
        deny()
    if "teacher" in p.roles and not is_teacher(db, p.user_id, learner_id, now_ms):
        deny()
    if action != "erase" and not has_consent(db, learner_id, purpose, now_ms):
        deny()


def workspace_router():
    router = APIRouter()

    @router.get("/api/pilot/workspace")
    async def workspace(request: Request):
        pilot = request.app.state.pilot
        with pilot.transaction() as db:
            p = principal_for(request, db)
            legacy = p.mode == "legacy"
            now = pilot.now_ms()
            cutoff = iso_time(now - pilot.settings.retention_days * DAY_MS)
            learners = []
            for row in db.execute("""SELECT id FROM users WHERE role='student' AND active=1 AND school_id=?
                    AND NOT EXISTS(SELECT 1 FROM erasure_ledger WHERE learner_id=users.id) ORDER BY id""", (p.school_id,)):
                learner = row["id"]
                if "teacher" in p.roles:
                    if not is_teacher(db, p.user_id, learner, now):
                        continue
                elif "guardian" in p.roles:
                    if not is_guardian(db, p.user_id, learner, now):
                        continue
                elif learner != p.user_id:
                    continue
                can_read = p.personal_username is not None or has_consent(db, learner, "reading", now)
                packs = pilot_versions(pilot, db, learner) if can_read else []
                attempts = []
                if can_read:
                    student_share = "student" in p.roles and legacy
                    audience = guardian_audience(db, learner, now) if student_share else []
                    for attempt in db.execute("""SELECT a.id,a.pack,a.report,c.shared_version,
                        (SELECT COUNT(*) FROM events WHERE attempt=a.id) AS version FROM attempts a
                        JOIN attempt_context c ON c.attempt_id=a.id WHERE c.learner_id=? AND c.assignment_id IS NULL AND a.updated>=?
                        ORDER BY a.updated DESC""", (learner, cutoff)):
                        if not legacy and attempt["pack"] not in packs:
                            continue
                        key, shared = attempt["id"], attempt["shared_version"]
                        if "guardian" in p.roles and not reading_shared_with(db, key, p.user_id, p.mode):
                            continue
                        if not grant_matches_mode(attempt["report"], p.mode):
                            shared = None
                        if shared and "guardian" not in p.roles:
                            if not db.execute("SELECT 1 FROM active_reading_shares WHERE attempt_id=?", (key,)).fetchone():
                                shared = None
                            elif any(not reading_shared_with(db, key, guardian) for guardian, _ in audience):
                                shared = None
                        attempts.append({"attemptId": key, "pack": attempt["pack"], "sharedVersion": shared,
                                         "version": shared if "guardian" in p.roles else attempt["version"]})
                        if p.mode != "legacy":
                            attempts[-1]["completed"] = reading_completed(db, key, attempt["pack"], attempts[-1]["version"])
                        if student_share:
                            attempts[-1]["shareAudience"] = audience_stamp(key, attempt["version"], audience)
                summaries = []
                if legacy and "guardian" not in p.roles and has_consent(db, learner, "evaluation", now):
                    summaries = [dict(r) for r in db.execute("""SELECT DISTINCT stream_id AS attemptId,pack_version AS pack
                        FROM learning_facts WHERE learner_id=? AND source='reading' AND activity_id=pack_version AND expires_ms>=?
                        ORDER BY stream_id""", (learner, now))]
                approvals = [dict(r) for r in db.execute("""SELECT id,purpose,version FROM consents
                    WHERE issuer_id=? AND learner_id=? AND revoked_ms IS NULL AND expires_ms>?""",
                    (p.user_id, learner, now))]
                learners.append({"id": learner, "availablePacks": packs,
                                 "canMeasure": legacy and can_read and "guardian" not in p.roles
                                 and has_consent(db, learner, "evaluation", now), "canRead": can_read, "attempts": attempts, "approvals": approvals, "summaries": summaries,
                                 "canPhoto": legacy and "student" in p.roles and pilot.settings.pilot_material_mode != "off"
                                 and has_consent(db, learner, "photos", now)})
            from .extensions import available
            features = available(pilot, db, p) if legacy else []
        return {"userId": p.user_id, "learners": learners, "photoMode": pilot.settings.pilot_material_mode if legacy else "off",
                **({"extensions": features} if features else {})}

    return router
