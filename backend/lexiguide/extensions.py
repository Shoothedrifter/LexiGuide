"""Pilot preview gates. A roster alone never enables a module."""

from importlib import import_module
from importlib.util import find_spec
import re
from urllib.parse import urlsplit

from .access_policy import deny
from .consents import is_guardian, is_synthetic, is_teacher
from .identity import principal_for

FEATURES = {
    "words": ("word_reviews", {"student", "teacher"}),
    "writing": ("rubrics", {"student", "teacher", "guardian"}),
    "exams": ("exam_plans", {"student", "teacher"}),
    "messages": ("school_messages", {"teacher", "guardian"}),
    "games": ("games", {"student"}),
    "wall": ("games", {"teacher", "student"}),
    "pdf": ("pdf_materials", {"teacher", "student"}),
    "chinese": ("chinese", {"student"}),
}


def modules():
    for name in dict.fromkeys(v[0] for v in FEATURES.values()):
        if find_spec("." + name, __package__):
            module = import_module("." + name, __package__)
            if hasattr(module, "router"):
                yield module


def set_extension(pilot, school, key, enabled=True):
    """Offline only. Synthetic school deployments are the only supported audience."""
    if (
        key not in FEATURES
        or type(enabled) is not bool
        or (
            enabled
            and urlsplit(pilot.settings.pilot_origin).hostname
            not in {"127.0.0.1", "localhost", "pilot.test", "::1"}
        )
    ):
        raise ValueError("Unsupported school preview")
    with pilot.transaction(write=True) as db:
        if not db.execute("SELECT 1 FROM schools WHERE id=?", (school,)).fetchone():
            raise ValueError("Unknown school")
        sql = (
            "INSERT OR IGNORE INTO pilot_extensions VALUES (?,?)"
            if enabled
            else "DELETE FROM pilot_extensions WHERE school_id=? AND feature=?"
        )
        db.execute(sql, (school, key))


def eligible(pilot, db, learner):
    return (
        not db.execute("SELECT 1 FROM erasure_ledger WHERE learner_id=?", (learner,)).fetchone()
        and is_synthetic(pilot, db, learner)
        and is_synthetic(pilot, db, learner, "evaluation")
    )


def enabled(db, school, key):
    return bool(
        db.execute("SELECT 1 FROM pilot_extensions WHERE school_id=? AND feature=?", (school, key)).fetchone()
    )


def available(pilot, db, p):
    keys = {key for key, (_, roles) in FEATURES.items() if p.roles & roles and enabled(db, p.school_id, key)}
    if "games" not in keys and "student" in p.roles:
        keys.discard("wall")
    if not keys:
        return []
    if "student" in p.roles:
        if "pdf" in keys and not is_synthetic(pilot, db, p.user_id, "photos"):
            keys.discard("pdf")
        return sorted(keys) if eligible(pilot, db, p.user_id) else []
    relates = is_guardian if "guardian" in p.roles else is_teacher
    for row in db.execute(
        "SELECT id FROM users WHERE school_id=? AND active=1 AND role='student'", (p.school_id,)
    ):
        if relates(db, p.user_id, row[0], pilot.now_ms()) and eligible(pilot, db, row[0]):
            return sorted(keys)
    return []


def require_extension(request, db, key):
    p = principal_for(request, db)
    if key not in available(request.app.state.pilot, db, p):
        deny()
    return p


def restore_extensions(db):
    # Disclosures, deadlines and user-deleted work must never travel back in time.
    # A snapshot can only retain switches which the live school still has enabled.
    db.execute("""DELETE FROM main.pilot_extensions WHERE (school_id, feature) NOT IN
                   (SELECT school_id, feature FROM live.pilot_extensions)""")
    tables = [
        row[0]
        for row in db.execute("SELECT name FROM main.sqlite_master WHERE type='table' ORDER BY rowid")
        if re.fullmatch(r"e[wremgpc]_[a-z0-9_]+", row[0])
    ]
    db.execute("PRAGMA defer_foreign_keys=ON")
    for table in reversed(tables):
        db.execute(f"DELETE FROM main.{table}")
    for table in tables:
        db.execute(f"INSERT INTO main.{table} SELECT * FROM live.{table}")
