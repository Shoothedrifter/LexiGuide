"""Run disposable browser tests or serve the persistent, synthetic local Pilot."""
import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
from contextlib import contextmanager, nullcontext
from unittest.mock import patch

import httpx
import uvicorn

from lexiguide.app import create_app
from lexiguide.config import get_settings
from lexiguide.identity import issue_invitation
from lexiguide.pilot_admin import provision, provision_synthetic
from lexiguide.pilot_backup import restore, snapshot
from lexiguide.pilot_db import PilotDB
from pilot_test_database import test_database


PREVIEWS = {
    "p0-journey": ("words", "writing", "exams", "messages", "games", "wall", "pdf", "chinese"),
    "word-assignment": ("words",), "rubric-writing": ("writing",), "mock-practice": ("exams",),
    "family-contact": ("messages", "writing"), "school-inbox": ("messages",), "games-privacy": ("words", "games", "wall"),
    "pdf-redaction": ("pdf",), "subject-isolation": ("chinese",),
    "extension-navigation": ("words", "writing", "exams", "messages", "games", "pdf", "chinese"),
}


def exchange(request):
    if (str(request.url).split("?")[0] != "https://api.weixin.qq.com/sns/oauth2/access_token"
            or request.url.params.get("code") != "test-consent" or request.url.params.get("secret") != "local-only"):
        raise AssertionError("Unexpected WeChat exchange")
    return httpx.Response(200, json={"openid": "synthetic-teacher", "access_token": "local-token", "scope": "snsapi_login"})


@contextmanager
def candidate(root, restored, *, rehearsal=False, wechat=False, persistent=False):
    # The separate legacy snapshot/restore drill exercises the old SQLite format.
    port = 0
    retention = {}
    if persistent:
        from pilot_preview import DEFAULT_PORT, SYNTHETIC_DAYS, prepare_preview, preview_database
        if not rehearsal or wechat or restored:
            raise ValueError("Persistent preview is restricted to synthetic local rehearsal")
        port = int(os.environ.get("LEXIGUIDE_PREVIEW_PORT", DEFAULT_PORT))
        retention = {"SESSION_RETENTION_DAYS": str(SYNTHETIC_DAYS), "PILOT_SUMMARY_DAYS": str(SYNTHETIC_DAYS)}
        database = preview_database(root)
    else:
        database = test_database() if rehearsal or wechat else nullcontext()
    provider = patch("lexiguide.pilot_wechat._transport", lambda: httpx.MockTransport(exchange)) if wechat else nullcontext()
    with socket.socket() as sock, database as url, provider:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(("127.0.0.1", port))
        scheme = "http" if rehearsal else "https"
        host = "school.test" if wechat else "127.0.0.1"
        origin = f"{scheme}://{host}:{sock.getsockname()[1]}"
        settings = get_settings({
            "PILOT_ORIGIN": origin, "PILOT_IDENTITY_SOURCE": "school-roster", "PILOT_SUMMARY_DAYS": "49",
            "APP_PROFILE": "pilot", "PILOT_STORAGE": "postgresql" if url else "sqlite-legacy",
            "PILOT_DATABASE_URL": url,
            "WECHAT_APP_ID": "wx0123456789abcdef" if wechat else None,
            "WECHAT_APP_SECRET": "local-only" if wechat else None,
            "DATA_DIR": str(root / ("recovered" if restored else "live")),
            "STATIC_DIR": str(Path(sys.argv[1] if len(sys.argv) > 1 else "dist-pilot").resolve()),
            "PILOT_ACCESS_MODE": "school" if wechat else "rehearsal" if rehearsal else "legacy",
            "PILOT_MATERIAL_MODE": "off" if rehearsal else ("approved-photo" if restored else "synthetic"),
            "PILOT_APPROVAL_REF": "" if restored else "synthetic-check",
            **retention,
        })
        pilot = PilotDB(settings)
        pilot.initialize()
        if persistent:
            prepare_preview(pilot)
        elif wechat:
            provision(pilot, {"schools": [{"id": "school-one", "users": [{"role": "teacher", "id": "teacher-a"}],
                "classes": [{"id": "class-a", "members": ["teacher-a"]}], "guardians": []}]})
        elif not restored:
            provision_synthetic(pilot)
        if not restored and not rehearsal and not wechat:
            with pilot.transaction(write=True) as db:
                db.execute("UPDATE consents SET revoked_ms=? WHERE learner_id='student-c' AND purpose='reading'",
                           (pilot.now_ms(),))
        app = create_app(settings)
        tls = {} if rehearsal else {"ssl_keyfile": str(root / "key.pem"), "ssl_certfile": str(root / "cert.pem")}
        server = uvicorn.Server(uvicorn.Config(app, access_log=False, log_level="error", proxy_headers=False,
                                              timeout_graceful_shutdown=1, **tls))
        thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        thread.start()
        try:
            for _ in range(200):
                if server.started:
                    break
                if not thread.is_alive():
                    raise RuntimeError("Pilot did not start")
                time.sleep(.05)
            if not server.started:
                raise TimeoutError("Pilot startup timed out")
            yield pilot, origin
        finally:
            server.should_exit = True
            thread.join(timeout=8)
            if thread.is_alive():
                raise RuntimeError("Pilot did not stop")


