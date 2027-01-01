"""Server-only allocation and one-way exposure of unseen assessment forms."""
from uuid import uuid4

from fastapi import APIRouter, Request

from . import pack_catalog
from .access_policy import authorize, deny
from .consents import is_synthetic
from .contracts import is_integer, is_uuid
from .errors import ApiError
from .evidence_reading import invalid, normalize_reason
from .identity import principal_for
from .retention import DAY_MS
from .skill_progress import POLICY, resolve_support, status


def score_probe(events, accommodations=()):
    # The sequence is unique within one item stream, including retry deliveries.
    first = transfer = None
    unique = {}
    for event in events:
        unique.setdefault(event["seq"], event)
    for seq, event in sorted(unique.items()):
        if event["action"] in ("skip-check", "next"):
            break
        if event["action"] == "pick" and first is None:
            first = event["outcome"]
        if event["action"] == "use-help" and transfer is None:
            transfer = "before-pick" if first is None else "after-pick"
    attempted = int(first is not None or transfer is not None)
    return {"num": int(first == "matched" and not transfer), "den": attempted, "missing": 1-attempted,
            "transfer": transfer, "cohort": "listen" if "listen" in accommodations else "main"}


def reason_verdict(question, response):
    normalized = normalize_reason(response)
    if normalized and normalized in {normalize_reason(r) for r in question["reasons"]}:
        return "accepted"
    if normalized in ("", "because", "yes", "no", "i dont know", "i don t know", "唔知"):
        return "needs_step"
    return "unsure"


def evaluate_examples(examples):
    from .reading_lessons import LESSONS
    result = dict(total=len(examples), falseAccepted=0, falseRejected=0, pending=0, accepted=0)
    for item in examples:
        question = LESSONS[item["pack"]].questions[item["question"]]
        outcome = reason_verdict(question, item["response"])
        result["pending"] += outcome == "unsure"
        result["accepted"] += outcome == "accepted"
        result["falseAccepted"] += outcome == "accepted" and not item["valid"]
        result["falseRejected"] += outcome == "needs_step" and item["valid"]
    return result


def _access(db, actor, learner, now):
    authorize(db, actor, "report", learner, "reading", now)
    authorize(db, actor, "summary", learner, "evaluation", now)


def _synthetic(pilot, db, learner):
    return is_synthetic(pilot, db, learner) and is_synthetic(pilot, db, learner, "evaluation")


def _allocations(db, form, now):
    return db.execute("""SELECT * FROM measurement_allocations WHERE stream_id=? AND learner_id=?
        AND wave=? AND purpose=? AND cohort=? AND expires_ms>=?""",
        (form["id"], form["learner_id"], form["wave"], form["wave"], form["cohort"], now)).fetchall()


def _intact(pack, allocations):
    expected = {pack.version + ":" + q["id"] for q in pack.questions}
    assigned = {row["item_version"] for row in allocations if row["status"] == "assigned"}
    return len(allocations) == len(expected) and assigned == expected


def _summary(db, form, allocations, now):
    facts = db.execute("""SELECT * FROM learning_facts WHERE stream_id=? AND learner_id=? AND
        pack_version=? AND purpose=? AND cohort=? AND expires_ms>=? ORDER BY seq""",
        (form["id"], form["learner_id"], form["pack_version"], form["wave"], form["cohort"], now)).fetchall()
    result = {"num": 0, "den": 0, "missing": 0, "beforePick": 0, "afterPick": 0,
              "technicalLoss": 0, "withdrawn": 0,
              "hints": 0, "offers": 0, "translations": 0, "listens": 0, "skills": []}
    for row in allocations:
        if row["status"] != "assigned":
            result["technicalLoss" if row["status"] == "technical-loss" else "withdrawn"] += 1
            continue
        key = row["item_version"]
        group = [f for f in facts if f["pack_version"] + ":" + f["question_id"] == key]
        score = score_probe([dict(seq=f["seq"], action=f["kind"], outcome=f["outcome_code"]) for f in group],
                            [form["cohort"]])
        for name in ("num", "den", "missing"):
            result[name] += score[name]
        result["beforePick"] += score["transfer"] == "before-pick"
        result["afterPick"] += score["transfer"] == "after-pick"
        if group:
            result["skills"].append({"skill": group[0]["skill_id"], **score})
        for code, field in (("hint", "hints"), ("hint-offered", "offers"), ("translate", "translations"), ("listen", "listens")):
            result[field] += sum(f["kind"] == code for f in group)
    return result


