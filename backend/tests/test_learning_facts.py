"""Synthetic pilot receipts, independent checks and allocation-based coverage."""
from contextlib import closing
from pathlib import Path
import sqlite3
from uuid import uuid4

import pytest

from lexiguide.contracts import iso_time
from lexiguide.errors import ApiError
from lexiguide.evidence_reading import ReadingStore


DAY = 86_400_000
NOW = 1_800_000_000_000
PACK = "reading-01.v1"


def command(seq, kind, value=""):
    return {"requestId": str(uuid4()), "version": seq, "action": kind, "value": value}


@pytest.fixture
def reading(tmp_path):
    store = ReadingStore(tmp_path, 30, clock=lambda: NOW,
                         pilot_path=tmp_path / "pilot.sqlite3", summary_days=60)
    with closing(store.connect()) as db:
        db.executescript("CREATE TABLE users (id TEXT PRIMARY KEY);")
        migration = Path(__file__).parents[1] / "lexiguide" / "migrations" / "003_facts.sql"
        db.executescript(migration.read_text())
    store.initialize()
    return store


def assign(store, learner, *, allocated=False, status="assigned"):
    attempt = str(uuid4())
    with closing(store.connect()) as db, db:
        db.execute("INSERT INTO users VALUES (?)", (learner,))
        db.execute("INSERT INTO attempts VALUES (?,?,?,?)", (attempt, str(uuid4()), PACK, iso_time(NOW)))
        db.execute("""INSERT INTO attempt_context
            (attempt_id, learner_id, source, pack_version, policy_version)
            VALUES (?, ?, 'reading', ?, 'reading-v1')""", (attempt, learner, PACK))
        if allocated:
            db.execute("""INSERT INTO measurement_allocations
                (learner_id, wave, item_version, purpose, cohort, status, expires_ms, stream_id)
                VALUES (?, 'w1', 'reading-01.v1:seat', 'baseline', 'main', ?, ?, ?)""",
                       (learner, status, NOW + 60 * DAY, attempt))
    return attempt


def approved(db):
    assert db.in_transaction
    return True


def test_fact_failure_rolls_back_event_and_retry_is_idempotent(reading):
    attempt = assign(reading, "learner")
    step = command(0, "more")
    with closing(reading.connect()) as db, db:
        db.execute("""CREATE TRIGGER reject_offer BEFORE INSERT ON learning_facts
                      WHEN NEW.source='reading-offer' BEGIN SELECT RAISE(ABORT, 'offer failed'); END""")
    reading.clock = lambda: NOW + 15
    with pytest.raises(sqlite3.IntegrityError, match="offer failed"):
        reading.submit(attempt, step, guard=approved)
    with closing(reading.connect()) as db, db:
        assert db.execute("SELECT updated FROM attempts").fetchone()[0] == iso_time(NOW)
        assert db.execute("SELECT COUNT(*) FROM events").fetchone()[0] == 0
        assert db.execute("SELECT COUNT(*) FROM learning_facts").fetchone()[0] == 0
        db.execute("DROP TRIGGER reject_offer")
    result = reading.submit(attempt, step, guard=approved)
    assert "report" not in result and result["attemptId"] == attempt and result["version"] == 1
    reading.clock = lambda: NOW + 99
    assert reading.submit(attempt, step, guard=approved) == result
    from lexiguide.learning_facts import append_fact
    with closing(reading.connect()) as db, db:
        rows = db.execute("SELECT * FROM learning_facts ORDER BY source").fetchall()
        assert [(r["source"], r["kind"], r["seq"], r["occurred_ms"]) for r in rows] == [
            ("reading", "more", 1, NOW + 15), ("reading-offer", "hint-offered", 1, NOW + 15)]
        assert not append_fact(db, dict(rows[0]))
        assert db.execute("SELECT COUNT(*) FROM learning_facts").fetchone()[0] == 2
        with pytest.raises((ValueError, sqlite3.IntegrityError)):
            append_fact(db, {**dict(rows[0]), "seq": 2, "outcome_code": "private answer text"})


