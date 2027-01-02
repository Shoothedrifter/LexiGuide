"""Authenticated reading. Every read and write checks the current roster and consent."""
import asyncio
from uuid import uuid4

from fastapi import APIRouter, Request

from .access_policy import audience_stamp, authorize, deny, guardian_audience, reading_completed, reading_shared_with
from .consents import is_synthetic
from .contracts import is_integer, iso_time
from .errors import ApiError
from .evidence_reading import invalid, reviewed_questions
from .identity import principal_for
from .projection import attempt_summary
from .skill_progress import POLICY, SKILLS, freeze_support, status
from .pack_catalog import ferry_available, pilot_versions, practice_versions
from .reading_help import check_result
from .reading_lessons import LESSONS


def raw_attempt(request, db, attempt, action):
    principal = principal_for(request, db)
    row = db.execute("""SELECT a.pack, a.report, a.updated, c.learner_id, c.shared_version, c.assignment_id
        FROM attempts a JOIN attempt_context c ON c.attempt_id=a.id AND c.pack_version=a.pack
        WHERE a.id=?""", (attempt,)).fetchone()
    if not row or request.app.state.reading.expired(row["updated"]):
        deny()
    if principal.mode != "legacy" and row["assignment_id"]:
        deny()
    if action == "report" and "guardian" in principal.roles:
        action = "shared"
        if not reading_shared_with(db, attempt, principal.user_id, principal.mode):
            deny()
    authorize(db, principal, action, row["learner_id"], "reading", request.app.state.pilot.now_ms())
    if row["assignment_id"]:
        from .assignments import check_assignment
        check_assignment(db, attempt, principal, request.app.state.pilot.now_ms(), action)
    if ((principal.mode != "legacy" or action in ("write", "share"))
            and row["pack"] not in pilot_versions(request.app.state.pilot, db, row["learner_id"])):
        deny()
    return principal, row


def _can_check(pilot, db, learner):
    return pilot.settings.pilot_access_mode == "legacy" and ferry_available(synthetic=is_synthetic(pilot, db, learner))


def _restrict_check(view, allowed):
    view["checkAvailable"] = view["checkAvailable"] and allowed
    return view


def released_answers(events, lesson):
    # The family receives the final answers only, never help requests, elapsed
    # times, alternate drafts, automatic assessments or the optional check.
    return [{key: answer[key] for key in ("number", "question", "sentence", "reason")}
            for answer in reviewed_questions(events, lesson)]


def _release_state(pilot, db, principal, attempt, row, version):
    audience = guardian_audience(db, row["learner_id"], pilot.now_ms())
    recipient = next((g for g, _ in audience if reading_shared_with(db, attempt, g, principal.mode)), None)
    eligible = reading_completed(db, attempt, row["pack"], version)
    # Bind the acknowledgement to the teacher's session, exact answers, grant
    # generation and live relationships. No token replaces the access checks.
    stamp = audience_stamp([principal.session_id, attempt, row["report"]], version,
                           [audience, recipient, row["shared_version"], eligible])
    return {"reviewToken": stamp, "eligible": eligible, "guardians": [g for g, _ in audience],
            "recipient": recipient, "sharedVersion": row["shared_version"] if recipient else None}


