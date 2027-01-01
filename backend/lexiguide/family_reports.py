"""Family views derive from exact, still-released classwork. No stored report or bearer link."""
import asyncio
from collections import Counter
from datetime import timedelta
from hashlib import sha256

from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse

from .access_policy import authorize, deny
from .assignments import _visible
from .consents import has_consent
from .contracts import iso_time
from .identity import principal_for
from .learning_summary import hk_day
from .pack_catalog import resolve_pack
from .retention import DAY_MS


def _copy(en, zh):
    return {"en": en, "zh": zh}


SCENES = {
    "journey": _copy("On the way home, read a sign together and ask which words show where to go.",
                     "放學路上一起讀路牌，找出指示方向的字眼。"),
    "meal": _copy("Over dinner, share a short story and take turns finding clues about how someone felt.",
                  "吃飯時輪流講個小故事，找出反映人物心情的線索。"),
    "shopping": _copy("At the shop, compare two labels and find the words that explain the difference.",
                      "買東西時比較兩張標籤，找出說明分別的字眼。"),
}
PROMPTS = {
    "explicit-evidence": _copy("Which words in the story helped you decide?", "故事入面邊幾個字幫你揀到呢句呀？"),
    "context-meaning": _copy("What do the words nearby tell you about this new word?", "睇埋前後嗰幾個字，你估呢個生字係咩意思呀？"),
    "inference": _copy("Which clues helped you work that out?", "你搵到邊啲線索，先至咁諗呀？"),
}
DIFFICULTIES = {
    "explicit-evidence": _copy("Finding the exact line took a hint or another try.",
                               "找出直接說明答案的句子時，曾用提示或再試一次。"),
    "context-meaning": _copy("Working out a word from nearby clues took a hint or another try.",
                            "從上文下理理解詞義時，曾用提示或再試一次。"),
    "inference": _copy("Putting clues together took a hint or another try.", "結合線索作推斷時，曾用提示或再試一次。"),
}


def erase_family_records(db, learner):
    db.execute("DELETE FROM assignment_shares WHERE learner_id=?", (learner,))
    db.execute("DELETE FROM family_release_revisions WHERE learner_id=?", (learner,))


def cleanup_family_records(db, now, days):
    # Removing a binding invalidates its frozen shares, even if the same user returns later.
    # A pre-upgrade snapshot still runs retention on a schema-021 copy.
    if db.execute("SELECT 1 FROM schema_migrations WHERE version=22").fetchone():
        db.execute("""DELETE FROM personal_reading_shares WHERE (attempt_id,guardian_id) NOT IN
            (SELECT attempt_id,guardian_id FROM active_reading_shares)""")
    db.execute("""DELETE FROM assignment_shares AS h WHERE shared_ms<? OR NOT EXISTS (
        SELECT 1 FROM guardians g WHERE g.guardian_id=h.guardian_id AND g.learner_id=h.learner_id
        AND g.revoked_ms IS NULL AND g.granted_ms<=h.shared_ms)""", (now - days * DAY_MS,))


def restore_family_records(db, now):
    db.execute("""DELETE FROM main.personal_reading_shares WHERE (attempt_id,guardian_id,granted_ms) NOT IN
        (SELECT attempt_id,guardian_id,granted_ms FROM live.active_reading_shares)""")
    # A publication made again with different selections is not the original grant.
    keys = "assignment_id,learner_id,version,guardian_id"
    db.execute(f"""DELETE FROM main.assignment_shares WHERE ({keys}) IN (
        SELECT {keys} FROM (SELECT * FROM main.assignment_shares EXCEPT SELECT * FROM live.assignment_shares))""")
    db.execute("""DELETE FROM main.assignment_shares WHERE (assignment_id,learner_id,version) IN (
        SELECT assignment_id,learner_id,version FROM (
            SELECT * FROM main.family_release_revisions EXCEPT SELECT * FROM live.family_release_revisions))""")
    # A backup can predate the first publication. Carry the live revision
    # forward without copying any grants or recreating an absent submission.
    db.execute("""INSERT INTO main.family_release_revisions
        SELECT r.* FROM live.family_release_revisions r
        JOIN main.assignment_submissions USING (assignment_id,learner_id,version) WHERE true
        ON CONFLICT (assignment_id,learner_id,version) DO UPDATE SET revision=max(revision,excluded.revision)""")


async def watch_releases(request, project):
    """Conditional GET waits briefly, rechecking the live session, consent and roster on every wake."""
    pilot, reading = request.app.state.pilot, request.app.state.reading
    previous = request.headers.get("if-none-match")
    loop = asyncio.get_running_loop()
    deadline = loop.time() + 15
    while True:
        changed = reading.changed
        with pilot.transaction() as db:
            actor = principal_for(request, db)
            result = project(db, actor, pilot.now_ms(), pilot.settings.retention_days)
            response = JSONResponse(result)
            etag = '"' + sha256(response.body).hexdigest() + '"'
            response.headers["ETag"] = etag
            if previous != etag:
                return response
            remaining = deadline - loop.time()
            if remaining <= 0:
                return Response(status_code=304, headers={"ETag": etag})
        # Offline roster changes and consent expiry produce no reading event.
        if await request.is_disconnected():
            return Response(status_code=204)
        try:
            await asyncio.wait_for(changed.wait(), min(remaining, 1))
        except TimeoutError:
            pass


