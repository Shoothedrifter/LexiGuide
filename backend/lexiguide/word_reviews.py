"""E01. Teacher editions and private English vocabulary share only the learner's schedule."""
from datetime import datetime, timedelta
import json
import re
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Request

from .access_policy import deny
from .assignments import _member, _roster, _text
from .contracts import is_integer, is_uuid
from .errors import ApiError
from .evidence_reading import invalid
from .extensions import eligible, require_extension
from .pack_catalog import CATALOG, pilot_versions, practice_versions
from .retention import now_ms

INTERVALS = (1, 3, 7, 21)
MODES = ("learn", "flip", "match", "syllables", "listen", "spell")
# Editorial splits for the practice glossary. Never infer syllables from spelling.
SPLITS = {"city": "cit·y", "envelopes": "en·ve·lopes", "alike": "a·like", "label": "la·bel",
          "lunchtime": "lunch·time", "notebook": "note·book", "ticket": "tick·et",
          "caretaker": "care·tak·er", "figures": "fig·ures"}


def _day(now):
    return datetime.fromtimestamp(now / 1000, ZoneInfo("Asia/Hong_Kong")).date()


def _conflict():
    raise ApiError(409, "VERSION_CONFLICT", "This activity has changed. Refresh the word list.")


def _entry(row):
    if not isinstance(row, dict) or set(row) != {"word", "meaning", "sentence", "syllables"}:
        invalid()
    word, parts = _text(row, "word", 60), row["syllables"]
    sentence = _text(row, "sentence", 400)
    if (not re.fullmatch(r"[a-zA-Z]+(?:['-][a-zA-Z]+)*", word)
            or not re.search(r"\b" + re.escape(word) + r"\b", sentence, re.I)
            or not isinstance(parts, list) or not 1 <= len(parts) <= 12
            or any(not isinstance(s, str) or not s for s in parts)
            or "".join(parts).lower() != word.lower()):
        invalid()
    return dict(word=word, syllables=parts, meaning=_text(row, "meaning", 240), sentence=sentence)


def _rosters(pilot, db, actor, now):
    if "teacher" not in actor.roles:
        deny()
    classes = {}
    for classroom, in db.execute("""SELECT class_id FROM memberships WHERE user_id=?
        AND granted_ms<=? AND revoked_ms IS NULL ORDER BY class_id""", (actor.user_id, now)):
        members = [m for m in _roster(db, actor, classroom, now) if eligible(pilot, db, m)]
        if members:
            classes[classroom] = members
    return classes


def _teacher_view(db, actor, rosters, now):
    packs = []
    for row in db.execute("""SELECT * FROM ew_packs WHERE teacher_id=? AND published_ms>=?
                             ORDER BY published_ms DESC, rowid DESC""", (actor.user_id, db.preview_cutoff(now))):
        members = rosters.get(row["class_id"], [])
        results = [dict(r) for r in db.execute("""SELECT learner_id AS learnerId, count(result) AS completed,
            coalesce(sum(result='known'),0) AS recalled FROM ew_cards
            WHERE pack_id=? AND version=? GROUP BY learner_id ORDER BY learner_id""",
            (row["id"], row["version"])) if r["learnerId"] in members]
        if results:
            packs.append(dict(packId=row["id"], packVersion=row["version"], classId=row["class_id"],
                              title=row["title"], activity=row["activity"], entries=json.loads(row["entries"]),
                              results=results))
    return dict(userId=actor.user_id, classes=list(rosters), packs=packs)


def _insert_card(db, learner, entry, pack, version, position, now, *, story=False):
    term = entry["word"].lower()
    db.execute("""INSERT INTO ew_memory(learner_id,term,due,updated_ms) VALUES (?,?,?,?)
        ON CONFLICT(learner_id,term) DO UPDATE SET hidden=0,updated_ms=excluded.updated_ms""",
        (learner, term, _day(now).isoformat(), now))
    db.execute("""INSERT INTO ew_cards(card_id,learner_id,term,pack_id,version,position,assignment_card,story,updated_ms)
        VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(learner_id,pack_id,version,term) DO UPDATE SET updated_ms=excluded.updated_ms""",
        (str(uuid4()), learner, term, pack, version, position, None if story else str(uuid4()),
         json.dumps(entry) if story else None, now))


