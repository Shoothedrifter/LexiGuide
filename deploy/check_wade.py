"""Validate the effective Compose settings without printing any secrets."""
from getpass import getpass
from http.client import HTTPSConnection, HTTPException
from http.cookies import SimpleCookie
from ipaddress import IPv4Address
import json
from pathlib import PurePath
import re
import sys


def validate(services):
    gate = services["caddy"]["environment"]
    host = gate["DEMO_HOST"]
    if re.fullmatch(r"[0-9.]+", host):
        if not IPv4Address(host).is_global:
            raise ValueError("DEMO_HOST must be a public IPv4 address")
    else:
        label = r"[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?"
        if len(host) > 253 or not re.fullmatch(rf"(?:{label}\.)+[a-zA-Z]{{2,63}}", host):
            raise ValueError("Use a DNS hostname without protocol, port or path in DEMO_HOST")
    app = services["app"]
    args = app["build"]["args"]
    env = app["environment"]
    # Compose may escape dollar signs in its serialised config for round-tripping.
    password_hash = env.get("WADE_TEAM_PASSWORD_HASH", "").replace("$$", "$")
    if not re.fullmatch(r"\$2[aby]\$(?:0[4-9]|[12][0-9]|3[01])\$[./A-Za-z0-9]{53}", password_hash):
        raise ValueError("DEMO_PASSWORD_HASH must be a single-quoted bcrypt hash")
    if env.get("WADE_TEAM_ORIGIN") != f"https://{host}":
        raise ValueError("Team login origin must match the public HTTPS address")
    if not any(v["target"] == "/etc/caddy/Caddyfile" and v.get("read_only")
               and PurePath(v["source"]).name == "Caddyfile.wade" for v in services["caddy"]["volumes"]):
        raise ValueError("Expected the read-only Wade proxy configuration")
    if (args["APP_PROFILE"] != "demo" or args["VITE_WADE_DEMO"] != "1"
            or args["VITE_WADE_MANUAL_ONLY"] not in ("0", "1") or app.get("ports")
            or env.get("SILICONFLOW_API_KEY") or env.get("MATERIAL_ORIGIN") or env["VITE_WADE_DEMO"] != "1"):
        raise ValueError("Expected an isolated Wade build with WADE_MANUAL_ONLY=0 or 1")
    return host


def verify(host):
    # No redirects or custom trust roots. Ask for the password only after checking TLS and the gate.
    conn = HTTPSConnection(host, timeout=12)

    def request(path, status, *, data=None, cookie=None):
        headers = {"X-LexiGuide-Client": "web", "Origin": f"https://{host}"}
        if cookie:
            headers["Cookie"] = cookie
        if data is None:
            conn.request("GET", path, headers=headers)
        else:
            headers["Content-Type"] = "application/json"
            conn.request("POST", path, body=json.dumps(data), headers=headers)
        reply = conn.getresponse()
        body = reply.read()
        if reply.status != status or reply.getheader("WWW-Authenticate") is not None:
            raise ValueError(f"Unexpected HTTP {reply.status} or browser challenge at {path}")
        return reply, body

    try:
        page, body = request("/", 200)
        if page.getheader("X-LexiGuide-Team-Auth") != "required" or b'id="login-form"' not in body:
            raise ValueError("Expected the team login form")
        denied, _ = request("/api/health", 401)
        if denied.getheader("X-LexiGuide-Team-Auth") != "required":
            raise ValueError("Expected a protected API")
        secret = getpass(f"Team password for https://{host}: ")
        login, body = request("/api/team/login", 200, data={
            "username": "team", "password": secret, "remember": False,
        })
        token = SimpleCookie(login.getheader("Set-Cookie", "")).get("__Host-lexiguide_team")
        if not token or not token.value:
            raise ValueError("Team login did not set a session cookie")
        cookie = f"{token.key}={token.coded_value}"
        try:
            if (json.loads(body) != {"ok": True} or not token["secure"] or not token["httponly"]
                    or token["samesite"].lower() != "lax" or token["domain"] or token["path"] != "/"
                    or token["max-age"] or token["expires"]):
                raise ValueError("Expected a secure, browser-session-only team cookie")
            _, body = request("/api/health", 200, cookie=cookie)
            if json.loads(body) != {"ok": True, "mode": "template"}:
                raise ValueError("The authenticated Wade health check failed")
        finally:
            request("/api/team/logout", 200, data={}, cookie=cookie)
        request("/api/health", 401, cookie=cookie)
    finally:
        conn.close()


if __name__ == "__main__":
    try:
        host = validate(json.load(sys.stdin)["services"])
        print(f"Validated Wade configuration for https://{host}")
        if "--verify" in sys.argv:
            if not sys.stderr.isatty():
                raise ValueError("Run verify in an interactive terminal")
            verify(host)
            print("HTTPS, team login, template health and logout verified")
    except (KeyError, ValueError, OSError, HTTPException, EOFError) as error:
        sys.exit(f"Wade check failed: {error}")
