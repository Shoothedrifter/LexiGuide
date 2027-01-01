"""Capability checks use only verified principals and current relationships."""
from hashlib import sha256
import json

from fastapi import APIRouter, Request

from .consents import has_consent, is_guardian, is_teacher
from .errors import ApiError
from .identity import principal_for
from .pack_catalog import pilot_versions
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


def reading_shared_with(db, attempt, guardian):
    return bool(db.execute("""SELECT 1 FROM active_reading_shares
        WHERE attempt_id=? AND guardian_id=?""", (attempt, guardian)).fetchone())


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
                can_read = has_consent(db, learner, "reading", now)
                attempts = []
                if can_read:
                    audience = guardian_audience(db, learner, now) if "student" in p.roles else []
                    for attempt in db.execute("""SELECT a.id,a.pack,c.shared_version,
                        (SELECT COUNT(*) FROM events WHERE attempt=a.id) AS version FROM attempts a
                        JOIN attempt_context c ON c.attempt_id=a.id WHERE c.learner_id=? AND c.assignment_id IS NULL AND a.updated>=?
                        ORDER BY a.updated DESC""", (learner, cutoff)):
                        key, shared = attempt["id"], attempt["shared_version"]
                        if "guardian" in p.roles and not reading_shared_with(db, key, p.user_id):
                            continue
                        if shared and "guardian" not in p.roles:
                            if not db.execute("SELECT 1 FROM active_reading_shares WHERE attempt_id=?", (key,)).fetchone():
                                shared = None
                            elif any(not reading_shared_with(db, key, guardian) for guardian, _ in audience):
                                shared = None
                        attempts.append({"attemptId": key, "pack": attempt["pack"], "sharedVersion": shared,
                                         "version": shared if "guardian" in p.roles else attempt["version"]})
                        if "student" in p.roles:
                            attempts[-1]["shareAudience"] = audience_stamp(key, attempt["version"], audience)
                summaries = []
                if "guardian" not in p.roles and has_consent(db, learner, "evaluation", now):
                    summaries = [dict(r) for r in db.execute("""SELECT DISTINCT stream_id AS attemptId,pack_version AS pack
                        FROM learning_facts WHERE learner_id=? AND source='reading' AND activity_id=pack_version AND expires_ms>=?
                        ORDER BY stream_id""", (learner, now))]
                approvals = [dict(r) for r in db.execute("""SELECT id,purpose,version FROM consents
                    WHERE issuer_id=? AND learner_id=? AND revoked_ms IS NULL AND expires_ms>?""",
                    (p.user_id, learner, now))]
                learners.append({"id": learner, "availablePacks": pilot_versions(pilot, db, learner) if can_read else [],
                                 "canMeasure": can_read and "guardian" not in p.roles
                                 and has_consent(db, learner, "evaluation", now), "canRead": can_read, "attempts": attempts, "approvals": approvals, "summaries": summaries,
                                 "canPhoto": "student" in p.roles and pilot.settings.pilot_material_mode != "off"
                                 and has_consent(db, learner, "photos", now)})
            from .extensions import available
            features = available(pilot, db, p)
        return {"userId": p.user_id, "learners": learners, "photoMode": pilot.settings.pilot_material_mode,
                **({"extensions": features} if features else {})}

    return router