def _publish(db, actor, rosters, data, now):
    fields = {"classId", "title", "entries", "activity", "requestId"}
    if (set(data) not in (fields, fields | {"packId", "expectedVersion"})
            or not is_uuid(data["requestId"]) or data["activity"] not in ("meaning", "spelling", "exam")
            or not isinstance(data["entries"], list) or not 1 <= len(data["entries"]) <= 30):
        invalid()
    classroom, title = _text(data, "classId", 64), _text(data, "title", 80)
    if classroom not in rosters:
        deny()
    entries = [_entry(row) for row in data["entries"]]
    if len({row["word"].lower() for row in entries}) != len(entries):
        invalid()
    encoded = json.dumps(data, sort_keys=True)
    receipt = db.execute("SELECT * FROM ew_packs WHERE teacher_id=? AND request_id=?",
                         (actor.user_id, data["requestId"])).fetchone()
    if receipt:
        if receipt["command"] != encoded or receipt["published_ms"] < db.preview_cutoff(now):
            _conflict()
        return dict(packId=receipt["id"], packVersion=receipt["version"])
    pack, version = str(uuid4()), 1
    if "packId" in data:
        pack = data["packId"]
        if not is_uuid(pack) or not is_integer(data["expectedVersion"], 1):
            invalid()
        latest = db.execute("""SELECT max(version) FROM ew_packs WHERE id=? AND teacher_id=?
            AND class_id=? AND published_ms>=?""", (pack, actor.user_id, classroom, db.preview_cutoff(now))).fetchone()[0]
        if not latest:
            deny()
        if data["expectedVersion"] != latest:
            _conflict()
        version = latest + 1
    db.execute("INSERT INTO ew_packs VALUES (?,?,?,?,?,?,?,?,?,?)", (pack, version, actor.user_id, classroom,
               title, data["activity"], json.dumps(entries), data["requestId"], encoded, now))
    for learner in rosters[classroom]:
        for i, entry in enumerate(entries):
            _insert_card(db, learner, entry, pack, version, i, now)
    return dict(packId=pack, packVersion=version)


def _cards(db, learner, now, identifier=None):
    """Private story sources take precedence. Each issued card keeps its original sentence."""
    rows = db.execute("""SELECT c.*,m.due,m.step,m.starred,m.missed,m.hidden,m.updated_ms AS last_ms,
        p.title,p.entries,p.class_id,p.teacher_id,p.published_ms,p.activity,u.school_id
        FROM ew_cards c JOIN ew_memory m USING(learner_id,term)
        JOIN users u ON u.id=c.learner_id AND u.active=1
        LEFT JOIN ew_packs p ON p.id=c.pack_id AND p.version=c.version
        WHERE c.learner_id=? AND c.updated_ms>=? AND (? IS NULL OR c.card_id=? OR c.assignment_card=?)
        ORDER BY c.story IS NOT NULL DESC, p.published_ms DESC, p.rowid DESC, c.position, c.rowid""",
        (learner, db.preview_cutoff(now), identifier, identifier, identifier))
    access = {}
    for row in rows:
        if row["story"]:
            if row["pack_id"] not in practice_versions():
                continue
        else:
            key = row["teacher_id"], row["class_id"]
            if key not in access:
                access[key] = row["class_id"] and all(_member(db, row["school_id"], row["class_id"], who, role, now)
                    for who, role in ((learner, "student"), (row["teacher_id"], "teacher")))
            if not access[key]:
                continue
        yield row


def _item(row):
    entry = json.loads(row["story"]) if row["story"] else json.loads(row["entries"])[row["position"]]
    return dict(entry, cardId=row["card_id"], packVersion=row["version"],
                title=entry.get("title", row["title"]))


def _view(db, learner, now):
    today = _day(now).isoformat()
    personal, assignments = {}, {}
    for row in _cards(db, learner, now):
        card = _item(row)
        if not row["hidden"] and row["term"] not in personal:
            personal[row["term"]] = dict(card, starred=bool(row["starred"]), due=row["due"], step=row["step"],
                                         missed=bool(row["missed"]))
        if row["assignment_card"] and row["published_ms"] >= db.preview_cutoff(now):
            assignment = assignments.setdefault((row["pack_id"], row["version"]), dict(
                packId=row["pack_id"], packVersion=row["version"], activity=row["activity"], title=row["title"], cards=[]))
            assignment["cards"].append(dict(card, cardId=row["assignment_card"], result=row["result"]))
    cards = sorted(personal.values(), key=lambda c: (c["due"], not c["starred"], c["word"].lower()))
    return dict(userId=learner, today=today, cards=cards, assignments=list(assignments.values()),
                due=[c["cardId"] for c in cards if c["due"] <= today][:5],
                missed=[c["cardId"] for c in cards if c["missed"]][:5])


