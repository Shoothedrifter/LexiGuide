"""E07. Private synthetic Chinese practice, isolated from all English ledgers."""
import json
from pathlib import Path

from fastapi import APIRouter, Request

from .access_policy import deny
from .contracts import is_integer, is_uuid
from .errors import ApiError
from .evidence_reading import invalid
from .retention import DAY_MS

# Append new editions as separate files. Never rewrite a submitted edition in place.
BOOK = json.loads((Path(__file__).with_name("content") / "zh-Hant" / "practice.v1.json").read_text("utf-8"))
AGE = 30 * DAY_MS
SUBJECT = "zh-Hant"
SOURCE = "practice"
REVISION = 1


def _preview_ready():
    """Only this original draft is eligible. Editing its status cannot publish it."""
    required = dict(subject=SUBJECT, source=SOURCE, revision=REVISION, scope="synthetic-only",
                    rightsSource="original", reviewStatus="pending", reviewer=None, reviewDate=None)
    if not required.items() <= BOOK.items() or set(BOOK["tasks"]) != {"reading", "classical", "words", "writing"}:
        return False
    for task in BOOK["tasks"].values():
        if not task.get("lines") or not task.get("steps"):
            return False
        for item in task["steps"]:
            if not 1 <= len(item.get("hints", [])) <= 4 or not item.get("feedback"):
                return False
            if "choices" in item:
                size = len(item["choices"])
                if (not is_integer(item.get("correct"), 0, size - 1) or len(item["feedback"]) != size
                        or not is_integer(item.get("evidence"), 1, len(task["lines"]))):
                    return False
    return True


def _conflict():
    raise ApiError(409, "VERSION_CONFLICT", "Refresh this Chinese exercise before continuing.")


def _history(db, learner, now):
    return db.execute("""SELECT * FROM ec_answers WHERE learner_id=? AND subject=? AND source=?
        AND started_ms>=? ORDER BY task,revision,step""", (learner, SUBJECT, SOURCE, now - AGE))


def export(db, learner, now):
    return [dict(subject=row["subject"], source=row["source"], task=row["task"], revision=row["revision"],
                 step=row["step"], answer=json.loads(row["answer"]), answeredMs=row["answered_ms"])
            for row in _history(db, learner, now)]


def erase(db, learner):
    db.execute("DELETE FROM ec_answers WHERE learner_id=?", (learner,))


def cleanup(db, cutoff):
    db.execute("DELETE FROM ec_answers WHERE started_ms<?", (cutoff,))


def _result(task, step, answer):
    item = task["steps"][step]
    if "choices" in item:
        return dict(answer=answer, matched=item["correct"] == answer, feedback=item["feedback"][answer],
                    evidence=task["lines"][item["evidence"] - 1])
    # Planning, drafts and the learner's own checklist carry no correctness judgment.
    return dict(answer=answer, matched=None, feedback=item["feedback"])


def _view(db, learner, now):
    tasks, skills = {}, {}
    for name, task in BOOK["tasks"].items():
        steps = [{key: item[key] for key in ("skill", "prompt", "hints", "choices", "checks") if key in item}
                 for item in task["steps"]]
        tasks[name] = dict(subject=SUBJECT, source=SOURCE, revision=REVISION, title=task["title"],
                           origin=task["origin"], lines=task["lines"], notes=task.get("notes", []),
                           steps=steps, version=0, history=[])
    for row in _history(db, learner, now):
        name, step = row["task"], row["step"]
        if row["revision"] != REVISION or name not in tasks:
            continue
        task = tasks[name]
        result = _result(BOOK["tasks"][name], step, json.loads(row["answer"]))
        task["history"].append(result)
        task["version"] += 1
        skill = task["steps"][step]["skill"]
        stats = skills.setdefault((SUBJECT, skill), dict(subject=SUBJECT, skill=skill, attempted=0, graded=0, matched=0))
        stats["attempted"] += 1
        stats["graded"] += result["matched"] is not None
        stats["matched"] += result["matched"] is True
    return dict(userId=learner, subject=SUBJECT, source=SOURCE, reviewStatus=BOOK["reviewStatus"],
                tasks=tasks, skills=list(skills.values()))


def _validate_answer(item, answer):
    if "choices" in item:
        if not is_integer(answer, 0, len(item["choices"]) - 1):
            invalid()
    elif "checks" in item:
        if (not isinstance(answer, list) or not all(is_integer(index) for index in answer)
                or answer != list(range(len(item["checks"])))):
            invalid()
    elif (not isinstance(answer, str) or not answer.strip() or len(answer) > 500
          or any(0xD800 <= ord(c) <= 0xDFFF or (ord(c) < 32 and c not in "\t\n\r") for c in answer)):
        invalid()


def _answer(db, learner, data, now):
    if (set(data) != {"subject", "source", "task", "revision", "expectedVersion", "requestId", "answer"}
            or data["subject"] != SUBJECT or data["source"] != SOURCE
            or not isinstance(data["task"], str) or data["task"] not in BOOK["tasks"]
            or not is_integer(data["revision"], 1) or not is_integer(data["expectedVersion"], 0)
            or not is_uuid(data["requestId"])):
        invalid()
    name, step = data["task"], data["expectedVersion"]
    task = BOOK["tasks"][name]
    if data["revision"] != REVISION or step >= len(task["steps"]):
        _conflict()
    answer = data["answer"]
    _validate_answer(task["steps"][step], answer)
    encoded = json.dumps(answer)
    key = learner, SUBJECT, SOURCE, name, REVISION
    request_id = data["requestId"]
    cleanup(db, now - AGE)
    prior = db.execute("SELECT * FROM ec_answers WHERE learner_id=? AND request_id=?", (learner, request_id)).fetchone()
    receipt = dict(subject=SUBJECT, source=SOURCE, task=name, revision=REVISION, version=step + 1)
    if prior:
        if (prior["task"], prior["revision"], prior["step"], prior["answer"]) != (name, REVISION, step, encoded):
            _conflict()
        return receipt
    count, started = db.execute("""SELECT count(*),min(started_ms) FROM ec_answers
        WHERE learner_id=? AND subject=? AND source=? AND task=? AND revision=?""", key).fetchone()
    if step != count:
        _conflict()
    db.execute("INSERT INTO ec_answers VALUES (?,?,?,?,?,?,?,?,?,?)",
               (*key, step, request_id, encoded, now if started is None else started, now))
    return receipt


def router():
    from .app import read_json

    api = APIRouter()

    @api.api_route("/api/me/chinese", methods=["GET", "POST"])
    async def practice(request: Request):
        pilot = request.app.state.pilot
        data = await read_json(request) if request.method == "POST" else None
        with pilot.transaction(write=data is not None) as db:
            from .extensions import require_extension
            actor = require_extension(request, db, "chinese")
            if request.headers.get("x-lexiguide-owner", actor.user_id) != actor.user_id or not _preview_ready():
                deny()
            if request.query_params:
                invalid()
            now = pilot.now_ms()
            if data is None:
                return _view(db, actor.user_id, now)
            return _answer(db, actor.user_id, data, now)

    return api
