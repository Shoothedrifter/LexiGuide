"""School roster invitations. Only a digest of each high-entropy bearer is stored."""
from dataclasses import dataclass
from hashlib import sha256
from secrets import choice, token_urlsafe
from urllib.parse import urlsplit

from fastapi import APIRouter, Request, Response
from starlette.authentication import AuthCredentials, AuthenticationBackend, SimpleUser

from .errors import ApiError

COOKIE = "__Host-lexiguide"
SCHOOL_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
ADULT_IDLE_MS = 120 * 60_000
ADULT_MAX_MS = 8 * 60 * 60_000


@dataclass(frozen=True)
class SessionCookie:
    name: str = COOKIE
    path: str = "/"
    secure: bool = True

    @classmethod
    def for_settings(cls, settings):
        # WebKit rejects Secure and __Host- cookies on HTTP loopback. Only the
        # synthetic, unproxied local preview may use a different cookie. Never
        # choose the policy from request headers or from a browser user agent.
        origin = urlsplit(settings.pilot_origin or "")
        if (settings.pilot_access_mode == "rehearsal" and settings.host == "127.0.0.1"
                and not settings.trust_proxy and origin.scheme == "http" and origin.hostname == "127.0.0.1"):
            return cls(f"lexiguide_rehearsal_{origin.port or 80}", "/api", False)
        return cls()

    def set(self, response, value, remaining_ms):
        response.set_cookie(self.name, value, max_age=(remaining_ms + 999) // 1000, path=self.path,
                            secure=self.secure, httponly=True, samesite="strict")

    def clear(self, response):
        response.delete_cookie(self.name, path=self.path, secure=self.secure, httponly=True, samesite="strict")


@dataclass(frozen=True)
class Principal:
    user_id: str
    school_id: str
    roles: frozenset[str]
    session_id: str
    authenticated_ms: int
    mode: str = "legacy"
    personal_username: str | None = None
    expires_ms: int = 0
    absolute_expires_ms: int | None = None


def unauthorized():
    raise ApiError(401, "UNAUTHORIZED", "Sign in with a new school invitation.")


def _digest(value, mode, *, invitation=False):
    if not isinstance(value, str) or not value.isascii():
        unauthorized()
    if invitation and mode == "rehearsal":
        if len(value) != 12 or any(c not in SCHOOL_ALPHABET for c in value):
            unauthorized()
    elif not 32 <= len(value) <= 128:
        unauthorized()
    # A cookie or unused code cannot cross from one mode to another. Keep the
    # original namespace for installations that have not opted into the pilot.
    if mode != "legacy":
        value = mode + (":invite:" if invitation else ":session:") + value
    return sha256(value.encode("ascii")).hexdigest()


def _rehearsal_code():
    return "".join(choice(SCHOOL_ALPHABET) for _ in range(12))


def issue_invitation(pilot, user_id):
    """Operator only. Pass the result directly to the school's secure delivery channel."""
    mode = pilot.settings.pilot_access_mode
    code = _rehearsal_code() if mode == "rehearsal" else token_urlsafe(32)
    with pilot.transaction(write=True) as db:
        if mode != "legacy":
            from .pilot_access import check_roster
            check_roster(pilot, db)
        user = db.execute("""SELECT role,school_id FROM users WHERE id=? AND active=1
            AND NOT EXISTS (SELECT 1 FROM erasure_ledger WHERE learner_id=users.id)""", (user_id,)).fetchone()
        if not user:
            unauthorized()
        if mode != "legacy":
            db.execute("DELETE FROM invitations WHERE user_id=? AND used_ms IS NULL AND id NOT LIKE 'proof:%'",
                       (user_id,))
        key = _digest(code, mode, invitation=True)
        db.execute("INSERT INTO invitations VALUES (?,?,?,NULL)",
                   (key, user_id, pilot.now_ms() + pilot.settings.pilot_invite_minutes * 60000))
        if mode == "school" and user["role"] == "teacher":
            db.execute("INSERT INTO wechat_teacher_codes(invitation_id,school_id) VALUES (?,?)",
                       (key, user["school_id"]))
    return code


def _proof_key(actor, digest):
    # A data-rights code cannot start a login or be used from a different session.
    return "proof:" + sha256(f"{actor.session_id}:{digest}".encode("ascii")).hexdigest()


