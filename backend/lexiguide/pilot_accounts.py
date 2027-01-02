"""School invitation redemption, independent learner signup and password authentication."""
from collections import Counter
from hashlib import scrypt, sha256
import re
from secrets import compare_digest, token_hex, token_urlsafe

from anyio import CapacityLimiter, to_thread
from fastapi import APIRouter, Request, Response

from .errors import ApiError
from .identity import create_session, unauthorized
from .retention import DAY_MS


ROLES = ("student", "teacher", "guardian")
REHEARSAL_CODES = {
    f"{prefix}-{letter.upper()}-2027": f"{role}-{letter}"
    for prefix, role in (("STUDENT", "student"), ("TEACHER", "teacher"), ("PARENT", "guardian"))
    for letter in ("a", "b")
}
REHEARSAL_NAMES = {uid: uid.replace("guardian-", "parent-") for uid in REHEARSAL_CODES.values()}


def _username(value):
    name = value.strip() if isinstance(value, str) else ""
    return name.lower() if re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{2,31}", name) else None


def reserve_roster_username(db, mode, user_id, user):
    if mode == "rehearsal" and user_id not in REHEARSAL_NAMES:
        return
    name = REHEARSAL_NAMES[user_id] if mode == "rehearsal" else _username(user.get("username", user_id))
    if not name:
        raise ValueError("Provide a valid 3–32 character roster username.")
    if (db.execute("SELECT 1 FROM password_accounts WHERE username=?", (name,)).fetchone()
            or not db.execute("INSERT INTO roster_usernames VALUES (?,?) ON CONFLICT DO NOTHING",
                              (user_id, name)).rowcount):
        raise ValueError("Roster usernames must be unique across all accounts.")


def legacy_roster_names(db, mode, version):
    """Derive reservations from pre-026 data, without renaming an existing account.

    A conflicting, ambiguous or invalid fallback ID cannot claim a code. A school
    operator must reconcile these old rows before issuing a new registration.
    """
    if mode not in ("school", "rehearsal"):
        return []
    owned = dict(db.execute("SELECT user_id, username FROM password_accounts")) if version >= 24 else {}
    taken = set(owned.values())
    pending, established = [], []
    for (uid,) in db.execute("""SELECT id FROM users WHERE active=1 AND school_id NOT LIKE 'personal:%'
            AND NOT EXISTS (SELECT 1 FROM erasure_ledger WHERE learner_id=users.id)"""):
        if mode == "rehearsal" and uid not in REHEARSAL_NAMES:
            continue
        if uid in owned:
            established.append((uid, owned[uid]))
            continue
        name = REHEARSAL_NAMES[uid] if mode == "rehearsal" else _username(uid)
        if name and name not in taken:
            pending.append((uid, name))
    frequency = Counter(name for _, name in pending)
    return established + [(uid, name) for uid, name in pending if frequency[name] == 1]


def _invalid_code():
    raise ApiError(401, "INVALID_CODE", "Use a valid, unused registration code for this role.")


def _invalid_login():
    raise ApiError(401, "INVALID_CREDENTIALS", "Check your role, username and password.")


def _digest(mode, code):
    return sha256(f"{mode}:registration:{code}".encode("ascii")).hexdigest()


def seed_rehearsal_codes(pilot, db):
    """Only when provisioning a fresh local fixture. Starting the app never reissues codes."""
    from .pilot_access import check_roster
    if pilot.settings.pilot_access_mode != "rehearsal":
        raise ValueError("Only a local rehearsal can use test registration codes")
    check_roster(pilot, db)
    for code, user in REHEARSAL_CODES.items():
        db.execute("""INSERT INTO registration_codes(user_id,school_id,role,digest,expires_ms)
            SELECT id,school_id,role,?,NULL FROM users WHERE id=? AND active=1
            AND NOT EXISTS (SELECT 1 FROM erasure_ledger WHERE learner_id=users.id)
            AND NOT EXISTS (SELECT 1 FROM password_accounts WHERE user_id=users.id)""",
            (_digest("rehearsal", code), user))


