"""Pilot preview gates. A roster alone never enables a module."""

from importlib import import_module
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
        yield import_module("." + name, __package__)


def export_records(pilot, db, learner, now):
    """Even a download requested earlier must satisfy current permissions."""
    records = {}
    if not eligible(pilot, db, learner):
        return records
    for module in modules():
        key = module.__name__.split(".")[-1]
        if key == "pdf_materials":
            if not is_synthetic(pilot, db, learner, "photos"):
                continue
            days = min(pilot.settings.material_retention_days, pilot.settings.retention_days, 30)
            data = module.export(db, learner, now, days=days)
        else:
            data = module.export(db, learner, now)
        if data:
            records[key] = data
    return records


def cleanup_extensions(db, now, days, material_days):
    from . import pdf_materials
    from .retention import DAY_MS

    for module in modules():
        limit = min(days, 30)
        if module is pdf_materials:
            limit = min(limit, material_days)
        module.cleanup(db, now - limit * DAY_MS)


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
    if "wall" in keys and not enabled(db, p.school_id, "games"):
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
    if request.headers.get("x-lexiguide-owner", p.user_id) != p.user_id:
        deny()
    if key not in available(request.app.state.pilot, db, p):
        deny()
    return p


def _restore_scope(db, pilot):
    """Resolve authority against the recovered roster after revocations have been replayed."""
    import sqlite3
    from types import SimpleNamespace

    from .school_messages import _contacts

    db.execute("CREATE TEMP TABLE restore_students(id TEXT PRIMARY KEY, school TEXT, photos INTEGER)")
    db.execute("CREATE TEMP TABLE restore_threads(id TEXT PRIMARY KEY, learner TEXT, teacher TEXT, guardian TEXT)")
    # Restore normally uses tuples. The same consent and thread checks as a live
    # request use named columns and must see main's grants, never live's additions.
    original = db.row_factory
    db.row_factory = sqlite3.Row
    try:
        for learner, school in db.execute("SELECT id,school_id FROM main.users WHERE active=1 AND role='student'"):
            if eligible(pilot, db, learner):
                db.execute("INSERT INTO restore_students VALUES (?,?,?)",
                           (learner, school, is_synthetic(pilot, db, learner, "photos")))
        for teacher, school in db.execute("SELECT id,school_id FROM main.users WHERE active=1 AND role='teacher'"):
            actor = SimpleNamespace(user_id=teacher, school_id=school)
            db.executemany("INSERT INTO restore_threads VALUES (?,?,?,?)", (
                (c["id"], c["learnerId"], teacher, c["contact"]) for c in _contacts(db, pilot, actor)))
    finally:
        db.row_factory = original
    db.execute("""CREATE TEMP TABLE restore_members AS
        SELECT m.class_id,m.user_id,u.school_id,u.role FROM main.memberships m
        JOIN main.classrooms c ON c.id=m.class_id
        JOIN live.classrooms l ON l.id=c.id AND l.school_id=c.school_id
        JOIN main.users u ON u.id=m.user_id AND u.school_id=c.school_id
        WHERE u.active=1 AND m.revoked_ms IS NULL AND m.granted_ms<=?
            AND (u.role='teacher' OR u.id IN (SELECT id FROM restore_students))""", (pilot.now_ms(),))
    db.execute("CREATE UNIQUE INDEX temp.restore_member ON restore_members(class_id,user_id)")