def issue_rehearsal_proof(db, actor, now_ms):
    if actor.mode != "rehearsal" or not actor.roles.intersection({"student", "guardian"}):
        raise ApiError(403, "FORBIDDEN", "Not available.")
    code = _rehearsal_code()
    db.execute("DELETE FROM invitations WHERE user_id=? AND used_ms IS NULL AND id LIKE 'proof:%'",
               (actor.user_id,))
    digest = _digest(code, actor.mode, invitation=True)
    db.execute("INSERT INTO invitations VALUES (?,?,?,NULL)",
               (_proof_key(actor, digest), actor.user_id, now_ms + 5 * 60_000))
    return code


def _consume(db, code, now_ms, mode, actor=None, *, teacher_link=False):
    key = _digest(code, mode, invitation=True)
    if actor and mode == "rehearsal":
        key = _proof_key(actor, key)
    row = db.execute("""SELECT u.* FROM invitations i JOIN users u ON u.id=i.user_id
        WHERE i.id=? AND i.used_ms IS NULL AND i.expires_ms>? AND u.active=1
        AND NOT EXISTS(SELECT 1 FROM erasure_ledger WHERE learner_id=u.id)""", (key, now_ms)).fetchone()
    if not row or (actor and row["id"] != actor.user_id):
        unauthorized()
    if mode == "school":
        issued = db.execute("SELECT school_id FROM wechat_teacher_codes WHERE invitation_id=?", (key,)).fetchone()
        if teacher_link:
            if not issued or row["role"] != "teacher" or issued["school_id"] != row["school_id"]:
                unauthorized()
        elif issued:
            unauthorized()
    if db.execute("UPDATE invitations SET used_ms=? WHERE id=? AND used_ms IS NULL", (now_ms, key)).rowcount != 1:
        unauthorized()
    return row


def reauthenticate(db, p, code, now_ms):
    _consume(db, code, now_ms, p.mode, p)


def _adult(mode, role):
    return mode != "legacy" and role in ("teacher", "guardian")


def _idle_ms(settings, role):
    return ADULT_IDLE_MS if _adult(settings.pilot_access_mode, role) else settings.pilot_session_minutes * 60_000


def _session(db, cookie, pilot):
    now_ms, mode = pilot.now_ms(), pilot.settings.pilot_access_mode
    key = _digest(cookie, mode)
    row = db.execute("""SELECT u.*,s.authenticated_ms,s.expires_ms FROM sessions s JOIN users u ON s.user_id=u.id
        WHERE s.id=? AND s.revoked_ms IS NULL AND s.expires_ms>? AND u.active=1
        AND NOT EXISTS(SELECT 1 FROM erasure_ledger WHERE learner_id=u.id)""", (key, now_ms)).fetchone()
    if not row:
        unauthorized()
    absolute = row["authenticated_ms"] + ADULT_MAX_MS if _adult(mode, row["role"]) else None
    if absolute is not None and now_ms >= absolute:
        unauthorized()
    password = cookie.startswith("pw.")
    personal_username = None
    if row["school_id"].startswith("personal:") and (not password or mode == "legacy"):
        unauthorized()
    if mode != "legacy":
        from .pilot_access import check_roster, check_session_actor
        check_roster(pilot, db)
        if password:
            from .pilot_accounts import check_password_session
            personal_username = check_password_session(db, row, mode)
        if mode == "school" and not password:
            # A roster role change must never repurpose another kind of session.
            if cookie.startswith("wx.") != (row["role"] == "teacher"):
                unauthorized()
            if row["role"] == "student" and db.execute(
                    "SELECT 1 FROM password_accounts WHERE user_id=?", (row["id"],)).fetchone():
                unauthorized()
        if not password or (mode == "rehearsal" and personal_username is None):
            check_session_actor(db, row, pilot.settings, now_ms)
    return Principal(row["id"], row["school_id"], frozenset([row["role"]]), key, row["authenticated_ms"], mode,
                     personal_username, row["expires_ms"], absolute)


class RosterAuthentication(AuthenticationBackend):
    def __init__(self, limiter):
        self.limiter = limiter

    async def authenticate(self, conn):
        path = conn.url.path
        if not path.startswith("/api/"):
            return None
        pilot = conn.app.state.pilot
        p = None
        cookie = conn.cookies.get(conn.app.state.session_cookie.name)
        if cookie:
            try:
                with pilot.transaction() as db:
                    p = _session(db, cookie, pilot)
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
    p = _session(db, request.cookies.get(request.app.state.session_cookie.name), request.app.state.pilot)
    if p.user_id != request.user.username:
        unauthorized()
    return p


def public_user(p):
    if p.personal_username is not None:
        return {"userId": p.user_id, "schoolId": None, "roles": ["student"],
                "personal": True, "username": p.personal_username}
    return {"userId": p.user_id, "schoolId": p.school_id, "roles": sorted(p.roles)}