def _available_pack(db, pilot, form, allocations, now):
    """A missing or invalid item disables the stream. Never shift a pending pick to another question."""
    pack = pack_catalog.CATALOG.packs.get(form["pack_version"])
    if (not pack or pack.pool != "probe" or pack.purpose != form["wave"]
            or pack.review_status not in ("approved", "draft") or form["expires_ms"] < now
            or form["updated_ms"] < now - pilot.settings.retention_days * DAY_MS):
        return None
    if (pack.review_status == "draft" or form["cohort"] == "listen") and not _synthetic(pilot, db, form["learner_id"]):
        return None
    return pack if _intact(pack, allocations) else None


def _get(db, pilot, actor, identifier, now):
    row = db.execute("SELECT * FROM probe_forms WHERE id=? AND learner_id=?", (identifier, actor.user_id)).fetchone()
    if not row or "student" not in actor.roles:
        deny()
    _access(db, actor, row["learner_id"], now)
    pack = _available_pack(db, pilot, row, _allocations(db, row, now), now)
    if not pack:
        deny()
    return row, pack.lesson()


def _events(db, identifier):
    return db.execute("SELECT * FROM probe_events WHERE stream=? ORDER BY seq", (identifier,)).fetchall()


def _state(db, form, lesson, events, now):
    index = sum(e["action"] in ("next", "skip-check") for e in events)
    result = dict(id=form["id"], version=len(events), index=index, total=len(lesson.questions),
                  finished=index == len(lesson.questions), cohort=form["cohort"])
    if result["finished"]:
        return result
    question = lesson.questions[index]
    actions = [e["action"] for e in events if e["item"] == index]
    transferred = "use-help" in actions
    skill = question["skillId"]
    current = status(db, form["learner_id"], skill, now)
    # No training preference, streak or suggestion enters this independent item.
    support = resolve_support({**current, "ceiling": 3, "confirmed": 3}, skill)
    level = support["level"] if transferred else 1
    result.update(title=lesson.title, sentences=lesson.sentences, question=question["ask"]["en"],
                  level=level, picked="pick" in actions, listen=form["cohort"] == "listen",
                  transferred=transferred, canTransfer=not transferred and support["level"] > 1,
                  transferLevel=support["level"], supportVersion=support["supportVersion"],
                  hintLimit=support["hintLimit"] if transferred else 0)
    if level > 1:
        result["hints"] = question["hints"][:min(actions.count("hint"), result["hintLimit"])]
        if support["chinese"] and "translate" in actions:
            result["zh"] = question["ask"]["zh"]
    return result


