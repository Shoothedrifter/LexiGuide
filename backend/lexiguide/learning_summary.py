"""Read only approved, retained receipts. All calendar boundaries are Hong Kong dates."""

from collections import defaultdict
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Request

from .access_policy import authorize, deny
from .consents import has_consent
from .errors import ApiError
from .identity import principal_for
from .learning_facts import question_id
from .reading_lessons import LESSONS
from .retention import DAY_MS

HK = ZoneInfo("Asia/Hong_Kong")


def hk_day(ms):
    return datetime.fromtimestamp(ms / 1000, HK).date()


def midnight(day):
    return int(datetime.combine(day, time.min, HK).timestamp() * 1000)


def skill_counts():
    return dict(num=0, den=0, hints=0, retries=0, offers=0, clarifications=0, pauses=0)


def _class_scopes(db, learner, now, classroom):
    return {
        r[0]
        for r in db.execute(
            """SELECT class_id FROM memberships WHERE user_id=?
        AND granted_ms<=? AND revoked_ms IS NULL AND (? IS NULL OR class_id=?)""",
            (learner, now, classroom, classroom),
        )
    }


def reading_history(db, learner, now, *, class_id=None, before_ms=None):
    """One row per attempt. Never infer activity from previews, assignment or an automatic offer."""
    if not all(has_consent(db, learner, p, now) for p in ("reading", "evaluation")):
        return []
    classes = _class_scopes(db, learner, now, class_id)
    groups = defaultdict(list)
    for fact in db.execute(
        """SELECT f.*,s.class_id AS classroom FROM learning_facts f
        LEFT JOIN reading_scopes s ON s.stream_id=f.stream_id AND s.learner_id=f.learner_id
            AND s.assignment_id=f.activity_id
        WHERE f.learner_id=? AND f.purpose='practice' AND f.expires_ms>=? AND f.occurred_ms<=?
        ORDER BY f.occurred_ms, f.rowid""",
        (learner, now, min(now, before_ms - 1) if before_ms is not None else now),
    ):
        if fact["activity_id"] != fact["pack_version"] and fact["classroom"] not in classes:
            continue
        groups[fact["stream_id"]].append(fact)
    history = []
    assignments = {}
    for stream, rows in groups.items():
        first = next(
            (
                r
                for r in rows
                if r["kind"] in ("pick", "hint", "reason", "translate", "clarify", "gloss", "frame", "listen")
            ),
            None,
        )
        if not first:
            continue
        pack = first["pack_version"]
        assignment = first["activity_id"] if first["activity_id"] != pack else None
        observed = {
            r["occurred_ms"] for r in rows if r["source"] == "reading" and r["seq"] >= first["seq"]
        }
        if assignment in assignments:
            # A resubmission is still the same task. Keep the original first choices;
            # time from authorized revisions remains eligible for the interval union.
            assignments[assignment]["streams"][stream] = first["occurred_ms"]
            assignments[assignment]["observedMs"].update(observed)
            continue
        lesson = LESSONS.get(pack)
        required = (
            {question_id(lesson, i, first["policy_version"]) for i in range(len(lesson.questions))}
            if lesson
            else set()
        )
        closed, skills = {}, {}
        for row in rows:
            kind = row["kind"]
            if kind == "next":
                closed[row["question_id"]] = row["occurred_ms"]
            values = skills.setdefault(row["skill_id"], skill_counts())
            if kind == "pick":
                values["den"] += int(row["first_pick"] == 1)
                values["num"] += int(
                    row["first_pick"] == 1
                    and row["unassisted_first"] == 1
                    and row["outcome_code"] == "matched"
                )
                values["retries"] += int(row["first_pick"] == 0)
            count = {
                "hint": "hints",
                "hint-offered": "offers",
                "clarify": "clarifications",
                "pause-choice": "pauses",
            }.get(kind)
            if count:
                values[count] += 1
        history.append(
            dict(
                attemptId=stream,
                pack=pack,
                policyVersion=first["policy_version"],
                assignmentId=assignment,
                kind="classwork" if assignment else "reading",
                streams={stream: first["occurred_ms"]},
                observedMs=observed,
                startedMs=first["occurred_ms"],
                completedMs=max(closed.values()) if required and required <= closed.keys() else None,
                latestMs=rows[-1]["occurred_ms"],
                skills=skills,
                hints=sum(v["hints"] for v in skills.values()),
            )
        )
        if assignment:
            assignments[assignment] = history[-1]
    return sorted(history, key=lambda row: (row["latestMs"], row["attemptId"]), reverse=True)


def active_seconds(spans):
    """Clip before calling, merge in UTC milliseconds, then round once."""
    end = None
    total = 0
    for start, stop in sorted(spans):
        total += max(0, stop - max(start, end if end is not None else start))
        end = max(end or stop, stop)
    return total // 1000 if end is not None else None


