"""Student-only, on-demand daily plans. Persist choices, never inferred traits or answer text."""
from collections import Counter
from datetime import datetime, timedelta
from fractions import Fraction
import json
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Request

from . import assignments, pack_catalog
from .access_policy import authorize, deny
from .consents import has_consent, is_synthetic
from .contracts import is_integer, iso_time
from .errors import ApiError
from .identity import principal_for
from .reading_coach import reading_coach
from .retention import DAY_MS
from .skill_progress import POLICY

HK = ZoneInfo("Asia/Hong_Kong")
RULE_VERSION = "daily.v1"
MINUTES = {"writing": 5, "practice": 3, "cards": 3, "srl": 2}


def _local(ms):
    return datetime.fromtimestamp(ms / 1000, HK)


def export_plan(db, learner, now, days):
    row = db.execute("""SELECT * FROM daily_plan_choices WHERE learner_id=? AND updated_ms BETWEEN ? AND ?""",
                     (learner, now - days * DAY_MS, now)).fetchone()
    if row:
        return {"version": row["version"], "date": row["plan_date"], "grade": row["grade"],
                "topic": row["topic"], "ignored": json.loads(row["ignored"]), "declined": bool(row["declined"]),
                "habitEnabled": bool(row["habit_enabled"]), "habitSince": row["habit_since"]}


def erase_plan(db, learner):
    db.execute("DELETE FROM daily_plan_choices WHERE learner_id=?", (learner,))


def cleanup_plan(db, now, days):
    db.execute("DELETE FROM daily_plan_choices WHERE updated_ms<?", (now - days * DAY_MS,))


def restore_plan(db, now):
    # In particular, an old opt-in cannot undo a stop or deletion on the live store.
    db.execute("""DELETE FROM main.daily_plan_choices WHERE updated_ms>? OR learner_id IN
                  (SELECT learner_id FROM (SELECT * FROM main.daily_plan_choices
                                           EXCEPT SELECT * FROM live.daily_plan_choices))""", (now,))


def _habit(history, since, now):
    if since is None or now - since < 14 * DAY_MS:
        return None
    # One observation per active Hong Kong day. Gaps neither count nor reset anything.
    first = {}
    for row in history:
        if since <= row["startedMs"] <= now:
            local = _local(row["startedMs"])
            first[local.date()] = min(local.hour, first.get(local.date(), 24))
    if len(first) < 14:
        return None
    counts = Counter("morning" if h < 12 else "afternoon" if h < 18 else "evening" for h in first.values())
    period, count = counts.most_common(1)[0]
    if count * 2 <= len(first):
        return None
    return {"period": period, "evidenceCount": count, "days": len(first)}


def _recent(history, packs, grade):
    """Compare the last three distinct completed practice texts at this level."""
    distinct = {}
    for row in history:
        pack = packs.get(row["pack"])
        if pack and pack.grade == grade and row["completedMs"] is not None and row["policyVersion"] == POLICY:
            distinct.setdefault(pack.pack_id, row)
            if len(distinct) == 3:
                break
    return list(distinct.values())


def _focus(recent):
    if len(recent) < 3:
        return None
    # Compare skills observed across all three texts. Normalise for unequal item counts.
    scores = {}
    for skill in pack_catalog.SKILLS:
        rows = [r["skills"].get(skill) for r in recent]
        if all(r and r["den"] for r in rows):
            den = sum(r["den"] for r in rows)
            requests = sum(r["hints"] + r["retries"] for r in rows)
            misses = den - sum(r["num"] for r in rows)
            if requests or misses:
                scores[skill] = (Fraction(requests, den), Fraction(misses, den))
    return max(scores, key=scores.get, default=None)


def _strong(row, packs):
    # daily.v1 requires a complete set of independent first successes on each of two texts.
    return (not row["hints"] and sum(r["num"] for r in row["skills"].values())
            == len(packs[row["pack"]].questions))


def _minutes(pack):
    return (pack.word_count + 29) // 30 + len(pack.questions)


