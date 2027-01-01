"""Purpose-specific school and guardian decisions, issued from the verified roster."""
from uuid import uuid4

from fastapi import APIRouter, Request

from .errors import ApiError
from .identity import principal_for

PURPOSES = ("reading", "evaluation", "photos")


def is_guardian(db, user, learner, now):
    return bool(db.execute("""SELECT 1 FROM guardians g JOIN users u ON u.id=g.guardian_id
        JOIN users s ON s.id=g.learner_id AND s.school_id=u.school_id
        WHERE u.id=? AND s.id=? AND u.active=1 AND s.active=1 AND u.role='guardian'
        AND s.role='student' AND g.granted_ms<=? AND g.revoked_ms IS NULL""", (user, learner, now)).fetchone())


def is_teacher(db, user, learner, now):
    return bool(db.execute("""SELECT 1 FROM memberships a JOIN memberships b ON b.class_id=a.class_id
        JOIN classrooms c ON c.id=a.class_id
        JOIN users t ON t.id=a.user_id AND t.school_id=c.school_id
        JOIN users s ON s.id=b.user_id AND s.school_id=c.school_id
        WHERE t.id=? AND s.id=? AND t.role='teacher' AND s.role='student' AND t.active=1
        AND s.active=1 AND a.granted_ms<=? AND b.granted_ms<=?
        AND a.revoked_ms IS NULL AND b.revoked_ms IS NULL""", (user, learner, now, now)).fetchone())


def has_consent(db, learner_id, purpose, now_ms):
    rows = db.execute("""SELECT authority,issuer_id,version FROM consents WHERE learner_id=? AND purpose=?
        AND granted_ms<=? AND expires_ms>? AND revoked_ms IS NULL""", (learner_id, purpose, now_ms, now_ms)).fetchall()
    if len(rows) != 2 or len({r["version"] for r in rows}) != 1:
        return False
    return all((is_guardian if r["authority"] == "guardian" else is_teacher)(db, r["issuer_id"], learner_id, now_ms)
               for r in rows)


def record_consent(db, learner, issuer, authority, purpose, version, now, expires):
    """Only called by the offline operator after checking both the evidence and the relationship."""
    check = {"guardian": is_guardian, "school": is_teacher}.get(authority)
    if (not check or purpose not in PURPOSES or not check(db, issuer, learner, now) or expires <= now
            or not isinstance(version, str) or not version.strip() or len(version) > 80):
        raise ValueError("Invalid approval or relationship")
    db.execute("""UPDATE consents SET revoked_ms=? WHERE learner_id=? AND authority=? AND purpose=?
        AND revoked_ms IS NULL""", (now, learner, authority, purpose))
    key = str(uuid4())
    db.execute("INSERT INTO consents VALUES (?,?,?,?,?,?,?,?,NULL)",
               (key, learner, issuer, authority, purpose, version, now, expires))
    return key


def consent_router():
    router = APIRouter()

    @router.post("/api/consents/{consent_id}/revoke")
    async def revoke(consent_id: str, request: Request):
        pilot = request.app.state.pilot
        with pilot.transaction(write=True) as db:
            p = principal_for(request, db)
            row = db.execute("SELECT * FROM consents WHERE id=? AND issuer_id=?", (consent_id, p.user_id)).fetchone()
            if not row or not (is_guardian if row["authority"] == "guardian" else is_teacher)(db, p.user_id, row["learner_id"], pilot.now_ms()):
                raise ApiError(404, "NOT_FOUND", "Not available.")
            db.execute("UPDATE consents SET revoked_ms=COALESCE(revoked_ms,?) WHERE id=?", (pilot.now_ms(), consent_id))
            if row["purpose"] == "evaluation" and row["revoked_ms"] is None:
                db.execute("""UPDATE measurement_allocations SET status='withdrawn'
                    WHERE learner_id=? AND status='assigned'""", (row["learner_id"],))
        return {"revoked": True}
    return router


def is_synthetic(pilot, db, learner, purpose="reading"):
    """Fixture material is available only to the approved local rehearsal roster."""
    from urllib.parse import urlsplit
    return (urlsplit(pilot.settings.pilot_origin).hostname in {"127.0.0.1", "localhost", "pilot.test", "::1"}
            and has_consent(db, learner, purpose, pilot.now_ms())
            and db.execute("""SELECT count(*) FROM consents WHERE learner_id=? AND purpose=?
                AND revoked_ms IS NULL AND version='synthetic-v1'""", (learner, purpose)).fetchone()[0] == 2)
