"""Private two-step English practice. The class wall projects only curated artwork."""

import json
from uuid import uuid4

from fastapi import APIRouter, Request

from .access_policy import deny
from .assignments import _member
from .contracts import is_integer, is_uuid
from .errors import ApiError
from .evidence_reading import invalid
from .extensions import eligible, enabled, require_extension
from .word_reviews import missed_words, personal_sources

GOALS = (
    "meaning",
    "missed",
    "spelling",
    "syllables",
    "formation",
    "speech",
    "order",
    "prepositions",
    "evidence",
    "notice",
    "clues",
)
DESIGNS = ("kite", "sun", "leaf")
CAPTIONS = ("curious", "patient", "brave")
PHRASES = ("inspired", "thanks", "keep")


def _conflict():
    raise ApiError(409, "VERSION_CONFLICT", "Practice has changed. Refresh to see the latest version.")


def _sources(db, learner, school, now, *, saved=None):
    """The five current suggestions limit new starts only. Reauthorize each saved edition."""
    if (saved is not None and not saved) or not enabled(db, school, "words"):
        return {}
    cards = missed_words(db, learner, now=now) if saved is None else personal_sources(db, learner, now)
    sources = {}
    for card in cards:
        version = f"1.{card['cardId']}.{card['packVersion']}"
        if saved is None or version in saved:
            sources[version] = dict(
                word=card["word"], meaning=card["meaning"], sentence=card["sentence"], contentVersion=version
            )
    return sources


def _run(row):
    answers = json.loads(row["answers"])
    completed = len(answers) == 2
    rewards = [
        name
        for name, earned in (
            ("try", answers),
            ("reread", any(a["reread"] for a in answers)),
            ("explain", any(a["explanation"] for a in answers)),
            ("finish", completed),
        )
        if earned
    ]
    return dict(
        activityId=row["activity"],
        contentVersion=row["version"],
        goal=row["goal"],
        revision=row["revision"],
        progress=len(answers),
        completed=completed,
        answers=answers,
        draft=json.loads(row["draft"]) if row["draft"] else None,
        rewards=rewards,
    )


def _private(db, learner, school, now):
    missed = list(_sources(db, learner, school, now).values())
    rows = db.execute(
        "SELECT * FROM eg_runs WHERE learner_id=? AND updated_ms>=? ORDER BY rowid",
        (learner, db.preview_cutoff(now)),
    ).fetchall()
    saved = {row["version"] for row in rows if row["activity"] == "missed" and row["version"] != "1"}
    sources = _sources(db, learner, school, now, saved=saved)
    runs = []
    for row in rows:
        if row["version"] == "1":
            runs.append(_run(row))
        elif row["version"] in sources:
            runs.append(dict(_run(row), source=sources[row["version"]]))
    # The artwork contains no copied answer, source word, explanation or help data.
    showcase = [
        dict(r)
        for r in db.execute(
            """SELECT s.id,s.activity AS activityId,
        s.version AS contentVersion,s.design,s.caption FROM eg_showcase s
        JOIN eg_runs r USING(learner_id,activity,version)
        WHERE learner_id=? AND updated_ms>=? ORDER BY s.rowid""",
            (learner, db.preview_cutoff(now)),
        )
    ]
    # A student can still remove or withdraw their independent artwork after deleting a word.
    for pin in showcase:
        if pin["contentVersion"] != "1" and pin["contentVersion"] not in sources:
            pin["contentVersion"] = ""
    theme = db.execute(
        "SELECT theme FROM eg_dress WHERE learner_id=? AND updated_ms>=?", (learner, db.preview_cutoff(now))
    ).fetchone()
    return dict(
        userId=learner,
        runs=runs,
        missed=missed,
        showcase=showcase,
        theme=theme[0] if theme else "grove",
        wallEnabled=enabled(db, school, "wall"),
    )


def _play(db, key, row, data, now):
    if (
        set(data)
        != {"action", "activityId", "contentVersion", "expectedRevision", "answer", "reread", "explanation"}
        or not is_integer(data["expectedRevision"], 0)
        or type(data["reread"]) is not bool
        or any(not isinstance(data[k], str) or len(data[k]) > 300 for k in ("answer", "explanation"))
    ):
        invalid()
    item = dict(answer=data["answer"].strip(), explanation=data["explanation"].strip(), reread=data["reread"])
    checking = data["action"] == "check"
    if checking and not item["answer"]:
        invalid()
    answers, revision = (json.loads(row["answers"]), row["revision"]) if row else ([], 0)
    if data["expectedRevision"] != revision:
        # An identical retry from another device cannot advance a second step.
        if row and data["expectedRevision"] == revision - 1:
            previous = json.loads(row["draft"]) if row["draft"] else answers[-1]
            if checking == (row["draft"] is None) and previous == item:
                return
        _conflict()
    if len(answers) >= 2:
        _conflict()
    if checking:
        answers.append(item)
    db.execute(
        """INSERT INTO eg_runs VALUES (?,?,?,?,?,?,?,?)
        ON CONFLICT(learner_id,activity,version) DO UPDATE SET answers=excluded.answers,
        draft=excluded.draft,revision=excluded.revision,updated_ms=excluded.updated_ms""",
        (*key, key[1], json.dumps(answers), None if checking else json.dumps(item), revision + 1, now),
    )


