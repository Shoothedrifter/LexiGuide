"""Self-only profile and versioned personal starting checks in the pilot database."""
import json

from fastapi import APIRouter, Request

from .access_policy import authorize, deny
from .consents import is_synthetic
from .contracts import is_integer
from .errors import ApiError
from .identity import principal_for
from .retention import DAY_MS
from .starting_checks import CHECKS, REVISION, SOURCE, suggestion

MULTIPLE = {"interests": ("nature", "sports", "science", "art", "travel"),
            "difficulties": ("words", "details", "sentences", "ideas"),
            "preferences": ("examples", "short-steps", "pictures", "quiet")}
SINGLE = {"grade": ("F1", "F2", "F3"), "minutes": (5, 10, 15, 20, 30),
          "goal": ("reading", "words", "writing", "speaking")}


def _invalid():
    raise ApiError(400, "BAD_REQUEST", "Invalid learner data.")


def _text(value, limit):
    return (isinstance(value, str) and 0 < len(value) <= limit and value.strip()
            and value.isprintable())


def _validate_profile(profile):
    if (not isinstance(profile, dict) or set(profile) - {"alias", *SINGLE, *MULTIPLE}
            or not _text(profile.get("alias"), 30) or "grade" not in profile):
        _invalid()
    for name, options in SINGLE.items():
        if name in profile and (type(profile[name]) is not type(options[0]) or profile[name] not in options):
            _invalid()
    for name, options in MULTIPLE.items():
        values = profile.get(name, [])
        if (not isinstance(values, list) or len(values) > len(options)
                or any(v not in options for v in values) or len(values) != len(set(values))):
            _invalid()
    return {**profile, "alias": profile["alias"].strip()}


def _validate_progress(activity, data):
    if (activity not in CHECKS or set(data) != {"expectedVersion", "source", "revision", "status", "step", "responses"}
            or (data["source"], data["revision"]) != (SOURCE, REVISION)):
        _invalid()
    status, step, answers = data["status"], data["step"], data["responses"]
    total = len(CHECKS[activity])
    if (status not in ("draft", "submitted", "skipped", "cancel")
            or not is_integer(step, 0, total) or not isinstance(answers, list) or len(answers) != step
            or (status == "submitted" and step != total) or (status == "draft" and not 0 < step < total)
            or (status in ("skipped", "cancel") and step != 0)):
        _invalid()
    for value in answers:
        if not (_text(value, 500) if activity == "writing" else value in ("a", "b", "c")):
            _invalid()


def _version(data, current):
    if not is_integer(data.get("expectedVersion"), 0):
        _invalid()
    if data["expectedVersion"] != current:
        raise ApiError(409, "VERSION_CONFLICT", "Saved on another device.", current)
    return current + 1


def _progress(row, cutoff):
    submitted = (json.loads(row["submitted"]) if row["submitted_ms"] is not None
                 and row["submitted_ms"] >= cutoff else None)
    return {"version": row["version"], "source": row["source"], "revision": row["revision"],
            "status": row["status"], "step": row["step"], "responses": json.loads(row["responses"]),
            "submitted": submitted, "suggestion": suggestion(row["activity_id"], submitted)
            if submitted and row["status"] == "submitted" else None}


def export_profile(db, learner, now, days):
    cutoff = now - days * DAY_MS
    row = db.execute("""SELECT version,profile FROM learner_profiles WHERE learner_id=? AND updated_ms>=?""",
                     (learner, cutoff)).fetchone()
    progress = {r["activity_id"]: _progress(r, cutoff) for r in db.execute("""SELECT * FROM learner_progress
                WHERE learner_id=? AND source=? AND revision=? AND updated_ms>=? ORDER BY activity_id""",
                (learner, SOURCE, REVISION, cutoff))}
    return {"profile": json.loads(row["profile"]) if row else None,
            "version": row["version"] if row else 0, "progress": progress}


def erase_profile(db, learner):
    db.execute("DELETE FROM learner_profiles WHERE learner_id=?", (learner,))
    db.execute("DELETE FROM learner_progress WHERE learner_id=?", (learner,))


def cleanup_profile(db, now, days):
    cutoff = now - days * DAY_MS
    db.execute("DELETE FROM learner_profiles WHERE updated_ms<?", (cutoff,))
    db.execute("DELETE FROM learner_progress WHERE updated_ms<?", (cutoff,))
    db.execute("UPDATE learner_progress SET submitted=NULL,submitted_ms=NULL WHERE submitted_ms<?", (cutoff,))


