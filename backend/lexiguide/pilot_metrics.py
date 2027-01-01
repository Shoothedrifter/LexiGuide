"""Read-only rehearsal. No connection to the roster, school data, or an output directory."""

from collections import Counter, defaultdict
from dataclasses import dataclass
from fractions import Fraction

from .measurement import score_probe

Score = tuple[int, int]


@dataclass(frozen=True)
class Pair:
    subject: str
    before: Score | None
    after: Score | None
    exclusion: str | None = None


def _ratio(num, den):
    return dict(num=num, den=den, rate=num / den if den else None)


def paired(rows):
    """Average within-person changes first. Report pooled item ratios independently."""
    eligible, reasons, seen = [], Counter(), set()
    for row in rows:
        if row.subject in seen:
            raise ValueError("One record per participant is required")
        seen.add(row.subject)
        for score in (row.before, row.after):
            if score is not None and not 0 <= score[0] <= score[1]:
                raise ValueError("Inconsistent item totals")
        if row.exclusion:
            reasons[row.exclusion] += 1
        elif not row.before or not row.after or not row.before[1] or not row.after[1]:
            reasons["no-valid-items"] += 1
        else:
            eligible.append((row.before, row.after))
    pending = reasons.pop("pending", 0)
    changes = [Fraction(*end) - Fraction(*base) for base, end in eligible]

    def pooled(index):
        return tuple(sum(pair[index][k] for pair in eligible) for k in (0, 1))

    base, end = pooled(0), pooled(1)
    return dict(
        enrolled=len(seen),
        pairs=len(changes),
        pending=pending,
        missing=sum(reasons.values()),
        missingReasons=dict(reasons),
        baseline=_ratio(*base),
        endline=_ratio(*end),
        meanDeltaPp=float(100 * sum(changes) / len(changes)) if changes else None,
        pooledDeltaPp=float(100 * (Fraction(*end) - Fraction(*base))) if changes else None,
    )


@dataclass(frozen=True)
class Receipt:
    subject: str
    wave: str
    form: str
    item: int
    seq: int
    action: str
    outcome: str
    cohort: str = "main"


# Allocation is independent of observed answers. Never use the final attendance list as the denominator.
ROSTER = ("a", "b", "c")
FORMS = {
    "baseline": ("harbour-bell.v1", 0),
    "weekly": ("hill-post.v1", 7),
    "weekly-2": ("map-cart.v1", 14),
    "weekly-3": ("rain-bench.v1", 21),
    "weekly-4": ("garden-pots.v1", 28),
    "weekly-5": ("bakery-window.v1", 35),
    "endline": ("lantern-shed.v1", 42),
}
SUMMARY_DAYS = 49
CHECKPOINTS = (0, 14, 30, 42, 50)


def fixture():
    receipts = []
    for subject in ROSTER:
        for wave, (form, _) in FORMS.items():
            if (subject, wave) == ("c", "endline"):
                continue
            for q in (1, 2):
                correct = q == 1 or (subject, wave) == ("a", "endline")
                receipts.append(Receipt(subject, wave, form, q, 1, "pick", "matched" if correct else "retry"))
                if not correct:
                    receipts.append(Receipt(subject, wave, form, q, 2, "pick", "matched"))
            receipts.append(Receipt(subject, wave, form, 3, 1, "skip-check", "left-check"))
    return tuple(receipts)


def _probe(groups, subject, wave, cohort):
    scores = [score_probe(groups[subject, wave, q], (cohort,)) for q in (1, 2, 3)]
    return tuple(sum(s[key] for s in scores) for key in ("num", "den"))


