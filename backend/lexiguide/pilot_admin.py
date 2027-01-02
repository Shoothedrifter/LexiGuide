"""Offline management. The HTTP service cannot create a roster or grant consent."""
import argparse
import json
from pathlib import Path
import re

from .config import get_settings
from .consents import PURPOSES, record_consent
from .identity import issue_invitation
from .pilot_accounts import (
    issue_registration_code, reserve_roster_username, revoke_registration_code, seed_rehearsal_codes,
)
from .pilot_db import PilotDB
from .retention import DAY_MS


def _identifier(text):
    if not isinstance(text, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", text):
        raise ValueError("Use an opaque roster identifier")
    return text


def provision(pilot, roster, *, seed_codes=False):
    """Insert a reviewed roster as one unit. Never reactivate or replace a prior record."""
    with pilot.transaction(write=True) as db:
        mode = pilot.settings.pilot_access_mode
        bind_names = mode in ("school", "rehearsal") and db.execute(
            "SELECT 1 FROM schema_migrations WHERE version=26").fetchone()
        for school in roster["schools"]:
            school_id = _identifier(school["id"])
            db.execute("INSERT OR IGNORE INTO schools VALUES (?)", (school_id,))
            for user in school["users"]:
                user_id = _identifier(user["id"])
                db.execute("INSERT INTO users(id,school_id,role) VALUES (?,?,?)",
                           (user_id, school_id, user["role"]))
                if bind_names:
                    reserve_roster_username(db, mode, user_id, user)
            for group in school["classes"]:
                group_id = _identifier(group["id"])
                db.execute("INSERT INTO classrooms VALUES (?,?)", (group_id, school_id))
                for member in group["members"]:
                    if not db.execute("""SELECT 1 FROM users WHERE school_id=? AND id=? AND active=1
                                          AND role IN ('student','teacher')""", (school_id, member)).fetchone():
                        raise ValueError("Invalid class membership")
                    db.execute("INSERT INTO memberships VALUES (?,?,?,NULL)", (group_id, member, pilot.now_ms()))
            for guardian, learner in school["guardians"]:
                if not db.execute("""SELECT 1 FROM users g JOIN users l ON g.school_id=l.school_id
                        WHERE g.id=? AND l.id=? AND g.role='guardian' AND l.role='student' AND g.active=1
                        AND l.active=1 AND g.school_id=?""", (guardian, learner, school_id)).fetchone():
                    raise ValueError("Invalid guardian binding")
                db.execute("INSERT INTO guardians VALUES (?,?,?,NULL)", (guardian, learner, pilot.now_ms()))
        for decision in roster.get("consents", []):
            record_consent(db, decision["learner"], decision["issuer"], decision["authority"],
                           decision["purpose"], decision["version"], pilot.now_ms(), decision["expiresMs"])
        # A stopped first launch must never leave a roster without its invitations.
        if seed_codes and db.execute("SELECT 1 FROM schema_migrations WHERE version=24").fetchone():
            seed_rehearsal_codes(pilot, db)


def synthetic_roster(now, *, consent_days=90):
    """Single source of truth for both fixture import and the rehearsal allow-list."""
    schools, decisions = [], []
    for name, letters in (("one", "ab"), ("two", "cd")):
        users, groups, links = [], [], []
        for key in letters:
            learner, teacher, guardian = (f"{role}-{key}" for role in ("student", "teacher", "guardian"))
            users.extend({"id": user, "role": user.split("-")[0]} for user in (learner, teacher, guardian))
            groups.append({"id": "class-" + key, "members": [learner, teacher]})
            links.append([guardian, learner])
            for purpose in PURPOSES:
                for authority, issuer in (("school", teacher), ("guardian", guardian)):
                    decisions.append(dict(learner=learner, issuer=issuer, authority=authority, purpose=purpose,
                                          version="synthetic-v1", expiresMs=now + consent_days * DAY_MS))
        if name == "one":
            users.append({"id": "guardian-none", "role": "guardian"})
        schools.append(dict(id="school-" + name, users=users, classes=groups, guardians=links))
    return {"schools": schools, "consents": decisions}


def provision_synthetic(pilot, *, consent_days=90):
    if pilot.settings.pilot_access_mode == "school":
        raise ValueError("Synthetic accounts cannot be imported into a school pilot")
    provision(pilot, synthetic_roster(pilot.now_ms(), consent_days=consent_days),
              seed_codes=pilot.settings.pilot_access_mode == "rehearsal")


def main():
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="command", required=True)
    from .extensions import FEATURES, set_extension
    preview = commands.add_parser("preview", help="Configure an isolated synthetic school")
    preview.add_argument("school")
    preview.add_argument("feature", choices=sorted(FEATURES))
    preview.add_argument("state", choices=("on", "off"))
    commands.add_parser("migrate")
    commands.add_parser("synthetic")
    commands.add_parser("import-roster").add_argument("path", type=Path)
    commands.add_parser("revoke-registration-code").add_argument("user")
    for name in ("invite", "registration-code"):
        invite = commands.add_parser(name)
        invite.add_argument("user")
        invite.add_argument("--output", type=Path, required=True)
    revoke = commands.add_parser("revoke")
    revoke.add_argument("user")
    revoke.add_argument("--class-id")
    revoke.add_argument("--learner")
    options = parser.parse_args()
    pilot = PilotDB(get_settings())
    pilot.initialize()
    if options.command == "preview":
        set_extension(pilot, options.school, options.feature, options.state == "on")
    elif options.command == "synthetic":
        if pilot.settings.pilot_origin.split(":")[1] not in ("//127.0.0.1", "//localhost", "//pilot.test"):
            raise ValueError("Synthetic fixtures require an isolated loopback or test site")
        with pilot.transaction() as db:
            if db.execute("SELECT 1 FROM users").fetchone():
                raise ValueError("Synthetic fixtures require an empty pilot database")
        provision_synthetic(pilot)
    elif options.command == "import-roster":
        if pilot.settings.pilot_access_mode == "rehearsal":
            raise ValueError("Use only the synthetic command for a local rehearsal")
        provision(pilot, json.loads(options.path.read_text(encoding="utf-8")))
    elif options.command in ("invite", "registration-code"):
        out = options.output.resolve()
        if any(out.is_relative_to(path.resolve()) for path in
               (Path("public"), Path("dist"), Path(pilot.settings.static_dir or "dist"), pilot.path.parent)):
            raise ValueError("Use a private delivery directory outside the application and database")
        import os
        with open(out, "x", opener=lambda name, flags: os.open(name, flags, 0o600)) as stream:
            issue = issue_registration_code if options.command == "registration-code" else issue_invitation
            stream.write(issue(pilot, options.user))
    elif options.command == "revoke-registration-code":
        revoke_registration_code(pilot, options.user)
    elif options.command == "revoke":
        with pilot.transaction(write=True) as db:
            now = pilot.now_ms()
            if options.class_id and options.learner:
                raise ValueError("Choose one relationship")
            if options.class_id:
                changed = db.execute("UPDATE memberships SET revoked_ms=? WHERE user_id=? AND class_id=? AND revoked_ms IS NULL",
                                     (now, options.user, options.class_id))
            elif options.learner:
                changed = db.execute("UPDATE guardians SET revoked_ms=? WHERE guardian_id=? AND learner_id=? AND revoked_ms IS NULL",
                                     (now, options.user, options.learner))
            else:
                changed = db.execute("UPDATE users SET active=0 WHERE id=? AND active=1", (options.user,))
                db.execute("DELETE FROM sessions WHERE user_id=?", (options.user,))
                db.execute("DELETE FROM invitations WHERE user_id=?", (options.user,))
                db.execute("DELETE FROM registration_codes WHERE user_id=?", (options.user,))
            if not changed.rowcount:
                raise ValueError("No active grant found")
    print("Operation completed.")


if __name__ == "__main__":
    main()
