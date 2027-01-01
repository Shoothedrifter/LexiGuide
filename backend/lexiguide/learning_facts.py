"""Write reading facts using the open event transaction and its server-side context."""
from .city_lesson import CHECK_QUESTION, SKILL
from .contracts import parse_time
from .skill_progress import skill_at
from .reading_help import help_state
from .retention import DAY_MS


def append_fact(db, fact):
    """Only an identical source receipt is safe to consume again."""
    key = (fact["source"], fact["stream_id"], fact["seq"])
    existing = db.execute("SELECT * FROM learning_facts WHERE source=? AND stream_id=? AND seq=?", key).fetchone()
    if existing:
        if dict(existing) != fact:
            raise ValueError("Conflicting learning fact receipt")
        return False
    owner = db.execute("""SELECT learner_id, pack_version, policy_version FROM attempt_context
                          WHERE attempt_id=?""", (fact["stream_id"],)).fetchone()
    if not owner or any(fact[k] != owner[k] for k in owner.keys()):
        raise ValueError("Fact does not match its reading context")
    db.execute("""INSERT INTO learning_facts
        (source,stream_id,seq,learner_id,activity_id,kind,question_id,skill_id,pack_version,policy_version,
         purpose,cohort,support_level,first_pick,unassisted_first,transfer,elapsed_ms,occurred_ms,expires_ms,outcome_code)
        VALUES (:source,:stream_id,:seq,:learner_id,:activity_id,:kind,:question_id,:skill_id,:pack_version,
         :policy_version,:purpose,:cohort,:support_level,:first_pick,:unassisted_first,:transfer,:elapsed_ms,:occurred_ms,
         :expires_ms,:outcome_code)""", fact)
    return True


def question_id(lesson, index, version="reading-v2"):
    if index == len(lesson.questions):
        return CHECK_QUESTION["id"]
    # Both the pack version and ordinal are pinned for the older seed-shelf pack.
    if version == "reading-v1" and lesson.pack == "seed-shelf.v1":
        return f"q{index + 1}"
    return lesson.questions[index].get("id", f"q{index + 1}")


def tracks_displays(db):
    return db.execute("SELECT 1 FROM sqlite_master WHERE name='support_displays'").fetchone() is not None


def _unassisted_first(db, events, item, total, occurred_ms):
    """Require evidence of complete coverage, then freeze the result at selection."""
    pick = events[-1]
    index = pick["question"]
    # Advancing from the previous question can also offer an automatic preview.
    required = {e["seq"] for e in events[:-1] if e["question"] == index or
                (index < total and e["question"] == index - 1 and e["action"] == "next")}
    prior = db.execute("""SELECT source, seq, question_id, kind FROM learning_facts
                          WHERE stream_id=? AND expires_ms>=?""", (pick["attempt"], occurred_ms)).fetchall()
    if not required.issubset(r["seq"] for r in prior if r["source"] == "reading"):
        return None
    if (tracks_displays(db) and not any(r["question_id"] == item and r["kind"] == "hint-offered" for r in prior)
            and db.execute("""SELECT 1 FROM support_displays WHERE attempt_id=? AND question=?
                            AND kind='preview' AND after_seq<?""", (pick["attempt"], index, pick["seq"])).fetchone()):
        # Reading consent covered the display, but evaluation did not. Never backfill a fact.
        return None
    return int(not any(r["question_id"] == item and r["kind"] in ("hint", "hint-offered", "use-help")
                       for r in prior))


def discard_provisional_check(db, stream):
    # A later transfer can change a check score. If coverage breaks, discard the
    # provisional success without recording what happened outside consent.
    db.execute("""DELETE FROM learning_facts WHERE stream_id=? AND purpose!='practice'
                  AND unassisted_first=1 AND outcome_code='matched'""", (stream,))