def _record(db, form, lesson, state, data, now):
    index, seq = state["index"], state["version"] + 1
    question = lesson.questions[index]
    kind, value = data["action"], data["value"]
    assisted = state["level"] > 1
    outcome, transfer, first = None, None, None
    if kind == "pick" and value in {s["id"] for s in lesson.sentences}:
        outcome, first = ("matched" if value in question["evidence"] else "retry"), int(not state["picked"])
    elif value:
        invalid()
    elif kind == "use-help" and state["canTransfer"]:
        outcome, transfer = f"1>{state['transferLevel']}", "after-pick" if state["picked"] else "before-pick"
    elif kind == "hint" and assisted and len(state["hints"]) < state["hintLimit"]:
        outcome = str(len(state["hints"]) + 1)
    elif kind == "translate" and assisted and "zh" not in state:
        outcome = "translated"
    elif kind == "listen" and state["listen"]:
        outcome = "listened"
    elif kind == "next" and state["picked"]:
        outcome = "next"
    elif kind == "skip-check" and not state["picked"]:
        outcome = "left-check"
    if not outcome:
        invalid()
    db.execute("INSERT INTO probe_events VALUES (?,?,?,?,?,?,?)",
               (form["id"], seq, data["requestId"], index, kind, value, now))
    db.execute("UPDATE probe_forms SET updated_ms=? WHERE id=?", (now, form["id"]))
    db.execute("""INSERT INTO learning_facts(source,stream_id,seq,learner_id,activity_id,kind,question_id,skill_id,
        pack_version,policy_version,purpose,cohort,support_level,first_pick,unassisted_first,transfer,elapsed_ms,
        occurred_ms,expires_ms,outcome_code) VALUES ('reading',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (form["id"], seq, form["learner_id"], form["id"], kind, question["id"], question["skillId"],
         lesson.pack, POLICY, form["wave"], form["cohort"], state["level"], first,
         int(not state["transferred"]) if first else None, transfer, max(0, now-form["updated_ms"]), now, form["expires_ms"], outcome))


def visible_forms(db, pilot, actor, now):
    """The same authorization, exposure and scoring rules apply to the UI and export."""
    result = []
    for form in db.execute("SELECT * FROM probe_forms WHERE expires_ms>=? ORDER BY assigned_ms", (now,)):
        try:
            _access(db, actor, form["learner_id"], now)
        except ApiError as exc:
            if exc.status == 404:
                continue
            raise
        allocations = _allocations(db, form, now)
        if not any(a["status"] != "withdrawn" for a in allocations):
            continue
        pack = pack_catalog.CATALOG.packs.get(form["pack_version"])
        if (pack and pack.review_status == "draft" or form["cohort"] == "listen") and not _synthetic(
                pilot, db, form["learner_id"]):
            continue
        closed = db.execute("""SELECT count(*) FROM learning_facts WHERE stream_id=?
            AND expires_ms>=? AND kind IN ('next','skip-check')""", (form["id"], now)).fetchone()[0]
        finished = bool(pack) and closed == len(pack.questions)
        result.append(dict(finished=finished, id=form["id"], learnerId=form["learner_id"], wave=form["wave"],
            cohort=form["cohort"], summary=_summary(db, form, allocations, now)
            if finished or "teacher" in actor.roles else None,
            available=_available_pack(db, pilot, form, allocations, now) is not None))
    return result


def measurement_router():
    from .app import read_json
    router = APIRouter(prefix="/api/pilot/measurements")

    @router.get("")
    async def list_forms(request: Request):
        pilot = request.app.state.pilot
        with pilot.transaction() as db:
            actor, now = principal_for(request, db), pilot.now_ms()
            result = visible_forms(db, pilot, actor, now)
        return {"forms": result}

    @router.post("")
    async def allocate(request: Request):
        pilot, data = request.app.state.pilot, await read_json(request)
        learner, wave = data.get("learnerId"), data.get("wave")
        if (set(data) - {"learnerId", "wave", "listen"} or not isinstance(learner, str)
                or wave not in pack_catalog.PROBES or not isinstance(data.get("listen", False), bool)):
            invalid()
        with pilot.transaction(write=True) as db:
            actor, now = principal_for(request, db), pilot.now_ms()
            if "teacher" not in actor.roles:
                deny()
            _access(db, actor, learner, now)
            synthetic = _synthetic(pilot, db, learner)
            if data.get("listen") and not synthetic:
                deny()  # No live accommodation authority has been provisioned.
            cohort = "listen" if data.get("listen") else "main"
            # Pair only within the same approved accommodation group, including weekly forms.
            if db.execute("""SELECT 1 FROM probe_forms f JOIN measurement_allocations a ON a.stream_id=f.id
                    WHERE f.learner_id=? AND f.cohort!=? AND f.expires_ms>=? AND a.expires_ms>=?
                    AND a.status='assigned'""", (learner, cohort, now, now)).fetchone():
                raise ApiError(409, "COHORT_LOCKED", "Use the same assessment group for this cycle.")
            prior = db.execute("SELECT * FROM probe_forms WHERE learner_id=? AND wave=?", (learner, wave)).fetchone()
            if prior:
                allocations = _allocations(db, prior, now)
                original = pack_catalog.CATALOG.packs.get(prior["pack_version"])
                if cohort == prior["cohort"] and _available_pack(db, pilot, prior, allocations, now):
                    return {"id": prior["id"]}
                # A release withdrawal can be reissued only while the entire original
                # allocation is intact and unexposed. Consent withdrawals stay withdrawn.
                if (not original or original.review_status != "withdrawn" or prior["opened_ms"] is not None
                        or cohort != prior["cohort"] or not _intact(original, allocations)):
                    raise ApiError(409, "FORM_LOCKED", "This form has already been assigned.")
            try:
                lesson = pack_catalog.CATALOG.measurement_pack(wave, synthetic=synthetic)
            except KeyError:
                deny()
            # A revision can reorder sentences while reusing the same passage.
            # The catalogue restricts stable IDs to lowercase letters, digits and hyphens.
            article = pack_catalog.CATALOG.packs[lesson.pack].pack_id
            if db.execute("SELECT 1 FROM probe_exposure WHERE learner_id=? AND pack_version GLOB ?",
                          (learner, article + ".v*")).fetchone():
                raise ApiError(409, "ALREADY_SEEN", "This content was already opened.")
            if db.execute("""SELECT 1 FROM measurement_allocations WHERE learner_id=? AND wave=?
                AND item_version GLOB ?""", (learner, wave, lesson.pack + ":*")).fetchone():
                raise ApiError(409, "FORM_LOCKED", "This version was already allocated.")
            if prior:
                db.execute("UPDATE measurement_allocations SET status='withdrawn' WHERE stream_id=?", (prior["id"],))
                db.execute("DELETE FROM probe_forms WHERE id=?", (prior["id"],))
            stream = str(uuid4())
            expires = now + pilot.settings.pilot_summary_days*DAY_MS
            db.execute("INSERT INTO probe_forms VALUES (?,?,?,?,?,?,NULL,?,?)",
                       (stream, learner, wave, lesson.pack, cohort, now, now, expires))
            db.executemany("""INSERT INTO measurement_allocations VALUES (?,?,?,?,?,'assigned',?,?)""",
                [(learner, wave, lesson.pack+":"+q["id"], wave, cohort, expires, stream) for q in lesson.questions])
            return {"id": stream}

    @router.post("/{identifier}/start")
    async def start(identifier: str, request: Request):
        pilot = request.app.state.pilot
        if await read_json(request):
            invalid()
        with pilot.transaction(write=True) as db:
            actor, now = principal_for(request, db), pilot.now_ms()
            row, lesson = _get(db, pilot, actor, identifier, now)
            db.execute("INSERT OR IGNORE INTO probe_exposure VALUES (?,?)", (actor.user_id, lesson.pack))
            db.execute("UPDATE probe_forms SET opened_ms=coalesce(opened_ms,?) WHERE id=?", (now, identifier))
            return _state(db, row, lesson, _events(db, identifier), now)

    @router.post("/{identifier}/actions")
    async def action(identifier: str, request: Request):
        pilot, data = request.app.state.pilot, await read_json(request)
        if (set(data) - {"supportVersion"} != {"requestId", "action", "version", "value"} or not is_uuid(data["requestId"])
                or not is_integer(data["version"], 0) or not isinstance(data["action"], str)
                or ("supportVersion" in data and not is_integer(data["supportVersion"], 0))
                or not isinstance(data["value"], str)):
            invalid()
        with pilot.transaction(write=True) as db:
            actor, now = principal_for(request, db), pilot.now_ms()
            row, lesson = _get(db, pilot, actor, identifier, now)
            if row["opened_ms"] is None:
                deny()
            events = _events(db, identifier)
            current = _state(db, row, lesson, events, now)
            prior = next((e for e in events if e["request"] == data["requestId"]), None)
            if prior and (prior["action"], prior["value"], prior["seq"]-1) == (data["action"], data["value"], data["version"]):
                return current
            if prior or data["version"] != len(events) or current["finished"]:
                raise ApiError(409, "VERSION_CONFLICT", "Check changed.", len(events))
            if "supportVersion" in data and current["supportVersion"] != data["supportVersion"]:
                raise ApiError(409, "SUPPORT_CHANGED", "Support changed. Refresh this question.", current["supportVersion"])
            _record(db, row, lesson, current, data, now)
            return _state(db, row, lesson, _events(db, identifier), now)
    return router


def review_router():
    from .app import read_json
    from .city_lesson import CHECK_QUESTION, CHECK_SENTENCES
    from .contracts import iso_time
    from .pilot_reading import raw_attempt
    from .reading_lessons import LESSONS

    router = APIRouter(prefix="/api/pilot/reviews")

    def unresolved(db, attempt, seq):
        return db.execute("""SELECT * FROM events WHERE attempt=? AND seq=? AND action='reason'
            AND outcome='review'""", (attempt, seq)).fetchone()

    @router.get("")
    async def queue(request: Request):
        pilot = request.app.state.pilot
        with pilot.transaction() as db:
            actor = principal_for(request, db)
            if "teacher" not in actor.roles:
                deny()
            cutoff = iso_time(pilot.now_ms()-pilot.settings.retention_days*DAY_MS)
            items = []
            for row in db.execute("""SELECT e.*,c.learner_id,c.pack_version,r.decision,r.explanation
                FROM events e JOIN attempt_context c ON c.attempt_id=e.attempt JOIN attempts a ON a.id=e.attempt
                LEFT JOIN reason_reviews r ON r.attempt=e.attempt AND r.seq=e.seq
                WHERE e.outcome='review' AND e.action='reason' AND a.updated>=? ORDER BY e.at DESC""", (cutoff,)):
                try:
                    raw_attempt(request, db, row["attempt"], "report")
                except ApiError as error:
                    if error.status == 404:
                        continue
                    raise
                lesson, index = LESSONS[row["pack_version"]], row["question"]
                if index == len(lesson.questions):
                    q, sentences = CHECK_QUESTION, CHECK_SENTENCES
                else:
                    q, sentences = lesson.questions[index], lesson.sentences
                selected = db.execute("""SELECT value FROM events WHERE attempt=? AND question=? AND action='pick'
                                          AND seq<? ORDER BY seq DESC LIMIT 1""",
                                      (row["attempt"], index, row["seq"])).fetchone()
                evidence = next((s["text"] for s in sentences if selected and s["id"] == selected[0]), "")
                items.append(dict(learnerId=row["learner_id"], attemptId=row["attempt"], seq=row["seq"],
                    question=q["ask"]["en"], sentence=evidence, reason=row["value"], original=row["outcome"],
                    decision=row["decision"], explanation=row["explanation"]))
        return {"items": items}

    @router.post("/{attempt}/{seq}")
    async def review(attempt: str, seq: int, request: Request):
        pilot, data = request.app.state.pilot, await read_json(request)
        if (set(data) != {"decision", "explanation"} or data["decision"] not in ("accepted","unsure","needs_step")
                or not isinstance(data["explanation"], str) or not 1 <= len(data["explanation"].strip()) <= 500):
            invalid()
        with pilot.transaction(write=True) as db:
            actor = principal_for(request, db)
            if "teacher" not in actor.roles:
                deny()
            raw_attempt(request, db, attempt, "report")
            if not unresolved(db, attempt, seq):
                deny()
            if db.execute("SELECT 1 FROM reason_reviews WHERE attempt=? AND seq=?", (attempt, seq)).fetchone():
                raise ApiError(409, "ALREADY_REVIEWED", "This explanation has already been reviewed.")
            db.execute("INSERT INTO reason_reviews VALUES (?,?,?,?,?,?)",
                       (attempt, seq, actor.user_id, data["decision"], data["explanation"].strip(), pilot.now_ms()))
        return {"reviewed": True}

    return router


def cleanup_probes(db, now, days):
    db.execute("""DELETE FROM probe_events WHERE stream IN
        (SELECT id FROM probe_forms WHERE updated_ms<? OR expires_ms<?)""", (now-days*DAY_MS, now))
    db.execute("DELETE FROM probe_forms WHERE expires_ms<?", (now,))


def restore_probes(db, now):
    # Keep the current exposure/first picks. A snapshot may predate an assignment or its first answer.
    db.execute("DELETE FROM main.learning_facts WHERE stream_id IN (SELECT id FROM main.probe_forms)")
    db.execute("DELETE FROM main.measurement_allocations WHERE stream_id IN (SELECT id FROM main.probe_forms)")
    db.execute("DELETE FROM main.probe_forms")
    db.execute("""INSERT INTO main.probe_forms SELECT f.* FROM live.probe_forms f JOIN main.users u
        ON u.id=f.learner_id AND u.active=1 WHERE f.expires_ms>=?""", (now,))
    for table, column in (("probe_events", "stream"), ("measurement_allocations", "stream_id"), ("learning_facts", "stream_id")):
        db.execute(f"INSERT INTO main.{table} SELECT * FROM live.{table} WHERE {column} IN (SELECT id FROM main.probe_forms)")
    # An unopened, superseded form has no raw record, but its withdrawn coverage
    # still belongs to the same learner and wave as the replacement.
    db.execute("""INSERT OR IGNORE INTO main.measurement_allocations
        SELECT a.* FROM live.measurement_allocations a JOIN main.probe_forms f
        ON f.learner_id=a.learner_id AND f.wave=a.wave AND a.purpose=f.wave
        WHERE a.stream_id!=f.id AND a.status='withdrawn' AND a.expires_ms>=?""", (now,))
    db.execute("""INSERT OR IGNORE INTO main.probe_exposure SELECT x.* FROM live.probe_exposure x
        JOIN main.users u ON u.id=x.learner_id AND u.active=1""")
    db.execute("DELETE FROM main.reason_reviews")
    db.execute("""INSERT INTO main.reason_reviews SELECT r.* FROM live.reason_reviews r
        JOIN main.events e ON e.attempt=r.attempt AND e.seq=r.seq JOIN main.users u ON u.id=r.teacher_id""")
