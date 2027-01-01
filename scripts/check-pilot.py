"""Exercise only disposable, local TLS instances. Pass one-use invitations over an anonymous pipe."""
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import threading
import time
from contextlib import contextmanager

import uvicorn

from lexiguide.app import create_app
from lexiguide.config import get_settings
from lexiguide.identity import issue_invitation
from lexiguide.pilot_admin import provision_synthetic
from lexiguide.pilot_backup import restore, snapshot
from lexiguide.pilot_db import PilotDB


PREVIEWS = {
    "p0-journey": ("words", "writing", "exams", "messages", "games", "wall", "pdf", "chinese"),
    "word-assignment": ("words",), "rubric-writing": ("writing",), "mock-practice": ("exams",),
    "family-contact": ("messages", "writing"), "school-inbox": ("messages",), "games-privacy": ("words", "games", "wall"),
    "pdf-redaction": ("pdf",), "subject-isolation": ("chinese",),
    "extension-navigation": ("words", "writing", "exams", "messages", "games", "pdf", "chinese"),
}


@contextmanager
def candidate(root, restored):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        origin = f"https://127.0.0.1:{sock.getsockname()[1]}"
        settings = get_settings({
            "PILOT_ORIGIN": origin, "PILOT_IDENTITY_SOURCE": "school-roster", "PILOT_SUMMARY_DAYS": "49",
            "APP_PROFILE": "pilot", "DATA_DIR": str(root / ("recovered" if restored else "live")),
            "STATIC_DIR": str(Path(sys.argv[1] if len(sys.argv) > 1 else "dist-pilot").resolve()),
            "PILOT_MATERIAL_MODE": "approved-photo" if restored else "synthetic",
            "PILOT_APPROVAL_REF": "" if restored else "synthetic-check",
        })
        pilot = PilotDB(settings)
        pilot.initialize()
        if not restored:
            provision_synthetic(pilot)
            with pilot.transaction(write=True) as db:
                db.execute("UPDATE consents SET revoked_ms=? WHERE learner_id='student-c' AND purpose='reading'",
                           (pilot.now_ms(),))
        app = create_app(settings)
        server = uvicorn.Server(uvicorn.Config(app, access_log=False, log_level="error", proxy_headers=False,
            ssl_keyfile=str(root / "key.pem"), ssl_certfile=str(root / "cert.pem"), timeout_graceful_shutdown=1))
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
    with candidate(root, restored) as (pilot, origin):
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
        if check:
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


if __name__ == "__main__":
    os.umask(0o077)
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                        "-subj", "/CN=localhost", "-keyout", "key.pem", "-out", "cert.pem"],
                       cwd=root, stderr=subprocess.DEVNULL, check=True)
        check = os.environ.get("PILOT_CHECK")
        if check and check not in PREVIEWS and check not in ("cross-pack-support", "school-classroom", "learner-sync", "measurement", "site-accessibility-pilot",
                                   "daily-progress", "plan-reasons", "teacher-intervention", "family-release"):
            raise ValueError("Unknown rehearsal")
        exercise(root, check=check)
        if not check:
            exercise(root, restored=True)
