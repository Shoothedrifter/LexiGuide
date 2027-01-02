"""Local two-round rehearsal. No credentials or assertions from real providers.

The simulator exists only in the opt-in loopback profile. It cannot write to
the roster. An adult signs in to a fixture identity, then proves possession
of the matching school link before receiving a normal Pilot session.
"""
from dataclasses import dataclass
from secrets import compare_digest, randbelow, token_urlsafe
from urllib.parse import urlsplit

from fastapi import APIRouter, Request, Response

from .consents import is_guardian, is_teacher
from .errors import ApiError
from .identity import create_session, issue_rehearsal_proof, principal_for, unauthorized
from .pilot_admin import synthetic_roster

PROVIDERS = ("email", "google", "wechat", "phone")
STUDENTS = ("student-a", "student-b")
ADULTS = ("teacher-a", "teacher-b", "guardian-a", "guardian-b")
LIFETIME_MS = 5 * 60_000


def _fixture_keys():
    roster = synthetic_roster(0)
    schools = roster["schools"]
    classes = [c for school in schools for c in school["classes"]]
    return {
        "SELECT id FROM schools": {(s["id"],) for s in schools},
        "SELECT id,school_id,role FROM users": {
            (u["id"], s["id"], u["role"]) for s in schools for u in s["users"]
        },
        "SELECT id,school_id FROM classrooms": {(c["id"], s["id"]) for s in schools for c in s["classes"]},
        "SELECT class_id,user_id FROM memberships": {(c["id"], u) for c in classes for u in c["members"]},
        "SELECT guardian_id,learner_id FROM guardians": {tuple(g) for s in schools for g in s["guardians"]},
        "SELECT learner_id,issuer_id,authority,purpose,version FROM consents": {
            (v["learner"], v["issuer"], v["authority"], v["purpose"], v["version"])
            for v in roster["consents"]
        },
    }


_FIXTURE_KEYS = _fixture_keys()


def check_roster(pilot, db):
    """Deny mixed databases, including changes made after the server started."""
    if pilot.settings.pilot_access_mode == "school":
        if db.execute("SELECT 1 FROM consents WHERE version='synthetic-v1' LIMIT 1").fetchone():
            unauthorized()
        return
    if (pilot.settings.pilot_access_mode != "rehearsal" or
            urlsplit(pilot.settings.pilot_origin).hostname not in {"localhost", "::1", "127.0.0.1", "pilot.test"}):
        unauthorized()
    # Pre-025 SQLite import sources have no independent learners. Exclude only
    # verified personal tenants from the fixture check, never arbitrary extra users.
    personal = db.execute("SELECT 1 FROM schema_migrations WHERE version=25").fetchone()
    for query, expected in _FIXTURE_KEYS.items():
        if personal and query == "SELECT id FROM schools":
            query += """ WHERE NOT EXISTS (SELECT 1 FROM personal_learners p WHERE p.school_id=schools.id)"""
        if personal and query == "SELECT id,school_id,role FROM users":
            query += """ WHERE NOT EXISTS (
                SELECT 1 FROM personal_learners p WHERE p.user_id=users.id AND p.school_id=users.school_id
                AND users.role='student' AND (
                    EXISTS (SELECT 1 FROM password_accounts a WHERE a.user_id=p.user_id
                        AND a.school_id=p.school_id AND a.role='student' AND a.mode='rehearsal')
                    OR (users.active=0 AND EXISTS (SELECT 1 FROM erasure_ledger e WHERE e.learner_id=p.user_id))))"""
        # Erasure removes memberships, guardians and consents, but keeps the
        # opaque, permanently disabled user. Only allow those missing rows.
        actual = {tuple(row) for row in db.execute(query)}
        if actual == expected:
            continue
        if not actual <= expected:
            unauthorized()
        if query.startswith("SELECT id"):
            unauthorized()
        erased = {r[0] for r in db.execute("SELECT learner_id FROM erasure_ledger")}
        if any(not erased.intersection(missing) for missing in expected - actual):
            unauthorized()


def _relationship(db, account, now):
    """Return the exact current relationship grant, never one chosen by a browser."""
    if account not in ADULTS:
        unauthorized()
    suffix = account[-1]
    learner = "student-" + suffix
    if account.startswith("teacher-"):
        if not is_teacher(db, account, learner, now):
            unauthorized()
        target = "class-" + suffix
        row = db.execute("SELECT granted_ms FROM memberships WHERE user_id=? AND class_id=?",
                         (account, target)).fetchone()
    else:
        if not is_guardian(db, account, learner, now):
            unauthorized()
        target = learner
        row = db.execute("SELECT granted_ms FROM guardians WHERE guardian_id=? AND learner_id=?",
                         (account, learner)).fetchone()
    if not row:
        unauthorized()
    return target, row[0]


def check_session_actor(db, user, settings, now):
    mode = settings.pilot_access_mode
    if user["role"] == "student":
        if mode == "rehearsal" and user["id"] not in STUDENTS:
            unauthorized()
        return
    if mode == "school":
        from .pilot_wechat import check_teacher_session
        return check_teacher_session(db, user, settings)
    if mode != "rehearsal":
        unauthorized()
    _, granted = _relationship(db, user["id"], now)
    # A replacement grant must not resurrect an older session.
    if granted > user["authenticated_ms"]:
        unauthorized()