def restore_extensions(db, pilot):
    from .retention import DAY_MS
    from .word_reviews import _orphans as prune_words

    now = pilot.now_ms()
    cutoff = now - min(pilot.settings.retention_days, 30) * DAY_MS
    # Disclosures, deadlines and user-deleted work must never travel back in time.
    # A snapshot can only retain switches which the live school still has enabled.
    db.execute("""DELETE FROM main.pilot_extensions WHERE (school_id, feature) NOT IN
                   (SELECT school_id, feature FROM live.pilot_extensions)""")
    tables = [
        row[0]
        for row in db.execute("SELECT name FROM main.sqlite_master WHERE type='table' ORDER BY rowid")
        if re.fullmatch(r"e[wremgpc]_[a-z0-9_]+", row[0])
    ]
    _restore_scope(db, pilot)
    for table in reversed(tables):
        db.execute(f"DELETE FROM main.{table}")

    def copy(table, predicate, params=()):
        db.execute(f"INSERT INTO main.{table} SELECT x.* FROM live.{table} x WHERE {predicate}", params)

    # Import current rows in dependency order. Only main has the recovered
    # authority. A live-only user, classroom or membership cannot be added here.
    student = "x.learner_id IN (SELECT id FROM restore_students)"
    teacher = "SELECT class_id,user_id FROM restore_members WHERE role='teacher'"
    member = "SELECT class_id,user_id FROM restore_members WHERE role='student'"
    copy("ew_packs", f"(x.class_id,x.teacher_id) IN ({teacher})")
    copy("ew_memory", student)
    copy("ew_cards", f"""{student} AND (x.story IS NOT NULL OR EXISTS (
        SELECT 1 FROM main.ew_packs p WHERE p.id=x.pack_id AND p.version=x.version
        AND (p.class_id,x.learner_id) IN ({member})))""")
    copy("ew_reviews", """EXISTS (SELECT 1 FROM main.ew_cards c WHERE c.learner_id=x.learner_id
        AND x.card_id IN (c.card_id,c.assignment_card))""")
    prune_words(db)

    def publication(owner):
        return f"""(x.class_id IS NULL AND (x.{owner},x.school_id) IN (SELECT id,school FROM restore_students))
            OR (x.class_id,x.{owner},x.school_id) IN (
                SELECT class_id,user_id,school_id FROM restore_members WHERE role='teacher')"""

    def recipient(table, key, owner):
        return f"""{student} AND EXISTS (SELECT 1 FROM main.{table} p WHERE p.id=x.{key}
            AND ((p.class_id IS NULL AND x.learner_id=p.{owner}) OR (p.class_id,x.learner_id) IN ({member})))"""

    copy("er_tasks", publication("author_id"))
    copy("er_works", recipient("er_tasks", "task_id", "author_id"))
    db.execute("DELETE FROM main.er_tasks WHERE id NOT IN (SELECT task_id FROM main.er_works)")
    copy("er_versions", "x.work_id IN (SELECT id FROM main.er_works)")
    copy("er_shares", """EXISTS (
        SELECT 1 FROM main.er_versions v JOIN main.er_works w ON w.id=v.work_id
        JOIN main.guardians g ON g.learner_id=w.learner_id AND g.guardian_id=x.guardian_id
        JOIN restore_students s ON s.id=w.learner_id
        JOIN main.users u ON u.id=g.guardian_id AND u.active=1 AND u.role='guardian' AND u.school_id=s.school
        WHERE v.work_id=x.work_id AND v.version=x.version AND g.revoked_ms IS NULL
        AND g.granted_ms=x.granted_ms AND g.granted_ms<=?)""", (now,))
    copy("er_receipts", """x.task_id IN (SELECT id FROM main.er_tasks)
        AND (x.work_id IS NULL OR x.work_id IN (SELECT id FROM main.er_works))""")

    # Resolve expiry before matching receipts and attempts. Their parent may
    # expire earlier and the later general cleanup cannot unlink these IDs.
    copy("ee_exams", f"({publication('owner_id')}) AND x.created_ms>=?", (cutoff,))
    copy("ee_recipients", recipient("ee_exams", "exam_id", "owner_id"))
    db.execute("DELETE FROM main.ee_exams WHERE id NOT IN (SELECT exam_id FROM main.ee_recipients)")
    copy("ee_attempts", f"{student} AND x.started_ms>=?", (cutoff,))
    # Rehearsal answers belong to the pupil even if the calendar was removed.
    db.execute("""UPDATE main.ee_attempts SET exam_id=NULL, exam_version=NULL WHERE exam_id IS NOT NULL
        AND (exam_id,learner_id) NOT IN (SELECT exam_id,learner_id FROM main.ee_recipients)""")
    copy("ee_requests", """(x.resource_id,x.actor_id) IN (
        SELECT id,owner_id FROM main.ee_exams UNION ALL SELECT id,learner_id FROM main.ee_attempts)""")

    for table, author in (("em_messages", "sender"), ("em_notes", "author")):
        copy(table, f"""EXISTS (SELECT 1 FROM restore_threads t WHERE t.id=x.thread
            AND t.learner=x.learner AND x.{author} IN (t.teacher,t.guardian))""")

    copy("eg_runs", student)
    copy("eg_dress", student)
    copy("eg_showcase", student)
    copy("eg_rooms", "x.class_id IN (SELECT class_id FROM restore_members WHERE role='teacher')")
    copy("eg_posts", f"""x.class_id IN (SELECT class_id FROM main.eg_rooms) AND EXISTS (
        SELECT 1 FROM main.eg_showcase s WHERE s.id=x.showcase_id AND (x.class_id,s.learner_id) IN ({member}))""")
    copy("eg_reactions", f"""EXISTS (SELECT 1 FROM main.eg_posts p WHERE p.id=x.post_id
        AND (p.class_id,x.learner_id) IN ({member}))""")
    copy("ep_revisions", f"""(x.status='private' AND x.owner_id IN (SELECT id FROM restore_students WHERE photos))
        OR (x.status='draft' AND x.owner_id IN (SELECT id FROM main.users WHERE role='teacher' AND active=1))
        OR (x.class_id,x.owner_id) IN ({teacher})""")
    copy("ec_answers", student)
    for table in ("restore_members", "restore_threads", "restore_students"):
        db.execute(f"DROP TABLE temp.{table}")