def _change(db, p, data, now):
    learner, action = p.user_id, data.get("action")
    db.execute("DELETE FROM eg_runs WHERE learner_id=? AND updated_ms<?", (learner, db.preview_cutoff(now)))
    if action == "dress":
        if set(data) != {"action", "theme"} or data["theme"] not in ("grove", "tide", "dusk"):
            invalid()
        db.execute("INSERT OR REPLACE INTO eg_dress VALUES (?,?,?)", (learner, data["theme"], now))
        return
    if action == "remove":
        if set(data) != {"action", "id"} or not is_uuid(data["id"]):
            invalid()
        if not db.execute(
            "DELETE FROM eg_showcase WHERE id=? AND learner_id=?", (data["id"], learner)
        ).rowcount:
            deny()
        return
    activity, version = data.get("activityId"), data.get("contentVersion")
    if activity not in GOALS or not isinstance(version, str):
        invalid()
    key = learner, activity, version
    row = db.execute("SELECT * FROM eg_runs WHERE learner_id=? AND activity=? AND version=?", key).fetchone()
    if version != "1":
        saved = {version} if row else None
        if activity != "missed" or version not in _sources(db, learner, p.school_id, now, saved=saved):
            _conflict()
    if action in ("pause", "check"):
        _play(db, key, row, data, now)
    elif action == "pin":
        if (
            set(data) != {"action", "activityId", "contentVersion", "design", "caption"}
            or data["design"] not in DESIGNS
            or data["caption"] not in CAPTIONS
        ):
            invalid()
        if not row or not _run(row)["completed"]:
            _conflict()
        if db.execute("SELECT count(*) FROM eg_showcase WHERE learner_id=?", (learner,)).fetchone()[0] >= 4:
            _conflict()
        db.execute(
            "INSERT OR IGNORE INTO eg_showcase VALUES (?,?,?,?,?,?)",
            (str(uuid4()), *key, data["design"], data["caption"]),
        )
    else:
        invalid()


def _rooms(pilot, db, p, now):
    """Resolve both ends of each classroom relationship inside the request transaction."""
    teacher = "teacher" in p.roles
    rooms = []
    for room in db.execute(
        """SELECT m.class_id,coalesce(w.open,0) AS opened,coalesce(w.revision,0) AS version
            FROM memberships m LEFT JOIN eg_rooms w USING(class_id)
            WHERE user_id=? ORDER BY m.class_id""",
        (p.user_id,),
    ):
        classroom = room["class_id"]
        if not _member(db, p.school_id, classroom, p.user_id, "teacher" if teacher else "student", now):
            continue
        allowed = {
            r[0]
            for r in db.execute(
                """SELECT u.id FROM memberships m JOIN users u ON m.user_id=u.id
                WHERE class_id=? AND u.school_id=? AND u.active=1 AND u.role='student'
                AND m.granted_ms<=? AND m.revoked_ms IS NULL""",
                (classroom, p.school_id, now),
            )
            if eligible(pilot, db, r[0])
        }
        if not allowed:
            continue
        entries = []
        for row in db.execute(
            """SELECT w.id,w.showcase_id,s.design,s.caption,s.learner_id FROM eg_posts w
                JOIN eg_showcase s ON s.id=w.showcase_id JOIN eg_runs r USING(learner_id,activity,version)
                WHERE w.class_id=? AND r.updated_ms>=? ORDER BY w.rowid""",
            (classroom, db.preview_cutoff(now)),
        ):
            if row["learner_id"] not in allowed:
                continue
            mine = row["learner_id"] == p.user_id
            if not room["opened"] and not mine:
                continue
            phrases = sorted(
                {
                    r["phrase"]
                    for r in db.execute(
                        """SELECT learner_id,phrase FROM eg_reactions
                    WHERE post_id=? AND updated_ms>=?""",
                        (row["id"], db.preview_cutoff(now)),
                    )
                    if r["learner_id"] in allowed
                }
            )
            entry = dict(
                id=row["id"],
                mine=mine,
                design=row["design"],
                caption=row["caption"],
                phrases=phrases if room["opened"] else [],
            )
            if mine:
                entry["showcaseId"] = row["showcase_id"]
            entries.append(entry)
        rooms.append(
            dict(classId=classroom, open=bool(room["opened"]), revision=room["version"], entries=entries)
        )
    return dict(userId=p.user_id, rooms=rooms)


