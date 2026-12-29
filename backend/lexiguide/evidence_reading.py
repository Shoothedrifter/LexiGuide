"""Isolated reading demonstrations with an append-only record and read-only report links."""
import asyncio
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path
import re
import sqlite3
import unicodedata
from uuid import uuid4

from fastapi import APIRouter, Request

from .city_lesson import PACK_ID, QUESTIONS, SENTENCES, SENTENCE_IDS, TITLE
from .contracts import is_integer, is_uuid, iso_time
from .errors import ApiError


def invalid(message="This action is not available here."):
    raise ApiError(400, "BAD_REQUEST", message)


def normalize_reason(text):
    normalized = unicodedata.normalize("NFKC", text).lower().strip()
    return " ".join(re.sub(r"[^\w\s]", " ", normalized).split())


def question_state(events):
    index = sum(event["action"] == "next" for event in events)
    rows = [event for event in events if event["question"] == index]
    picks = [row for row in rows if row["action"] == "pick"]
    reasons = [row for row in rows if row["action"] == "reason"]
    hints = sum(row["action"] == "hint" for row in rows)
    stage = "evidence"
    if index == len(QUESTIONS):
        stage = "done"
    elif any(row["outcome"] in ("accepted", "review", "skipped") for row in rows):
        stage = "resolved"
    elif any(row["outcome"] == "matched" for row in picks):
        stage = "reason"
    return index, stage, picks, reasons, hints


def assess(action, value, events):
    index, stage, picks, reasons, hints = question_state(events)
    if stage == "done":
        invalid()
    question = QUESTIONS[index]
    if action == "hint" and stage == "evidence" and hints < len(question["hints"]):
        return str(hints + 1)
    if action == "pick" and stage == "evidence" and value in SENTENCE_IDS:
        return "matched" if value in question["evidence"] else "retry"
    if action == "reason" and stage == "reason" and value.strip():
        if normalize_reason(value) in question["reasons"]:
            return "accepted"
        return "review" if reasons else "revise"
    if action == "skip" and stage == "evidence" and len(picks) >= 2:
        return "skipped"
    if action == "next" and stage == "resolved":
        return "next"
    invalid()


def snapshot(events, report):
    index, stage, picks, reasons, hints = question_state(events)
    question = QUESTIONS[index] if stage != "done" else None
    return {"pack": PACK_ID, "title": TITLE, "sentences": SENTENCES,
            "version": len(events), "report": report, "stage": stage, "index": index, "total": len(QUESTIONS),
            "completedAt": events[-1]["at"] if stage == "done" else None,
            "question": question["ask"] if question else None,
            "hints": question["hints"][:hints] if question else [], "hintLimit": 4,
            "picks": [{"id": e["value"], "matched": e["outcome"] == "matched"} for e in picks],
            "reason": reasons[-1]["value"] if reasons else "",
            "outcome": next((e["outcome"] for e in reversed(events) if e["question"] == index), None)}


class ReadingStore:
    def __init__(self, directory, retention_days):
        self.path = Path(directory) / "sessions" / "evidence-reading.sqlite3"
        self.retention_days = retention_days
        self.changed = asyncio.Event()

    def initialize(self):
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
            cutoff = iso_time(datetime.now(timezone.utc) - timedelta(days=self.retention_days))
            with closing(self.connect()) as db, db:
                db.execute("DELETE FROM attempts WHERE updated < ?", (cutoff,))

    def connect(self):
        db = sqlite3.connect(self.path)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        return db

    @staticmethod
    def events(db, attempt):
        return db.execute("SELECT * FROM events WHERE attempt=? ORDER BY seq", (attempt,)).fetchall()

    def open(self, attempt):
        with closing(self.connect()) as db, db:
            db.execute("INSERT INTO attempts VALUES (?,?,?,?) ON CONFLICT(id) DO NOTHING",
                       (attempt, str(uuid4()), PACK_ID, iso_time(datetime.now(timezone.utc))))
            report = db.execute("SELECT report FROM attempts WHERE id=?", (attempt,)).fetchone()[0]
            return snapshot(self.events(db, attempt), report)

    def submit(self, attempt, command):
        request, version, action, value = (command.get(k) for k in ("requestId", "version", "action", "value"))
        if (not is_uuid(request) or not is_integer(version, 0) or not isinstance(action, str)
            or action not in ("hint", "pick", "reason", "next", "skip")
            or not isinstance(value, str) or len(value) > 500 or (action in ("hint", "next", "skip") and value)):
            invalid("Invalid reading submission.")
        with closing(self.connect()) as db, db:
            db.execute("BEGIN IMMEDIATE")
            session = db.execute("SELECT report FROM attempts WHERE id=?", (attempt,)).fetchone()
            if not session:
                raise ApiError(404, "NOT_FOUND", "Reading session has expired.")
            events = self.events(db, attempt)
            prior = next((e for e in events if e["request"] == request), None)
            if prior:
                if (prior["action"], prior["value"], prior["seq"] - 1) != (action, value, version):
                    raise ApiError(409, "IDEMPOTENCY_CONFLICT", "Request already used.")
                return snapshot(events, session["report"])
            if version != len(events):
                raise ApiError(409, "VERSION_CONFLICT", "Reading changed in another window.", len(events))
            outcome = assess(action, value, events)
            index = question_state(events)[0]
            now = iso_time(datetime.now(timezone.utc))
            db.execute("INSERT INTO events VALUES (?,?,?,?,?,?,?,?)",
                       (attempt, version + 1, request, index, action, value, outcome, now))
            db.execute("UPDATE attempts SET updated=? WHERE id=?", (now, attempt))
            result = snapshot(self.events(db, attempt), session["report"])
        self.changed.set()
        self.changed = asyncio.Event()
        return result

    def report(self, token):
        with closing(self.connect()) as db:
            session = db.execute("SELECT id FROM attempts WHERE report=?", (token,)).fetchone()
            if not session:
                raise ApiError(404, "NOT_FOUND", "Report link unavailable.")
            events = self.events(db, session["id"])
        return {"title": TITLE, "version": len(events), "sentences": SENTENCES,
                "questions": [q["ask"] for q in QUESTIONS],
                "events": [{key: e[key] for key in ("seq", "question", "action", "value", "outcome", "at")}
                           for e in events]}


def reading_router(read_json, limiter):
    router = APIRouter(prefix="/api/evidence-reading")

    @router.post("/open")
    async def open_attempt(request: Request):
        data = await read_json(request)
        if not is_uuid(data.get("attempt")):
            invalid()
        limiter.take("create", request.state.ip)
        return request.app.state.reading.open(data["attempt"])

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
            try:
                await asyncio.wait_for(changed.wait(), max(0, deadline - asyncio.get_running_loop().time()))
            except TimeoutError:
                return {"version": after}
    return router
