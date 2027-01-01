"""One private teacher/guardian channel per current learner, classroom and grant generation."""

from hashlib import sha256
import json

from fastapi import APIRouter, Request

from .access_policy import deny
from .contracts import is_integer, is_uuid
from .errors import ApiError
from .extensions import eligible, require_extension
from .teacher_drafts import TEMPLATES, draft


def invalid():
    raise ApiError(400, "INVALID", "Check the message details.")


def conflict():
    raise ApiError(409, "CONFLICT", "Refresh before continuing.")


def _contacts(db, pilot, p):
    now = pilot.now_ms()
    rows = db.execute(
        """SELECT c.id, st.id, t.id, g.id, a.granted_ms,b.granted_ms,k.granted_ms
        FROM classrooms c JOIN memberships a ON c.id=a.class_id JOIN memberships b ON c.id=b.class_id
        JOIN users st ON st.id=a.user_id AND st.role='student' AND st.school_id=c.school_id AND st.active=1
        JOIN users t ON t.id=b.user_id AND t.role='teacher' AND t.school_id=c.school_id AND t.active=1
        JOIN guardians k ON k.learner_id=st.id
        JOIN users g ON g.id=k.guardian_id AND g.role='guardian' AND g.school_id=c.school_id AND g.active=1
        WHERE c.school_id=? AND ? IN (t.id,g.id) AND a.revoked_ms IS NULL AND b.revoked_ms IS NULL
        AND k.revoked_ms IS NULL AND max(a.granted_ms,b.granted_ms,k.granted_ms)<=?
        ORDER BY c.id,st.id,t.id,g.id""",
        (p.school_id, p.user_id, now),
    )
    for row in rows:
        room, learner, teacher, guardian = row[:4]
        if not eligible(pilot, db, learner):
            continue
        grants = [
            r[0]
            for r in db.execute(
                """SELECT id FROM consents WHERE learner_id=?
            AND purpose IN ('reading','evaluation') AND revoked_ms IS NULL
            AND granted_ms<=? AND expires_ms>? ORDER BY id""",
                (learner, now, now),
            )
        ]
        # Rebinding the same IDs is a new conversation. This identifier is never an access credential.
        key = sha256(json.dumps([*row, *grants]).encode()).hexdigest()
        yield dict(
            id=key, classId=room, learnerId=learner, contact=teacher if guardian == p.user_id else guardian
        )


def _contact(db, pilot, p, key):
    for item in _contacts(db, pilot, p):
        if item["id"] == key:
            return item
    deny()


def _view(db, p, contact, cutoff):
    key = contact["id"]
    rows = db.execute(
        """SELECT id,sender,topic,body,created_ms,read_ms FROM em_messages
        WHERE thread=? AND created_ms>=? ORDER BY id""",
        (key, cutoff),
    )
    messages = [
        dict(id=r[0], mine=r[1] == p.user_id, topic=r[2], text=r[3], at=r[4], read=r[5] is not None)
        for r in rows
    ]
    note = db.execute(
        "SELECT body,version FROM em_notes WHERE thread=? AND author=? AND updated_ms>=?", (key, p.user_id, cutoff)
    ).fetchone()
    return dict(
        **contact,
        messages=messages,
        unread=sum(not m["mine"] and not m["read"] for m in messages),
        needsReply=bool(messages and not messages[-1]["mine"]),
        note={"text": note[0] if note else "", "version": note[1] if note else 0},
    )


