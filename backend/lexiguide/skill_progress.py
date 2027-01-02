"""Per-skill choices, frozen attempt baselines and live teacher restrictions."""
from fastapi import APIRouter, Request

from .access_policy import authorize, deny
from .city_lesson import SKILL
from .consents import is_teacher
from .contracts import is_integer
from .errors import ApiError
from .identity import principal_for
from .retention import DAY_MS
from .reading_help import DECISIONS, HINT_LIMIT, LEVEL_CHANGES, help_state, successful_question, transition

POLICY = "reading-v2"
SKILLS = (SKILL, "context-meaning", "inference")


def skill_at(lesson, index):
    return lesson.questions[index].get("skillId", SKILL) if index < len(lesson.questions) else SKILL


def status(db, learner, skill, now):
    row = db.execute("SELECT * FROM skill_progress WHERE learner_id=? AND skill=? AND policy=? AND expires_ms>=?",
                     (learner, skill, POLICY, now)).fetchone()
    lock = db.execute("SELECT * FROM skill_locks WHERE learner_id=? AND skill=?", (learner, skill)).fetchone()
    active = lock and is_teacher(db, lock["teacher_id"], learner, now)
    return {"skill": skill, "level": row["level"] if row else 3, "streak": row["streak"] if row else 0,
            "decision": row["decision"] if row else "default", "revision": row["revision"] if row else 0,
            "lockedLevel": lock["level"] if active else None, "version": lock["version"] if lock else 0}


def freeze_support(db, attempt, lesson, now, support_limit=4):
    learner = db.execute("SELECT learner_id FROM attempt_context WHERE attempt_id=?", (attempt,)).fetchone()[0]
    for skill in {skill_at(lesson, i) for i in range(len(lesson.questions))}:
        current = status(db, learner, skill, now)
        db.execute("INSERT INTO attempt_support VALUES (?,?,?,?,?,?,?,0)",
                   (attempt, skill, current["level"], current["streak"], support_limit,
                    current["revision"], current["version"]))


def resolve_support(context, skill_id):
    """Only declared accommodations survive an independent probe. A ceiling always wins."""
    exam = context.get("independent", False)
    lock = context.get("lockedLevel")
    ceiling = context.get("ceiling", 4)
    chosen = context.get("confirmed", 3)
    level = 1 if exam else min(ceiling, lock or chosen)
    reason = ("independent" if exam else "assignment" if (lock or chosen) > ceiling else
              "teacher" if lock else "confirmed" if "confirmed" in context else "default")
    return {"level": level, "skill": skill_id, "policyVersion": POLICY, "reason": reason,
            "locked": bool(lock) or exam, "ceiling": ceiling, "independent": exam,
            "listen": bool(context.get("approvedListen") and (exam or level > 1)),
            "chinese": level > 1, "frame": level >= 3, "hintLimit": HINT_LIMIT[level],
            "supportVersion": context.get("version", 0), "suggestion": None, "undo": None}


def _check_policy(current, skill, check, ceiling):
    # A teacher lock may limit a transfer, but cannot grant more support than
    # the learner switched to. In particular, Guided must not auto-preview a hint.
    lock = current["lockedLevel"]
    if lock and not check["independent"] and check["level"] < ceiling:
        lock = min(lock, check["level"])
    return resolve_support({**current, "lockedLevel": lock, "confirmed": check["level"],
                            "ceiling": min(ceiling, lock or 4),
                            "independent": check["independent"]}, skill)


def attempt_policy(db, attempt, events, lesson, index, stage, now):
    total = len(lesson.questions)
    owner = db.execute("SELECT learner_id,policy_version FROM attempt_context WHERE attempt_id=?", (attempt,)).fetchone()
    if not owner:
        return None
    if owner["policy_version"] != POLICY:
        # Historical v1 evidence retains its replay rules, subject to today's lock.
        if not db.execute("SELECT 1 FROM sqlite_master WHERE name='skill_locks'").fetchone():
            return None
        current = status(db, owner["learner_id"], SKILL, now)
        if not current["lockedLevel"]:
            return None
        old = help_state(events, index, stage, total)
        if index == total and stage != "done":
            filtered = _check_policy(current, SKILL, old, 4)
        else:
            filtered = resolve_support({**current, "ceiling": current["lockedLevel"]}, SKILL)
        return {**filtered, "policyVersion": old["policyVersion"]}
    skill = skill_at(lesson, index - 1 if stage == "done" else index)
    identity = owner["learner_id"]
    current = status(db, identity, skill, now)
    baseline = db.execute("SELECT * FROM attempt_support WHERE attempt_id=? AND skill=?", (attempt, skill)).fetchone()
    if not baseline:
        deny()
    if index == total and stage != "done":
        check = help_state(events, index, stage, total)
        return _check_policy(current, skill, check, baseline["ceiling"])
    history = [e for e in events if e["question"] < total and skill_at(lesson, e["question"]) == skill]
    last = next((e for e in reversed(history) if e["action"] in LEVEL_CHANGES), None)
    confirmed = transition(last)[1] if last else baseline["initial_level"]
    policy = resolve_support({**current, "confirmed": confirmed, "ceiling": baseline["ceiling"]}, skill)
    if policy["locked"] or stage == "done":
        return policy
    version_changed = baseline["lock_version"] != current["version"]
    same_revision = current["revision"] == baseline["revision"]
    # Explain an inherited choice only on first meeting this skill. A resumed
    # attempt can have a different frozen level from a newer choice elsewhere.
    if (not history and not version_changed and same_revision and current["decision"] != "default"
            and current["level"] == confirmed == policy["level"]):
        policy["carriedChoice"] = True
    if (last and last["action"] != "undo" and not version_changed and same_revision
            and last["seq"] > baseline["reset_seq"]):
        previous = transition(last)[0]
        if previous <= baseline["ceiling"]:
            policy["undo"] = previous
    rows = [e for e in history if e["question"] == index]
    cutoff = max(baseline["reset_seq"], max((e["seq"] for e in history if e["action"] in DECISIONS), default=0))
    level = policy["level"]
    if stage == "evidence" and level < baseline["ceiling"] and not version_changed:
        for key, marker, threshold in (("action", "hint", 3), ("outcome", "retry", 2)):
            hits = [e for e in rows if e[key] == marker and e["seq"] > cutoff]
            if len(hits) >= threshold:
                policy["suggestion"] = {"target": level + 1, "reason": "more-support"}
    elif (stage == "resolved" and level > 1 and current["streak"] >= 2 and not version_changed
          and current["revision"] == baseline["revision"] and successful_question(rows, index, cutoff)):
        policy["suggestion"] = {"target": level - 1, "reason": "two-successes"}
    return policy