def issue_registration_code(pilot, user_id):
    """School operator only. A new code replaces only the previous enrollment code."""
    from .pilot_access import check_roster
    if pilot.settings.pilot_access_mode != "school":
        raise ValueError("School mode is required to issue individual registration codes")
    code = token_urlsafe(32)
    with pilot.transaction(write=True) as db:
        check_roster(pilot, db)
        user = db.execute("""SELECT id,school_id,role FROM users WHERE id=? AND active=1
            AND EXISTS (SELECT 1 FROM roster_usernames r WHERE r.user_id=users.id)
            AND NOT EXISTS (SELECT 1 FROM erasure_ledger WHERE learner_id=users.id)
            AND NOT EXISTS (SELECT 1 FROM password_accounts WHERE user_id=users.id)""", (user_id,)).fetchone()
        if not user:
            raise ValueError("Use an active, unregistered roster identity")
        db.execute("DELETE FROM registration_codes WHERE user_id=?", (user_id,))
        db.execute("INSERT INTO registration_codes VALUES (?,?,?,?,?)", (
            user_id, user["school_id"], user["role"], _digest("school", code),
            pilot.now_ms() + pilot.settings.pilot_registration_days * DAY_MS))
    return code


def revoke_registration_code(pilot, user_id):
    """Withdraw only the unused registration grant, preserving all other credentials."""
    from .pilot_access import check_roster
    if pilot.settings.pilot_access_mode != "school":
        raise ValueError("School mode is required to revoke an individual registration code")
    with pilot.transaction(write=True) as db:
        check_roster(pilot, db)
        if db.execute("DELETE FROM registration_codes WHERE user_id=?", (user_id,)).rowcount != 1:
            raise ValueError("No unused registration code found.")


def check_password_session(db, user, mode):
    """Role and school are fixed at registration. Recheck live relationships on every request."""
    uid, role, school = user["id"], user["role"], user["school_id"]
    authenticated = user["authenticated_ms"]
    account = db.execute("""SELECT a.username, p.school_id AS private_space FROM password_accounts a
        LEFT JOIN personal_learners p ON p.user_id=a.user_id
        WHERE a.user_id=? AND a.role=? AND a.school_id=? AND a.mode=? AND a.created_ms<=?""",
                         (uid, role, school, mode, authenticated)).fetchone()
    if not account:
        unauthorized()
    if account["private_space"] is not None or school.startswith("personal:"):
        if role != "student" or account["private_space"] != school or school != "personal:" + uid:
            unauthorized()
        return account["username"]
    if role == "teacher" and not db.execute("""SELECT 1 FROM memberships m JOIN classrooms c ON c.id=m.class_id
            WHERE m.user_id=? AND c.school_id=? AND m.granted_ms<=? AND m.revoked_ms IS NULL""",
            (uid, school, authenticated)).fetchone():
        unauthorized()
    if role == "guardian" and not db.execute("""SELECT 1 FROM guardians g JOIN users s ON s.id=g.learner_id
            WHERE g.guardian_id=? AND s.school_id=? AND s.role='student' AND s.active=1
            AND g.granted_ms<=? AND g.revoked_ms IS NULL""", (uid, school, authenticated)).fetchone():
        unauthorized()


def _hash(password, salt):
    # Fixed scrypt parameters, 32 MiB per job. All salts are random 128-bit values.
    key = scrypt(password.encode("utf-8"), salt=bytes.fromhex(salt), n=2**15, r=8, p=3,
                 dklen=32, maxmem=64 * 1024 * 1024)
    return "scrypt-v1$" + key.hex()


async def _payload(request, *, register):
    from .app import read_json
    data = await read_json(request)
    expected = {"role", "username", "password"}
    if register:
        expected.update(("confirmPassword", "code"))
        if data.get("role") == "student":
            data.setdefault("code", "")
    if (set(data) != expected or request.user.is_authenticated
            or any(not isinstance(v, str) for v in data.values()) or data["role"] not in ROLES):
        raise ApiError(400, "BAD_REQUEST", "Invalid account request.")
    username = _username(data["username"])
    if not username:
        raise ApiError(400, "INVALID_USERNAME", "Use 3–32 letters, numbers, periods, underscores or hyphens. "
                       "Start with a letter or number.")
    data["username"] = username
    password = data["password"]
    if (not 8 <= len(password) <= 128 or not password.strip()
            or any(0xD800 <= ord(char) <= 0xDFFF for char in password)):
        raise ApiError(400, "INVALID_PASSWORD", "Use a password of 8–128 characters.")
    if register and data["confirmPassword"] != password:
        raise ApiError(400, "PASSWORD_MISMATCH", "The passwords do not match.")
    return data