def test_pilot_cannot_be_opened_by_demo_link_or_write_unowned_events(reading):
    attempt = assign(reading, "learner")
    with closing(reading.connect()) as db, db:
        token = db.execute("SELECT report FROM attempts").fetchone()[0]
        db.execute("DELETE FROM attempt_context")
    with pytest.raises(ApiError):
        reading.open(attempt)
    with pytest.raises(ApiError):
        reading.report(token)
    with pytest.raises(ApiError):
        reading.submit(attempt, command(0, "hint"))
    with pytest.raises(ApiError):
        reading.submit(attempt, command(0, "hint"), guard=approved)
    with closing(reading.connect()) as db:
        assert db.execute("SELECT COUNT(*) FROM events").fetchone()[0] == 0


def test_practice_projection_minimizes_text_and_distinguishes_previews(reading):
    attempt = assign(reading, "learner")
    for i, step in enumerate([("more",), ("clarify", "question"), ("pause-choice", "thinking"),
                              ("hint",), ("pick", "p1s1"), ("pick", "p3s2"),
                              ("reason", "Private free text"), ("reason", "Another private reason"),
                              ("next",)]):
        reading.submit(attempt, command(i, *step), guard=approved)
    from lexiguide.projection import attempt_summary
    with closing(reading.connect()) as db:
        rows = [dict(r) for r in db.execute("SELECT * FROM learning_facts")]
        assert "Private free text" not in str(rows) and "p3s2" not in str(rows)
        assert [(r["first_pick"], r["outcome_code"]) for r in rows if r["kind"] == "pick"] == [
            (1, "retry"), (0, "matched")]
        assert {r["question_id"] for r in rows if r["kind"] == "hint-offered"} == {"friends", "routine"}
        assert all(r["pack_version"] == PACK and r["policy_version"] == "reading-v1"
                   and r["skill_id"] == "explicit-evidence" and r["purpose"] == "practice" for r in rows)
        summary = attempt_summary(db, "learner", attempt, NOW)
        assert summary["practice"] == dict(numerator=0, denominator=1, laterMatches=1, hints=1,
                                          offers=2, beforePick=0, afterPick=0, clarifications=1, pauseChoices=1)
        assert summary["check"]["denominator"] == 0
        assert attempt_summary(db, "stranger", attempt, NOW) is None


def test_day_42_counts_attempts_transfers_and_missing_after_raw_cleanup(reading):
    from lexiguide.projection import attempt_summary, measurement_summary
    attempts = {}
    for learner, steps in {
        "matched": [("pick", "f4")],
        "retry": [("pick", "f3"), ("pick", "f4")],
        "before": [("use-help",)],
        "after": [("pick", "f4"), ("use-help",)],
        "opened": [],
    }.items():
        attempts[learner] = attempt = assign(reading, learner, allocated=True)
        for i, step in enumerate([("start-check",), *steps]):
            reading.submit(attempt, command(i, *step), guard=approved)
    assign(reading, "withdrawn", allocated=True, status="withdrawn")
    assign(reading, "lost", allocated=True, status="technical-loss")
    with closing(reading.connect()) as db, db:
        db.execute("INSERT INTO users VALUES ('missing')")
        db.execute("""INSERT INTO measurement_allocations
            (learner_id, wave, item_version, purpose, cohort, status, expires_ms)
            VALUES ('missing','w1','reading-01.v1:seat','baseline','main','assigned',?)""", (NOW + 60 * DAY,))

    def project():
        with closing(reading.connect()) as db:
            return measurement_summary(db, "w1", "baseline", "main", reading.clock())

    baseline = project()
    assert baseline == dict(planned=6, missing=2, withdrawn=1, technicalLoss=1, numerator=1,
                            denominator=4, laterMatches=1, beforePick=1, afterPick=1)
    reading.clock = lambda: NOW + 42 * DAY
    reading.cleanup()
    with closing(reading.connect()) as db:
        for table in ("events", "attempts", "attempt_context"):
            assert db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] == 0
        summary = attempt_summary(db, "retry", attempts["retry"], reading.clock())
        assert summary["check"]["numerator"] == 0 and summary["check"]["laterMatches"] == 1
        assert summary["check"]["denominator"] == 1
    assert project() == baseline
    reading.clock = lambda: NOW + 60 * DAY
    assert project() == baseline
    reading.clock = lambda: NOW + 60 * DAY + 1
    assert project() is None
    with closing(reading.connect()) as db:
        assert attempt_summary(db, "retry", attempts["retry"], reading.clock()) is None
    reading.cleanup()
    with closing(reading.connect()) as db:
        assert db.execute("SELECT COUNT(*) FROM learning_facts").fetchone()[0] == 0
        assert db.execute("SELECT COUNT(*) FROM measurement_allocations").fetchone()[0] == 0


