"""Server-confirmed personal exercises and bounded foreground time in the pilot."""

from uuid import uuid4

from fastapi import APIRouter, Request

from .access_policy import authorize, deny
from .consents import has_consent, is_synthetic
from .contracts import is_integer, is_uuid
from .errors import ApiError
from .identity import principal_for
from .learning_summary import hk_day, midnight, reading_history
from .retention import DAY_MS

SKILLS = {
    "writing": "short-writing",
    "cards": "vocabulary",
    "practice": "word-in-context",
    "srl": "reflection",
}
CARDS = [("seed", "種子"), ("soil", "泥土"), ("shelter", "遮蔽處"), ("path", "小徑"), ("notice", "留意")]
QUESTIONS = {
    "practice": [
        (
            "The path was narrow. Only one rider could pass. What does narrow mean?",
            "哪個詞語最接近 narrow？",
            ["not wide", "very long", "quite busy"],
            "a",
        ),
        (
            "Mina paused to tie her shoe. What did she do?",
            "Mina 做了甚麼？",
            ["ran faster", "stopped briefly", "turned around"],
            "b",
        ),
    ],
    "srl": [
        (
            "Think of your last reading. What was your goal?",
            "回想上一次閱讀，你的目標是甚麼？",
            ["Find a detail · 找細節", "Explain a reason · 說明原因", "Learn a word · 學新詞"],
            None,
        ),
        (
            "Which strategy will you try next?",
            "下次想試哪種方法？",
            ["Mark a clue · 標記線索", "Read aloud · 朗讀", "Summarise · 概括大意"],
            None,
        ),
    ],
}


def _invalid():
    raise ApiError(400, "BAD_ACTIVITY", "Check the activity response.")


def _conflict():
    raise ApiError(409, "ACTIVITY_CHANGED", "Open the saved activity before continuing.")


def _owner(request, db, now, write=False, synthetic=True):
    pilot = request.app.state.pilot
    actor = principal_for(request, db)
    learner = actor.user_id
    authorize(db, actor, "write" if write else "read", learner, "reading", now)
    authorize(db, actor, "summary", learner, "evaluation", now)
    if request.headers.get("x-lexiguide-owner", learner) != learner:
        deny()
    if synthetic and not all(is_synthetic(pilot, db, learner, p) for p in ("reading", "evaluation")):
        deny()
    return learner


def open_activities(db, learner, now):
    return [
        dict(r)
        for r in db.execute(
            """SELECT id AS activityId,kind,started_ms AS startedMs
        FROM study_activities WHERE learner_id=? AND kind!='starting' AND completed_ms IS NULL
        AND expires_ms>=? AND updated_ms<=? AND EXISTS
        (SELECT 1 FROM activity_responses WHERE activity_id=study_activities.id)
        ORDER BY updated_ms DESC""",
            (learner, now, now),
        )
    ]


def due_cards(db, learner, now):
    return [
        r[0]
        for r in db.execute(
            """WITH ranked AS (
        SELECT r.word, r.due_ms, row_number() OVER (PARTITION BY r.word ORDER BY r.reviewed_ms DESC) AS n
        FROM review_receipts r JOIN study_activities a ON r.activity_id=a.id
        WHERE a.learner_id=? AND a.expires_ms>=? AND r.reviewed_ms<=?)
        SELECT word FROM ranked WHERE n=1 AND due_ms<=? ORDER BY due_ms,word""",
            (learner, now, now, now),
        )
    ]


def record_starting(db, learner, activity, data, now, days):
    if data["status"] not in ("draft", "submitted") or not data["responses"]:
        return
    if not all(has_consent(db, learner, p, now) for p in ("reading", "evaluation")):
        return
    revision = activity + "." + data["revision"]
    row = db.execute(
        """SELECT id FROM study_activities WHERE learner_id=? AND kind='starting'
        AND revision=? AND expires_ms>=?""",
        (learner, revision, now),
    ).fetchone()
    done = now if data["status"] == "submitted" else None
    if row:
        db.execute(
            """UPDATE study_activities SET completed_ms=coalesce(completed_ms,?),updated_ms=?
            WHERE id=?""",
            (done, now, row[0]),
        )
    else:
        db.execute(
            "INSERT INTO study_activities VALUES (?,?,?,?,?,?,?,?,?)",
            (str(uuid4()), learner, "starting", revision, activity, now, done, now, now + days * DAY_MS),
        )


def _current(db, learner, kind, now, days):
    return db.execute(
        """SELECT * FROM study_activities WHERE learner_id=? AND kind=? AND expires_ms>=?
        AND updated_ms BETWEEN ? AND ? AND (completed_ms IS NULL OR completed_ms>=?)
        ORDER BY started_ms DESC LIMIT 1""",
        (learner, kind, now, now - days * DAY_MS, now, midnight(hk_day(now))),
    ).fetchone()


