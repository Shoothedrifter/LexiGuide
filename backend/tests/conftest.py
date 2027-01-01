"""Synthetic school fixtures. Each environment uses its own private temporary directory."""
from contextlib import AsyncExitStack, asynccontextmanager
from uuid import uuid4

import httpx
import pytest


class PilotEnvironment:
    def __init__(self, app, stack):
        self.app = app
        self.stack = stack
        self.pilot = app.state.pilot
        self.time = 1_800_000_000_000

    def advance(self, ms):
        self.time += ms

    def rows(self, sql, params=()):
        with self.pilot.transaction() as db:
            return db.execute(sql, params).fetchall()

    def invite(self, user_id):
        from lexiguide.identity import issue_invitation
        return issue_invitation(self.pilot, user_id)

    async def anonymous(self):
        origin = self.pilot.settings.pilot_origin
        return await self.stack.enter_async_context(httpx.AsyncClient(
            transport=httpx.ASGITransport(app=self.app), base_url=origin,
            headers={"X-LexiGuide-Client": "web", "Origin": origin}))

    async def client(self, user_id):
        c = await self.anonymous()
        response = await c.post("/api/auth/redeem", json={"code": self.invite(user_id)})
        assert response.status_code == 200, response.text
        return c


@pytest.fixture
def pilot_factory(tmp_path):
    @asynccontextmanager
    async def create(*, limits=None, **overrides):
        from lexiguide.app import create_app
        from lexiguide.config import get_settings
        from lexiguide.pilot_admin import provision_synthetic
        settings = get_settings({"APP_PROFILE": "pilot", "DATA_DIR": str(tmp_path / str(uuid4())),
                                 "PILOT_ORIGIN": "https://pilot.test", "PILOT_IDENTITY_SOURCE": "school-roster",
                                 "PILOT_SUMMARY_DAYS": "49", "NODE_ENV": "development", **overrides})
        app = create_app(settings, limits=limits or {"ip": 10000, "create": 1000, "global": 10000})
        async with AsyncExitStack() as stack:
            async with app.router.lifespan_context(app):
                env = PilotEnvironment(app, stack)
                env.pilot.now_ms = lambda: env.time
                provision_synthetic(env.pilot)
                yield env
    return create


@pytest.fixture
async def pilot_env(pilot_factory):
    async with pilot_factory() as env:
        yield env
