"""Run Wade V9 browser acceptance against built assets and disposable local data only."""
import argparse
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import threading
import time
from uuid import uuid4

import uvicorn

from lexiguide.app import create_app
from lexiguide.config import get_settings

DEMO = ("student-navigation", "student-workflows", "me-practice", "layout-trial", "library", "short-email", "wade-entry",
        "reading-help", "reading-pip", "city-reading", "demo-classroom", "two-stories", "site-accessibility")
PILOT = ("baseline", "daily-progress", "plan-reasons", "teacher-intervention", "family-release", "family-contact", "learner-sync",
         "measurement", "cross-pack-support", "school-classroom", "site-accessibility-pilot", "extension-navigation",
         "school-inbox", "mock-practice", "games-privacy", "rubric-writing", "word-assignment", "pdf-redaction",
         "subject-isolation", "p0-journey")


def demo_round(assets, checks, commit, phase=""):
    if not (assets / "wade-demo.json").is_file():
        raise ValueError(f"Missing Wade demo build in {assets}")
    cli = ["playwright-cli", "-s=wade" + uuid4().hex[:8]]
    with tempfile.TemporaryDirectory() as directory, socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        settings = get_settings({"NODE_ENV": "production", "HOST": "127.0.0.1", "PORT": str(port),
                                 "STATIC_DIR": str(assets.resolve()), "DATA_DIR": directory})
        # Only the untimed functional batch shares a larger request budget.
        limits = None if phase else {"ip": 5000, "global": 10000, "create": 1000, "session": 1000}
        app = create_app(settings, limits=limits, log=lambda event: None)
        server = uvicorn.Server(uvicorn.Config(app, access_log=False, log_level="error", proxy_headers=False,
                                                timeout_graceful_shutdown=2))
        thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        thread.start()
        try:
            until = time.monotonic() + 10
            while not server.started:
                if not thread.is_alive() or time.monotonic() > until:
                    raise RuntimeError("Local demo failed to start")
                time.sleep(.05)
            url = f"http://127.0.0.1:{port}/?commit={commit}&round={phase}"
            if phase == "recording":
                # Follow the actual recording script. Do not overwrite the last approved video.
                subprocess.run(["node", "scripts/record-reading-demo.mjs", url.split("?")[0], "--check"],
                               stdout=sys.stderr, check=True, timeout=120)
                return True
            subprocess.run([*cli, "open", url], stdout=subprocess.DEVNULL, check=True, timeout=60)
            results = {}
            for name in checks:
                run = subprocess.run([*cli, "run-code", "--filename", f"scripts/check-{name}.playwright.js"],
                                     stdout=subprocess.PIPE, text=True, timeout=120)
                # CLI prints a Markdown error instead of failing the process for some browser assertions.
                _, marker, body = run.stdout.partition("### Result\n")
                if run.returncode or not marker or "### Error" in run.stdout:
                    raise RuntimeError(f"{name} failed\n{run.stdout[:700]}")
                results[name] = json.JSONDecoder().raw_decode(body.lstrip())[0]
                print("PASS", name, phase, file=sys.stderr, flush=True)
            return results
        finally:
            try:
                if phase != "recording":
                    subprocess.run([*cli, "close"], stdout=subprocess.DEVNULL, timeout=30, check=True)
            finally:
                server.should_exit = True
                thread.join(timeout=8)
                if thread.is_alive():
                    raise RuntimeError("Local demo did not stop")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--suite", choices=("demo", "timing", "recording", "pilot", "all"), default="all")
    parser.add_argument("--assets", type=Path, default=Path("output/playwright/acceptance"))
    parser.add_argument("--pilot", type=Path, default=Path("dist-pilot"))
    args = parser.parse_args()
    os.umask(0o077)
    commit = subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], text=True).strip()
    result = {"commit": commit, "synthetic": True}
    wade = args.assets / "wade"
    if args.suite in ("timing", "all"):
        name = "reading-rehearsal"
        result["timing"] = [demo_round(wade, [name], commit, phase)[name]
                            for phase in ("reconnect", "normal", "normal", "normal")]
    if args.suite in ("demo", "all"):
        result["demo"] = demo_round(wade, DEMO, commit)
        result["rollback"] = demo_round(args.assets / "rollback", ["reading-rollback", "wade-entry"], commit)
    if args.suite in ("recording", "all"):
        result["recordingCheck"] = demo_round(wade, [], commit, "recording")
    if args.suite in ("pilot", "all"):
        for name in PILOT:
            env = dict(os.environ)
            env.pop("PILOT_CHECK", None)
            if name != "baseline":
                env["PILOT_CHECK"] = name
            subprocess.run([sys.executable, "scripts/check-pilot.py", args.pilot], env=env,
                           stdout=sys.stderr, timeout=180, check=True)
        result["pilot"] = PILOT
    print(json.dumps(result, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