def exercise(root, restored=False, check=None):
    with candidate(root, restored, rehearsal=check == "pilot-access", wechat=check == "pilot-wechat") as (pilot, origin):
        counts = {"student-a": 1, "teacher-b": 1} if restored else {
            "student-a": 2, "student-b": 3, "student-c": 1, "student-d": 1, "teacher-a": 1,
            "teacher-b": 1, "guardian-a": 1, "guardian-none": 1,
        }
        if check in PREVIEWS:
            from lexiguide.extensions import set_extension
            for key in PREVIEWS[check]:
                set_extension(pilot, "school-one", key)
        if check in ("family-release", "family-contact"):
            with pilot.transaction(write=True) as db:
                db.execute("INSERT INTO guardians VALUES ('guardian-a', 'student-b', ?, NULL)", (pilot.now_ms(),))
        if check in ("teacher-intervention", "games-privacy", "family-contact"):
            with pilot.transaction(write=True) as db:
                db.execute("INSERT INTO memberships VALUES ('class-a', 'student-b', ?, NULL)", (pilot.now_ms(),))
        if check == "pilot-access":
            counts = {}
        elif check == "pilot-wechat":
            counts = {"teacher-a": 1}
        elif check:
            counts = {actor: 4 for actor in [*counts,"guardian-b"]}
        codes = {actor: [issue_invitation(pilot, actor) for _ in range(n)] for actor, n in counts.items()}
        with subprocess.Popen(["node", "scripts/check-pilot.mjs"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                              text=True, bufsize=1) as child:
            child.stdin.write(json.dumps(dict(origin=origin, codes=codes, restored=restored, check=check)) + "\n")
            child.stdin.flush()
            for line in child.stdout:
                if line.strip() == "SNAPSHOT":
                    snapshot(pilot, root / "sealed.db")
                    child.stdin.write("OK\n")
                    child.stdin.flush()
                else:
                    print(line.strip(), flush=True)
            if child.wait():
                raise SystemExit("Browser rehearsal failed")
        if check:
            return
        with pilot.transaction() as db:
            assert not db.execute("SELECT 1 FROM attempt_context WHERE learner_id IN ('student-b','student-c')").fetchone()
            assert db.execute("SELECT 1 FROM erasure_ledger WHERE learner_id='student-b'").fetchone()
            assert db.execute("SELECT 1 FROM attempt_context WHERE learner_id='student-a'").fetchone()
    if not restored:
        (root / "recovered").mkdir(mode=0o700)
        restore(pilot, root / "sealed.db", root / "recovered" / "pilot.sqlite3")


def serve_access():
    from pilot_preview import preview_home
    root = preview_home()
    stop = threading.Event()
    for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(sig, lambda *_: stop.set())
    with candidate(root, False, rehearsal=True, persistent=True) as (_, origin):
        print(f"Ahafox · PostgreSQL · Synthetic accounts only · {origin}", flush=True)
        print(f"Local data: {root}\nCtrl+C stops the preview and keeps accounts and saved work.", flush=True)
        stop.wait()


if __name__ == "__main__":
    os.umask(0o077)
    if sys.argv[2:] == ["--serve-access"]:
        serve_access()
        sys.exit(0)
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        check = "pilot-access" if sys.argv[2:] == ["--test-access"] else os.environ.get("PILOT_CHECK")
        if check and check not in PREVIEWS and check not in ("cross-pack-support", "school-classroom", "learner-sync", "measurement", "site-accessibility-pilot",
                                   "daily-progress", "plan-reasons", "teacher-intervention", "family-release", "pilot-access", "pilot-wechat"):
            raise ValueError("Unknown rehearsal")
        if check != "pilot-access":
            subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                            "-subj", "/CN=localhost", "-keyout", "key.pem", "-out", "cert.pem"],
                           cwd=root, stderr=subprocess.DEVNULL, check=True)
        exercise(root, check=check)
        if not check:
            exercise(root, restored=True)
