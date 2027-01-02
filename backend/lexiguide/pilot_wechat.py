"""WeChat Open Platform website QR login for teachers on the verified school roster."""
import asyncio
from hashlib import sha256
import re
from secrets import compare_digest, token_hex, token_urlsafe
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse, RedirectResponse

from .errors import ApiError
from .identity import _consume, create_session, unauthorized

CALLBACK = "/api/auth/wechat/callback"
FLOW_COOKIE = "__Host-lexiguide_wechat"
FLOW_SECONDS = 300
AUTHORIZE = "https://open.weixin.qq.com/connect/qrconnect"
EXCHANGE = "https://api.weixin.qq.com/sns/oauth2/access_token"


def enabled(settings):
    # Settings validates the registered origin and key pair. Never expose the
    # real provider through the synthetic account picker or legacy application.
    return (settings.pilot_access_mode == "school" and settings.pilot_origin.startswith("https://")
            and bool(settings.wechat_app_id and settings.wechat_app_secret))


def _digest(text):
    return sha256(text.encode("utf-8")).hexdigest()


def _flow_id(settings, cookie):
    if not cookie or not re.fullmatch(r"[a-zA-Z0-9_-]{43}\.[a-f0-9]{64}", cookie):
        return None
    return _digest(f"{settings.wechat_app_id}:{settings.pilot_origin}:{cookie}")


def _clear_cookie(response):
    response.delete_cookie(FLOW_COOKIE, secure=True, httponly=True, samesite="lax", path="/")


def cancel_flow(request, response, db):
    """Invalidate pending scans on logout, a different sign-in, or a new scan."""
    settings = request.app.state.pilot.settings
    if settings.pilot_access_mode == "school" and FLOW_COOKIE in request.cookies:
        key = _flow_id(settings, request.cookies[FLOW_COOKIE])
        if key:
            db.execute("DELETE FROM wechat_flows WHERE id=?", (key,))
        _clear_cookie(response)


def _new_flow(pilot, db, response, pairing_digest, *, state=None, subject=None):
    # Cookies are shared by every tab. Preserve the originating tab's verifier
    # commitment when rotating the secret on callback. The DB key covers both.
    cookie = token_urlsafe(32) + "." + pairing_digest
    db.execute("INSERT INTO wechat_flows(id,state_digest,subject,expires_ms) VALUES (?,?,?,?)",
               (_flow_id(pilot.settings, cookie), _digest(state) if state else None, subject,
                pilot.now_ms() + FLOW_SECONDS * 1000))
    response.set_cookie(FLOW_COOKIE, cookie, max_age=FLOW_SECONDS, secure=True, httponly=True,
                        samesite="lax", path="/")


def check_teacher_session(db, user, settings):
    """Each request needs an active binding and a current, same-school teaching grant."""
    if (not enabled(settings) or user["role"] != "teacher" or not db.execute("""
            SELECT 1 FROM wechat_teachers w JOIN memberships m ON m.user_id=w.teacher_id
            JOIN classrooms c ON c.id=m.class_id AND c.school_id=w.school_id
            WHERE w.app_id=? AND w.teacher_id=? AND w.school_id=? AND w.revoked_ms IS NULL
            AND w.linked_ms<=? AND m.granted_ms<=? AND m.revoked_ms IS NULL""",
            (settings.wechat_app_id, user["id"], user["school_id"], user["authenticated_ms"],
             user["authenticated_ms"])).fetchone()):
        unauthorized()


def _transport():
    return httpx.AsyncHTTPTransport(retries=0, trust_env=False)