def _code():
    return f"{randbelow(1_000_000):06d}"


@dataclass
class Challenge:
    account: str
    provider: str
    expires: int
    verification: str
    attempts: int = 0
    second: str | None = None
    link_code: str | None = None
    grant: tuple[str, int] | None = None
    linked: bool = False


def access_router(pilot):
    from .app import read_json
    from .pilot_accounts import accounts_router
    router = APIRouter(prefix="/api/auth")
    router.include_router(accounts_router(pilot))
    mode = pilot.settings.pilot_access_mode

    @router.get("/options")
    async def options():
        from .pilot_wechat import enabled
        if mode == "rehearsal":
            with pilot.transaction() as db:
                check_roster(pilot, db)
            return {"mode": mode, "providers": list(PROVIDERS)}
        return {"mode": mode, "providers": ["wechat"] if enabled(pilot.settings) else []}

    # The real callback is registered separately. Never install simulated
    # codes or account selection on the school profile.
    if mode != "rehearsal":
        return router

    # Per-application, bounded challenge store for the single-process simulator.
    # A restart requires fresh verification. No test secrets enter the database.
    pending: dict[str, Challenge] = {}
    linked: dict[tuple[str, str], tuple[str, int]] = {}

    async def payload(request, required, optional=()):
        data = await read_json(request)
        if (not required <= data.keys() or data.keys() - required - set(optional)
                or any(not isinstance(v, str) or not v.isascii() or len(v) > 128 for v in data.values())):
            raise ApiError(400, "BAD_REQUEST", "Invalid sign-in request.")
        return data

    def take_step(token, *, verified):
        item = pending.get(token)
        if not item or item.expires <= pilot.now_ms() or (item.grant is not None) != verified:
            unauthorized()
        return item

    def failed(token, item):
        item.attempts += 1
        if item.attempts >= 3:
            pending.pop(token, None)
        unauthorized()

    @router.post("/rehearsal/reauth")
    async def reauth(request: Request):
        await payload(request, set())
        with pilot.transaction(write=True) as db:
            actor = principal_for(request, db)
            return {"code": issue_rehearsal_proof(db, actor, pilot.now_ms())}

    @router.post("/adult/start")
    async def start(request: Request):
        data = await payload(request, {"role", "account", "provider"})
        account, provider = data["account"], data["provider"]
        if account not in ADULTS or provider not in PROVIDERS or account.split("-")[0] != data["role"]:
            unauthorized()
        now = pilot.now_ms()
        with pilot.transaction() as db:
            check_roster(pilot, db)
            _relationship(db, account, now)
        for key, item in list(pending.items()):
            if item.expires <= now or (item.account, item.provider) == (account, provider):
                del pending[key]
        token, code = token_urlsafe(32), _code()
        pending[token] = Challenge(account, provider, now + LIFETIME_MS, code)
        return {"challenge": token, "verificationCode": code}

    @router.post("/adult/verify")
    async def verify(request: Request):
        data = await payload(request, {"challenge", "code"})
        token = data["challenge"]
        item = take_step(token, verified=False)
        if not compare_digest(data["code"], item.verification):
            failed(token, item)
        with pilot.transaction() as db:
            check_roster(pilot, db)
            grant = _relationship(db, item.account, pilot.now_ms())
        del pending[token]
        ticket = token_urlsafe(32)
        item.attempts = 0
        item.verification = ""
        item.grant = grant
        item.linked = linked.get((item.provider, item.account)) == grant
        result = {"ticket": ticket, "linked": item.linked}
        if item.account.startswith("teacher-"):
            item.second = _code()
            result["secondCode"] = item.second
        pending[ticket] = item
        return result

    @router.post("/rehearsal/link-code")
    async def school_code(request: Request):
        data = await payload(request, {"ticket"})
        item = take_step(data["ticket"], verified=True)
        with pilot.transaction() as db:
            check_roster(pilot, db)
            if item.linked or item.grant != _relationship(db, item.account, pilot.now_ms()):
                unauthorized()
        if item.link_code is None:
            item.link_code = _code()
        return {"code": item.link_code, "target": item.grant[0]}

    @router.post("/adult/link")
    async def link(request: Request, response: Response):
        data = await payload(request, {"ticket"}, {"linkCode", "secondCode"})
        ticket = data["ticket"]
        item = take_step(ticket, verified=True)
        if item.second is not None and not compare_digest(item.second, data.get("secondCode", "")):
            failed(ticket, item)
        if not item.linked and (not item.link_code or not compare_digest(item.link_code, data.get("linkCode", ""))):
            failed(ticket, item)
        with pilot.transaction(write=True) as db:
            check_roster(pilot, db)
            grant = _relationship(db, item.account, pilot.now_ms())
            if grant != item.grant:
                unauthorized()
            user = create_session(request, response, db, item.account)
        del pending[ticket]
        linked[item.provider, item.account] = grant
        return user

    return router
