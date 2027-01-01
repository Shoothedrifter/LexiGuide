"""An isolated, fictional classroom. Each link grants one role in one room."""
import json
import sqlite3
import time
from contextlib import closing
from datetime import date
from itertools import groupby
from pathlib import Path
from uuid import UUID, uuid4

from fastapi import APIRouter, Request

from .city_lesson import CHECK_SENTENCES, CHECK_TITLE
from .errors import ApiError
from .retention import DAY_MS, is_expired, now_ms
from .pack_catalog import practice_versions
from .reading_lessons import CITY, LESSONS

PUPILS = {"robin": "Robin", "kit": "Kit"}
KINDS = ("reading", "writing", "words", "check")
EMAIL_TASK = "seed-swap-email.v1"


def invalid(message="Invalid classroom action."):
    raise ApiError(400, "BAD_REQUEST", message)


def forbidden():
    raise ApiError(403, "FORBIDDEN", "This classroom link does not allow that action.")


def field(data, name, limit=500):
    value = data.get(name)
    if not isinstance(value, str) or not value.strip() or len(value) > limit:
        invalid("Please check the " + name + " field.")
    return value.strip()


class DemoClassrooms:
    def __init__(self, directory, retention_days, *, clock=None):
        self.path = Path(directory) / "sessions" / "demo-classrooms.sqlite3"
        self.clock = clock or now_ms
        self.retention_days = retention_days
        if type(retention_days) is not int or retention_days < 0:
            raise ValueError("retention_days")

    def _expire(self, db):
        # Existing rooms store fractional Unix seconds.
        if self.retention_days:
            cutoff = (self.clock() - self.retention_days * DAY_MS) / 1000
            db.execute("DELETE FROM rooms WHERE touched < ?", (cutoff,))

    def cleanup(self):
        with closing(self.connect()) as db, db:
            self._expire(db)

    def initialize(self):
        self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with closing(self.connect()) as db, db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY, state TEXT NOT NULL, touched REAL NOT NULL);
                CREATE TABLE IF NOT EXISTS roles(token TEXT PRIMARY KEY, room TEXT REFERENCES rooms(id) ON DELETE CASCADE,
                    role TEXT NOT NULL, pupil TEXT);
                CREATE TABLE IF NOT EXISTS receipts(token TEXT REFERENCES roles(token) ON DELETE CASCADE,
                    request TEXT, payload TEXT NOT NULL, PRIMARY KEY(token, request));
            """)
            self._expire(db)

    def connect(self):
        db = sqlite3.connect(self.path)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        return db

    def create(self):
        room = str(uuid4())
        links = []
        with closing(self.connect()) as db, db:
            self._expire(db)
            db.execute("INSERT INTO rooms VALUES (?,?,?)", (room, json.dumps({"work": [], "notes": {}, "materials": [], "rubrics": []}), self.clock() / 1000))
            for role, pupil in [("teacher", None), *((role, p) for p in PUPILS for role in ("student", "parent"))]:
                token = str(uuid4())
                db.execute("INSERT INTO roles VALUES (?,?,?,?)", (token, room, role, pupil))
                links.append({"role": role, "name": PUPILS.get(pupil, "Ms Lee"), "token": token})
        return {"links": links}

    def operate(self, token, command, reading):
        with closing(self.connect()) as db, db:
            if command is not None:
                db.execute("BEGIN IMMEDIATE")
            who = db.execute("SELECT * FROM roles JOIN rooms ON roles.room=rooms.id WHERE token=?",
                             (token,)).fetchone()
            if who is None or is_expired(round(who["touched"] * 1000), self.clock(), self.retention_days):
                raise ApiError(404, "NOT_FOUND", "Demo classroom unavailable.")
            state = json.loads(who["state"])
            if command is not None:
                request = field(command, "requestId", 36)
                try:
                    UUID(request)
                except ValueError:
                    invalid()
                payload = json.dumps(command, sort_keys=True)
                prior = db.execute("SELECT payload FROM receipts WHERE token=? AND request=?", (token, request)).fetchone()
                if prior and prior["payload"] != payload:
                    invalid("This request has already been used.")
                if not prior:
                    self.change(state, who, command, reading)
                    db.execute("INSERT INTO receipts VALUES (?,?,?)", (token, request, payload))
                    db.execute("UPDATE rooms SET state=?,touched=? WHERE id=?", (json.dumps(state), self.clock() / 1000, who["room"]))
            return self.project(state, who)

    def change(self, state, who, data, reading):
        action, role, pupil = data.get("action"), who["role"], who["pupil"]
        if action in ("material", "rubric"):
            if role != "teacher":
                forbidden()
            items = state.setdefault("materials" if action == "material" else "rubrics", [])
            if len(items) >= 100:
                invalid("Library limit reached.")
            items.append({"id": str(uuid4()), "title": field(data, "title", 100), "text": field(data, "text", 1000)})
            return
        if action == "publish":
            if role != "teacher":
                forbidden()
            kind = field(data, "kind")
            assignee = field(data, "pupil")
            if kind not in KINDS or assignee not in (*PUPILS, "all") or len(state["work"]) >= 100:
                invalid()
            due = field(data, "due", 10)
            try:
                date.fromisoformat(due)
            except ValueError:
                invalid("Choose a valid due date.")
            work = {"id": str(uuid4()), "title": field(data, "title", 100), "prompt": field(data, "prompt", 1000),
                    "kind": kind, "due": due, "rubric": field(data, "rubric", 500), "pupils": {}}
            if kind == "writing" and data.get("writingTask", "") != "":
                if data["writingTask"] != EMAIL_TASK:
                    invalid("Choose an available writing task.")
                work["writingTask"] = EMAIL_TASK
            if kind in ("reading", "check"):
                pack = data.get("pack", CITY.pack)
                if not isinstance(pack, str) or pack not in practice_versions() or (kind == "check" and not LESSONS[pack].has_check):
                    invalid("Choose an available reading for this activity.")
                work["pack"] = pack
            for library, source, dest in [("materials", "materialId", "material"), ("rubrics", "rubricId", "rubricSource")]:
                if data.get(source):
                    selected = next((i for i in state.get(library, []) if i["id"] == data[source]), None)
                    if not selected:
                        invalid("Classroom library item unavailable.")
                    work[dest] = selected.copy()
            for target in (PUPILS if assignee == "all" else [assignee]):
                row = {"versions": [], "feedback": "", "shared": False}
                if kind in ("reading", "check"):
                    row["attempt"] = str(uuid4())
                    row["report"] = reading.open(row["attempt"], work["pack"])["report"]
                work["pupils"][target] = row
            state["work"].append(work)
            return
        if action == "note":
            if role != "teacher":
                forbidden()
            target = field(data, "pupil")
            if target not in PUPILS:
                invalid()
            state["notes"][target] = field(data, "note", 1000)
            return
        if action == "submit" and role != "student" or action == "return" and role != "teacher":
            forbidden()
        work = next((w for w in state["work"] if w["id"] == data.get("work")), None)
        target = pupil if role == "student" else data.get("pupil")
        if not work or not isinstance(target, str) or target not in work["pupils"]:
            forbidden()
        row = work["pupils"][target]
        if action == "submit":
            if work["kind"] in ("reading", "check"):
                snapshot = reading.open(row["attempt"], work.get("pack", CITY.pack))
                finished = snapshot["check"]["finished"] if work["kind"] == "check" else bool(snapshot["completedAt"])
                if not finished:
                    invalid("Finish the reading before submitting.")
                text = "Independent question completed." if work["kind"] == "check" else "Guided reading completed."
            else:
                text = field(data, "text", 12000)
            email = work.get("writingTask") == EMAIL_TASK
            submission = {"text": text}
            if email:
                field(data, "subject", 120)
                if data["subject"].splitlines() != [data["subject"]]:
                    invalid("Use a single line for the email subject.")
                # Preserve the message as composed, including whitespace and paragraph breaks.
                submission = {"subject": data["subject"], "text": data["text"]}
            latest = row["versions"][-1] if row["versions"] else {}
            if any(latest.get(key) != value for key, value in submission.items()):
                if email and (type(data.get("expectedVersion")) is not int or data["expectedVersion"] != len(row["versions"])):
                    raise ApiError(409, "VERSION_CONFLICT", "Refresh the classroom to see the latest submission before submitting again.")
                if len(row["versions"]) >= 25:
                    invalid("Version limit reached.")
                row["versions"].append({**submission, "at": self.clock()})
                row.update(feedback="", shared=False)
        elif action == "return":
            if not row["versions"] or data.get("version") != len(row["versions"]):
                invalid("Open the current submission before returning feedback.")
            row.update(feedback=field(data, "feedback", 1000), shared=data.get("share") is True)
            row["versions"][-1].update(feedback=row["feedback"], shared=row["shared"])
        else:
            invalid()

    def project(self, state, who):
        role, pupil = who["role"], who["pupil"]
        result = {"role": role, "name": PUPILS.get(pupil, "Ms Lee"), "work": []}
        if role == "student":
            # Group this pupil's reading history without using the role link as an identifier.
            result["classroomId"] = who["room"]
        if role == "teacher":
            # The independent passage stays out of the shared student bundle.
            if CITY.has_check:
                result["checkPreview"] = {
                    "pack": CITY.pack, "title": CHECK_TITLE,
                    "content": "\n".join(" ".join(s["text"] for s in sentences)
                                     for _, sentences in groupby(CHECK_SENTENCES, key=lambda s: s["paragraph"])),
                }
            result.update(roster=PUPILS, notes=state["notes"], materials=state.get("materials", []), rubrics=state.get("rubrics", []))
        for work in state["work"]:
            item = ({k: work[k] for k in ("id", "title", "kind", "due")} if role == "parent"
                    else {k: v for k, v in work.items() if k != "pupils"})
            rows = {}
            for target, row in work["pupils"].items():
                if role != "teacher" and target != pupil:
                    continue
                versions = row["versions"]
                if role == "parent":
                    shared = next(((i + 1, v) for i, v in reversed(list(enumerate(versions)))
                                   if v.get("shared", i == len(versions) - 1 and row["shared"])), None)
                    if not shared:
                        continue
                    count, released = shared
                    rows[target] = {"version": count, "latest": {k: released[k] for k in ("text", "subject", "at") if k in released},
                                    "feedback": released.get("feedback", row["feedback"])}
                else:
                    view = {"version": len(versions), "latest": versions[-1] if versions else None,
                            "feedback": row["feedback"], "shared": row["shared"],
                            "history": [{k: v[k] for k in ("text", "subject", "at") if k in v} for v in versions[:-1]]}
                    if "attempt" in row:
                        if role == "student":
                            view["attempt"] = row["attempt"]
                        else:
                            view["report"] = row["report"]
                    rows[target] = view
            if rows:
                result["work"].append({**item, "pupils": rows})
        return result


def demo_router(read_json, limiter):
    router = APIRouter(prefix="/api/demo-classrooms")

    @router.post("")
    async def create(request: Request):
        limiter.take("create", request.state.ip)
        return request.app.state.demo.create()

    @router.api_route("/view", methods=["GET", "POST"])
    async def view(request: Request):
        token = request.headers.get("x-demo-classroom", "")
        command = await read_json(request) if request.method == "POST" else None
        return request.app.state.demo.operate(token, command, request.app.state.reading)
    return router