async def _subject(settings, code):
    """Exchange only on the server. No userinfo, refresh token or display profile is needed."""
    # The provider requires a secret in the query. Use the HTTPX transport
    # directly: no redirects, cookie jar, proxy env, or HTTPX full-URL logging.
    request = httpx.Request("GET", EXCHANGE, params={
        "appid": settings.wechat_app_id, "secret": settings.wechat_app_secret,
        "code": code, "grant_type": "authorization_code",
    }, headers={"Accept": "application/json"})
    try:
        async with asyncio.timeout(10), _transport() as transport:
            result = await transport.handle_async_request(request)
            try:
                if result.status_code != 200:
                    return None
                await result.aread()
                data = result.json()
            finally:
                await result.aclose()
    except (httpx.HTTPError, TimeoutError, ValueError, RecursionError):
        return None
    if (not isinstance(data, dict) or data.get("errcode", 0) != 0
            or not isinstance(data.get("access_token"), str) or not data["access_token"].strip()
            or not isinstance(data.get("scope"), str) or "snsapi_login" not in data["scope"].split(",")
            or not isinstance(data.get("openid"), str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", data["openid"])):
        return None
    # OpenID is scoped to this application. Never use a nickname, UnionID,
    # caller-supplied role, or a browser-supplied identifier as a binding.
    return _digest(f"{settings.wechat_app_id}:{data['openid']}")


def _redirect(status=None):
    response = RedirectResponse("/" if status is None else "/?wechat=" + status, status_code=303)
    response.headers.update({"Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer"})
    return response


def _take_link(pilot, key):
    # Consume before checking the school code: a failed attempt cannot retry
    # with a second identity or code, even in another worker.
    with pilot.transaction(write=True) as db:
        row = db.execute("""SELECT subject FROM wechat_flows WHERE id=? AND state_digest IS NULL
                            AND subject IS NOT NULL AND expires_ms>?""", (key, pilot.now_ms())).fetchone()
        if not row or db.execute("DELETE FROM wechat_flows WHERE id=?", (key,)).rowcount != 1:
            unauthorized()
        return row["subject"]


def wechat_router(pilot):
    from .app import read_json
    from .pilot_access import check_roster

    router = APIRouter(prefix="/api/auth/wechat")
    settings = pilot.settings
    if not enabled(settings):
        return router

    @router.post("/start")
    async def start(request: Request, response: Response):
        if await read_json(request) or request.user.is_authenticated:
            raise ApiError(400, "BAD_REQUEST", "Start a new sign-in from the sign-in page.")
        state, pairing = token_hex(24), token_urlsafe(32)
        with pilot.transaction(write=True) as db:
            check_roster(pilot, db)
            db.execute("DELETE FROM wechat_flows WHERE expires_ms<=?", (pilot.now_ms(),))
            cancel_flow(request, response, db)
            _new_flow(pilot, db, response, _digest(pairing), state=state)
        query = urlencode({"appid": settings.wechat_app_id, "redirect_uri": settings.pilot_origin + CALLBACK,
                           "response_type": "code", "scope": "snsapi_login", "state": state})
        return {"url": f"{AUTHORIZE}?{query}#wechat_redirect", "pairing": pairing}

    @router.get("/callback")
    async def callback(request: Request):
        params = request.query_params
        states = params.getlist("state")
        cookie = request.cookies.get(FLOW_COOKIE)
        key = _flow_id(settings, cookie)
        if not key or len(states) != 1 or not re.fullmatch(r"[0-9a-f]{48}", states[0]):
            return _redirect("error")
        # Claim atomically, without holding a database lock across the HTTP
        # exchange. Logout and a newer scan can cancel an in-flight request.
        claim = "claimed:" + token_hex(16)
        with pilot.transaction(write=True) as db:
            if db.execute("""UPDATE wechat_flows SET state_digest=? WHERE id=? AND state_digest=?
                    AND subject IS NULL AND expires_ms>?""",
                    (claim, key, _digest(states[0]), pilot.now_ms())).rowcount != 1:
                return _redirect("error")
        codes = params.getlist("code")
        cancelled = (params.get("error") == "access_denied"
                     or ("error" not in params and (not codes or codes == [""])))
        subject = None
        if (not cancelled and not request.user.is_authenticated and "error" not in params
                and len(codes) == 1 and re.fullmatch(r"[A-Za-z0-9_-]{1,256}", codes[0])):
            subject = await _subject(settings, codes[0])
        with pilot.transaction(write=True) as db:
            if db.execute("""DELETE FROM wechat_flows WHERE id=? AND state_digest=? AND expires_ms>?""",
                          (key, claim, pilot.now_ms())).rowcount != 1:
                return _redirect("error")
        try:
            if not subject:
                response = _redirect("cancelled" if cancelled else "error")
                _clear_cookie(response)
                return response
            with pilot.transaction(write=True) as db:
                check_roster(pilot, db)
                row = db.execute("SELECT teacher_id,revoked_ms FROM wechat_teachers WHERE subject=?",
                                 (subject,)).fetchone()
                if row is None:
                    response = _redirect("link")
                    _new_flow(pilot, db, response, cookie.split(".")[1], subject=subject)
                else:
                    if row["revoked_ms"] is not None:
                        unauthorized()
                    response = _redirect()
                    create_session(request, response, db, row["teacher_id"], wechat=True)
                return response
        except ApiError:
            response = _redirect("error")
            _clear_cookie(response)
            return response

    @router.post("/link")
    async def link(request: Request, response: Response):
        data = await read_json(request)
        if set(data) != {"code", "pairing"} or request.user.is_authenticated:
            raise ApiError(400, "BAD_REQUEST", "Invalid teacher link request.")
        cookie = request.cookies.get(FLOW_COOKIE)
        key = _flow_id(settings, cookie)
        pairing = data["pairing"]
        if (not key or not isinstance(pairing, str) or not re.fullmatch(r"[A-Za-z0-9_-]{43}", pairing)
                or not compare_digest(_digest(pairing), cookie.split(".")[1])):
            # A stale tab must not consume a newer scan, clear its cookie or
            # bind its school code to the person who scanned in another tab.
            raise ApiError(401, "UNAUTHORIZED", "Scan again in this tab.")
        try:
            subject = _take_link(pilot, key)
            with pilot.transaction(write=True) as db:
                check_roster(pilot, db)
                now = pilot.now_ms()
                user = _consume(db, data["code"], now, "school", teacher_link=True)
                if db.execute("""INSERT INTO wechat_teachers(subject,app_id,teacher_id,school_id,linked_ms)
                        VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING""",
                        (subject, settings.wechat_app_id, user["id"], user["school_id"], now)).rowcount != 1:
                    unauthorized()
                return create_session(request, response, db, user["id"], wechat=True)
        except ApiError:
            error = ApiError(401, "UNAUTHORIZED", "Scan again with a new school-issued teacher code.")
            failure = JSONResponse(error.body(), status_code=error.status)
            _clear_cookie(failure)
            return failure

    return router