def _required(db, actor, now, days, packs, activities):
    """Use live reading access for resuming work even when optional evaluation is off."""
    learner = actor.user_id
    blocked = set()
    tasks = []
    tomorrow = (_local(now).date() + timedelta(days=1)).isoformat()
    for row in assignments._rows(db, actor, now, days, learner):
        pack = packs.get(row["pack_version"])
        if not pack:
            continue
        blocked.add(pack.pack_id)
        # Starting a revision keeps the earlier submission but creates a different attempt.
        if row["version"] and db.execute("""SELECT 1 FROM assignment_submissions
                WHERE assignment_id=? AND learner_id=? AND version=? AND attempt_id=?""",
                (row["assignment_id"], learner, row["version"], row["attempt_id"])).fetchone():
            continue
        school = row["assignment_id"]
        tasks.append(dict(kind="assignment", activityId=school, assignmentId=school, pack=pack.version,
                          title=row["title"], due=row["due"], fullMinutes=_minutes(pack),
                          reasonCode="due" if row["due"] <= tomorrow else "assigned"))
    tasks.sort(key=lambda item: item["due"])
    resumes = []
    for row in db.execute("""SELECT a.id, a.pack
            FROM attempts a JOIN attempt_context c ON a.id=c.attempt_id AND a.pack=c.pack_version
            WHERE c.learner_id=? AND c.source='reading' AND c.assignment_id IS NULL AND a.updated>=?
            ORDER BY a.updated DESC""", (learner, iso_time(now - days * DAY_MS))):
        pack = packs.get(row["pack"])
        if not pack:
            continue
        practice = db.execute("""SELECT count(*),sum(action='next') FROM events
            WHERE attempt=? AND question<? AND action NOT IN ('start-check','skip-check')""",
            (row["id"],len(pack.questions))).fetchone()
        if not practice[0]:
            continue
        blocked.add(pack.pack_id)
        if practice[1] < len(pack.questions):
            resumes.append(dict(kind="reading", activityId=row["id"], pack=pack.version,
                                title=pack.title, fullMinutes=_minutes(pack), reasonCode="resume"))
    for row in activities:
        resumes.append(dict(kind=row["kind"], activityId=row["activityId"],
                            fullMinutes=MINUTES[row["kind"]], reasonCode="resume"))
    due = [item for item in tasks if item["reasonCode"] == "due"]
    later = [item for item in tasks if item["reasonCode"] == "assigned"]
    return due + resumes + later, blocked


def _recommend(available, grade, chosen, profile, recent):
    focus = _focus(recent)

    def fit(pack):
        return sum(q["skillId"] == focus for q in pack.questions) if focus else 0

    by_grade = [pack for pack in available if pack.grade == grade]
    if not by_grade:
        return None
    best = max(map(fit, by_grade))
    tied = [p for p in by_grade if fit(p) == best]
    interests = set(profile.get("interests", []))
    if "nature" in interests:
        interests.update(("gardening", "weather"))
    pick = max(tied, key=lambda p: (p.topic == chosen["topic"], p.topic in interests))
    options = {}
    for pack in tied:
        if pack.topic != pick.topic:
            options["topic"] = pack.topic
            break
    easier = [p.grade for p in available if p.grade < grade]
    harder = [p.grade for p in available if p.grade > grade]
    if easier:
        options["easier"] = max(easier)
    if harder:
        options["harder"] = min(harder)
    reason = "choice" if chosen["grade"] or chosen["topic"] else "profile" if profile else "starter"
    item = dict(kind="reading", activityId=pick.version, pack=pick.version, title=pick.title, grade=grade,
                topic=pick.topic, fullMinutes=_minutes(pick), reasonCode=reason, adjustments=options,
                evidenceCount=0, locked=False)
    if best:
        item.update(reasonCode="skill", skillId=focus, evidenceCount=len(recent))
    return item


def _plan(pilot, db, actor, now, chosen):
    from .activity_log import due_cards, open_activities
    from .learning_summary import hk_day, midnight, reading_history

    learner, days = actor.user_id, pilot.settings.retention_days
    saved = db.execute("SELECT profile FROM learner_profiles WHERE learner_id=? AND updated_ms>=?",
                       (learner, now - days * DAY_MS)).fetchone()
    profile = json.loads(saved[0]) if saved else {}
    budget = profile.get("minutes", 15)
    packs = {v: pack_catalog.resolve_pack(v) for v in pack_catalog.pilot_versions(pilot, db, learner)}
    can_observe = has_consent(db, learner, "evaluation", now)
    synthetic = can_observe and is_synthetic(pilot, db, learner) and is_synthetic(pilot, db, learner, "evaluation")
    history = reading_history(db, learner, now) if can_observe else []
    opened = open_activities(db, learner, now) if synthetic else []
    occupied = {row["kind"] for row in opened}
    if synthetic:
        occupied.update(row[0] for row in db.execute("""SELECT kind FROM study_activities
            WHERE learner_id=? AND expires_ms>=? AND completed_ms BETWEEN ? AND ?""",
            (learner, now, midnight(hk_day(now)), now)))
    required, blocked = _required(db, actor, now, days, packs, opened)
    items = []
    left = budget
    for task in required:
        if not left or len(items) == 3:
            break
        minutes = min(task["fullMinutes"], left)
        items.append(dict(task, locked=True, minutes=minutes, evidenceCount=1))
        left -= minutes
    overflow = len(required) - len(items)
    grade = chosen["grade"] or profile.get("grade", "F1")
    recent = _recent(history, packs, grade)
    ignored = chosen["ignored"]
    available = [p for p in packs.values() if p.pack_id not in blocked and p.version not in ignored
                 and _minutes(p) <= left]
    # A held or missing grade never silently moves a learner to a harder text.
    if not chosen["grade"] and not any(p.grade == grade for p in available):
        grade = max((p.grade for p in available if p.grade < grade), default=grade)
        recent = _recent(history, packs, grade)
    suggestion = None
    if len(items) < 3 and (reading := _recommend(available, grade, chosen, profile, recent)):
        items.append(dict(reading, minutes=reading["fullMinutes"]))
        left -= reading["fullMinutes"]
        if (not chosen["declined"] and "harder" in reading["adjustments"] and len(recent) >= 2
                and all(_strong(r, packs) for r in recent[:2])):
            suggestion = {"grade": reading["adjustments"]["harder"], "evidenceCount": 2}

    def optional(kind, minutes, reason, count):
        nonlocal left
        key = "new:" + kind
        if len(items) < 3 and minutes <= left and key not in ignored and kind not in occupied:
            items.append(dict(kind=kind, activityId=key, reasonCode=reason, evidenceCount=count,
                              minutes=minutes, fullMinutes=minutes, locked=False))
            left -= minutes

    if synthetic:
        due = due_cards(db, learner, now)
        if due:
            optional("cards", MINUTES["cards"], "due-words", len(due))
        optional("practice", MINUTES["practice"], "short-practice", 0)
    enabled = can_observe and chosen["habitEnabled"]
    return dict(learnerId=learner, date=chosen["date"], version=chosen["version"], budget=budget,
                items=items, remainingRequired=overflow, ruleVersion=RULE_VERSION, sampleSize=len(recent),
                readingCoach=reading_coach(db, learner, now, history, packs, profile) if can_observe else [],
                suggestion=suggestion, canObserve=can_observe, habitEnabled=enabled,
                hasHabitRecord=chosen["habitSince"] is not None,
                habit=_habit(history, chosen["habitSince"], now) if enabled else None)