def test_pilot_refuses_replaced_database_symlink(reading, tmp_path):
    moved = reading.path.rename(tmp_path / "other.sqlite3")
    reading.path.symlink_to(moved)
    with pytest.raises(ValueError):
        reading.cleanup()


def test_expired_first_pick_cannot_turn_a_retained_allocation_into_missing(reading):
    from lexiguide.projection import measurement_summary

    attempt = assign(reading, "learner", allocated=True)
    with closing(reading.connect()) as db, db:
        db.execute("UPDATE measurement_allocations SET expires_ms=?", (NOW + 100 * DAY,))
    reading.submit(attempt, command(0, "start-check"), guard=approved)
    reading.submit(attempt, command(1, "pick", "f4"), guard=approved)
    reading.clock = lambda: NOW + 61 * DAY
    reading.cleanup()
    with closing(reading.connect()) as db:
        assert measurement_summary(db, "w1", "baseline", "main", reading.clock()) is None


@pytest.mark.parametrize("support,answer,section", [
    ([("hint",)], "p3s2", "practice"),
    ([("more",)], "p3s2", "practice"),
    ([("more",), ("pick", "p3s2"), ("reason", "He finds it hard to make friends."), ("next",)],
     "p4s1", "practice"),
    ([("start-check",), ("use-help",)], "f4", "check"),
])
def test_earlier_support_expiring_cannot_promote_a_later_first_pick(reading, support, answer, section):
    from lexiguide.projection import attempt_summary

    reading.summary_days = 49
    attempt = assign(reading, "learner")
    for seq, step in enumerate(support):
        reading.submit(attempt, command(seq, *step), guard=approved)
    reading.clock = lambda: NOW + DAY
    reading.submit(attempt, command(len(support), "pick", answer), guard=approved)
    with closing(reading.connect()) as db:
        assert attempt_summary(db, "learner", attempt, reading.clock())[section]["numerator"] == 0
    reading.clock = lambda: NOW + 49 * DAY + 1
    reading.cleanup()
    with closing(reading.connect()) as db:
        result = attempt_summary(db, "learner", attempt, reading.clock())[section]
        assert result["denominator"] == 1 and result["numerator"] == 0
        assert result["hints"] == result["offers"] == result["beforePick"] == 0
        assert not db.execute("SELECT 1 FROM events").fetchone()


def test_later_unapproved_navigation_does_not_invalidate_a_resolved_check(reading):
    from lexiguide.projection import attempt_summary

    attempt = assign(reading, "learner")
    for seq, step in enumerate([("start-check",), ("pick", "f4"), ("reason", "She moves her bag to free the seat.")]):
        result = reading.submit(attempt, command(seq, *step), guard=approved)
    assert result["stage"] == "resolved"
    reading.submit(attempt, command(3, "next"), guard=lambda db: False)
    with closing(reading.connect()) as db:
        assert attempt_summary(db, "learner", attempt, NOW)["check"]["numerator"] == 1
        assert not db.execute("SELECT 1 FROM learning_facts WHERE seq=4").fetchone()
