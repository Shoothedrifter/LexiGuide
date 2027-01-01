"""A second reader of the same isolated pilot database has no in-process wakeup signal."""

import asyncio
from contextlib import asynccontextmanager
from pathlib import Path
import subprocess
import sys
from uuid import uuid4

import httpx

from lexiguide.app import create_app

PATH = "/api/pilot/attempts"


@asynccontextmanager
async def worker(pilot, client):
    app = create_app(pilot.settings)
    async with app.router.lifespan_context(app):
        app.state.pilot.now_ms = pilot.now_ms
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            cookies=client.cookies,
            base_url=client.base_url,
            headers=client.headers,
        ) as second:
            yield second


async def test_alternate_workers_lost_notify_and_stop_after_commit(pilot_env):
    student = await pilot_env.client("student-a")
    teacher = await pilot_env.client("teacher-a")
    other = await pilot_env.client("teacher-b")
    pilot = pilot_env.pilot
    attempt = (await student.post(PATH, json={"pack": "reading-01.v1"})).json()["attemptId"]
    path = PATH + "/" + attempt
    first = dict(requestId=str(uuid4()), version=0, action="hint", value="")
    second = dict(requestId=str(uuid4()), version=1, action="hint", value="")
    async with worker(pilot, student) as writer:
        waiting = asyncio.create_task(teacher.get(path + "/report?after=0"))
        await asyncio.sleep(0.02)
        assert (await writer.post(path + "/actions", json=first)).is_success
        report = await asyncio.wait_for(waiting, timeout=2)
        assert report.json()["version"] == 1
        assert (await student.post(path + "/actions", json=first)).json()["version"] == 1
        assert (
            await student.post(path + "/actions", json=first | {"requestId": str(uuid4())})
        ).status_code == 409
        assert (await writer.post(path + "/actions", json=second)).is_success
    # Sender is now gone. A new app at the same origin must authorize again and replay the committed sequence.
    async with worker(pilot, teacher) as reopened:
        report = (await reopened.get(path + "/report?after=1")).json()
        assert [item["seq"] for item in report["events"]] == [1, 2]
    assert (await student.post(path + "/actions", json=second)).json()["version"] == 2
    assert (await other.get(path + "/report")).status_code == 404
    assert len(pilot_env.rows("SELECT * FROM events WHERE attempt=?", (attempt,))) == 2
    with pilot.transaction(write=True) as db:
        db.execute(
            "UPDATE consents SET revoked_ms=? WHERE learner_id='student-a' AND purpose='reading'",
            (pilot_env.time,),
        )
    async with worker(pilot, teacher) as reopened:
        assert (await reopened.get(path + "/report")).status_code == 404


def test_load_harness_is_local_only_and_bounded():
    root = Path(__file__).resolve().parents[2]
    command = [sys.executable, str(root / "scripts/measure-pilot-load.py")]
    help_text = subprocess.run([*command, "--help"], capture_output=True, text=True)
    assert help_text.returncode == 0 and "--learners" in help_text.stdout
    for args in [["--learners", "0"], ["--learners", "250"], ["--origin", "https://example.invalid"]]:
        assert subprocess.run([*command, *args], capture_output=True).returncode == 2
