"""Local-only synthetic TLS rehearsal. Never points at an existing server or database."""

import argparse
import asyncio
import hashlib
import io
import json
import math
import os
from pathlib import Path
import socket
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory
from time import perf_counter
from uuid import uuid4

import httpx
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from lexiguide.config import get_settings
from lexiguide.consents import record_consent
from lexiguide.identity import issue_invitation
from lexiguide.pilot_admin import provision_synthetic
from lexiguide.pilot_db import PilotDB
from lexiguide.retention import DAY_MS
from pilot_test_database import test_database

ROOT = "/api/pilot/attempts"
MASKS = {"name": [0, 0, 800, 85], "class": [0, 400, 256, 100], "score": [605, 180, 195, 130]}


def fixture():
    image = Image.new("RGB", (800, 500), "white")
    draw = ImageDraw.Draw(image)
    font = ImageFont.load_default(size=34)
    for i, line in enumerate(("The cat ran into the garden.", "It was a very sunny day.")):
        draw.text((24, 150 + i * 86), line, fill="black", font=font)
    for x, y, w, h in MASKS.values():
        draw.rectangle((x, y, x + w - 1, y + h - 1), fill="black")
    out = io.BytesIO()
    image.save(out, format="PNG")
    return out.getvalue(), hashlib.sha256(struct.pack(">II", 800, 500) + image.tobytes()).hexdigest()


def distribution(samples):
    return {
        "n": len(samples),
        "p95Ms": round(sorted(samples)[math.ceil(0.95 * len(samples)) - 1], 2),
        "maxMs": round(max(samples), 2),
    }


def elapsed(start):
    return (perf_counter() - start) * 1000


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def setup(root, origin, count, url):
    subprocess.run(
        [
            "openssl",
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-days",
            "1",
            "-subj",
            "/CN=localhost",
            "-keyout",
            "key.pem",
            "-out",
            "cert.pem",
        ],
        cwd=root,
        check=True,
        stderr=subprocess.DEVNULL,
    )
    png, digest = fixture()
    env = {
        "STATIC_DIR": str(Path(__file__).resolve().parents[1] / "dist-pilot"),
        "APP_PROFILE": "pilot", "PILOT_DATABASE_URL": url,
        "PILOT_ORIGIN": origin,
        "PILOT_IDENTITY_SOURCE": "school-roster",
        "DATA_DIR": str(root / "live"),
        "PILOT_SUMMARY_DAYS": "49",
        "PILOT_MATERIAL_MODE": "approved-photo",
        "PILOT_APPROVAL_REF": "local-fixture",
        "PILOT_PHOTO_DIGESTS": digest,
    }
    pilot = PilotDB(get_settings(env))
    pilot.initialize()
    provision_synthetic(pilot)
    users = [f"load-{i}" for i in range(count)]
    now = pilot.now_ms()
    with pilot.transaction(write=True) as db:
        for who in users:
            db.execute("INSERT INTO users VALUES (?, 'school-one','student',1)", (who,))
            db.execute("INSERT INTO memberships VALUES ('class-a', ?, ?, NULL)", (who, now))
            db.execute("INSERT INTO guardians VALUES ('guardian-a', ?, ?, NULL)", (who, now))
            for purpose in ("reading", "evaluation", "photos"):
                for authority, issuer in (("school", "teacher-a"), ("guardian", "guardian-a")):
                    record_consent(db, who, issuer, authority, purpose, "synthetic-v1", now, now + DAY_MS)
    return env, pilot, users, png


async def start(root, sock, env, client):
    # Pass a pre-bound loopback socket. No .env, remote destination, application data or permanent key.
    process = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "lexiguide.app:create_app",
            "--factory",
            "--fd",
            str(sock.fileno()),
            "--no-access-log",
            "--log-level",
            "error",
            "--no-proxy-headers",
            "--timeout-graceful-shutdown",
            "1",
            "--ssl-keyfile",
            "key.pem",
            "--ssl-certfile",
            "cert.pem",
        ],
        cwd=root,
        pass_fds=(sock.fileno(),),
        env={**env, "PATH": os.environ["PATH"], "PYTHON_DOTENV_DISABLED": "1", "PYTHONPATH": sys.path[0]},
    )
    try:
        for _ in range(120):
            check(process.poll() is None, "Local worker stopped")
            try:
                ready = await client.get("/api/health", timeout=0.2)
                if ready.status_code == 200 and ready.json()["profile"] == "pilot":
                    return process
            except httpx.TransportError:
                pass
            await asyncio.sleep(0.025)
        raise TimeoutError("Worker startup")
    except BaseException:
        process.kill()
        process.wait()
        raise


def probe(pilot):
    start = perf_counter()
    with pilot.transaction(write=True):
        return elapsed(start)