def learner_summary(db, learner, now, start, end, *, class_id=None, response_cutoff=None):
    """Only include intermediate response dates if the caller supplies the raw retention boundary."""
    if not all(has_consent(db, learner, p, now) for p in ("reading", "evaluation")):
        deny()
    lo, hi = midnight(start), min(now + 1, midnight(end + timedelta(days=1)))
    histories = reading_history(db, learner, now, class_id=class_id, before_ms=hi)
    allowed = {stream for r in histories for stream in r["streams"]}
    carried = 0
    coverage = []
    skills = {}
    by_kind = {}
    completed = started = 0
    finished_hints = finished_articles = unfinished_hints = 0

    def add_task(kind, done):
        nonlocal started, completed
        started += 1
        completed += int(done)
        counts = by_kind.setdefault(kind, {"started": 0, "completed": 0})
        counts["started"] += 1
        counts["completed"] += int(done)

    for item in histories:
        # Dates describe observed actions, while completion rates follow the start cohort.
        coverage.extend(ms for ms in item["observedMs"] if lo <= ms < hi)
        if item["startedMs"] < lo and item["completedMs"] is not None and item["completedMs"] >= lo:
            carried += 1
        if not lo <= item["startedMs"] < hi:
            continue
        done = item["completedMs"] is not None
        add_task(item["kind"], done)
        if done:
            finished_hints += item["hints"]
            finished_articles += 1
        else:
            unfinished_hints += item["hints"]
        for name, values in item["skills"].items():
            target = skills.setdefault(name, skill_counts())
            for key in target:
                target[key] += values[key]
    response_start = max(lo, response_cutoff) if response_cutoff is not None else hi
    for row in db.execute(
        """SELECT a.*,min(r.at_ms) AS first_response,max(r.at_ms) AS last_response
        FROM study_activities a LEFT JOIN activity_responses r
          ON r.activity_id=a.id AND r.at_ms>=? AND r.at_ms<?
        WHERE a.learner_id=? AND a.expires_ms>=? AND a.started_ms<? GROUP BY a.id""",
        (response_start, hi, learner, now, hi),
    ):
        allowed.add(row["id"])
        if row["first_response"] is not None:
            coverage.extend((row["first_response"], row["last_response"]))
        if lo <= row["updated_ms"] < hi:
            coverage.append(row["updated_ms"])
        if row["started_ms"] < lo:
            if row["completed_ms"] is not None and lo <= row["completed_ms"] < hi:
                carried += 1
                coverage.append(row["completed_ms"])
            continue
        done = row["completed_ms"] is not None and row["completed_ms"] < hi
        add_task(row["kind"], done)
        coverage.append(row["started_ms"])
        if done:
            coverage.append(row["completed_ms"])
        skills.setdefault(row["skill"], skill_counts())
    cards, first_review, last_review = db.execute(
        """SELECT count(*),min(r.reviewed_ms),max(r.reviewed_ms)
        FROM review_receipts r JOIN study_activities a ON a.id=r.activity_id
        WHERE a.learner_id=? AND a.expires_ms>=? AND r.reviewed_ms>=? AND r.reviewed_ms<?""",
        (learner, now, lo, hi),
    ).fetchone()
    # A review is observed on its own day even if its round started in a previous period.
    if cards:
        coverage.extend((first_review, last_review))
    intervals = [
        (max(lo, r["start_ms"]), min(hi, r["end_ms"]))
        for r in db.execute(
            """SELECT * FROM activity_intervals WHERE learner_id=? AND expires_ms>=? AND start_ms<? AND end_ms>?""",
            (learner, now, hi, lo),
        )
        if r["activity_id"] in allowed
    ]
    for left, right in intervals:
        coverage.extend((left, right - 1))
    return {
        "from": start.isoformat(),
        "to": end.isoformat(),
        "started": started,
        "completed": completed,
        "completedEarlierStarts": carried,
        "activeSeconds": active_seconds(intervals),
        "cardsReviewed": cards,
        "skills": skills,
        "byKind": by_kind,
        "coverage": {
            "from": hk_day(min(coverage)).isoformat() if coverage else None,
            "to": hk_day(max(coverage)).isoformat() if coverage else None,
        },
        "practice": {
            "articles": finished_articles,
            "hints": finished_hints,
            "unfinishedHints": unfinished_hints,
        },
    }


def summary_router():
    router = APIRouter()

    @router.get("/api/me/summary")
    async def get_summary(request: Request):
        pilot = request.app.state.pilot
        with pilot.transaction() as db:
            actor, now = principal_for(request, db), pilot.now_ms()
            learner, today = actor.user_id, hk_day(now)
            if request.headers.get("x-lexiguide-owner", learner) != learner:
                deny()
            authorize(db, actor, "read", learner, "reading", now)
            authorize(db, actor, "summary", learner, "evaluation", now)
            params = request.query_params
            try:
                start, end = (
                    date.fromisoformat(params.get(key, today.isoformat())) for key in ("from", "to")
                )
                if (
                    set(params) - {"from", "to"}
                    or len(params.multi_items()) != len(params)
                    or (end - start).days not in range(366)
                    or end > today
                ):
                    raise ValueError
            except (ValueError, OverflowError):
                raise ApiError(400, "BAD_WINDOW", "Choose a valid date range.") from None
            return learner_summary(
                db, learner, now, start, end, response_cutoff=now - pilot.settings.retention_days * DAY_MS
            )

    return router
