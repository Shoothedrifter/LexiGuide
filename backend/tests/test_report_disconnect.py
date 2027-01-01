"""Leaving a report should not tie up a live poll until the server times out."""
import asyncio

from starlette.requests import Request


async def test_stop_authorized_poll_when_browser_leaves(pilot_env, monkeypatch):
    student = await pilot_env.client("student-a")
    teacher = await pilot_env.client("teacher-a")
    attempts = "/api/pilot/attempts"
    opened = await student.post(attempts, json={"pack": "reading-01.v1"})
    path = f"{attempts}/{opened.json()['attemptId']}/report"

    async def disconnected(self):
        return True

    monkeypatch.setattr(Request, "is_disconnected", disconnected)
    response = await asyncio.wait_for(teacher.get(path + "?after=0"), 1)
    assert response.json() == {"version": 0}


async def test_demo_report_releases_idle_connection_without_a_new_event(tmp_path):
    from uuid import uuid4

    import httpx

    from lexiguide.app import create_app
    from lexiguide.config import get_settings

    app = create_app(get_settings({"DATA_DIR": str(tmp_path), "NODE_ENV": "development"}))

    async def browser_closed(scope, receive, send):
        messages = iter([{"type": "http.request", "body": b"", "more_body": False}])

        async def closed():
            # The ASGI middleware has to schedule the receive before it can observe a disconnect.
            await asyncio.sleep(0)
            return next(messages, {"type": "http.disconnect"})

        await app(scope, closed, send)

    async with app.router.lifespan_context(app):
        token = app.state.reading.open(str(uuid4()))["report"]
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=browser_closed), base_url="http://localhost",
                                     headers={"X-LexiGuide-Client": "web"}) as client:
            response = await asyncio.wait_for(client.get(f"/api/evidence-reading/reports/{token}?after=0"), 1)
            assert response.json() == {"version": 0}