def restore_profile(db, now):
    # Never resurrect a superseded profile, discarded draft or expired submission.
    for table, key in (("learner_profiles", "learner_id"),
                       ("learner_progress", "learner_id,activity_id,source,revision")):
        db.execute(f"""DELETE FROM main.{table} WHERE updated_ms>? OR ({key}) IN
            (SELECT {key} FROM (SELECT * FROM main.{table} EXCEPT SELECT * FROM live.{table}))""", (now,))


def _owner(request, db, now):
    actor = principal_for(request, db)
    learner = actor.user_id
    authorize(db, actor, "read" if request.method == "GET" else "write", learner, "reading", now)
    # A tab can outlive an account change. This precondition never selects the owner.
    if request.headers.get("x-lexiguide-owner", learner) != learner:
        deny()
    return learner


def _save_progress(db, learner, activity, data, now, days):
    _validate_progress(activity, data)
    cutoff = now - days * DAY_MS
    old = db.execute("""SELECT * FROM learner_progress WHERE learner_id=? AND activity_id=?
        AND source=? AND revision=? AND updated_ms>=?""", (learner, activity, SOURCE, REVISION, cutoff)).fetchone()
    version = _version(data, old["version"] if old else 0)
    status, answers = data["status"], data["responses"]
    submitted = submitted_ms = None
    if old and old["submitted_ms"] is not None and old["submitted_ms"] >= cutoff:
        submitted, submitted_ms = old["submitted"], old["submitted_ms"]
    if status == "cancel":
        if not submitted:
            _invalid()
        answers, status, now = json.loads(submitted), "submitted", submitted_ms
    elif status == "submitted":
        submitted, submitted_ms = json.dumps(answers), now
    db.execute("""INSERT INTO learner_progress
        (learner_id,activity_id,source,revision,version,status,step,responses,updated_ms,submitted,submitted_ms)
        VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(learner_id,activity_id,source,revision) DO UPDATE SET
        version=excluded.version,status=excluded.status,step=excluded.step,responses=excluded.responses,
        updated_ms=excluded.updated_ms,submitted=excluded.submitted,submitted_ms=excluded.submitted_ms""",
        (learner, activity, SOURCE, REVISION, version, status, len(answers),
         json.dumps(answers), now, submitted, submitted_ms))


def profile_router():
    from .app import read_json
    router = APIRouter(prefix="/api/me")

    def state(pilot, db, learner, now):
        result = export_profile(db, learner, now, pilot.settings.retention_days)
        enabled = is_synthetic(pilot, db, learner)
        from .consents import has_consent
        if enabled and has_consent(db, learner, "evaluation", now):
            for key, progress in result["progress"].items():
                row = db.execute("""SELECT id FROM study_activities WHERE learner_id=? AND kind='starting'
                    AND revision=? AND expires_ms>=?""", (learner, key+"."+REVISION, now)).fetchone()
                if row:
                    progress["activityId"] = row[0]
        if not enabled:
            result["progress"] = {}
        return {**result, "learnerId": learner, "checks": CHECKS if enabled else {}}

    @router.get("/profile")
    async def load(request: Request):
        pilot = request.app.state.pilot
        with pilot.transaction() as db:
            now = pilot.now_ms()
            return state(pilot, db, _owner(request, db, now), now)

    @router.put("/profile")
    async def save(request: Request):
        data = await read_json(request)
        pilot = request.app.state.pilot
        with pilot.transaction(write=True) as db:
            now = pilot.now_ms()
            learner = _owner(request, db, now)
            if set(data) != {"expectedVersion", "profile"}:
                _invalid()
            profile = _validate_profile(data["profile"])
            current = export_profile(db, learner, now, pilot.settings.retention_days)
            version = _version(data, current["version"])
            db.execute("""INSERT INTO learner_profiles VALUES (?,?,?,?) ON CONFLICT(learner_id) DO UPDATE SET
                version=excluded.version, profile=excluded.profile, updated_ms=excluded.updated_ms""",
                (learner, version, json.dumps(profile), now))
            return state(pilot, db, learner, now)

    @router.put("/progress/{activity}")
    async def save_activity(activity: str, request: Request):
        data = await read_json(request)
        pilot = request.app.state.pilot
        with pilot.transaction(write=True) as db:
            now = pilot.now_ms()
            learner = _owner(request, db, now)
            if not is_synthetic(pilot, db, learner):
                deny()
            _save_progress(db, learner, activity, data, now, pilot.settings.retention_days)
            from .activity_log import record_starting
            record_starting(db, learner, activity, data, now, pilot.settings.pilot_summary_days)
            return state(pilot, db, learner, now)

    return router