def pilot_reading_router():
    from .app import read_json

    router = APIRouter(prefix="/api/pilot/attempts")

    @router.post("")
    async def open_attempt(request: Request):
        data = await read_json(request)
        pack = data.get("pack")
        if set(data) != {"pack"} or not isinstance(pack, str) or pack not in practice_versions():
            invalid()
        pilot, store = request.app.state.pilot, request.app.state.reading
        with pilot.transaction(write=True) as db:
            principal = principal_for(request, db)
            learner = principal.user_id
            now = pilot.now_ms()
            authorize(db, principal, "write", learner, "reading", now)
            if pack not in pilot_versions(pilot, db, learner):
                deny()
            prior = db.execute("""SELECT a.id, a.updated FROM attempts a
                JOIN attempt_context c ON c.attempt_id=a.id AND c.pack_version=a.pack
                WHERE c.learner_id=? AND c.pack_version=? AND c.source='reading' AND c.assignment_id IS NULL
                ORDER BY a.updated DESC LIMIT 1""", (learner, pack)).fetchone()
            if prior and not store.expired(prior["updated"]):
                attempt = prior["id"]
            else:
                attempt = str(uuid4())
                db.execute("INSERT INTO attempts VALUES (?,?,?,?)", (attempt, str(uuid4()), pack, iso_time(now)))
                db.execute("""INSERT INTO attempt_context
                    (attempt_id, learner_id, source, pack_version, policy_version)
                    VALUES (?,?,'reading',?,?)""", (attempt, learner, pack, POLICY))
                freeze_support(db, attempt, LESSONS[pack], now)
            view = store.student_snapshot(attempt, store.events(db, attempt), LESSONS[pack], db=db)
            return _restrict_check(view, _can_check(pilot, db, learner))

    @router.get("/{attempt}")
    async def resume(attempt: str, request: Request):
        with request.app.state.pilot.transaction(write=True) as db:
            _, row = raw_attempt(request, db, attempt, "read")
            store = request.app.state.reading
            pilot = request.app.state.pilot
            view = store.student_snapshot(attempt, store.events(db, attempt), LESSONS[row["pack"]], db=db)
            return _restrict_check(view, row["pack"] in pilot_versions(pilot, db, row["learner_id"])
                                   and _can_check(pilot, db, row["learner_id"]))

    @router.post("/{attempt}/actions")
    async def act(attempt: str, request: Request):
        command = await read_json(request)
        if set(command) - {"supportVersion"} != {"requestId", "version", "action", "value"}:
            invalid()
        if command["action"] == "listen":
            deny()

        can_check = False

        def guard(db):
            nonlocal can_check
            principal, row = raw_attempt(request, db, attempt, "write")
            can_check = _can_check(request.app.state.pilot, db, row["learner_id"])
            if not can_check:
                events = request.app.state.reading.events(db, attempt)
                state = check_result(events, len(LESSONS[row["pack"]].questions))
                if command["action"] == "start-check" or state["status"] != "not-started" and not state["finished"]:
                    deny()
            try:
                authorize(db, principal, "summary", row["learner_id"], "evaluation", request.app.state.pilot.now_ms())
            except ApiError as error:
                # Optional evaluation consent is independent of permission to practise.
                if error.status == 404:
                    return False
                raise
            return True

        view = request.app.state.reading.submit(attempt, command, guard=guard)
        return _restrict_check(view, can_check)

    @router.post("/{attempt}/share")
    async def share(attempt: str, request: Request):
        if request.app.state.pilot.settings.pilot_access_mode != "legacy":
            deny()
        data = await read_json(request)
        if (set(data) - {"version", "shareAudience"} or not is_integer(data.get("version"), 1)
                or ("shareAudience" in data and not isinstance(data["shareAudience"], str))):
            invalid()
        pilot = request.app.state.pilot
        with pilot.transaction(write=True) as db:
            _, row = raw_attempt(request, db, attempt, "share")
            version = db.execute("SELECT COUNT(*) FROM events WHERE attempt=?", (attempt,)).fetchone()[0]
            if data["version"] != version:
                raise ApiError(409, "VERSION_CONFLICT", "Reading changed in another window.", version)
            audience = guardian_audience(db, row["learner_id"], pilot.now_ms())
            if not audience:
                deny()
            if data.get("shareAudience") != audience_stamp(attempt, version, audience):
                raise ApiError(409, "VERSION_CONFLICT", "Refresh before sharing with guardians.", version)
            db.execute("UPDATE attempt_context SET shared_version=? WHERE attempt_id=?", (version, attempt))
            if row["report"].startswith("reviewed-"):
                db.execute("UPDATE attempts SET report=? WHERE id=?", (str(uuid4()), attempt))
            db.execute("DELETE FROM personal_reading_shares WHERE attempt_id=?", (attempt,))
            db.executemany("INSERT INTO personal_reading_shares VALUES (?,?,?)",
                           [(attempt, guardian, granted) for guardian, granted in audience])
        request.app.state.reading.notify()
        return {"attemptId": attempt, "sharedVersion": version}

    @router.post("/{attempt}/release")
    async def release(attempt: str, request: Request):
        pilot = request.app.state.pilot
        if pilot.settings.pilot_access_mode == "legacy":
            deny()
        data = await read_json(request)
        if (set(data) != {"action", "reviewed", "guardianId", "version", "reviewToken"}
                or data["action"] not in ("share", "withdraw") or not isinstance(data["reviewed"], bool)
                or not is_integer(data["version"], 1) or not isinstance(data["reviewToken"], str)
                or not isinstance(data["guardianId"], str) or not data["guardianId"]):
            invalid()
        with pilot.transaction(write=True) as db:
            principal, row = raw_attempt(request, db, attempt, "report")
            if "teacher" not in principal.roles or row["assignment_id"]:
                deny()
            version = db.execute("SELECT COUNT(*) FROM events WHERE attempt=?", (attempt,)).fetchone()[0]
            state = _release_state(pilot, db, principal, attempt, row, version)
            if not state["eligible"]:
                deny()
            if data["version"] != version or data["reviewToken"] != state["reviewToken"]:
                raise ApiError(409, "VERSION_CONFLICT", "Reload the report before sharing.", version)
            guardian = data["guardianId"]
            sharing = data["action"] == "share"
            if sharing:
                if not data["reviewed"] or state["recipient"] or guardian not in state["guardians"]:
                    deny()
            elif state["recipient"] != guardian:
                deny()
            # Pilot never exposes bearer report links. Rotate the opaque report
            # identifier on every transition so even a share → revoke → replay
            # cannot resurrect a grant using an earlier confirmation.
            generation = f"reviewed-{principal.mode}:{uuid4()}"
            db.execute("UPDATE attempts SET report=? WHERE id=?", (generation, attempt))
            db.execute("UPDATE attempt_context SET shared_version=? WHERE attempt_id=?",
                       (version if sharing else None, attempt))
            db.execute("DELETE FROM personal_reading_shares WHERE attempt_id=?", (attempt,))
            if sharing:
                db.execute("""INSERT INTO personal_reading_shares
                    SELECT ?, guardian_id, granted_ms FROM guardians
                    WHERE learner_id=? AND guardian_id=? AND revoked_ms IS NULL""",
                           (attempt, row["learner_id"], guardian))
        request.app.state.reading.notify()
        return {"attemptId": attempt, "sharedVersion": version if sharing else None}

    @router.get("/{attempt}/report")
    async def report(attempt: str, request: Request, after: int = -1, support: str | None = None):
        pilot, store = request.app.state.pilot, request.app.state.reading
        loop = asyncio.get_running_loop()
        deadline = loop.time() + 15
        while True:
            changed = store.changed
            with pilot.transaction() as db:
                principal, row = raw_attempt(request, db, attempt, "report")
                if "guardian" in principal.roles:
                    version = row["shared_version"]
                else:
                    version = db.execute("SELECT COUNT(*) FROM events WHERE attempt=?", (attempt,)).fetchone()[0]
                personal = principal.mode != "legacy" and not row["assignment_id"]
                family = personal and "guardian" in principal.roles
                release = None
                if family:
                    stamp = "shared"
                else:
                    keys = [status(db, row["learner_id"], skill, pilot.now_ms()) for skill in SKILLS]
                    stamp = ".".join(str(k["version"]) + "-" + str(k["lockedLevel"] or 0) for k in keys)
                if personal and "teacher" in principal.roles:
                    release = _release_state(pilot, db, principal, attempt, row, version)
                    if not release["eligible"]:
                        deny()
                    # Keep the confirmation token out of long-poll query strings.
                    stamp = audience_stamp(stamp, version, release["reviewToken"])
                if version != after or (support is not None and stamp != support):
                    events = db.execute("""SELECT * FROM events WHERE attempt=? AND seq<=? ORDER BY seq""",
                                        (attempt, version)).fetchall()
                    lesson = LESSONS[row["pack"]]
                    if family:
                        return {"version": version, "title": lesson.title, "support": stamp,
                                "approvedAnswers": released_answers(events, lesson)}
                    result = {**store.pilot_report(db, attempt, events, lesson), "support": stamp}
                    if release:
                        result["teacherRelease"] = release
                        release["answers"] = released_answers(events, lesson)
                    return result
                remaining = deadline - loop.time()
                if remaining <= 0:
                    return {"version": version}
            # Browsers abort the poll when leaving a report. Stop polling SQLite too.
            if await request.is_disconnected():
                return {"version": version}
            # No read transaction spans a wait. Revocations need no reading write to wake this poll.
            try:
                await asyncio.wait_for(changed.wait(), min(remaining, .25))
            except TimeoutError:
                pass

    @router.get("/{attempt}/summary")
    async def summary(attempt: str, request: Request):
        pilot = request.app.state.pilot
        if pilot.settings.pilot_access_mode != "legacy":
            deny()
        with pilot.transaction() as db:
            principal = principal_for(request, db)
            now = pilot.now_ms()
            row = db.execute("""SELECT learner_id,activity_id,pack_version FROM learning_facts
                WHERE stream_id=? AND expires_ms>=? LIMIT 1""", (attempt, now)).fetchone()
            if not row:
                deny()
            authorize(db, principal, "summary", row["learner_id"], "evaluation", now)
            if row["activity_id"] != row["pack_version"]:
                if row["activity_id"] == attempt:  # Independent forms have a separate display policy.
                    deny()
                from .assignments import check_assignment
                check_assignment(db, attempt, principal, now, "report")
            return attempt_summary(db, row["learner_id"], attempt, now)

    return router
