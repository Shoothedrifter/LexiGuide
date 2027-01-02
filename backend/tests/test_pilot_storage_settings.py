"""Pilot deployment defaults and separation of provider credentials."""
import pytest

from lexiguide.config import get_settings
from lexiguide.pilot_backup import snapshot, restore
from lexiguide.pilot_db import PilotDB


@pytest.fixture
def school(tmp_path):
    return {"APP_PROFILE": "pilot", "PILOT_ACCESS_MODE": "school", "PILOT_ORIGIN": "https://school.example.org",
            "PILOT_IDENTITY_SOURCE": "school-roster", "PILOT_SUMMARY_DAYS": "49", "DATA_DIR": str(tmp_path),
            "PILOT_DATABASE_URL": "postgresql://app:private-db-password@db/pilot"}


def test_postgres_required_no_silent_sqlite_fallback(school, tmp_path):
    settings = get_settings(school)
    pilot = PilotDB(settings)
    assert pilot.is_postgres and "private-db-password" not in repr(settings)
    for url in (None, "", "sqlite:///private", "postgresql://app@localhost", "postgresql://x:private@host/p?bad=1"):
        with pytest.raises(ValueError, match="PILOT_DATABASE_URL") as error:
            get_settings(school | {"PILOT_DATABASE_URL": url})
        assert "private" not in str(error.value)
    with pytest.raises(ValueError):
        get_settings(school | {"PILOT_STORAGE": "sqlite-legacy"})
    with pytest.raises(ValueError, match="PostgreSQL"):
        snapshot(pilot, tmp_path / "test.db")
    with pytest.raises(ValueError, match="PostgreSQL"):
        restore(pilot, tmp_path / "test.db", tmp_path / "recovered.db")
    assert not list(tmp_path.iterdir())


def test_wechat_requires_school_and_registered_domain(school):
    config = school | {"WECHAT_APP_ID": "wx-test-app", "WECHAT_APP_SECRET": "private-wechat-value"}
    settings = get_settings(config)
    assert settings.wechat_app_id and "private-wechat-value" not in repr(settings)
    for bad in ({"PILOT_ACCESS_MODE": "legacy"}, {"WECHAT_APP_SECRET": ""}, {"WECHAT_APP_ID": ""},
                {"PILOT_ORIGIN": "https://127.0.0.1"}, {"PILOT_ORIGIN": "https://localhost"},
                {"PILOT_STORAGE": "sqlite-legacy", "PILOT_DATABASE_URL": None}):
        with pytest.raises(ValueError):
            get_settings(config | bad)
    demo = get_settings(config | {"APP_PROFILE": "demo", "PILOT_ACCESS_MODE": "legacy"})
    assert not demo.wechat_app_id and not demo.wechat_app_secret and not demo.pilot_database_url


def test_old_offline_mode_cannot_start_pilot_http(school, monkeypatch):
    from lexiguide.config import get_server_settings
    for key, value in school.items():
        monkeypatch.setenv(key, value)
    monkeypatch.delenv("PILOT_DATABASE_URL")
    monkeypatch.setenv("PILOT_STORAGE", "sqlite-legacy")
    assert not get_settings().pilot_database_url
    with pytest.raises(ValueError, match="PILOT_DATABASE_URL"):
        get_server_settings()
