"""Reading retention and the authenticated, server-owned pilot API."""
from uuid import uuid4

import pytest

from lexiguide.errors import ApiError
from lexiguide.evidence_reading import ReadingStore

DAY = 86_400_000
ATTEMPTS = "/api/pilot/attempts"
PACK = "reading-01.v1"


def action(version, kind="pick", value="p1s1"):
    return {"requestId": str(uuid4()), "version": version, "action": kind, "value": value}


@pytest.mark.parametrize("days", [0, 30])
def test_demo_reading_does_not_expire_early_or_wait_for_scheduled_cleanup(tmp_path, days):
    now = 1_800_000_000_000
    store = ReadingStore(tmp_path, days, clock=lambda: now)
    store.initialize()
    key = str(uuid4())
    token = store.open(key)["report"]
    step = action(0)
    store.submit(key, step)
    now += 30 * DAY
    store.initialize()
    assert store.report(token)["version"] == store.open(key)["version"] == 1
    now += 1
    if days == 0:
        store.cleanup()
        assert store.report(token)["version"] == store.submit(key, step)["version"] == 1
        return
    with pytest.raises(ApiError) as expired:
        store.report(token)
    assert expired.value.status == 404
    with pytest.raises(ApiError):
        store.submit(key, step)
    replacement = store.open(key)
    assert replacement["version"] == 0 and replacement["report"] != token