def _round(db, learner, now, row):
    if row:
        return [
            r[0]
            for r in db.execute(
                """SELECT word FROM card_round_words WHERE activity_id=?
            ORDER BY position""",
                (row["id"],),
            )
        ]
    due = set(due_cards(db, learner, now))
    seen = {
        r[0]
        for r in db.execute(
            """SELECT word FROM review_receipts r JOIN study_activities a
        ON a.id=r.activity_id WHERE a.learner_id=? AND a.expires_ms>=?""",
            (learner, now),
        )
    }
    return [w for w, _ in CARDS if w in due or w not in seen]


def _state(db, row, kind, learner, now):
    latest = (
        db.execute(
            """SELECT seq,response FROM activity_responses WHERE activity_id=?
        ORDER BY seq DESC LIMIT 1""",
            (row["id"],),
        ).fetchone()
        if row
        else None
    )
    step = latest["seq"] if latest else 0
    result = dict(
        activityId=row["id"] if row else None,
        version=step,
        step=step,
        complete=bool(row and row["completed_ms"] is not None),
    )
    if kind == "writing":
        result["draft"] = latest["response"] if latest else ""
    elif kind == "cards":
        words = _round(db, learner, now, row)
        result["items"] = [{"word": w, "meaning": dict(CARDS)[w]} for w in words]
    else:
        result["items"] = [dict(en=en, zh=zh, options=options) for en, zh, options, _ in QUESTIONS[kind]]
        if kind == "practice" and step:
            result["correct"] = latest["response"] == QUESTIONS[kind][step - 1][3]
    return result


def _respond(pilot, db, learner, kind, data, now):
    if kind not in SKILLS:
        deny()
    if (
        not isinstance(data, dict)
        or set(data) != {"activityId", "requestId", "expectedVersion", "action", "value"}
        or not is_uuid(data["requestId"])
        or not is_integer(data["expectedVersion"], 0)
        or (data["activityId"] is not None and not is_uuid(data["activityId"]))
    ):
        _invalid()
    action, value = data["action"], data["value"]
    if not isinstance(value, str) or not isinstance(action, str):
        _invalid()
    if kind == "writing":
        if (
            action not in ("save", "submit")
            or len(value) > 1000
            or len(value.strip()) < (5 if action == "submit" else 1)
            or not all(c.isprintable() or c in "\r\n" for c in value)
        ):
            _invalid()
    elif kind == "cards":
        if action != "review" or value not in ("again", "known"):
            _invalid()
    elif action != "answer" or value not in ("a", "b", "c"):
        _invalid()
    key = data["requestId"]
    prior = db.execute(
        """SELECT r.*,a.kind FROM activity_responses r JOIN study_activities a ON a.id=r.activity_id
        WHERE a.learner_id=? AND r.request_id=?""",
        (learner, key),
    ).fetchone()
    days = pilot.settings.retention_days
    row = _current(db, learner, kind, now, days)
    if prior:
        if (
            not row
            or row["id"] != prior["activity_id"]
            or prior["seq"] != data["expectedVersion"] + 1
            or data["activityId"] != (row["id"] if prior["seq"] > 1 else None)
            or (action, value) != (prior["action"], prior["response"])
        ):
            _conflict()
        return _state(db, row, kind, learner, now)
    state = _state(db, row, kind, learner, now)
    if (
        state["complete"]
        or state["version"] != data["expectedVersion"]
        or state["activityId"] != data["activityId"]
    ):
        _conflict()
    if kind == "cards" and not state["items"]:
        _conflict()
    seq = state["version"] + 1
    aid = state["activityId"] or str(uuid4())
    if not row:
        db.execute(
            "INSERT INTO study_activities VALUES (?,?,?,?,?,?,?,?,?)",
            (
                aid,
                learner,
                kind,
                kind + ".v1",
                SKILLS[kind],
                now,
                None,
                now,
                now + pilot.settings.pilot_summary_days * DAY_MS,
            ),
        )
        if kind == "cards":
            db.executemany(
                "INSERT INTO card_round_words VALUES (?,?,?)",
                [(aid, i, r["word"]) for i, r in enumerate(state["items"])],
            )
    db.execute("INSERT INTO activity_responses VALUES (?,?,?,?,?,?)", (aid, seq, key, action, value, now))
    if kind == "cards":
        due = midnight(hk_day(now)) + (1 if value == "again" else 4) * DAY_MS
        db.execute(
            "INSERT INTO review_receipts VALUES (?,?,?,?)", (aid, state["items"][seq - 1]["word"], now, due)
        )
    done = action == "submit" if kind == "writing" else seq == len(state["items"])
    db.execute(
        "UPDATE study_activities SET updated_ms=?,completed_ms=? WHERE id=?",
        (now, now if done else None, aid),
    )
    return _state(db, _current(db, learner, kind, now, days), kind, learner, now)