def _practice(day):
    # Independent article receipts, with one abandoned task. An offer never counts as a hint.
    tasks = (
        (0, ("pick", "hint-offered", "next")),
        (14, ("pick", "hint", "hint", "clarify", "pause-choice")),
        (30, ("pick", "hint", "hint", "hint", "next")),
    )
    retained = [(d, a) for d, a in tasks if d <= day <= d + SUMMARY_DAYS]
    completed = [(d, a) for d, a in retained if "next" in a]
    hints = sum(a.count("hint") for _, a in completed)
    counts = Counter(action for _, actions in retained for action in actions)
    base = [a.count("hint") for d, a in completed if d == 0]
    late = [a.count("hint") for d, a in completed if d >= 30]
    return dict(
        started=len(retained),
        completed=len(completed),
        completionRate=len(completed) / len(retained) if retained else None,
        hints=hints,
        hintsPerArticle=hints / len(completed) if completed else None,
        hintChange=(sum(late) / len(late)) / (sum(base) / len(base)) - 1 if late and sum(base) else None,
        unfinishedHints=counts["hint"] - hints,
        offers=counts["hint-offered"],
        clarifications=counts["clarify"],
        pauses=counts["pause-choice"],
    )


def replay(receipts, day):
    unique, cohorts, groups = {}, {}, defaultdict(list)
    for row in receipts:
        if (
            row.subject not in ROSTER
            or row.wave not in FORMS
            or row.form != FORMS[row.wave][0]
            or row.item not in (1, 2, 3)
            or row.cohort not in ("main", "listen")
            or cohorts.setdefault(row.subject, row.cohort) != row.cohort
        ):
            raise ValueError("Receipt does not match frozen group or allocation")
        key = (row.subject, row.wave, row.item, row.seq)
        if key in unique:
            if unique[key] != row:
                raise ValueError("Conflicting receipt")
            continue
        unique[key] = row
        assigned = FORMS[row.wave][1]
        if assigned <= day <= assigned + SUMMARY_DAYS:
            groups[row.subject, row.wave, row.item].append(
                dict(seq=row.seq, action=row.action, outcome=row.outcome)
            )

    buckets = {"main": [], "listen": []}
    for subject in ROSTER:
        cohort = cohorts.get(subject, "main")
        before, after = (_probe(groups, subject, wave, cohort) for wave in ("baseline", "endline"))
        exclusion = (
            "expired"
            if day > SUMMARY_DAYS
            else "pending"
            if day < 42
            else "absent"
            if subject == "c" and not after[1]
            else None
        )
        buckets[cohort].append(Pair(subject, before, after, exclusion))

    def cohort_report(cohort):
        rows = buckets[cohort]
        waves = {}
        for wave, (_, assigned) in FORMS.items():
            if assigned <= day <= assigned + SUMMARY_DAYS:
                scores = [_probe(groups, row.subject, wave, cohort) for row in rows]
                waves[wave] = {
                    **_ratio(sum(s[0] for s in scores), sum(s[1] for s in scores)),
                    "missingItems": len(rows) * 3 - sum(s[1] for s in scores),
                }
        observed = [w for w in range(1, 6) if waves.get("weekly" if w == 1 else f"weekly-{w}", {}).get("den")]
        return {**paired(rows), "waves": waves, "observedWeeks": observed}

    # Fictional feedback follows the 30-day visit window. Each visit records at most one decision.
    visits = [
        (teacher, ms) for d, teacher, ms in ((14, "t1", 18200), (30, "t1", 30000)) if d <= day <= d + 30
    ]
    timings = [ms for _, ms in visits]
    responses = (True, False, None) if 42 <= day <= 42 + SUMMARY_DAYS else ()
    valid = [r for r in responses if r is not None]
    return dict(
        day=day,
        main=cohort_report("main"),
        listen=cohort_report("listen"),
        practice=_practice(day),
        teacher=dict(
            teachers=len({t for t, _ in visits}),
            decisions=len(timings),
            elapsedMs=timings,
            under30s=sum(t < 30000 for t in timings),
        ),
        interviews={**_ratio(sum(valid), len(valid)), "missing": len(responses) - len(valid)},
    )


def rehearsal():
    sample = fixture()
    return dict(
        synthetic=True,
        readyForStudents=False,
        realParticipants=0,
        ruleVersion="paired.v1",
        calendar="Asia/Hong_Kong",
        summaryDays=SUMMARY_DAYS,
        assignments=FORMS,
        enrolled=len(ROSTER),
        itemsPerForm=3,
        checkpoints=[replay(sample, day) for day in CHECKPOINTS],
    )