def _releases(db, actor, learner, now, days):
    guardian = actor.user_id if "guardian" in actor.roles else None
    authorize(db, actor, "shared" if guardian else "report", learner, "reading", now)
    if not has_consent(db, learner, "evaluation", now):
        deny()
    cutoff = now - days * DAY_MS
    # A new guardian does not inherit old releases. Preview the union of releases
    # still visible to at least one current guardian, scoped to the teacher's classes.
    rows = db.execute("""SELECT a.class_id, a.title, a.pack_version, s.assignment_id, s.version,
               s.submitted_ms, s.attempt_id, s.reading_version, h.example_number, h.with_words, h.home_scene
        FROM assignment_shares h
        JOIN assignment_submissions s USING(assignment_id, learner_id, version)
        JOIN assignments a ON a.id=s.assignment_id
        JOIN attempts t ON t.id=s.attempt_id AND t.pack=a.pack_version
        JOIN attempt_context c ON c.attempt_id=t.id AND c.learner_id=s.learner_id
            AND c.assignment_id=s.assignment_id AND c.pack_version=a.pack_version AND c.source='reading'
        JOIN guardians g ON g.guardian_id=h.guardian_id AND g.learner_id=h.learner_id
        JOIN users u ON u.id=g.guardian_id AND u.active=1 AND u.role='guardian'
        WHERE h.learner_id=? AND (? IS NULL OR h.guardian_id=?) AND u.school_id=?
            AND g.granted_ms<=h.shared_ms AND g.revoked_ms IS NULL AND h.shared_ms BETWEEN ? AND ?
            AND s.submitted_ms BETWEEN ? AND ? AND t.updated>=?
        ORDER BY s.submitted_ms DESC, s.assignment_id, s.version DESC, h.shared_ms DESC, h.guardian_id""",
        (learner, guardian, guardian, actor.school_id, cutoff, now, cutoff, now, iso_time(cutoff)))
    seen = set()
    for row in rows:
        key = (row["assignment_id"], row["version"])
        if key not in seen and _visible(db, actor, row["class_id"], learner, now):
            seen.add(key)
            yield row


def _item(row):
    # No user-entered answers or comments, sentence IDs, or links. The classroom
    # retains a separate, explicit grant to see the submitted work and feedback.
    pack = resolve_pack(row["pack_version"])
    number = row["example_number"]
    example = None
    if number and 1 <= number <= len(pack.questions):
        question = pack.questions[number - 1]
        example = {"number": number, "question": dict(question["ask"]), "prompt": dict(question["rephrase"])}
    words = [{"term": word["term"], "meaning": _copy(word["meaning"], word["chinese"])}
             for word in pack.glosses.values()] if row["with_words"] else []
    return {"title": row["title"], "version": row["version"], "submitted": hk_day(row["submitted_ms"]).isoformat(),
            "example": example, "words": words,
            "suggestion": SCENES.get(row["home_scene"])}


def _observations(db, learner, row, now):
    # Only consented practice receipts through this submission. Never reconstruct
    # missing evaluation data from the raw text or a later attempt.
    return db.execute("""SELECT skill_id, question_id,
            MAX(kind='hint' OR outcome_code IN ('retry','skipped')) AS needed_help
        FROM learning_facts WHERE learner_id=? AND source='reading' AND purpose='practice'
            AND stream_id=? AND activity_id=? AND pack_version=? AND seq<=? AND expires_ms>=?
        GROUP BY skill_id, question_id HAVING MAX(kind='next')=1 ORDER BY MIN(seq)""",
        (learner, row["attempt_id"], row["assignment_id"], row["pack_version"], row["reading_version"], now))


def family_week(db, actor, learner, now, days):
    end = hk_day(now)
    start = end - timedelta(days=6)
    previous = start - timedelta(days=7)
    items, seen = [], set()
    skills, difficulties = Counter(), Counter()
    earlier, earlier_help = Counter(), Counter()
    current_count = prior_count = 0
    for row in _releases(db, actor, learner, now, days):
        submitted = hk_day(row["submitted_ms"])
        if submitted < previous:
            continue
        if submitted >= start:
            items.append(_item(row))
        # Display every approved version. Count only the most recent release of
        # each assignment, so resubmitting the same reading creates no new activity.
        if row["assignment_id"] in seen:
            continue
        seen.add(row["assignment_id"])
        if submitted < start:
            prior_count += 1
            counts, help_counts = earlier, earlier_help
        else:
            current_count += 1
            counts, help_counts = skills, difficulties
        for fact in _observations(db, learner, row, now):
            skill = fact["skill_id"]
            counts[skill] += 1
            if fact["needed_help"]:
                help_counts[skill] += 1
    coverage = {"from": start.isoformat(), "to": end.isoformat(), "assignments": current_count,
                "previousAssignments": prior_count, "questions": sum(skills.values())}
    summary, prompt = None, None
    if items:
        change = None
        if prior_count:
            change = _copy(f"Of the shared assignments, {current_count} were submitted in the last seven days "
                           f"and {prior_count} in the previous seven.",
                           f"最近七天提交並已分享的作業有 {current_count} 份，前七天有 {prior_count} 份。")
        focus = (difficulties or skills).most_common(1)
        skill = focus[0][0] if focus else "explicit-evidence"
        summary = {"change": change, "difficulty": DIFFICULTIES.get(skill) if difficulties else None}
        prompt = PROMPTS.get(skill, PROMPTS["explicit-evidence"])
    # A missing skill has no observations. Never turn it into a zero score.
    def totals(counts, needed):
        return {key: {"questions": count, "withHelp": needed[key]}
                for key, count in counts.items() if key in PROMPTS}

    return {"summary": summary, "coverage": coverage, "homePrompt": prompt, "releasedItems": items,
            "skills": {"current": totals(skills, difficulties), "previous": totals(earlier, earlier_help)}}


def family_reports_router():
    router = APIRouter()

    @router.get("/api/pilot/children/{learner}/week")
    async def week(learner: str, request: Request):
        return await watch_releases(request, lambda db, actor, now, days: family_week(db, actor, learner, now, days))

    return router
