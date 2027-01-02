"""Pilot-only data rights. Export at download time; erase under a durable deny record."""
from __future__ import annotations

import sqlite3
from uuid import uuid4

import psycopg
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from .contracts import is_uuid, iso_time
from .errors import ApiError
from .retention import DAY_MS


def erase_learner(db, learner):
    """Run in one transaction, both on the live store and on an isolated recovery copy."""
    if not db.execute("SELECT 1 FROM erasure_ledger WHERE learner_id=?", (learner,)).fetchone():
        raise ValueError("Erasure not accepted")
    from .extensions import modules
    for module in modules():
        module.erase(db, learner)
    from .activity_log import erase_activities
    erase_activities(db, learner)
    from .daily_plan import erase_plan
    erase_plan(db, learner)
    from .teacher_reports import erase_teacher_records
    erase_teacher_records(db, learner)
    from .family_reports import erase_family_records
    erase_family_records(db, learner)
    from .assignments import erase_classwork
    erase_classwork(db, learner)
    db.execute("DELETE FROM probe_exposure WHERE learner_id=?", (learner,))
    db.execute("DELETE FROM probe_forms WHERE learner_id=?", (learner,))
    from .learner_profile import erase_profile
    erase_profile(db, learner)
    db.execute("DELETE FROM skill_progress WHERE learner_id=?", (learner,))
    db.execute("DELETE FROM skill_locks WHERE learner_id=?", (learner,))
    db.execute("DELETE FROM learning_facts WHERE learner_id=?", (learner,))
    db.execute("DELETE FROM measurement_allocations WHERE learner_id=?", (learner,))
    # events and attempt_context (including the shared version) cascade from attempts.
    db.execute("DELETE FROM attempts WHERE id IN (SELECT attempt_id FROM attempt_context WHERE learner_id=?)",
               (learner,))
    db.execute("DELETE FROM data_requests WHERE learner_id=? AND kind='export'", (learner,))
    db.execute("DELETE FROM consents WHERE learner_id=?", (learner,))
    db.execute("DELETE FROM guardians WHERE learner_id=?", (learner,))
    db.execute("DELETE FROM memberships WHERE user_id=?", (learner,))
    db.execute("DELETE FROM sessions WHERE user_id=?", (learner,))
    db.execute("DELETE FROM invitations WHERE user_id=?", (learner,))
    # Offline erasure replay can also run against pre-024 SQLite sources.
    if db.execute("SELECT 1 FROM sqlite_master WHERE name='password_accounts'").fetchone():
        db.execute("DELETE FROM password_accounts WHERE user_id=?", (learner,))
        db.execute("DELETE FROM registration_codes WHERE user_id=?", (learner,))
    if db.execute("SELECT 1 FROM sqlite_master WHERE name='roster_usernames'").fetchone():
        db.execute("DELETE FROM roster_usernames WHERE user_id=?", (learner,))
    db.execute("UPDATE users SET active=0 WHERE id=?", (learner,))


def _receipt(db, identifier, actor=None, pilot=None):
    row = db.execute("SELECT * FROM data_requests WHERE id=? AND (? IS NULL OR requester_id=?)",
                     (identifier, actor, actor)).fetchone()
    if not row:
        raise ApiError(404, "NOT_FOUND", "Request unavailable.")
    if not actor:
        return row
    now = pilot.now_ms()
    if row["status"] == "done":
        # Match cleanup_rights even in the interval before the next sweep.
        if row["kind"] == "erase":
            valid = db.execute("""SELECT 1 FROM erasure_ledger
                WHERE learner_id=? AND backup_expires_ms>=?""", (row["learner_id"], now)).fetchone()
        else:
            valid = row["created_ms"] >= now - pilot.settings.retention_days * DAY_MS
        if not valid:
            raise ApiError(404, "NOT_FOUND", "Request unavailable.")
    elif row["kind"] == "erase" and actor != row["learner_id"]:
        from .consents import is_guardian
        # The learner is frozen, but a still-bound guardian may follow up.
        # After revocation only the offline operator may resume the accepted work.
        if not is_guardian(db, actor, row["learner_id"], now):
            raise ApiError(404, "NOT_FOUND", "Request unavailable.")
    return row


def _status(db, row):
    result = {"id": row["id"], "kind": row["kind"], "status": row["status"]}
    if row["kind"] == "erase":
        result["backupExpiresMs"] = db.execute(
            "SELECT backup_expires_ms FROM erasure_ledger WHERE learner_id=?", (row["learner_id"],)).fetchone()[0]
    return result


