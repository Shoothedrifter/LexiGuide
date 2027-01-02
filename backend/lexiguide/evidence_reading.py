"""Append-only reading attempts. Bearer links are confined to the demo store."""
import asyncio
from contextlib import closing, contextmanager
from pathlib import Path
import re
import sqlite3
import unicodedata
from uuid import uuid4

from fastapi import APIRouter, Request

from .city_lesson import CHECK_QUESTION, CHECK_SENTENCES, CHECK_TITLE, words
from .pack_catalog import practice_versions
from .reading_lessons import CITY, LESSONS
from .contracts import is_integer, is_uuid, iso_time, parse_time
from .errors import ApiError
from .learning_facts import discard_provisional_check, record_display, record_reading, tracks_displays
from .skill_progress import POLICY, apply_event, attempt_policy
from .retention import DAY_MS, is_expired, now_ms
from .reading_help import DECISIONS, LEVEL_CHANGES, POLICY_VERSION, check_result, help_state, transition

STEP_INSTRUCTIONS = {
    "evidence": words("Select one sentence in the story. Then press “Check my evidence”.",
                      "在故事中選一句，再按「核對證據」。"),
    "reason": words("Explain in your own words how your sentence answers the question. Then submit your explanation.",
                    "用自己的話說明所選句子怎樣回答問題，再按「提交解釋」。"),
}
VALUE_ACTIONS = {"pick", "reason", "gloss", "clarify", "pause-choice"}
ACTIONS = DECISIONS | VALUE_ACTIONS | {"hint", "next", "skip", "start-check", "skip-check", "translate", "frame", "listen"}


def clarification_available(kind, stage, checking, level):
    if checking or stage not in STEP_INSTRUCTIONS or level == 1:
        return False
    return kind in ("question", "step") or (kind == "word" and level >= 3)


def current_clarification(rows, question, stage, checking, level):
    # A change of step or support level closes the previous explanation, even
    # when a learner later restores that level.
    for event in reversed(rows):
        if event["action"] in LEVEL_CHANGES or event["action"] in ("pick", "reason"):
            break
        if event["action"] != "clarify":
            continue
        kind = event["value"]
        if not clarification_available(kind, stage, checking, level):
            break
        result = {"kind": kind, "seq": event["seq"]}
        # Word meanings come from the public pack. Never return sentence IDs here.
        if kind != "word":
            result["text"] = question["rephrase"] if kind == "question" else STEP_INSTRUCTIONS[stage]
        return result
    return None


def invalid(message="This action is not available here."):
    raise ApiError(400, "BAD_REQUEST", message)


def normalize_reason(text):
    normalized = unicodedata.normalize("NFKC", text).lower().strip()
    return " ".join(re.sub(r"[^\w\s]", " ", normalized).split())


def question_state(events, lesson=CITY):
    total = len(lesson.questions)
    practice_index = sum(e["action"] == "next" and e["question"] < total for e in events)
    probe = check_result(events, total)
    checking = probe["status"] != "not-started" and not probe["finished"]
    if not checking and practice_index == total:
        return practice_index, "done", [], [], 0
    index = total if checking else practice_index
    rows = [event for event in events if event["question"] == index]
    picks = [row for row in rows if row["action"] == "pick"]
    reasons = [row for row in rows if row["action"] == "reason"]
    hints = sum(row["action"] == "hint" for row in rows)
    stage = "evidence"
    if any(row["outcome"] in ("accepted", "review", "skipped") for row in rows):
        stage = "resolved"
    elif any(row["outcome"] == "matched" for row in picks):
        stage = "reason"
    return index, stage, picks, reasons, hints


