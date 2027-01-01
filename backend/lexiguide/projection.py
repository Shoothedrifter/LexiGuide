"""Replay only retained facts. Callers authorize the subject or evaluation scope."""
from collections import defaultdict


def _score(rows):
    """Each list describes exactly one learner, attempt and item."""
    first = next((r for r in rows if r["first_pick"] == 1), None)
    transfer = next((r["transfer"] for r in rows if r["transfer"]), None)
    unassisted = first is not None and first["unassisted_first"] == 1 and not transfer
    return dict(numerator=int(unassisted and first["outcome_code"] == "matched"),
                denominator=int(first is not None or transfer is not None),
                beforePick=int(transfer == "before-pick"), afterPick=int(transfer == "after-pick"),
                laterMatches=sum(r["first_pick"] == 0 and r["outcome_code"] == "matched" for r in rows))


def _sum_scores(groups):
    total = _score([])
    for group in groups:
        for key, count in _score(group).items():
            total[key] += count
    return total


def _section(rows):
    groups = defaultdict(list)
    for row in rows:
        groups[row["question_id"]].append(row)
    counts = _sum_scores(groups.values())
    for kind, key in (("hint", "hints"), ("hint-offered", "offers"), ("clarify", "clarifications"),
                      ("pause-choice", "pauseChoices")):
        counts[key] = sum(r["kind"] == kind for r in rows)
    return counts


def attempt_summary(db, learner_id, attempt_id, now_ms):
    rows = db.execute("""SELECT * FROM learning_facts
        WHERE learner_id=? AND stream_id=? AND expires_ms>=? ORDER BY seq""",
        (learner_id, attempt_id, now_ms)).fetchall()
    if not rows:
        return None
    return {"attemptId": attempt_id, "pack": rows[0]["pack_version"], "version": rows[-1]["seq"],
            "practice": _section([r for r in rows if r["purpose"] == "practice"]),
            "check": _section([r for r in rows if r["purpose"] != "practice"])}


def measurement_summary(db, wave, purpose, cohort, now_ms):
    """Count allocated items, including learners who never opened a reading."""
    rows = db.execute("""SELECT a.learner_id, a.item_version, a.status,
        f.seq, f.kind, f.first_pick, f.unassisted_first, f.transfer, f.outcome_code
        FROM measurement_allocations a LEFT JOIN learning_facts f ON
          a.learner_id=f.learner_id AND a.stream_id=f.stream_id
          AND a.item_version=f.pack_version || ':' || f.question_id
          AND a.purpose=f.purpose AND a.cohort=f.cohort AND f.expires_ms>=?
        WHERE a.wave=? AND a.purpose=? AND a.cohort=? AND a.expires_ms>=?
        ORDER BY f.seq""", (now_ms, wave, purpose, cohort, now_ms)).fetchall()
    if not rows:
        return None
    groups = defaultdict(list)
    excluded = {"withdrawn": set(), "technical-loss": set()}
    for row in rows:
        item = (row["learner_id"], row["item_version"])
        if row["status"] == "assigned":
            groups[item].append(row)
        else:
            excluded[row["status"]].add(item)
    total = _sum_scores(groups.values())
    return {**total, "planned": len(groups), "missing": len(groups) - total["denominator"],
            "withdrawn": len(excluded["withdrawn"]), "technicalLoss": len(excluded["technical-loss"])}