def process_erasure(pilot, identifier):
    """The receipt and deny record were committed before this restartable work began."""
    with pilot.transaction(write=True) as db:
        row = _receipt(db, identifier)
        if row["kind"] != "erase":
            raise ApiError(409, "NOT_RETRYABLE", "Request unavailable.")
        if row["status"] == "done":
            return _status(db, row)
        db.execute("UPDATE data_requests SET status='running', updated_ms=? WHERE id=?",
                   (pilot.now_ms(), identifier))
    try:
        with pilot.transaction(write=True) as db:
            erase_learner(db, row["learner_id"])
            db.execute("UPDATE data_requests SET status='done', updated_ms=? WHERE id=?",
                       (pilot.now_ms(), identifier))
    except (sqlite3.Error, psycopg.Error):
        # Keep the deny record even when an individual table cannot be cleaned.
        with pilot.transaction(write=True) as db:
            db.execute("UPDATE data_requests SET status='failed', updated_ms=? WHERE id=? AND status!='done'",
                       (pilot.now_ms(), identifier))
    with pilot.transaction() as db:
        return _status(db, _receipt(db, identifier))


def cleanup_rights(pilot):
    now = pilot.now_ms()
    with pilot.transaction(write=True) as db:
        db.execute("DELETE FROM pilot_backups WHERE expires_ms<?", (now,))
        db.execute("""DELETE FROM data_requests WHERE status='done' AND
            ((kind='export' AND created_ms<?) OR (kind='erase' AND learner_id IN
            (SELECT learner_id FROM erasure_ledger WHERE backup_expires_ms<?)))""",
                   (now - pilot.settings.retention_days * DAY_MS, now))


def _export(db, actor, learner, now, pilot):
    retention_days = pilot.settings.retention_days
    from .access_policy import reading_shared_with
    from .consents import has_consent
    from .pack_catalog import pilot_versions

    personal = actor.user_id == learner
    family_packs = pilot_versions(pilot, db, learner) if not personal and actor.mode != "legacy" else None
    attempts = []
    for row in db.execute("""SELECT a.id, c.pack_version, c.policy_version, c.shared_version
          FROM attempts a JOIN attempt_context c ON c.attempt_id=a.id
          WHERE c.learner_id=? AND c.assignment_id IS NULL AND a.pack=c.pack_version AND a.updated>=? AND (? OR c.shared_version IS NOT NULL)
          ORDER BY a.updated, a.id""", (learner, iso_time(now - retention_days * DAY_MS), personal)):
        if family_packs is not None and row["pack_version"] not in family_packs:
            continue
        if not personal and not reading_shared_with(db, row["id"], actor.user_id, actor.mode):
            continue
        events = db.execute("""SELECT seq, question, action, value, outcome, at FROM events
            WHERE attempt=? AND (? OR seq<=?) ORDER BY seq""", (row["id"], personal, row["shared_version"]))
        if not personal and actor.mode != "legacy":
            from .pilot_reading import released_answers
            from .reading_lessons import LESSONS
            attempts.append({"packVersion": row["pack_version"], "version": row["shared_version"],
                             "approvedAnswers": released_answers(events.fetchall(), LESSONS[row["pack_version"]])})
        else:
            attempts.append({"packVersion": row["pack_version"], "policyVersion": row["policy_version"],
                             "events": [dict(event) for event in events]})
    facts, allocations = [], []
    if personal and has_consent(db, learner, "evaluation", now):
        facts = [dict(row) for row in db.execute("""SELECT source, seq, kind, question_id AS questionId,
            skill_id AS skillId, pack_version AS packVersion, policy_version AS policyVersion,
            purpose, support_level AS supportLevel, first_pick AS firstPick, unassisted_first AS unassistedFirst, transfer, elapsed_ms AS elapsedMs,
            occurred_ms AS occurredMs, outcome_code AS outcomeCode FROM learning_facts
            WHERE learner_id=? AND expires_ms>=? AND activity_id=pack_version ORDER BY occurred_ms, stream_id, seq, source""", (learner, now))]
        allocations = [dict(row) for row in db.execute("""SELECT wave, item_version AS itemVersion, purpose, status
            FROM measurement_allocations WHERE learner_id=? AND expires_ms>=? ORDER BY wave, item_version""",
                                                       (learner, now))]
    from .assignments import export_classwork
    # A guardian's release covers this reading only. Never carry classroom
    # feedback or reflections over from an earlier use of the database.
    classwork = export_classwork(db, actor, learner, now, retention_days) if personal or actor.mode == "legacy" else []
    result = {"classwork": classwork, "exportedAt": iso_time(now), "attempts": attempts,
              "facts": facts, "allocations": allocations}
    if personal:
        from .learner_profile import export_profile
        result.update(export_profile(db, learner, now, retention_days))
        if has_consent(db, learner, "evaluation", now):
            from .learning_summary import hk_day, learner_summary
            from .daily_plan import export_plan
            from .activity_log import export_activities
            result["summary"] = learner_summary(db, learner, now, hk_day(now), hk_day(now),
                                                response_cutoff=now - retention_days * DAY_MS)
            result["plan"] = export_plan(db, learner, now, retention_days)
            result["activities"] = export_activities(db, learner, now, retention_days)
            from .extensions import export_records
            records = export_records(pilot, db, learner, now)
            if records:
                result["extensions"] = records
            from .measurement import visible_forms
            forms = [form for form in visible_forms(db, pilot, actor, now) if form["learnerId"] == learner]
            result["measurementSummaries"] = {f["wave"]: f["summary"] for f in forms if f["finished"]}
            result["checkResponses"] = [
                dict(row) for form in forms for row in db.execute("""SELECT f.wave,f.cohort,e.seq,e.item,e.action,e.value
                    FROM probe_events e JOIN probe_forms f ON f.id=e.stream
                    WHERE f.id=? AND f.learner_id=? AND f.expires_ms>=? AND f.updated_ms>=?
                    ORDER BY e.seq""", (form["id"], learner, now, now-retention_days*DAY_MS))]
        result["support"] = [dict(r) for r in db.execute("""SELECT skill,level,streak,decision,updated_ms
            FROM skill_progress WHERE learner_id=? AND updated_ms>=?""", (learner, now-retention_days*DAY_MS))]
    return result