def assess(action, value, events, lesson=CITY, policy=None):
    total = len(lesson.questions)
    index, stage, picks, reasons, hints = question_state(events, lesson)
    help = policy or help_state(events, index, stage, total)
    level = help["level"]
    if action == "start-check" and lesson.has_check and stage in ("evidence", "done") and check_result(events, total)["status"] == "not-started":
        return f"{level}>1"
    if stage == "done":
        invalid()
    checking = index == total
    question = CHECK_QUESTION if checking else lesson.questions[index]
    sentences = CHECK_SENTENCES if checking else lesson.sentences
    if action == "skip-check" and checking and stage != "resolved":
        return "left-check"
    if action in DECISIONS:
        if action == "use-help" and checking and help["independent"] and stage != "resolved":
            target = min(3, help.get("ceiling", 4))
            if target == 1:
                invalid()
            return f"1>{target}"
        if help["independent"] or help.get("locked"):
            invalid()
        if action == "undo" and help["undo"] is not None:
            return f"{level}>{help['undo']}"
        if action in ("accept", "keep") and help["suggestion"]:
            return f"{level}>{help['suggestion']['target']}"
        if action in ("more", "less"):
            target = level + (1 if action == "more" else -1)
            if 1 <= target <= help.get("ceiling", 4):
                return f"{level}>{target}"
        invalid()
    if action == "gloss" and not checking and level >= 3 and value in lesson.glosses:
        return "word-opened"
    if action == "clarify" and clarification_available(value, stage, checking, level):
        return stage
    if action == "pause-choice" and not checking and level > 1 and value in ("thinking", "help"):
        if stage == "reason" or (stage == "evidence" and hints < help["hintLimit"]):
            return stage
    if action == "listen" and help["listen"]:
        return "listened"
    if action == "translate" and help["chinese"]:
        return "translated"
    if action == "frame" and help["frame"] and stage == "reason":
        return "frame-shown"
    if action == "hint" and stage == "evidence" and hints < help["hintLimit"]:
        return str(hints + 1)
    if action == "pick" and stage == "evidence" and any(s["id"] == value for s in sentences):
        return "matched" if value in question["evidence"] else "retry"
    if action == "reason" and stage == "reason" and value.strip():
        from .measurement import reason_verdict
        if reason_verdict(question, value) == "accepted":
            return "accepted"
        return "review" if reasons else "revise"
    if action == "skip" and not help["independent"] and stage == "evidence" and len(picks) >= 2:
        return "skipped"
    if action == "next" and stage == "resolved":
        return "next"
    invalid()


def reviewed_questions(events, lesson=CITY):
    completed = [e["question"] for e in events if e["action"] == "next" and e["question"] < len(lesson.questions)]
    answers = []
    for number in completed:
        rows = [e for e in events if e["question"] == number]
        pick = next((e["value"] for e in reversed(rows) if e["action"] == "pick"), None)
        reason = next((e["value"] for e in reversed(rows) if e["action"] == "reason"), "")
        answers.append({"number": number + 1, "question": lesson.questions[number]["ask"]["en"],
                        "sentence": next((s["text"] for s in lesson.sentences if s["id"] == pick), ""),
                        "reason": reason, "hints": sum(e["action"] == "hint" for e in rows)})
    return answers


def snapshot(events, report, lesson=CITY, *, policy=None):
    total = len(lesson.questions)
    index, stage, picks, reasons, hints = question_state(events, lesson)
    probe = check_result(events, total)
    checking = index == total and stage != "done"
    question = None
    if stage != "done":
        question = CHECK_QUESTION if checking else lesson.questions[index]
    policy = policy or help_state(events, index, stage, total)
    rows = [e for e in events if e["question"] == index] if question else []
    # Content can be shown again at a permitted level, but never leaks via the
    # exam snapshot, even if the learner used it before changing level.
    translated = policy["chinese"] and (policy["level"] == 4 or any(e["action"] == "translate" for e in rows))
    ask = {"en": question["ask"]["en"]} if question else None
    if ask and translated:
        ask["zh"] = question["ask"]["zh"]
    frame = None
    if stage == "reason" and policy["frame"] and any(e["action"] == "frame" for e in rows):
        frame = words('The words “…” show … because …', '「……」顯示……，因為……')
    feedback = next((e["outcome"] for e in reversed(rows) if e["action"] in ("reason", "pick", "skip")), None)
    completed_at = next((e["at"] for e in events if e["question"] == total - 1 and e["action"] == "next"), None)
    return {"pack": lesson.pack, "title": CHECK_TITLE if checking else lesson.title,
            "clarification": current_clarification(rows, question, stage, checking, policy["level"]),
            "sentences": CHECK_SENTENCES if checking else lesson.sentences, "help": policy,
            "checkAvailable": lesson.has_check, "check": probe, "checking": checking, "frame": frame,
            "version": len(events), "report": report, "stage": stage, "index": index, "total": total,
            "completedAt": completed_at, "question": ask,
            "reviewed": reviewed_questions(events, lesson) if not checking and policy["level"] != 1 else [],
            "offeredHint": question["hints"][0] if question and policy["level"] == 4 and not hints and stage == "evidence" else None,
            "hints": question["hints"][:min(hints, policy["hintLimit"])] if question else [], "hintLimit": policy["hintLimit"],
            "picks": [{"id": e["value"], "matched": e["outcome"] == "matched"} for e in picks],
            "reason": reasons[-1]["value"] if reasons else "", "outcome": feedback}