def create_session(request, response, db, user_id, *, wechat=False, password=False):
    """Rotate the browser cookie within the transaction that validated the identity."""
    pilot = request.app.state.pilot
    policy = request.app.state.session_cookie
    now, mode = pilot.now_ms(), pilot.settings.pilot_access_mode
    role = db.execute("SELECT role FROM users WHERE id=?", (user_id,)).fetchone()
    if not role:
        unauthorized()
    duration = _idle_ms(pilot.settings, role["role"])
    cookie = ("wx." if wechat else "pw." if password else "") + token_urlsafe(32)
    if mode == "school":
        from .pilot_wechat import cancel_flow
        cancel_flow(request, response, db)
    if request.user.is_authenticated:
        db.execute("UPDATE sessions SET revoked_ms=? WHERE id=?", (now, _digest(request.cookies[policy.name], mode)))
    db.execute("INSERT INTO sessions VALUES (?,?,?,?,NULL)",
               (_digest(cookie, mode), user_id, now, now + duration))
    principal = _session(db, cookie, pilot)
    policy.set(response, cookie, duration)
    return public_user(principal)


def _session_clock(request, response, *, renew):
    pilot = request.app.state.pilot
    if pilot.settings.pilot_access_mode == "legacy":
        raise ApiError(404, "NOT_FOUND", "Not available.")
    with pilot.transaction(write=renew) as db:
        actor = principal_for(request, db)
        now = pilot.now_ms()
        absolute = actor.absolute_expires_ms
        expires = actor.expires_ms if absolute is None else min(actor.expires_ms, absolute)
        if now >= expires:
            unauthorized()
        if renew:
            # Do not move authenticated_ms. Role grants and the hard limit both depend on it.
            expires = now + _idle_ms(pilot.settings, next(iter(actor.roles)))
            if absolute is not None:
                expires = min(expires, absolute)
            if db.execute("""UPDATE sessions SET expires_ms=? WHERE id=? AND user_id=?
                    AND revoked_ms IS NULL AND expires_ms>?""",
                    (expires, actor.session_id, actor.user_id, now)).rowcount != 1:
                unauthorized()
            policy = request.app.state.session_cookie
            policy.set(response, request.cookies[policy.name], expires - now)
        return {"nowMs": now, "expiresMs": expires, "absoluteExpiresMs": absolute}


def auth_router():
    from .app import read_json
    router = APIRouter()

    @router.post("/api/auth/redeem")
    async def redeem(request: Request, response: Response):
        data = await read_json(request)
        pilot = request.app.state.pilot
        mode = pilot.settings.pilot_access_mode
        if set(data) != {"code"} and not (mode == "school" and set(data) == {"code", "username"}):
            raise ApiError(400, "BAD_REQUEST", "Invalid invitation request.")
        with pilot.transaction(write=True) as db:
            if mode == "rehearsal":
                unauthorized()
            user = _consume(db, data["code"], pilot.now_ms(), mode)
            if mode == "school":
                from .pilot_accounts import _username
                if user["role"] != "student" or not db.execute(
                        "SELECT 1 FROM roster_usernames WHERE user_id=? AND username=?",
                        (user["id"], _username(data.get("username")))).fetchone():
                    unauthorized()
            return create_session(request, response, db, user["id"])

    @router.get("/api/auth/session")
    async def session_status(request: Request, response: Response):
        return _session_clock(request, response, renew=False)

    @router.post("/api/auth/session/renew")
    async def renew_session(request: Request, response: Response):
        if await read_json(request):
            raise ApiError(400, "BAD_REQUEST", "Session limits are managed by the server.")
        return _session_clock(request, response, renew=True)

    @router.get("/api/me")
    async def me(request: Request):
        with request.app.state.pilot.transaction() as db:
            return public_user(principal_for(request, db))

    @router.post("/api/auth/logout")
    async def logout(request: Request, response: Response):
        pilot = request.app.state.pilot
        policy = request.app.state.session_cookie
        if request.user.is_authenticated or pilot.settings.pilot_access_mode == "school":
            from .pilot_wechat import cancel_flow
            with pilot.transaction(write=True) as db:
                cancel_flow(request, response, db)
                if request.user.is_authenticated:
                    db.execute("UPDATE sessions SET revoked_ms=? WHERE id=?",
                               (pilot.now_ms(), _digest(request.cookies[policy.name], pilot.settings.pilot_access_mode)))
        policy.clear(response)
        response.headers["Clear-Site-Data"] = '"cache", "storage"'
        return {"ok": True}

    return router