def _invalid():
    raise ApiError(400, "BAD_REQUEST", "Choose an available plan option.")


def _save(db, learner, now, plan, chosen, data):
    action = data.get("action")
    habits = ("habit-on", "habit-off", "habit-delete")
    fields = {"action", "expectedVersion", "date"}
    if action not in habits:
        fields.add("activityId")
    if set(data) != fields or not isinstance(action, str) or not is_integer(data["expectedVersion"], 0):
        _invalid()
    if data["expectedVersion"] != plan["version"] or data["date"] != plan["date"]:
        raise ApiError(409, "VERSION_CONFLICT", "Refresh today's plan.", plan["version"])
    if action in habits:
        if action == "habit-on" and not plan["canObserve"]:
            deny()
        if action == "habit-delete":
            chosen["habitSince"] = None
        elif action == "habit-on" and not chosen["habitEnabled"]:
            chosen["habitSince"] = now
        chosen["habitEnabled"] = action == "habit-on"
    else:
        item = next((i for i in plan["items"] if i["activityId"] == data["activityId"]), None)
        if not item or item["locked"]:
            _invalid()
        if action == "ignore":
            chosen["ignored"].append(item["activityId"])
        elif action == "decline" and item["kind"] == "reading" and plan["suggestion"]:
            chosen["declined"] = True
        elif action in item.get("adjustments", {}):
            target = item["adjustments"][action]
            if action == "topic":
                chosen.update(topic=target, grade=item["grade"])
            else:
                chosen.update(grade=target, topic=None)
        else:
            _invalid()
    chosen["version"] += 1
    db.execute("""INSERT INTO daily_plan_choices
        (learner_id,version,plan_date,grade,topic,ignored,declined,habit_enabled,habit_since,updated_ms)
        VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(learner_id) DO UPDATE SET
        version=excluded.version,plan_date=excluded.plan_date,grade=excluded.grade,topic=excluded.topic,
        ignored=excluded.ignored,declined=excluded.declined,habit_enabled=excluded.habit_enabled,
        habit_since=excluded.habit_since,updated_ms=excluded.updated_ms""",
        (learner, chosen["version"], chosen["date"], chosen["grade"], chosen["topic"],
         json.dumps(chosen["ignored"]), chosen["declined"], chosen["habitEnabled"], chosen["habitSince"], now))


def daily_plan_router():
    from .app import read_json
    router = APIRouter(prefix="/api/me/plan")

    def access(request, date=None, data=None):
        pilot = request.app.state.pilot
        with pilot.transaction(write=data is not None) as db:
            actor, now = principal_for(request, db), pilot.now_ms()
            learner = actor.user_id
            authorize(db, actor, "write" if data is not None else "read", learner, "reading", now)
            if request.headers.get("x-lexiguide-owner", learner) != learner:
                deny()
            day = _local(now).date().isoformat()
            if len(request.query_params.multi_items()) != int(date is not None) or (date is not None and date != day):
                _invalid()
            chosen = export_plan(db, learner, now, pilot.settings.retention_days) or {
                "version": 0, "habitEnabled": False, "habitSince": None}
            if chosen.get("date") != day:
                chosen.update(date=day, grade=None, topic=None, ignored=[], declined=False)
            plan = _plan(pilot, db, actor, now, chosen)
            if data is None:
                return plan
            _save(db, learner, now, plan, chosen, data)
            return _plan(pilot, db, actor, now, chosen)

    @router.get("")
    async def read(request: Request, date: str | None = None):
        return access(request, date)

    @router.post("/choices")
    async def save(request: Request):
        return access(request, data=await read_json(request))

    return router
