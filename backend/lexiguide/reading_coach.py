"""Local coaching for the signed-in learner. Store no extra history or inferred labels."""
from .skill_progress import POLICY, SKILLS, status


def _next_step(skill, level, rows, profile):
    # A strategy for the next practice, never an answer or an automatic level change.
    if level == 1:
        return None
    if all(row["num"] == row["den"] and not row["hints"] for row in rows):
        return "explain"
    if "short-steps" in profile.get("preferences", ()):
        return "short-step"
    return {"explicit-evidence": "find-clue", "inference": "connect-clues",
            "context-meaning": "read-around"}[skill]


def reading_coach(db, learner, now, history, packs, profile):
    """Use only reading_history's consent, classroom and expiry filtered practice receipts.

    Show raw counts across up to three distinct texts per skill, including work in progress.
    These aren't the same-level trend or a mastery estimate used to rank new texts.
    """
    cards = []
    for skill in SKILLS:
        latest = {}
        for item in history:
            pack = packs.get(item["pack"])
            counts = item["skills"].get(skill)
            if not pack or item["policyVersion"] != POLICY or not counts or not counts["den"]:
                continue
            latest.setdefault(pack.pack_id, counts)
            if len(latest) == 3:
                break
        if not latest:
            continue
        support = status(db, learner, skill, now)
        level = support["lockedLevel"] or support["level"]
        source = ("teacher" if support["lockedLevel"] else
                  "choice" if support["decision"] != "default" else "default")
        rows = latest.values()
        cards.append(dict(skill=skill, level=level, source=source, readings=len(latest),
                          firstTries=sum(r["den"] for r in rows),
                          withoutHints=sum(r["num"] for r in rows),
                          hints=sum(r["hints"] for r in rows),
                          nextStep=_next_step(skill, level, rows, profile)))
    return cards