def _invalid():
    raise ApiError(400, "BAD_REQUEST", "Invalid data request.")


def data_rights_router():
    from .access_policy import authorize
    from .app import read_json
    from .identity import principal_for, reauthenticate

    router = APIRouter(prefix="/api/me/data-requests")

    @router.post("")
    async def submit(request: Request):
        data = await read_json(request)
        pilot = request.app.state.pilot
        with pilot.transaction(write=True) as db:
            actor = principal_for(request, db)
            learner = data.get("learnerId", actor.user_id)
            kind, key = data.get("kind"), data.get("requestId")
            if (set(data) - {"kind", "requestId", "learnerId", "code"} or kind not in ("export", "erase")
                    or not is_uuid(key) or not isinstance(learner, str) or not 0 < len(learner) <= 128
                    or (kind == "export" and "code" in data)):
                _invalid()
            prior = db.execute("SELECT * FROM data_requests WHERE requester_id=? AND request_id=?",
                               (actor.user_id, key)).fetchone()
            now = pilot.now_ms()
            if prior:
                if (kind, learner) != (prior["kind"], prior["learner_id"]):
                    raise ApiError(409, "IDEMPOTENCY_CONFLICT", "Request already used.")
                if kind == "export":
                    authorize(db, actor, "export", learner, "reading", now)
                return _status(db, _receipt(db, prior["id"], actor.user_id, pilot))
            identifier = str(uuid4())
            if kind == "erase":
                authorize(db, actor, "erase", learner, "reading", now)
                reauthenticate(db, actor, data.get("code"), now)
                # Respect older snapshots even when the backup window was subsequently shortened.
                expiry = now + pilot.settings.pilot_backup_days * DAY_MS
                db.execute("""INSERT INTO erasure_ledger VALUES (?, ?,
                           max(?, coalesce((SELECT max(expires_ms) FROM pilot_backups), 0)))""",
                           (learner, now, expiry))
            else:
                authorize(db, actor, "export", learner, "reading", now)
            db.execute("INSERT INTO data_requests VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                       (identifier, actor.user_id, key, learner, kind, "pending" if kind == "erase" else "done", now, now))
            if kind == "export":
                return _status(db, _receipt(db, identifier))
        return process_erasure(pilot, identifier)

    @router.get("/{identifier}")
    async def status(identifier: str, request: Request):
        pilot = request.app.state.pilot
        with pilot.transaction() as db:
            actor = principal_for(request, db)
            row = _receipt(db, identifier, actor.user_id, pilot)
            if row["kind"] == "export":
                authorize(db, actor, "export", row["learner_id"], "reading", pilot.now_ms())
            return _status(db, row)

    @router.post("/{identifier}/download")
    async def download(identifier: str, request: Request):
        data = await read_json(request)
        pilot = request.app.state.pilot
        with pilot.transaction(write=True) as db:
            actor = principal_for(request, db)
            row = _receipt(db, identifier, actor.user_id, pilot)
            now = pilot.now_ms()
            if (row["kind"] != "export" or row["status"] != "done" or set(data) != {"code"}
                    or row["created_ms"] < now - pilot.settings.retention_days * DAY_MS):
                _invalid()
            authorize(db, actor, "export", row["learner_id"], "reading", now)
            reauthenticate(db, actor, data["code"], now)
            result = _export(db, actor, row["learner_id"], now, pilot)
            return JSONResponse(result, headers={"Cache-Control": "no-store",
                "Content-Disposition": 'attachment; filename="lexiguide-data.json"'})

    @router.post("/{identifier}/retry")
    async def retry(identifier: str, request: Request):
        pilot = request.app.state.pilot
        with pilot.transaction() as db:
            actor = principal_for(request, db)
            # Only finish an already approved erasure. No new grant is inferred.
            row = _receipt(db, identifier, actor.user_id, pilot)
            if row["kind"] != "erase":
                _invalid()
        return process_erasure(pilot, identifier)

    return router
