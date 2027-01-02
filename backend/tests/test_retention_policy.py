from uuid import uuid4

import pytest
from lexiguide.config import get_settings
from lexiguide.contracts import parse_time
from lexiguide.demo_classroom import DemoClassrooms
from lexiguide.errors import ApiError
from lexiguide.evidence_reading import ReadingStore
from lexiguide.store import FileSessionStore
from test_core import make_state, opening, START

DAY = 86400000


def test_zero_day_classroom_is_reopenable(tmp_path, monkeypatch):
    import lexiguide.demo_classroom as classroom
    now = 1_800_000_000
    monkeypatch.setattr(classroom.time, "time", lambda: now)
    (tmp_path / "sessions").mkdir()
    demo = DemoClassrooms(tmp_path, 0)
    demo.initialize()
    token = demo.create()["links"][0]["token"]
    now += 1
    demo.initialize()
    demo.create()
    assert demo.operate(token, None, None)["role"] == "teacher"


@pytest.mark.parametrize("days,elapsed,expired", [(0, 1000, False), (30, 30*DAY, False), (30, 30*DAY+1, True)])
async def test_common_cleanup_boundary(tmp_path, days, elapsed, expired):
    from lexiguide.retention import is_expired
    now = round(parse_time(START).timestamp() * 1000)
    assert is_expired(now, now + elapsed, days) == expired
    clock = lambda: now
    sessions = FileSessionStore(tmp_path, retention_days=days, now=clock)
    await sessions.initialize()
    state = opening(make_state())
    await sessions.save(state)
    reading = ReadingStore(tmp_path, days, clock=clock)
    reading.initialize()
    token = reading.open(str(uuid4()))["report"]
    rooms = DemoClassrooms(tmp_path, days, clock=clock)
    rooms.initialize()
    teacher = rooms.create()["links"][0]["token"]
    now += elapsed
    if expired:
        with pytest.raises(ApiError):
            rooms.operate(teacher, None, reading)
    rooms.cleanup()
    reading.cleanup()
    assert await sessions.cleanup() == int(expired)
    assert bool(await sessions.get(state["sessionId"])) != expired
    rooms.initialize()
    if expired:
        with pytest.raises(ApiError):
            rooms.operate(teacher, None, reading)
        with pytest.raises(ApiError):
            reading.report(token)
    else:
        assert rooms.operate(teacher, None, reading)["role"] == "teacher"
        assert reading.report(token)["version"] == 0


def test_pilot_requires_deliberate_separate_retention(tmp_path):
    env = dict(APP_PROFILE="pilot", PILOT_STORAGE="sqlite-legacy", PILOT_IDENTITY_SOURCE="school-roster", DATA_DIR=str(tmp_path),
               PILOT_ORIGIN="https://pilot.test", PILOT_SUMMARY_DAYS="49")
    assert get_settings(env).pilot_summary_days == 49
    for extra in ({"SESSION_RETENTION_DAYS": "0"}, {"PILOT_SUMMARY_DAYS": "48"},
                  {"MATERIAL_RETENTION_DAYS": "0"}, {"PILOT_REVIEW_DAYS": "8"}):
        with pytest.raises(ValueError):
            get_settings(env | extra)
    from lexiguide.retention import is_expired
    with pytest.raises(ValueError):
        is_expired(0, 0, -1)