def record_reading(db, events, lesson, previous_at, occurred_ms, summary_days, offered, *, policy=None):
    event = events[-1]
    stream = event["attempt"]
    context = db.execute("SELECT * FROM attempt_context WHERE attempt_id=?", (stream,)).fetchone()
    index = event["question"]
    item = question_id(lesson, index, context["policy_version"])
    total = len(lesson.questions)
    purpose = "practice" if index < total else "self-check"
    cohort = "self"
    expires = occurred_ms + summary_days * DAY_MS
    if index == total:
        # Only a server allocation can turn a self-check into a measurement.
        allocation = db.execute("""SELECT * FROM measurement_allocations
            WHERE learner_id=? AND stream_id=? AND item_version=?""",
            (context["learner_id"], stream, f"{lesson.pack}:{item}")).fetchone()
        if allocation:
            if allocation["status"] != "assigned" or allocation["expires_ms"] < occurred_ms:
                return
            purpose, cohort = allocation["purpose"], allocation["cohort"]
            if allocation["expires_ms"] > expires:
                # An allocation may never outlive its earliest counted event.
                db.execute("""UPDATE measurement_allocations SET expires_ms=?
                              WHERE stream_id=? AND item_version=?""", (expires, stream, allocation["item_version"]))
            expires = min(expires, allocation["expires_ms"])
    picked = any(e["question"] == index and e["action"] == "pick" for e in events[:-1])
    kind = event["action"]
    first_pick = int(not picked) if kind == "pick" else None
    transfer = None
    if kind == "use-help":
        transfer = "after-pick" if picked else "before-pick"
    fact = dict(
        source=context["source"], stream_id=stream, seq=event["seq"], learner_id=context["learner_id"],
        activity_id=context["assignment_id"] or lesson.pack, kind=kind, question_id=item, skill_id=SKILL if context["policy_version"] == "reading-v1" else skill_at(lesson, index),
        pack_version=context["pack_version"], policy_version=context["policy_version"],
        purpose=purpose, cohort=cohort, support_level=(policy["level"] if policy and kind != "start-check" else help_state(events, index, "evidence", total)["level"]),
        first_pick=first_pick, transfer=transfer,
        unassisted_first=_unassisted_first(db, events, item, total, occurred_ms) if first_pick else None,
        elapsed_ms=max(0, occurred_ms - round(parse_time(previous_at).timestamp() * 1000)),
        occurred_ms=occurred_ms, expires_ms=expires, outcome_code=event["outcome"],
    )
    append_fact(db, fact)
    if offered is not None:
        append_fact(db, {**fact, "source": "reading-offer", "kind": "hint-offered",
                         "skill_id": skill_at(lesson, offered) if policy else SKILL, "question_id": question_id(lesson, offered, context["policy_version"]), "outcome_code": "offered",
                         "first_pick": None, "unassisted_first": None, "transfer": None, "elapsed_ms": None})


def record_display(db, attempt, lesson, state, now, summary_days):
    """Capture the first actual display. Polls and repeated level changes do not count twice."""
    from .consents import has_consent
    index, seq = state["index"], state["version"]
    suggestion = state["help"]["suggestion"]
    if suggestion:
        db.execute("INSERT OR IGNORE INTO support_displays VALUES (?,?,?,?,?)",
                   (attempt, index, seq, suggestion["reason"], suggestion["target"]))
    if not state["offeredHint"]:
        return
    fresh = db.execute("INSERT OR IGNORE INTO support_displays VALUES (?,?,?,'preview',NULL)",
                       (attempt, index, seq))
    if not fresh.rowcount:
        return
    context = db.execute("SELECT * FROM attempt_context WHERE attempt_id=?", (attempt,)).fetchone()
    if not has_consent(db, context["learner_id"], "evaluation", now):
        return
    item = question_id(lesson, index, context["policy_version"])
    # Pre-migration v1 offers used the triggering answer sequence. Preserve those receipts
    # and append new ones to the separate offer stream, including a preview at open.
    if db.execute("""SELECT 1 FROM learning_facts WHERE stream_id=? AND source='reading-offer'
                     AND question_id=?""", (attempt, item)).fetchone():
        return
    ordinal = db.execute("""SELECT coalesce(max(seq),0)+1 FROM learning_facts
                            WHERE stream_id=? AND source='reading-offer'""", (attempt,)).fetchone()[0]
    append_fact(db, dict(source="reading-offer", stream_id=attempt, seq=ordinal,
        learner_id=context["learner_id"], activity_id=context["assignment_id"] or lesson.pack,
        kind="hint-offered", question_id=item, skill_id=SKILL if context["policy_version"] == "reading-v1" else skill_at(lesson, index),
        pack_version=lesson.pack, policy_version=context["policy_version"],
        purpose="practice" if index < len(lesson.questions) else "self-check", cohort="self", support_level=4,
        first_pick=None, unassisted_first=None, transfer=None, elapsed_ms=None, occurred_ms=now,
        expires_ms=now + summary_days*DAY_MS, outcome_code="offered"))