def personal_sources(db, learner, now):
    """All currently authorized personal cards, including older sources of the same term."""
    for row in _cards(db, learner, now):
        if not row["hidden"]:
            yield _item(row)


def missed_words(db, learner, limit=5, *, now=None):
    """Private game seed for an already authorised learner, without class results or identifiers of others."""
    cards = _view(db, learner, now if now is not None else now_ms())["cards"]
    return [{key: c[key] for key in ("cardId", "packVersion", "word", "meaning", "sentence", "syllables")}
            for c in cards if c["missed"]][:max(0, min(limit, 5))]


def _collect(pilot, db, learner, data, now):
    if set(data) != {"source", "sentenceId"}:
        invalid()
    source, sentence_id = _text(data, "source", 100), _text(data, "sentenceId", 80)
    if source not in pilot_versions(pilot, db, learner):
        deny()
    pack = CATALOG.packs[source]
    gloss = pack.glosses.get(sentence_id)
    if not gloss or pack.pool != "practice":
        deny()
    word = gloss["term"]
    sentence = next(s["text"] for s in pack.sentences if s["id"] == sentence_id)
    entry = dict(word=word, meaning=gloss["meaning"], chinese=gloss["chinese"], source=source, sentenceId=sentence_id,
                 sentence=sentence, title=pack.title, syllables=SPLITS.get(word, word).split("·"))
    version = int(source.rsplit(".v", 1)[1])
    _insert_card(db, learner, entry, source, version, 0, now, story=True)
    identifier = db.execute("SELECT card_id FROM ew_cards WHERE learner_id=? AND pack_id=? AND term=?",
                            (learner, source, word.lower())).fetchone()[0]
    return _item(next(_cards(db, learner, now, identifier)))


def _card(db, learner, data, now):
    if not is_uuid(data.get("cardId")):
        invalid()
    row = next(_cards(db, learner, now, data["cardId"]), None)
    if not row or (row["card_id"] == data["cardId"] and row["hidden"]) or (
            row["assignment_card"] == data["cardId"] and row["published_ms"] < db.preview_cutoff(now)):
        deny()
    return row


def _edit(db, learner, data, now):
    row = _card(db, learner, data, now)
    if row["card_id"] != data["cardId"]:
        deny()
    key = learner, row["term"]
    if data.get("action") == "star" and set(data) == {"action", "cardId", "starred"} and type(data["starred"]) is bool:
        db.execute("UPDATE ew_memory SET starred=?,updated_ms=? WHERE learner_id=? AND term=?",
                   (data["starred"], now, *key))
    elif data.get("action") == "delete" and set(data) == {"action", "cardId"}:
        # Classroom editions and their submitted results remain immutable.
        db.execute("DELETE FROM ew_cards WHERE learner_id=? AND term=? AND story IS NOT NULL", key)
        db.execute("UPDATE ew_memory SET hidden=1,starred=0 WHERE learner_id=? AND term=?", key)
        _orphans(db)
    else:
        invalid()
    return {"ok": True}


def _review(db, learner, data, now):
    if (set(data) != {"cardId", "packVersion", "reviewId", "mode", "result"}
            or not is_uuid(data["reviewId"]) or not is_integer(data["packVersion"], 1)
            or data["mode"] not in MODES or data["result"] not in ("known", "again")):
        invalid()
    row = _card(db, learner, data, now)
    if row["version"] != data["packVersion"]:
        _conflict()
    encoded = json.dumps(data, sort_keys=True)
    receipt = db.execute("SELECT * FROM ew_reviews WHERE learner_id=? AND review_id=?",
                         (learner, data["reviewId"])).fetchone()
    if receipt:
        if receipt["command"] != encoded:
            _conflict()
        return json.loads(receipt["receipt"])
    assigned = row["assignment_card"] == data["cardId"]
    today, step, due = _day(now), row["step"], row["due"]
    scheduled = due <= today.isoformat()
    if (assigned and row["result"]) or (not assigned and not scheduled and not row["missed"]):
        _conflict()
    known = data["result"] == "known"
    # A private retry or reissued class word can be completed early, without skipping a due date.
    if scheduled or not known:
        due = (today + timedelta(days=INTERVALS[step if known else 0])).isoformat()
        step = min(step + 1, len(INTERVALS) - 1) if known else 0
    db.execute("UPDATE ew_memory SET step=?,due=?,missed=?,updated_ms=? WHERE learner_id=? AND term=?",
               (step, due, not known, now, learner, row["term"]))
    db.execute("""UPDATE ew_cards SET updated_ms=?,result=CASE WHEN assignment_card=? THEN ? ELSE result END
                  WHERE card_id=?""", (now, data["cardId"], data["result"], row["card_id"]))
    result = dict(due=due, step=step, result=data["result"], submitted=assigned)
    db.execute("INSERT INTO ew_reviews VALUES (?,?,?,?,?,?)",
               (learner, data["reviewId"], data["cardId"], encoded, json.dumps(result), now))
    return result


