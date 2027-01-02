"""Exercise the team gate, restart and actual build on loopback. No real DNS or credentials."""
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import time
from contextlib import contextmanager
from http.client import HTTPSConnection
from unittest.mock import patch
from uuid import uuid4

import httpx


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from deploy import check_wade as preflight


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


@contextmanager
def running(command, env, url):
    with subprocess.Popen(command, cwd=ROOT, env=env, stdout=subprocess.DEVNULL) as process:
        try:
            with httpx.Client(trust_env=False, timeout=2) as client:
                for _ in range(200):
                    if process.poll() is not None:
                        raise RuntimeError("Local test process stopped during startup")
                    try:
                        if client.get(url).status_code == 200:
                            break
                    except httpx.ConnectError:
                        pass
                    time.sleep(.1)
                else:
                    raise TimeoutError("App not ready")
            yield
        finally:
            process.terminate()
            process.wait(timeout=15)


def check(bundle, temp):
    if not (bundle / "wade-demo.json").is_file():
        raise ValueError("Build the Wade bundle first")
    password = secrets.token_urlsafe(24)
    env = dict(PATH=os.environ["PATH"], HOME=str(temp), DEMO_HOST="demo.example.test",
               XDG_CONFIG_HOME=str(temp), XDG_DATA_HOME=str(temp))
    env["DEMO_PASSWORD_HASH"] = subprocess.check_output(
        ["caddy", "hash-password"], input=password + "\n", text=True, env=env).strip()
    compose = ["docker-compose"] if shutil.which("docker-compose") else ["docker", "compose"]
    spec = json.loads(subprocess.check_output([*compose, "-p", "lexiguide-wade", "--env-file", os.devnull,
        "-f", "compose.yaml", "-f", "compose.wade.yaml", "config", "--format", "json"], env=env, cwd=ROOT))
    app = spec["services"]["app"]
    assert preflight.validate(spec["services"]) == env["DEMO_HOST"]
    assert app["environment"]["WADE_TEAM_PASSWORD_HASH"].replace("$$", "$") == env["DEMO_PASSWORD_HASH"]
    for target, key, value in [
        (spec["services"]["caddy"]["environment"], "DEMO_HOST", "https://demo.example.test/path"),
        (app["environment"], "WADE_TEAM_PASSWORD_HASH", "plaintext"),
        (app["environment"], "WADE_TEAM_ORIGIN", "https://other.example.test"),
        (app["build"]["args"], "VITE_WADE_MANUAL_ONLY", "2"),
        (app["environment"], "SILICONFLOW_API_KEY", "unexpected"),
    ]:
        with patch.dict(target, {key: value}):
            try:
                preflight.validate(spec["services"])
            except ValueError:
                continue
            raise AssertionError(f"Invalid {key} accepted")
    assert app["build"]["args"]["VITE_WADE_DEMO"] == app["environment"]["VITE_WADE_DEMO"] == "1"
    assert not app.get("ports") and not app["environment"].get("SILICONFLOW_API_KEY")
    assert any(v["target"] == "/app/data" and v["type"] == "volume" for v in app["volumes"])
    proxy_config = ROOT / "deploy/Caddyfile.wade"
    subprocess.run(["caddy", "validate", "--adapter", "caddyfile", "--config", str(proxy_config)],
                   cwd=ROOT, check=True, env=env)

    # Use the deployed reverse proxy with a loopback listener and a local test certificate.
    upstream, port = free_port(), free_port()
    while port == upstream:
        port = free_port()
    host = f"127.0.0.1:{port}"
    site = f"https://{host}"
    source = proxy_config.read_text()
    assert "basic_auth" not in source
    proxy_directives = source[source.index("encode /assets/"):].replace("app:3001", f"127.0.0.1:{upstream}")
    cert, key = temp / "cert.pem", temp / "key.pem"
    (temp / "openssl.cnf").write_text("[req]\ndistinguished_name=dn\nx509_extensions=ext\n"
        "[dn]\n[ext]\nsubjectAltName=IP:127.0.0.1\n")
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                    "-config", str(temp / "openssl.cnf"), "-subj", "/CN=localhost", "-keyout", str(key),
                    "-out", str(cert)], check=True, stderr=subprocess.DEVNULL)
    proxy = temp / "Caddyfile"
    proxy.write_text("{\n admin off\n auto_https off\n}\n" + site + " {\n bind 127.0.0.1\n"
                     + f' tls "{cert}" "{key}"\n' + proxy_directives)
    settings = dict(app["environment"], PATH=env["PATH"], HOME=str(temp), PYTHONPATH="backend",
                    STATIC_DIR=str(bundle), DATA_DIR=str(temp / "demo"), HOST="127.0.0.1", PORT=str(upstream),
                    WADE_TEAM_ORIGIN=site, WADE_TEAM_PASSWORD_HASH=env["DEMO_PASSWORD_HASH"])
    cmd = [sys.executable, "-m", "lexiguide"]
    ready = f"http://127.0.0.1:{upstream}/"
    preview = {k: v for k, v in settings.items() if not k.startswith("WADE_TEAM_")}
    with running(cmd, preview, ready):
        assert httpx.get(ready + "api/health", trust_env=False).json() == {"ok": True, "mode": "template"}
    with subprocess.Popen(["caddy", "run", "--config", str(proxy)], env=env, stdout=subprocess.DEVNULL) as gate:
        try:
            with httpx.Client(base_url=site, verify=ssl.create_default_context(cafile=str(cert)),
                              trust_env=False, headers={"X-LexiGuide-Client": "web", "Origin": site}) as client:
                attempt = {"attempt": str(uuid4())}
                path = "/api/evidence-reading/open"
                with running(cmd, settings, ready):
                    with patch.object(preflight, "getpass", return_value=password), patch.object(
                        preflight, "HTTPSConnection",
                        side_effect=lambda *args, **kwargs: HTTPSConnection(
                            *args, **kwargs, context=ssl.create_default_context(cafile=str(cert)))):
                        preflight.verify(host)
                    for asset in ("/team-login.css", "/team-login.js"):
                        resource = client.get(asset)
                        assert resource.status_code == 200 and resource.content
                    denied = client.get("/api/health", auth=("team", password))
                    assert denied.status_code == 401 and "www-authenticate" not in denied.headers
                    assert client.get("/wade-demo.json").status_code == 401
                    login = "/api/team/login"
                    form = {"username": "team", "password": "wrong", "remember": True}
                    failed = client.post(login, json=form)
                    assert failed.status_code == 401 and "www-authenticate" not in failed.headers
                    assert not client.cookies.get("__Host-lexiguide_team")
                    form["password"] = password
                    assert client.post(login, json=form, headers={"Origin": "https://other.example.test"}).status_code == 403
                    success = client.post(login, json=form)
                    assert success.status_code == 200 and success.json()["ok"]
                    assert "max-age=604800" in success.headers["set-cookie"].lower()
                    session = client.cookies.get("__Host-lexiguide_team")
                    assert session and 'name="lexiguide-team" content="enabled"' in client.get("/").text
                    asset = "/assets/" + next((bundle / "assets").glob("index-*.js")).name
                    script = client.get(asset, headers={"Accept-Encoding": "gzip"})
                    assert script.status_code == 200 and script.headers.get("content-encoding") == "gzip"
                    assert "private" in script.headers["cache-control"] and "immutable" in script.headers["cache-control"]
                    assert "no-store" in client.get("/").headers["cache-control"]
                    assert client.get("/api/health").json() == {"ok": True, "mode": "template"}
                    assert client.post("/api/materials/access", json={}).status_code == 404
                    assert client.post(path, json=attempt).json()["version"] == 0
                    action = dict(requestId=str(uuid4()), version=0, action="hint", value="")
                    assert client.post(f"/api/evidence-reading/{attempt['attempt']}/actions", json=action).json()["version"] == 1
                with running(cmd, settings, ready):
                    restored = client.post(path, json=attempt).json()
                    assert restored["version"] == 1 and len(restored["hints"]) == 1
                    logout = "/api/team/logout"
                    assert client.post(logout, headers={"Origin": "https://other.example.test"}).status_code == 403
                    assert client.post(logout).json()["ok"]
                    assert not client.cookies.get("__Host-lexiguide_team")
                    assert 'id="login-form"' in client.get("/").text
                    locked = client.get(asset)
                    assert locked.status_code == 401 and "no-store" in locked.headers["cache-control"]
                    assert client.get("/api/health", headers={"Cookie": f"__Host-lexiguide_team={session}"}).status_code == 401
        finally:
            gate.terminate()
            gate.wait(timeout=10)
    print("PASS Compose config, local preview, loopback TLS, team login, disabled uploads, session and reading restart, logout")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        check(Path(sys.argv[1] if len(sys.argv) > 1 else "output/playwright/acceptance/wade").resolve(),
              Path(directory))