def router():
    from .app import read_json

    routes = APIRouter(prefix="/api/pilot")

    @routes.get("/threads")
    async def index(request: Request):
        pilot = request.app.state.pilot
        with pilot.transaction() as db:
            p = require_extension(request, db, "messages")
            cutoff = db.preview_cutoff(pilot.now_ms())
            return {"threads": [_view(db, p, c, cutoff) for c in _contacts(db, pilot, p)]}

    @routes.post("/threads/{key}/messages")
    async def send(key: str, request: Request):
        pilot = request.app.state.pilot
        data = await read_json(request)
        with pilot.transaction(write=True) as db:
            p = require_extension(request, db, "messages")
            cleanup(db, db.preview_cutoff(pilot.now_ms()))
            c = _contact(db, pilot, p, key)
            if (
                set(data) != {"text", "requestId", "topic", "confirmed"}
                or data["confirmed"] is not True
                or not is_uuid(data["requestId"])
                or data["topic"] not in ("reading", "homework", "meeting")
                or not isinstance(data["text"], str)
                or not 1 <= len(data["text"].strip()) <= 1500
            ):
                invalid()
            body = data["text"].strip()
            old = db.execute(
                "SELECT id,thread,topic,body FROM em_messages WHERE sender=? AND request_id=?",
                (p.user_id, data["requestId"]),
            ).fetchone()
            if old:
                if old[1:] != (key, data["topic"], body):
                    conflict()
                return {"id": old[0]}
            message = db.execute(
                """INSERT INTO em_messages(learner,thread,sender,request_id,topic,body,created_ms)
                VALUES(?,?,?,?,?,?,?)""",
                (c["learnerId"], key, p.user_id, data["requestId"], data["topic"], body, pilot.now_ms()),
            )
            return {"id": message.lastrowid}

    @routes.post("/threads/{key}/read")
    async def mark(key: str, request: Request):
        pilot = request.app.state.pilot
        data = await read_json(request)
        with pilot.transaction(write=True) as db:
            p = require_extension(request, db, "messages")
            cleanup(db, db.preview_cutoff(pilot.now_ms()))
            _contact(db, pilot, p, key)
            if (
                set(data) != {"through"}
                or not is_integer(data["through"])
                or not 0 < data["through"] < 2**63
                or not db.execute(
                    "SELECT 1 FROM em_messages WHERE thread=? AND id=?", (key, data["through"])
                ).fetchone()
            ):
                invalid()
            db.execute(
                "UPDATE em_messages SET read_ms=? WHERE thread=? AND sender!=? AND read_ms IS NULL AND id<=?",
                (pilot.now_ms(), key, p.user_id, data["through"]),
            )
            return {"read": True}

    @routes.put("/threads/{key}/note")
    async def note(key: str, request: Request):
        pilot = request.app.state.pilot
        data = await read_json(request)
        with pilot.transaction(write=True) as db:
            p = require_extension(request, db, "messages")
            cleanup(db, db.preview_cutoff(pilot.now_ms()))
            c = _contact(db, pilot, p, key)
            if (
                set(data) != {"text", "expectedVersion"}
                or not isinstance(data["text"], str)
                or len(data["text"]) > 2000
                or not is_integer(data["expectedVersion"])
            ):
                invalid()
            prior = db.execute(
                "SELECT version FROM em_notes WHERE thread=? AND author=?", (key, p.user_id)
            ).fetchone()
            if (prior[0] if prior else 0) != data["expectedVersion"]:
                conflict()
            version = data["expectedVersion"] + 1
            db.execute(
                "INSERT OR REPLACE INTO em_notes VALUES(?,?,?,?,?,?)",
                (key, p.user_id, c["learnerId"], data["text"], version, pilot.now_ms()),
            )
            return {"version": version, "text": data["text"]}

    @routes.post("/teacher-drafts")
    async def prepare(request: Request):
        pilot = request.app.state.pilot
        data = await read_json(request)
        with pilot.transaction() as db:
            p = require_extension(request, db, "messages")
            if "teacher" not in p.roles:
                deny()
            if (
                set(data) != {"threadId", "kind", "lang"}
                or data["lang"] not in ("en", "zh")
                or data["kind"] not in ("facts", *TEMPLATES)
            ):
                invalid()
            c = _contact(db, pilot, p, data["threadId"])
            return draft(pilot, db, p, c["classId"], data["kind"], data["lang"])

    return routes


def export(db, learner, now):
    # Neither adult's correspondence nor their notes belong in a student's download.
    return None


def erase(db, learner):
    db.execute("DELETE FROM em_notes WHERE learner=?", (learner,))
    db.execute("DELETE FROM em_messages WHERE learner=?", (learner,))


def cleanup(db, cutoff):
    db.execute("DELETE FROM em_notes WHERE updated_ms<?", (cutoff,))
    db.execute("DELETE FROM em_messages WHERE created_ms<?", (cutoff,))