def _time(pilot, db, learner, data, now):
    if not isinstance(data, dict) or data.get("mode") not in ("interaction", "playback"):
        _invalid()
    playing = data["mode"] == "playback"
    fields = {"activityId", "requestId", "mode", "startMs", "endMs"}
    if playing:
        fields.add("progressMs")
    if (
        set(data) != fields
        or not all(is_uuid(data[k]) for k in ("activityId", "requestId"))
        or not all(is_integer(data[k], 1, now) for k in ("startMs", "endMs"))
        or (playing and not is_integer(data["progressMs"], 1, DAY_MS))
    ):
        _invalid()
    start, aid = data["startMs"], data["activityId"]
    end = min(data["endMs"], start + 60000, start + data.get("progressMs", 60000))
    if start >= end or start < now - pilot.settings.retention_days * DAY_MS:
        _invalid()
    row = db.execute(
        """SELECT started_ms FROM study_activities WHERE learner_id=? AND id=?
        AND expires_ms>=?""",
        (learner, aid, now),
    ).fetchone()
    earliest = (
        row[0]
        if row
        else next((r["streams"][aid] for r in reading_history(db, learner, now) if aid in r["streams"]), None)
    )
    if earliest is None or earliest > start:
        deny()
    prior = db.execute(
        """SELECT activity_id,start_ms,end_ms FROM activity_intervals
        WHERE learner_id=? AND request_id=?""",
        (learner, data["requestId"]),
    ).fetchone()
    if prior and tuple(prior) != (aid, start, end):
        _conflict()
    if not prior:
        db.execute(
            "INSERT INTO activity_intervals VALUES (?,?,?,?,?,?)",
            (learner, data["requestId"], aid, start, end, end + pilot.settings.pilot_summary_days * DAY_MS),
        )
    return {"acceptedMs": end - start}


def erase_activities(db, learner):
    for table in ("activity_intervals", "study_activities", "reading_scopes"):
        db.execute(f"DELETE FROM {table} WHERE learner_id=?", (learner,))


def cleanup_activities(db, now, days):
    db.execute("DELETE FROM activity_responses WHERE at_ms<?", (now - days * DAY_MS,))
    db.execute("DELETE FROM study_activities WHERE expires_ms<?", (now,))
    db.execute("DELETE FROM activity_intervals WHERE expires_ms<?", (now,))
    db.execute(
        "DELETE FROM reading_scopes WHERE NOT EXISTS (SELECT 1 FROM learning_facts WHERE stream_id=reading_scopes.stream_id)"
    )


def restore_activities(db, now):
    # Never resurrect overwritten drafts, expired answers, or a removed activity.
    db.execute(
        """DELETE FROM main.study_activities WHERE updated_ms>? OR id IN
        (SELECT id FROM (SELECT * FROM main.study_activities EXCEPT SELECT * FROM live.study_activities))""",
        (now,),
    )
    db.execute("""DELETE FROM main.activity_responses AS r WHERE NOT EXISTS
        (SELECT 1 FROM live.activity_responses l WHERE l.activity_id=r.activity_id AND l.seq=r.seq AND l.request_id=r.request_id)""")
    db.execute(
        """DELETE FROM main.activity_intervals AS i WHERE end_ms>? OR NOT EXISTS
        (SELECT 1 FROM live.activity_intervals l WHERE l.learner_id=i.learner_id AND l.request_id=i.request_id)""",
        (now,),
    )


def export_activities(db, learner, now, days):
    return [
        dict(r)
        for r in db.execute(
            """SELECT a.kind,a.revision,a.id AS activityId,r.seq,r.action,r.response,r.at_ms AS atMs
        FROM activity_responses r JOIN study_activities a ON a.id=r.activity_id
        WHERE a.learner_id=? AND a.expires_ms>=? AND r.at_ms BETWEEN ? AND ? ORDER BY r.at_ms,r.seq""",
            (learner, now, now - days * DAY_MS, now),
        )
    ]


def activity_router():
    from .app import read_json

    router = APIRouter(prefix="/api/me")

    @router.get("/activities")
    async def activities(request: Request):
        pilot = request.app.state.pilot
        with pilot.transaction() as db:
            now = pilot.now_ms()
            learner = _owner(request, db, now)
            return {
                "activities": {
                    k: _state(
                        db, _current(db, learner, k, now, pilot.settings.retention_days), k, learner, now
                    )
                    for k in SKILLS
                }
            }

    @router.post("/activities/{kind}/responses")
    async def respond(kind: str, request: Request):
        pilot = request.app.state.pilot
        data = await read_json(request)
        with pilot.transaction(write=True) as db:
            now = pilot.now_ms()
            return _respond(pilot, db, _owner(request, db, now, True), kind, data, now)

    @router.post("/activity-time")
    async def track(request: Request):
        pilot = request.app.state.pilot
        data = await read_json(request)
        with pilot.transaction(write=True) as db:
            now = pilot.now_ms()
            return _time(pilot, db, _owner(request, db, now, True, False), data, now)

    return router