async def run(root, sock, count, url):
    origin = f"https://127.0.0.1:{sock.getsockname()[1]}"
    env, pilot, learners, png = setup(root, origin, count, url)
    clients = [
        httpx.AsyncClient(
            base_url=origin,
            verify=False,
            trust_env=False,
            timeout=18,
            headers={"Origin": origin, "X-LexiGuide-Client": "web"},
        )
        for _ in range(count + 1)
    ]
    teacher, *students = clients
    proc = await start(root, sock, env, teacher)
    try:
        for who, client in zip(["teacher-a", *learners], clients):
            response = await client.post("/api/auth/redeem", json={"code": issue_invitation(pilot, who)})
            response.raise_for_status()
        opens = await asyncio.gather(*(c.post(ROOT, json={"pack": "reading-01.v1"}) for c in students))
        paths = [ROOT + "/" + r.raise_for_status().json()["attemptId"] for r in opens]
        commands = [dict(version=0, requestId=str(uuid4()), action="hint", value="") for _ in paths]
        waits = []

        async def observe():
            for _ in range(16):
                waits.append(await asyncio.to_thread(probe, pilot))
                await asyncio.sleep(0.005)

        async def exercise(c, path, command):
            pending = asyncio.create_task(teacher.get(path + "/report?after=0"))
            await asyncio.sleep(0.08)
            start_at = perf_counter()
            saved = await c.post(path + "/actions", json=command)
            saved.raise_for_status()
            write = elapsed(start_at)
            report = (await pending).raise_for_status().json()
            delivered = elapsed(start_at)
            check([e["seq"] for e in report["events"]] == [1], "Missing or duplicate sequence")
            replay = await c.post(path + "/actions", json=command)
            check(replay.raise_for_status().json()["version"] == 1, "Duplicate replay")
            stale = await c.post(path + "/actions", json=command | {"requestId": str(uuid4())})
            check(
                stale.status_code == 409 and stale.json()["error"]["code"] == "VERSION_CONFLICT",
                "Stale write accepted",
            )
            return write, delivered

        async def photo(client):
            start_at = perf_counter()
            response = await client.post(
                "/api/pilot/materials/photo",
                content=png,
                headers={"Content-Type": "image/png", "X-Photo-Review": json.dumps(MASKS)},
            )
            if response.status_code == 429 and response.json()["error"]["code"] == "PHOTO_BUSY":
                return "busy", elapsed(start_at)
            check(response.raise_for_status().json()["reviewRequired"], "Unexpected OCR result")
            return "accepted", elapsed(start_at)

        activity, photos, _ = await asyncio.gather(
            asyncio.gather(*(exercise(*row) for row in zip(students, paths, commands))),
            asyncio.gather(*(photo(c) for c in students[:3])),
            observe(),
        )
        busy = sum(k == "busy" for k, _ in photos)
        accepted = [ms for k, ms in photos if k == "accepted"]
        retries = [await photo(c) for c, (state, _) in zip(students, photos) if state == "busy"]
        check(all(k == "accepted" for k, _ in retries), "Retry failed")
        # Abrupt exit, no graceful close, no client-side re-submission before report recovery.
        before = perf_counter()
        proc.kill()
        proc.wait()
        proc = await start(root, sock, env, teacher)
        reports = await asyncio.gather(*(teacher.get(path + "/report") for path in paths))
        recovery = elapsed(before)
        check(
            all([e["seq"] for e in r.raise_for_status().json()["events"]] == [1] for r in reports),
            "Recovery mismatch",
        )
        with pilot.transaction() as db:
            check(db.execute("SELECT COUNT(*) FROM events").fetchone()[0] == count, "Unexpected event count")
            check(
                db.execute(
                    "SELECT COUNT(DISTINCT learner_id) FROM learning_facts WHERE kind='hint'"
                ).fetchone()[0]
                == count,
                "Missing learner facts",
            )
            check(not db.execute("""SELECT 1 FROM pg_constraint
                WHERE connamespace=current_schema()::regnamespace AND contype='f' AND NOT convalidated"""
            ).fetchone(), "Unvalidated foreign keys")
        return {
            "synthetic": True,
            "learners": count,
            "teachers": 1,
            "workers": 1,
            "transport": "loopback HTTPS",
            "write": distribution([w for w, _ in activity]),
            "report": distribution([r for _, r in activity]),
            "stale409": count,
            "replayed": count,
            "duplicateEvents": 0,
            "lostEvents": 0,
            "writeLockProbe": distribution(waits),
            "restartThroughLastReportMs": round(recovery, 2),
            "ocr": {
                "concurrent": len(photos),
                "accepted": distribution(accepted),
                "busy429": busy,
                "retriedSuccessfully": len(retries),
                "persistentQueue": False,
            },
            "reportWithin1s": max(r for _, r in activity) <= 1000,
        }
    finally:
        await asyncio.gather(*(c.aclose() for c in clients))
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=4)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--learners", type=int, default=6, metavar="1..24")
    args = parser.parse_args()
    if not 1 <= args.learners <= 24:
        parser.error("Use 1 to 24 synthetic readers")
    with TemporaryDirectory(prefix="lexi-load-") as tmp, socket.socket() as sock, test_database() as url:
        sock.bind(("127.0.0.1", 0))
        sock.listen()
        result = asyncio.run(run(Path(tmp), sock, args.learners, url))
    print(json.dumps(result, indent=2))
    return 0 if result["reportWithin1s"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