def _wall_change(db, p, view, data, now):
    action, expected = data.get("action"), data.get("expectedRevision")
    fields = {
        "open": set(),
        "pause": set(),
        "share": {"showcaseId"},
        "withdraw": {"id"},
        "react": {"id", "phrase"},
    }
    if (
        not isinstance(action, str)
        or action not in fields
        or not is_integer(expected, 0)
        or set(data) != {"action", "classId", "expectedRevision"} | fields[action]
    ):
        invalid()
    classroom = data["classId"]
    room = next((r for r in view["rooms"] if r["classId"] == classroom), None)
    control = action in ("open", "pause")
    if (
        not room
        or control != ("teacher" in p.roles)
        or (not room["open"] and action not in ("open", "withdraw"))
    ):
        deny()
    # A late reaction must never stop an author from withdrawing this exact post.
    if action != "withdraw" and expected != room["revision"]:
        _conflict()
    if control:
        db.execute(
            "INSERT OR REPLACE INTO eg_rooms(class_id,open,revision) VALUES (?,?,?)",
            (classroom, action == "open", expected + 1),
        )
        return
    if action == "share":
        card = data["showcaseId"]
        if (
            not is_uuid(card)
            or not db.execute(
                """SELECT 1 FROM eg_showcase s
                JOIN eg_runs r USING(learner_id,activity,version)
                WHERE id=? AND learner_id=? AND updated_ms>=?""",
                (card, p.user_id, db.preview_cutoff(now)),
            ).fetchone()
        ):
            deny()
        db.execute("INSERT OR IGNORE INTO eg_posts VALUES (?,?,?)", (str(uuid4()), classroom, card))
    else:
        entry = next((e for e in room["entries"] if e["id"] == data["id"]), None)
        if not entry or entry["mine"] != (action == "withdraw"):
            deny()
        if action == "withdraw":
            db.execute("DELETE FROM eg_posts WHERE id=?", (entry["id"],))
        else:
            if data["phrase"] not in PHRASES:
                invalid()
            db.execute(
                "INSERT OR REPLACE INTO eg_reactions VALUES (?,?,?,?)",
                (entry["id"], p.user_id, data["phrase"], now),
            )
    db.execute("UPDATE eg_rooms SET revision=revision+1 WHERE class_id=?", (classroom,))


def erase(db, learner):
    for table in ("eg_reactions", "eg_runs", "eg_dress"):
        db.execute(f"DELETE FROM {table} WHERE learner_id=?", (learner,))


def cleanup(db, cutoff):
    for table in ("eg_reactions", "eg_runs", "eg_dress"):
        db.execute(f"DELETE FROM {table} WHERE updated_ms<?", (cutoff,))


def export(db, learner, now):
    school = db.execute("SELECT school_id FROM users WHERE id=?", (learner,)).fetchone()[0]
    view = _private(db, learner, school, now)
    view["shared"] = [
        dict(r)
        for r in db.execute(
            """SELECT p.class_id AS classId,p.showcase_id AS showcaseId
        FROM eg_posts p JOIN eg_showcase s ON p.showcase_id=s.id JOIN eg_runs USING(learner_id,activity,version)
        WHERE learner_id=? AND updated_ms>=?""",
            (learner, db.preview_cutoff(now)),
        )
    ]
    view["reactions"] = [
        dict(r)
        for r in db.execute(
            """SELECT e.phrase,e.updated_ms AS sentMs FROM eg_reactions e
        WHERE e.learner_id=? AND e.updated_ms>=?""",
            (learner, db.preview_cutoff(now)),
        )
    ]
    return view if view["runs"] or view["showcase"] or view["theme"] != "grove" or view["reactions"] else {}


def router():
    from .app import read_json

    api = APIRouter()

    @api.api_route("/api/me/games", methods=["GET", "POST"])
    async def games(request: Request):
        pilot = request.app.state.pilot
        data = await read_json(request) if request.method == "POST" else None
        with pilot.transaction(write=data is not None) as db:
            p, now = require_extension(request, db, "games"), pilot.now_ms()
            if data is not None:
                _change(db, p, data, now)
            return _private(db, p.user_id, p.school_id, now)

    @api.api_route("/api/pilot/game-wall", methods=["GET", "POST"])
    async def wall(request: Request):
        pilot = request.app.state.pilot
        data = await read_json(request) if request.method == "POST" else None
        with pilot.transaction(write=data is not None) as db:
            p, now = require_extension(request, db, "wall"), pilot.now_ms()
            view = _rooms(pilot, db, p, now)
            if data is not None:
                _wall_change(db, p, view, data, now)
                view = _rooms(pilot, db, p, now)
            return view

    return api