def report_events(events, lesson=CITY):
    """Attach automatic previews and support suggestions to the action that triggered them."""
    total = len(lesson.questions)
    projected = []
    previewed = set()
    past_preview = set()
    retries = [0] * total
    practice_level = 3
    for i, e in enumerate(events):
        row = {key: e[key] for key in ("seq", "question", "action", "value", "outcome", "at")}
        q = e["question"]
        target = None
        if e["action"] in LEVEL_CHANGES:
            level = transition(e)[1]
            if q < total:
                practice_level = level
            if level == 4:
                target = q
        elif e["action"] == "next" and q < total - 1 and practice_level == 4:
            target = q + 1
        if e["action"] == "hint" or e["outcome"] in ("matched", "skipped"):
            past_preview.add(q)
        if target is not None and target not in past_preview and target not in previewed:
            row["offeredOn"] = target
            previewed.add(target)
        if q < total:
            if e["outcome"] == "retry":
                retries[q] += 1
            if (e["outcome"] == "retry" and retries[q] == 2
                    or e["action"] == "hint" and e["outcome"] == "3"
                    or e["outcome"] == "accepted"):
                stage = "resolved" if e["outcome"] == "accepted" else "evidence"
                suggestion = help_state(events[:i + 1], q, stage, total)["suggestion"]
                if suggestion and suggestion != help_state(events[:i], q, stage, total)["suggestion"]:
                    row["suggestion"] = suggestion
        projected.append(row)
    return projected


