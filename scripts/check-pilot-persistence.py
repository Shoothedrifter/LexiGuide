"""Start the real local preview twice against one private, disposable rehearsal home."""
from contextlib import contextmanager
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import tempfile
import time
from uuid import uuid4

import httpx


ROOT = Path(__file__).resolve().parents[1]
ATTEMPTS = "/api/pilot/attempts"


@contextmanager
def preview(root, bundle):
    env = dict(os.environ, LEXIGUIDE_PREVIEW_HOME=str(root / "preview"), LEXIGUIDE_PREVIEW_PORT="0")
    for name in ("PILOT_DATABASE_URL", "LEXIGUIDE_TEST_POSTGRES_URL"):
        env.pop(name, None)
    command = [sys.executable, "-u", "scripts/check-pilot.py", bundle, "--serve-access"]
    log = root / "startup.log"
    with log.open("w") as output, subprocess.Popen(command, cwd=ROOT, env=env, stdout=output) as server:
        try:
            deadline = time.monotonic() + 45
            while server.poll() is None and time.monotonic() < deadline:
                match = re.search(r"http://127\.0\.0\.1:[1-9]\d*(?=\s)", log.read_text())
                if match:
                    break
                time.sleep(.1)
            else:
                raise RuntimeError(f"Preview did not start: {log.read_text()}")
            origin = match.group()
            with httpx.Client(base_url=origin, trust_env=False, timeout=10,
                              headers={"Origin": origin, "X-LexiGuide-Client": "web"}) as client:
                assert api(client, "/api/auth/options")["mode"] == "rehearsal"
                yield client
        finally:
            if server.poll() is None:
                server.send_signal(signal.SIGINT)
            try:
                server.wait(timeout=30)
            except subprocess.TimeoutExpired:
                server.kill()
                raise
        if server.returncode:
            raise RuntimeError(f"Preview exited with status {server.returncode}")


def api(client, path, payload=None, status=200):
    # Exercise automatic cookie handling, including clients that reject Secure on HTTP.
    response = client.request("GET" if payload is None else "POST", path, json=payload)
    assert response.status_code == status, (path, response.status_code, response.text)
    if status == 200 and path in ("/api/auth/register", "/api/auth/login", "/api/auth/logout"):
        name = f"lexiguide_rehearsal_{client.base_url.port}"
        sessions = [c for c in client.cookies.jar if c.name == name]
        if path == "/api/auth/logout":
            assert not sessions, "Sign-out did not clear the preview cookie"
        else:
            cookie, = sessions
            assert cookie.domain == "127.0.0.1" and not cookie.domain_specified and cookie.path == "/api"
            assert not cookie.secure and cookie.has_nonstandard_attr("HttpOnly")
            assert cookie.get_nonstandard_attr("SameSite", "").lower() == "strict"
    return response.json()


def answer_first_question(client, actions):
    attempt = api(client, ATTEMPTS, {"pack": "reading-01.v1"})["attemptId"]
    path = f"{ATTEMPTS}/{attempt}"
    for version, (action, value) in enumerate(actions):
        result = api(client, path + "/actions", {
            "requestId": str(uuid4()), "version": version, "action": action, "value": value,
        })
        assert result["version"] == version + 1
    return path, result


def check_resume(client, path, result, actions):
    learner, = api(client, "/api/pilot/workspace")["learners"]
    item, = learner["attempts"]
    assert path == f"{ATTEMPTS}/{item['attemptId']}" and item["version"] == len(actions) and not item["completed"]
    resumed = api(client, path)
    assert resumed["index"] == 1 and resumed == result
    events = api(client, path + "/report")["events"]
    assert [(e["action"], e["value"]) for e in events] == actions


def exercise(root, bundle):
    credentials = {"role": "student", "username": "student-a", "password": uuid4().hex}
    signup = dict(credentials, confirmPassword=credentials["password"], code="STUDENT-A-2027")
    personal = {"role": "student", "username": "independent.reader", "password": uuid4().hex}
    actions = [("pick", "p3s2"), ("reason", "He finds it hard to make friends."), ("next", "")]
    personal_actions = [("pick", "p3s2"), ("reason", "Leo has trouble making friends."), ("next", "")]
    with preview(root, bundle) as client:
        independent = api(client, "/api/auth/register", dict(personal, confirmPassword=personal["password"], code=""))
        assert independent["personal"] is True and independent["roles"] == ["student"]
        private_path, private_result = answer_first_question(client, personal_actions)
        api(client, "/api/auth/logout", {})
        rejected = api(client, "/api/auth/register", signup | {"code": "STUDENT-B-2027"}, 401)
        assert rejected["error"]["code"] == "INVALID_CODE" and "student-b" not in str(rejected).lower()
        api(client, "/api/me", status=401)
        user = api(client, "/api/auth/register", signup)
        assert user["userId"] == "student-a" and independent["userId"] != user["userId"]
        path, result = answer_first_question(client, actions)
        assert path != private_path
        api(client, "/api/auth/logout", {})

    with preview(root, bundle) as client:
        api(client, "/api/me", status=401)
        replay = api(client, "/api/auth/register", signup, 401)
        assert replay["error"]["code"] == "INVALID_CODE"
        assert api(client, "/api/auth/login", credentials) == user
        check_resume(client, path, result, actions)
        api(client, private_path, status=404)
        api(client, "/api/auth/logout", {})
        assert api(client, "/api/auth/login", personal) == independent
        check_resume(client, private_path, private_result, personal_actions)
        api(client, path, status=404)
        api(client, "/api/auth/logout", {})
        # Mismatching A's username and B's code above must not burn B's invitation.
        other = signup | {"username": "student-b", "code": "STUDENT-B-2027"}
        assert api(client, "/api/auth/register", other)["userId"] == "student-b"
        api(client, path, status=404)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="pilot-restart-") as directory:
        exercise(Path(directory), sys.argv[1] if len(sys.argv) > 1 else "dist-pilot")
    print("PASS preview restart, school and personal login, code consumption, saved answers and account isolation")