def _redeem_registration(db, pilot, digest, role, username):
    mode, now = pilot.settings.pilot_access_mode, pilot.now_ms()
    row = db.execute("""SELECT c.* FROM registration_codes c JOIN users u ON u.id=c.user_id
        JOIN roster_usernames r ON r.user_id=u.id
        WHERE c.digest=? AND u.active=1 AND c.school_id=u.school_id AND c.role=u.role AND c.role=? AND r.username=?
        AND NOT EXISTS (SELECT 1 FROM erasure_ledger e WHERE e.learner_id=u.id)
        AND NOT EXISTS (SELECT 1 FROM password_accounts a WHERE a.user_id=u.id)""",
        (digest, role, username)).fetchone()
    if (not row or (row["expires_ms"] is None) != (mode == "rehearsal")
            or (row["expires_ms"] is not None and row["expires_ms"] <= now)):
        _invalid_code()
    if db.execute("DELETE FROM registration_codes WHERE digest=?", (digest,)).rowcount != 1:
        _invalid_code()
    return row


def _new_personal_learner(db):
    # The schema requires a tenant. Reserve a distinct, unaddressable-by-roster
    # namespace for each independent learner; no classes, adults or consents.
    uid = "learner-" + token_hex(16)
    space = "personal:" + uid
    db.execute("INSERT INTO schools(id) VALUES (?)", (space,))
    db.execute("INSERT INTO users(id,school_id,role) VALUES (?,?,'student')", (uid, space))
    db.execute("INSERT INTO personal_learners(user_id,school_id) VALUES (?,?)", (uid, space))
    return {"user_id": uid, "school_id": space, "role": "student"}


def accounts_router(pilot):
    from .pilot_access import check_roster
    mode = pilot.settings.pilot_access_mode
    router = APIRouter()
    if mode not in ("rehearsal", "school"):
        return router

    # Run password hashing off the request loop and outside database locks.
    # Bound concurrent memory use even when many devices sign in simultaneously.
    budget = CapacityLimiter(2)

    @router.post("/register")
    async def register(request: Request, response: Response):
        data = await _payload(request, register=True)
        code = data["code"].strip()
        personal = not code and data["role"] == "student"
        if not code.isascii() or (not code and not personal) or len(code) > 128:
            _invalid_code()
        if mode == "rehearsal":
            code = code.upper()
        elif not personal and not re.fullmatch(r"[A-Za-z0-9_-]{43}", code):
            _invalid_code()
        salt = token_hex(16)
        hashed = await to_thread.run_sync(_hash, data["password"], salt, limiter=budget)
        try:
            with pilot.transaction(write=True) as db:
                check_roster(pilot, db)
                if personal:
                    if db.execute("SELECT 1 FROM roster_usernames WHERE username=?", (data["username"],)).fetchone():
                        raise ApiError(409, "USERNAME_TAKEN", "That username is already in use.")
                    grant = _new_personal_learner(db)
                else:
                    grant = _redeem_registration(db, pilot, _digest(mode, code), data["role"], data["username"])
                result = db.execute("""INSERT INTO password_accounts
                    (user_id,school_id,role,mode,username,salt,password_hash,created_ms)
                    VALUES (?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING""",
                    (grant["user_id"], grant["school_id"], grant["role"], mode, data["username"],
                     salt, hashed, pilot.now_ms()))
                if result.rowcount != 1:
                    if not personal:
                        _invalid_code()
                    raise ApiError(409, "USERNAME_TAKEN", "That username is already in use.")
                # Any rejection, including a lost teaching grant, also rolls back code consumption.
                return create_session(request, response, db, grant["user_id"], password=True)
        except ApiError as exc:
            if exc.code == "UNAUTHORIZED":
                _invalid_code()
            raise

    @router.post("/login")
    async def login(request: Request, response: Response):
        data = await _payload(request, register=False)
        with pilot.transaction() as db:
            row = db.execute("""SELECT user_id,salt,password_hash FROM password_accounts
                WHERE username=? AND mode=? AND role=?""", (data["username"], mode, data["role"])).fetchone()
        # Unknown names and wrong roles take the same expensive verification path.
        salt = row["salt"] if row else "0" * 32
        candidate = await to_thread.run_sync(_hash, data["password"], salt, limiter=budget)
        if not row or not compare_digest(candidate, row["password_hash"]):
            _invalid_login()
        try:
            with pilot.transaction(write=True) as db:
                # Recheck the credential after hashing in case another worker revoked it.
                if not db.execute("""SELECT 1 FROM password_accounts WHERE user_id=? AND username=?
                    AND role=? AND mode=? AND password_hash=?""",
                    (row["user_id"], data["username"], data["role"], mode, candidate)).fetchone():
                    _invalid_login()
                return create_session(request, response, db, row["user_id"], password=True)
        except ApiError as exc:
            if exc.code == "UNAUTHORIZED":
                _invalid_login()
            raise

    return router