def apply_event(db, attempt, events, lesson, policy, now, retention_days):
    event = events[-1]
    q, action = event["question"], event["action"]
    if not policy or policy["policyVersion"] != POLICY or q >= len(lesson.questions) or policy["locked"]:
        return
    finished = event["outcome"] in ("review", "accepted", "skipped")
    if action not in DECISIONS and not finished:
        return
    learner = db.execute("SELECT learner_id FROM attempt_context WHERE attempt_id=?", (attempt,)).fetchone()[0]
    skill = skill_at(lesson, q)
    prior = status(db, learner, skill, now)
    level, decision, streak = prior["level"], prior["decision"], 0
    if finished:
        cutoff = max((e["seq"] for e in events if e["question"] == q and e["action"] in DECISIONS), default=0)
        reset = db.execute("SELECT reset_seq FROM attempt_support WHERE attempt_id=? AND skill=?",
                           (attempt, skill)).fetchone()[0]
        if successful_question(events, q, max(reset, cutoff)):
            streak = prior["streak"] + 1
    else:
        decision = action
        if action != "keep":
            level = transition(event)[1]
    rev = prior["revision"] + 1
    db.execute("""INSERT INTO skill_progress VALUES (?,?,?,?,?,?,?,?,?)
        ON CONFLICT(learner_id,skill,policy) DO UPDATE SET level=excluded.level,streak=excluded.streak,
        decision=excluded.decision,updated_ms=excluded.updated_ms,revision=excluded.revision,expires_ms=excluded.expires_ms""",
        (learner, skill, POLICY, level, streak, decision, now, rev, now + retention_days * DAY_MS))
    # A completed answer cannot turn another attempt's stale undo back into a current choice.
    db.execute("""UPDATE attempt_support SET revision=?,lock_version=? WHERE attempt_id=? AND skill=?
        AND (revision=? OR ?)""", (rev, prior["version"], attempt, skill, prior["revision"], not finished))


def apply_lock(db, actor, learner, skill, now, level, expected_version):
    """Apply a validated teacher choice within the caller’s authorised write transaction."""
    current = status(db, learner, skill, now)
    if current["version"] != expected_version:
        raise ApiError(409, "VERSION_CONFLICT", "Support changed.", current["version"])
    db.execute("""INSERT INTO skill_locks VALUES (?,?,?,?,?,?) ON CONFLICT(learner_id,skill)
        DO UPDATE SET level=excluded.level,teacher_id=excluded.teacher_id,
        version=excluded.version,updated_ms=excluded.updated_ms""",
        (learner, skill, actor.user_id, level, current["version"] + 1, now))
    db.execute("""UPDATE skill_progress SET streak=0,revision=revision+1
                  WHERE learner_id=? AND skill=? AND policy=?""", (learner, skill, POLICY))
    updated = status(db, learner, skill, now)
    # Restrictions do not append a learner action. Pin each active attempt's own
    # event boundary so future evidence can trigger a fresh suggestion after unlock.
    db.execute("""UPDATE attempt_support SET lock_version=?,revision=?,
                reset_seq=(SELECT coalesce(max(seq),0) FROM events WHERE attempt=attempt_support.attempt_id)
                WHERE skill=? AND attempt_id IN (SELECT attempt_id FROM attempt_context WHERE learner_id=?)""",
                (updated["version"], updated["revision"], skill, learner))
    return updated


def support_router():
    from .app import read_json
    router = APIRouter(prefix="/api/pilot/learners")

    @router.get("/{learner}/support")
    async def supports(learner: str, request: Request):
        pilot = request.app.state.pilot
        with pilot.transaction() as db:
            actor, now = principal_for(request, db), pilot.now_ms()
            authorize(db, actor, "report", learner, "reading", now)
            return [status(db, learner, skill, now) for skill in SKILLS]

    @router.put("/{learner}/support/{skill}")
    async def lock(learner: str, skill: str, request: Request):
        data, pilot = await read_json(request), request.app.state.pilot
        level = data.get("level")
        if (set(data) != {"level", "expectedVersion"} or not is_integer(data["expectedVersion"], 0)
                or skill not in SKILLS or (level is not None and not (is_integer(level, 1) and level <= 4))):
            raise ApiError(400, "BAD_REQUEST", "Invalid support setting.")
        with pilot.transaction(write=True) as db:
            actor, now = principal_for(request, db), pilot.now_ms()
            if "teacher" not in actor.roles:
                deny()
            authorize(db, actor, "report", learner, "reading", now)
            return apply_lock(db, actor, learner, skill, now, level, data["expectedVersion"])

    return router
