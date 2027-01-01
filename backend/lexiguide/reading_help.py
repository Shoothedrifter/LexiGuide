"""Replay the learner's choices independently of the question/marking state."""
from .city_lesson import CHECK_INDEX, SKILL

# Both v1 packs, including events saved before policy labels, use these rules.
POLICY_VERSION = "reading-v1"
LEVEL_CHANGES = {"more", "less", "accept", "undo", "use-help"}
DECISIONS = LEVEL_CHANGES | {"keep"}
HINT_LIMIT = {1: 0, 2: 2, 3: 4, 4: 4}


def transition(event):
    return tuple(map(int, event["outcome"].split(">")))


def successful_question(events, question, cutoff):
    rows = [e for e in events if e["question"] == question]
    first = next((e for e in rows if e["action"] == "pick"), None)
    return (first is not None and first["outcome"] == "matched" and first["seq"] > cutoff
            and sum(e["action"] == "hint" for e in rows) <= 1
            and any(e["outcome"] == "accepted" for e in rows))


def help_state(events, index, stage, check_index=CHECK_INDEX):
    check = index == check_index and stage != "done"
    history = [e for e in events if (e["question"] == check_index) == check]
    changes = [e for e in history if e["action"] in LEVEL_CHANGES]
    last = changes[-1] if changes else None
    level = transition(last)[1] if last else (1 if check else 3)
    undo = transition(last)[0] if last and last["action"] not in ("undo", "use-help") else None
    rows = [e for e in history if e["question"] == index]
    suggestion = None
    # Ask once per trigger, and require fresh successes after a previous decision.
    if not check and stage != "done":
        cutoff = max((e["seq"] for e in history if e["action"] in DECISIONS), default=0)
        if stage == "evidence" and level < 4:
            hints = [e for e in rows if e["action"] == "hint"]
            retries = [e for e in rows if e["outcome"] == "retry"]
            if (len(hints) >= 3 and hints[2]["seq"] > cutoff
                    or len(retries) >= 2 and retries[1]["seq"] > cutoff):
                suggestion = {"target": level + 1, "reason": "more-support"}
        elif stage == "resolved" and level > 1 and index >= 1:
            if all(successful_question(history, q, cutoff) for q in (index - 1, index)):
                suggestion = {"target": level - 1, "reason": "two-successes"}
    return {"policyVersion": POLICY_VERSION, "level": level, "undo": undo, "suggestion": suggestion, "skill": SKILL,
            "hintLimit": HINT_LIMIT[level], "listen": level > 1, "chinese": level > 1,
            "frame": level >= 3, "independent": check and not any(e["action"] == "use-help" for e in rows)}


def check_result(events, check_index=CHECK_INDEX):
    rows = [e for e in events if e["question"] == check_index]
    start = next((e for e in rows if e["action"] == "start-check"), None)
    transfer = next((e for e in rows if e["action"] == "use-help"), None)
    first = next((e for e in rows if e["action"] == "pick"), None)
    ended = any(e["action"] in ("next", "skip-check") for e in rows)
    status = "not-started"
    if transfer:
        status = "assisted"
    elif first:
        status = "correct" if first["outcome"] == "matched" else "incorrect"
    elif start:
        status = "skipped" if ended else "in-progress"
    timing = None
    if transfer:
        timing = "before-pick" if not first or transfer["seq"] < first["seq"] else "after-pick"
    return {"status": status, "finished": ended, "denominator": int(bool(first or transfer)),
            "numerator": int(status == "correct"), "transfer": timing}