def _orphans(db):
    db.execute("""DELETE FROM ew_memory WHERE NOT EXISTS(SELECT 1 FROM ew_cards c
        WHERE c.learner_id=ew_memory.learner_id AND c.term=ew_memory.term)""")
    db.execute("""DELETE FROM ew_packs WHERE NOT EXISTS(SELECT 1 FROM ew_cards c
        WHERE c.pack_id=ew_packs.id AND c.version=ew_packs.version)""")


def cleanup(db, cutoff):
    db.execute("DELETE FROM ew_reviews WHERE reviewed_ms<?", (cutoff,))
    db.execute("DELETE FROM ew_cards WHERE updated_ms<?", (cutoff,))
    _orphans(db)


def erase(db, learner):
    db.execute("DELETE FROM ew_reviews WHERE learner_id=?", (learner,))
    db.execute("DELETE FROM ew_memory WHERE learner_id=?", (learner,))
    _orphans(db)


def export(db, learner, now):
    view = _view(db, learner, now)
    if not view["cards"] and not view["assignments"]:
        return {}
    # The study list collapses identical terms. Review receipts belong to their original card IDs.
    visible = {card["cardId"] for card in personal_sources(db, learner, now)}
    visible.update(card["cardId"] for work in view["assignments"] for card in work["cards"])
    return {**view, "reviews": [
        {**json.loads(r["command"]), **json.loads(r["receipt"]), "reviewedMs": r["reviewed_ms"]}
        for r in db.execute("SELECT * FROM ew_reviews WHERE learner_id=? AND reviewed_ms>=? ORDER BY reviewed_ms",
                            (learner, db.preview_cutoff(now))) if r["card_id"] in visible]}


def router():
    from .app import read_json

    api = APIRouter()

    @api.api_route("/api/pilot/word-packs", methods=["GET", "POST"])
    async def packs(request: Request):
        pilot = request.app.state.pilot
        data = await read_json(request) if request.method == "POST" else None
        with pilot.transaction(write=data is not None) as db:
            actor, now = require_extension(request, db, "words"), pilot.now_ms()
            rosters = _rosters(pilot, db, actor, now)
            if data is not None:
                cleanup(db, db.preview_cutoff(now))
                return _publish(db, actor, rosters, data, now)
            return _teacher_view(db, actor, rosters, now)

    @api.get("/api/me/word-reviews")
    async def words(request: Request):
        pilot = request.app.state.pilot
        with pilot.transaction() as db:
            actor = require_extension(request, db, "words")
            if "student" not in actor.roles:
                deny()
            return _view(db, actor.user_id, pilot.now_ms())

    async def change(request, operation):
        pilot, data = request.app.state.pilot, await read_json(request)
        with pilot.transaction(write=True) as db:
            actor, now = require_extension(request, db, "words"), pilot.now_ms()
            if "student" not in actor.roles:
                deny()
            if operation == "collect":
                cleanup(db, db.preview_cutoff(now))
                return _collect(pilot, db, actor.user_id, data, now)
            return (_edit if operation == "edit" else _review)(db, actor.user_id, data, now)

    @api.post("/api/me/word-reviews/collect")
    async def collect(request: Request):
        return await change(request, "collect")

    @api.post("/api/me/word-reviews/card")
    async def edit(request: Request):
        return await change(request, "edit")

    @api.post("/api/me/word-reviews")
    async def review(request: Request):
        return await change(request, "review")

    return api
