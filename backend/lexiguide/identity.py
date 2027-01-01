"""School roster invitations. Only a digest of each high-entropy bearer is stored."""
from dataclasses import dataclass
from hashlib import sha256
from secrets import token_urlsafe

from fastapi import APIRouter, Request, Response
from starlette.authentication import AuthCredentials, AuthenticationBackend, SimpleUser

from .errors import ApiError

COOKIE = "__Host-lexiguide"


@dataclass(frozen=True)
class Principal:
    user_id: str
    school_id: str
    roles: frozenset[str]
    session_id: str
    authenticated_ms: int


def unauthorized():
    raise ApiError(401, "UNAUTHORIZED", "Sign in with a new school invitation.")


def _digest(value):
    if not isinstance(value, str) or not 32 <= len(value) <= 128 or not value.isascii():
        unauthorized()
    return sha256(value.encode("ascii")).hexdigest()


def issue_invitation(pilot, user_id):
    """Operator only. Pass the result directly to the school's secure delivery channel."""
    code = token_urlsafe(32)
    with pilot.transaction(write=True) as db:
        if not db.execute("""SELECT 1 FROM users WHERE id=? AND active=1
            AND NOT EXISTS (SELECT 1 FROM erasure_ledger WHERE learner_id=users.id)""", (user_id,)).fetchone():
            unauthorized()
        db.execute("INSERT INTO invitations VALUES (?,?,?,NULL)",
                   (_digest(code), user_id, pilot.now_ms() + pilot.settings.pilot_invite_minutes * 60000))
    return code


def _consume(db, code, now_ms, owner=None):
    key = _digest(code)
    row = db.execute("""SELECT u.* FROM invitations i JOIN users u ON u.id=i.user_id
        WHERE i.id=? AND i.used_ms IS NULL AND i.expires_ms>? AND u.active=1
        AND NOT EXISTS(SELECT 1 FROM erasure_ledger WHERE learner_id=u.id)""", (key, now_ms)).fetchone()
    if not row or (owner and row["id"] != owner):
        unauthorized()
    if db.execute("UPDATE invitations SET used_ms=? WHERE id=? AND used_ms IS NULL", (now_ms, key)).rowcount != 1:
        unauthorized()
    return row


def reauthenticate(db, p, code, now_ms):
    _consume(db, code, now_ms, p.user_id)


def _session(db, cookie, now_ms):
    key = _digest(cookie)
    row = db.execute("""SELECT u.*,s.authenticated_ms FROM sessions s JOIN users u ON s.user_id=u.id
        WHERE s.id=? AND s.revoked_ms IS NULL AND s.expires_ms>? AND u.active=1
        AND NOT EXISTS(SELECT 1 FROM erasure_ledger WHERE learner_id=u.id)""", (key, now_ms)).fetchone()
    if not row:
        unauthorized()
    return Principal(row["id"], row["school_id"], frozenset([row["role"]]), key, row["authenticated_ms"])


class RosterAuthentication(AuthenticationBackend):
    def __init__(self, limiter):
        self.limiter = limiter

    async def authenticate(self, conn):
        path = conn.url.path
        if not path.startswith("/api/"):
            return None
        pilot = conn.app.state.pilot
        p = None
        if COOKIE in conn.cookies:
            try:
                with pilot.transaction() as db:
                    p = _session(db, conn.cookies[COOKIE], pilot.now_ms())
            except ApiError:
                pass
        # A school may be behind one proxy. Authenticate before metering by actor.
        # Revocation and logout must still work when normal requests are throttled.
        if p and conn.scope.get("method") == "POST" and (path == "/api/auth/logout" or
                (path.startswith("/api/consents/") and path.endswith("/revoke"))):
            self.limiter.take("safety", p.user_id)
        else:
            self.limiter.take("global", "all")
            if p:
                self.limiter.take("session", p.user_id)
            else:
                self.limiter.take("ip", conn.state.ip)
                return None
        # Other tabs can replace the shared cookie before this tab hears the
        # account change. Never apply a stale tab's request to the new account.
        owners = conn.headers.getlist("x-lexiguide-owner")
        if owners and owners != [p.user_id]:
            raise ApiError(404, "NOT_FOUND", "Not available.")
        return AuthCredentials(["authenticated", *p.roles]), SimpleUser(p.user_id)


def principal_for(request, db):
    """Revalidate within the data transaction, including on a long-poll wakeup."""
    if not request.user.is_authenticated:
        unauthorized()
    p = _session(db, request.cookies.get(COOKIE), request.app.state.pilot.now_ms())
    if p.user_id != request.user.username:
        unauthorized()
    return p


def public_user(p):
    return {"userId": p.user_id, "schoolId": p.school_id, "roles": sorted(p.roles)}


def auth_router():
    from .app import read_json
    router = APIRouter()

    @router.post("/api/auth/redeem")
    async def redeem(request: Request, response: Response):
        data = await read_json(request)
        if set(data) != {"code"}:
            raise ApiError(400, "BAD_REQUEST", "Only an invitation code is accepted.")
        pilot = request.app.state.pilot
        duration = pilot.settings.pilot_session_minutes * 60
        cookie = token_urlsafe(32)
        with pilot.transaction(write=True) as db:
            now = pilot.now_ms()
            user = _consume(db, data["code"], now)
            if request.user.is_authenticated:
                db.execute("UPDATE sessions SET revoked_ms=? WHERE id=?", (now, _digest(request.cookies[COOKIE])))
            db.execute("INSERT INTO sessions VALUES (?,?,?,?,NULL)",
                       (_digest(cookie), user["id"], now, now + duration * 1000))
            p = _session(db, cookie, now)
        response.set_cookie(COOKIE, cookie, max_age=duration, secure=True, httponly=True, samesite="strict", path="/")
        return public_user(p)

    @router.get("/api/me")
    async def me(request: Request):
        with request.app.state.pilot.transaction() as db:
            return public_user(principal_for(request, db))

    @router.post("/api/auth/logout")
    async def logout(request: Request, response: Response):
        pilot = request.app.state.pilot
        if request.user.is_authenticated:
            with pilot.transaction(write=True) as db:
                db.execute("UPDATE sessions SET revoked_ms=? WHERE id=?", (pilot.now_ms(), _digest(request.cookies[COOKIE])))
        response.delete_cookie(COOKIE, secure=True, httponly=True, samesite="strict", path="/")
        response.headers["Clear-Site-Data"] = '"cache", "storage"'
        return {"ok": True}

    return router