class ReadingStore:
    def __init__(self, directory, retention_days, *, clock=None, pilot_path=None, pilot_db=None, summary_days=None, material_days=7):
        self._pilot_db = pilot_db
        if pilot_db is not None:
            pilot_path = pilot_db.path
        self.pilot = pilot_path is not None
        self.path = Path(pilot_path) if self.pilot else Path(directory) / "sessions" / "evidence-reading.sqlite3"
        if self.pilot and (retention_days <= 0 or not summary_days or summary_days <= 0):
            raise ValueError("Pilot reading requires finite raw and summary retention.")
        self.summary_days = summary_days
        self.material_days = material_days
        self.retention_days = retention_days
        self.clock = clock or now_ms
        self.changed = asyncio.Event()

    def initialize(self):
        if self.pilot:
            # The pilot database owns migrations and has no unguarded startup path.
            self.cleanup()
            return
        self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with closing(sqlite3.connect(self.path)) as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS attempts (
                    id TEXT PRIMARY KEY, report TEXT UNIQUE NOT NULL, pack TEXT NOT NULL, updated TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS events (
                    attempt TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
                    seq INTEGER NOT NULL, request TEXT NOT NULL, question INTEGER NOT NULL,
                    action TEXT NOT NULL, value TEXT NOT NULL, outcome TEXT NOT NULL, at TEXT NOT NULL,
                    PRIMARY KEY(attempt,seq), UNIQUE(attempt,request));
            """)
        self.cleanup()

    def cleanup(self):
        if self.retention_days:
            now = self.clock()
            cutoff = iso_time(now - self.retention_days * DAY_MS)
            with self._write() as db:
                db.execute("DELETE FROM attempts WHERE updated < ?", (cutoff,))
                if self.pilot:
                    db.execute("DELETE FROM learning_facts WHERE expires_ms < ?", (now,))
                    db.execute("DELETE FROM measurement_allocations WHERE expires_ms < ?", (now,))
                    if db.execute("SELECT 1 FROM sqlite_master WHERE name='learner_profiles'").fetchone():
                        from .measurement import cleanup_probes
                        cleanup_probes(db, now, self.retention_days)
                        from .activity_log import cleanup_activities
                        cleanup_activities(db, now, self.retention_days)
                        from .extensions import cleanup_extensions
                        cleanup_extensions(db, now, self.retention_days, self.material_days)
                        from .daily_plan import cleanup_plan
                        cleanup_plan(db, now, self.retention_days)
                        from .teacher_reports import cleanup_teacher_records
                        cleanup_teacher_records(db, now, self.retention_days)
                        from .family_reports import cleanup_family_records
                        cleanup_family_records(db, now, self.retention_days)
                        from .assignments import cleanup_classwork
                        cleanup_classwork(db, now, self.retention_days)
                        from .learner_profile import cleanup_profile
                        cleanup_profile(db, now, self.retention_days)
                        db.execute("DELETE FROM skill_progress WHERE updated_ms<?", (now - self.retention_days * DAY_MS,))

    def expired(self, updated):
        return is_expired(round(parse_time(updated).timestamp() * 1000), self.clock(), self.retention_days)

    @contextmanager
    def _write(self):
        if self._pilot_db is not None:
            with self._pilot_db.transaction(write=True) as db:
                yield db
        else:
            with closing(self.connect()) as db, db:
                db.execute("BEGIN IMMEDIATE")
                yield db

    def connect(self):
        if self._pilot_db is not None:
            return self._pilot_db.connect()
        if self.pilot and self.path.is_symlink():
            raise ValueError("Pilot database cannot be a symlink")
        db = sqlite3.connect(self.path)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        if self.pilot:
            db.execute("PRAGMA secure_delete=ON")
        return db

    @staticmethod
    def events(db, attempt):
        return db.execute("SELECT * FROM events WHERE attempt=? ORDER BY seq", (attempt,)).fetchall()

    def student_snapshot(self, attempt, events, lesson, report=None, *, db=None):
        policy = None
        if self.pilot and db is not None:
            index, stage, *_ = question_state(events, lesson)
            policy = attempt_policy(db, attempt, events, lesson, index, stage, self.clock())
        result = snapshot(events, report, lesson, policy=policy)
        if self.pilot:
            result.pop("report")
            result["attemptId"] = attempt
            result["help"]["listen"] = False
            if db is not None and tracks_displays(db) and (result["offeredHint"] or result["help"]["suggestion"]):
                record_display(db, attempt, lesson, result, self.clock(), self.summary_days)
        return result

    def open(self, attempt, pack=None):
        if self.pilot:
            raise ApiError(404, "NOT_FOUND", "Reading session unavailable.")
        if pack is not None and (not isinstance(pack, str) or pack not in LESSONS):
            invalid("Unknown reading pack.")
        with self._write() as db:
            prior = db.execute("SELECT updated FROM attempts WHERE id=?", (attempt,)).fetchone()
            if prior and self.expired(prior["updated"]):
                db.execute("DELETE FROM attempts WHERE id=?", (attempt,))
            if (not prior or self.expired(prior["updated"])) and (pack or CITY.pack) not in practice_versions():
                invalid("This pack is no longer available.")
            db.execute("INSERT INTO attempts VALUES (?,?,?,?) ON CONFLICT(id) DO NOTHING",
                       (attempt, str(uuid4()), pack or CITY.pack, iso_time(self.clock())))
            row = db.execute("SELECT report, pack FROM attempts WHERE id=?", (attempt,)).fetchone()
            if pack is not None and pack != row["pack"]:
                raise ApiError(409, "PACK_CONFLICT", "This attempt belongs to a different story.")
            return snapshot(self.events(db, attempt), row["report"], LESSONS[row["pack"]])

    def submit(self, attempt, command, *, guard=None):
        """A pilot guard rejects unauthorized writes and returns whether evaluation is allowed."""
        request, version, action, value = (command.get(k) for k in ("requestId", "version", "action", "value"))
        if (not is_uuid(request) or not is_integer(version, 0) or not isinstance(action, str)
            or action not in ACTIONS or not isinstance(value, str) or len(value) > 500
            or (action not in VALUE_ACTIONS and value)):
            invalid("Invalid reading submission.")
        with self._write() as db:
            if self.pilot and guard is None:
                raise ApiError(404, "NOT_FOUND", "Reading session unavailable.")
            record_facts = self.pilot and guard(db)
            if self.pilot and not db.execute(
                "SELECT 1 FROM attempt_context WHERE attempt_id=?", (attempt,)
            ).fetchone():
                raise ApiError(404, "NOT_FOUND", "Reading session unavailable.")
            session = db.execute("SELECT report, pack, updated FROM attempts WHERE id=?", (attempt,)).fetchone()
            if not session or self.expired(session["updated"]):
                raise ApiError(404, "NOT_FOUND", "Reading session has expired.")
            if session["pack"] not in practice_versions():
                raise ApiError(409, "PACK_WITHDRAWN", "This version is read-only.")
            lesson = LESSONS[session["pack"]]
            events = self.events(db, attempt)
            prior = next((e for e in events if e["request"] == request), None)
            if prior:
                if (prior["action"], prior["value"], prior["seq"] - 1) != (action, value, version):
                    raise ApiError(409, "IDEMPOTENCY_CONFLICT", "Request already used.")
                return self.student_snapshot(attempt, events, lesson, session["report"], db=db)
            if version != len(events):
                raise ApiError(409, "VERSION_CONFLICT", "Reading changed in another window.", len(events))
            index, stage, *_ = question_state(events, lesson)
            policy = attempt_policy(db, attempt, events, lesson, index, stage, self.clock()) if self.pilot else None
            if policy and "supportVersion" in command and (not is_integer(command["supportVersion"], 0)
                    or command["supportVersion"] != policy["supportVersion"]):
                raise ApiError(409, "SUPPORT_CHANGED", "Support changed. Refresh this question.", policy["supportVersion"])
            if index == len(lesson.questions) and stage != "done" and not lesson.has_check:
                raise ApiError(409, "CHECK_WITHDRAWN", "This check is read-only.")
            if policy and action == "undo" and not policy["undo"]:
                raise ApiError(409, "SUPPORT_CHANGED", "This choice cannot be restored.", policy["supportVersion"])
            outcome = assess(action, value, events, lesson, policy)
            if action == "start-check":
                index = len(lesson.questions)
            occurred = self.clock()
            now = iso_time(occurred)
            db.execute("INSERT INTO events VALUES (?,?,?,?,?,?,?,?)",
                       (attempt, version + 1, request, index, action, value, outcome, now))
            db.execute("UPDATE attempts SET updated=? WHERE id=?", (now, attempt))
            events = self.events(db, attempt)
            if policy:
                apply_event(db, attempt, events, lesson, policy, occurred, self.retention_days)
            if record_facts:
                offered = None
                if not tracks_displays(db) and (action == "next" or action in LEVEL_CHANGES):
                    offered = report_events(events, lesson)[-1].get("offeredOn")
                record_reading(db, events, lesson, session["updated"], occurred, self.summary_days, offered, policy=policy)
            elif self.pilot and index == len(lesson.questions) and stage != "resolved":
                discard_provisional_check(db, attempt)
            result = self.student_snapshot(attempt, events, lesson, session["report"], db=db)
        self.notify()
        return result

    def notify(self):
        self.changed.set()
        self.changed = asyncio.Event()

    def report(self, token):
        if self.pilot:
            raise ApiError(404, "NOT_FOUND", "Report link unavailable.")
        with closing(self.connect()) as db:
            session = db.execute("SELECT id, pack, updated FROM attempts WHERE report=?", (token,)).fetchone()
            if not session or self.expired(session["updated"]):
                raise ApiError(404, "NOT_FOUND", "Report link unavailable.")
            events = self.events(db, session["id"])
        return self.render_report(events, LESSONS[session["pack"]])

    def pilot_report(self, db, attempt, events, lesson):
        """Use the current visibility limits and only actual, version-bound offer receipts."""
        report = self.render_report(events, lesson)
        owner = db.execute("SELECT policy_version FROM attempt_context WHERE attempt_id=?", (attempt,)).fetchone()
        report["policyVersion"] = owner[0]
        for index, question in enumerate(lesson.questions):
            policy = attempt_policy(db, attempt, events, lesson, index, "evidence", self.clock())
            if policy:
                report["questions"][index] = question["ask"] if policy["chinese"] else {"en": question["ask"]["en"]}
        previews = {}
        if owner[0] == POLICY:
            report["events"] = [{k: row[k] for k in ("seq", "question", "action", "value", "outcome", "at")}
                                for row in events]
        else:
            for event in report["events"]:
                if "offeredOn" in event:
                    previews[event["offeredOn"]] = event["seq"]
                if "suggestion" in event and attempt_policy(db, attempt, events, lesson, event["question"],
                                                           "evidence", self.clock()):
                    event.pop("suggestion")
        for row in db.execute("""SELECT * FROM support_displays WHERE attempt_id=? AND after_seq<=?
                                  ORDER BY after_seq""", (attempt, len(events))):
            if row["kind"] == "preview":
                q = row["question"]
                previews[q] = min(previews.get(q, row["after_seq"]), row["after_seq"])
            elif owner[0] == POLICY and row["after_seq"] and not attempt_policy(db, attempt, events, lesson,
                    row["question"], "evidence", self.clock())["locked"]:
                report["events"][row["after_seq"]-1]["suggestion"] = {"target":row["target"], "reason":row["kind"]}
        report["previews"] = [{"question": q, "after": seq} for q, seq in sorted(previews.items())]
        return report

    @staticmethod
    def render_report(events, lesson):
        probe = check_result(events, len(lesson.questions))
        started = probe["status"] != "not-started"
        # The learner can open this link too. Keep the check in English and
        # apply the practice policy independently, even while a check is open.
        total = len(lesson.questions)
        practice = [e for e in events if e["question"] < total]
        index, stage, *_ = question_state(practice, lesson)
        bilingual = help_state(practice, index, stage, total)["chinese"]
        questions = [q["ask"] if bilingual else {"en": q["ask"]["en"]} for q in lesson.questions]
        if started:
            questions.append({"en": CHECK_QUESTION["ask"]["en"]})
        return {"policyVersion": POLICY_VERSION, "pack": lesson.pack, "title": lesson.title, "checkTitle": CHECK_TITLE if lesson.has_check or started else None, "version": len(events), "check": probe, "practiceTotal": len(lesson.questions),
                "sentences": lesson.sentences + (CHECK_SENTENCES if started else []),
                "questions": questions,
                "events": report_events(events, lesson)}


def reading_router(read_json, limiter):
    router = APIRouter(prefix="/api/evidence-reading")

    @router.post("/open")
    async def open_attempt(request: Request):
        data = await read_json(request)
        if not is_uuid(data.get("attempt")):
            invalid()
        limiter.take("create", request.state.ip)
        return request.app.state.reading.open(data["attempt"], data.get("pack"))

    @router.post("/{attempt}/actions")
    async def act(attempt: str, request: Request):
        if not is_uuid(attempt):
            invalid()
        return request.app.state.reading.submit(attempt, await read_json(request))

    @router.get("/reports/{token}")
    async def report(token: str, request: Request, after: int = -1):
        store = request.app.state.reading
        # Hold a quiet connection until a commit, so an idle teacher view does not exhaust rate limits.
        deadline = asyncio.get_running_loop().time() + 15
        while True:
            changed = store.changed
            result = store.report(token)
            if result["version"] != after:
                return result
            # The HTTP middleware schedules receive() asynchronously. A non-blocking
            # is_disconnected() probe can miss the disconnect on every attempt.
            async def wait_for_close():
                while (await request.receive())["type"] != "http.disconnect":
                    pass

            update = asyncio.create_task(changed.wait())
            leave = asyncio.create_task(wait_for_close())
            try:
                done, _ = await asyncio.wait(
                    (update, leave), timeout=max(0, deadline - asyncio.get_running_loop().time()),
                    return_when=asyncio.FIRST_COMPLETED,
                )
                if leave in done:
                    leave.result()
                if update not in done or leave in done:
                    return {"version": after}
            finally:
                update.cancel()
                leave.cancel()
                await asyncio.gather(update, leave, return_exceptions=True)
    return router
