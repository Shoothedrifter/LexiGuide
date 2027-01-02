"""Only matched, self-contained builds may serve the pilot hostname."""
import pytest

from lexiguide.app import create_app
from lexiguide.config import get_settings


@pytest.mark.parametrize("marker", [None, "", "{}", '{"profile":"demo"}'])
async def test_unverified_bundle_never_starts_or_creates_database(tmp_path, marker):
    bundle = tmp_path / "site"
    bundle.mkdir()
    (bundle / "index.html").write_text("ordinary frontend")
    if marker is not None:
        (bundle / "pilot.json").write_text(marker)
        with pytest.raises(ValueError):
            get_settings({"STATIC_DIR": str(bundle)})
    app = create_app(get_settings({
        "APP_PROFILE": "pilot", "PILOT_STORAGE": "sqlite-legacy", "PILOT_IDENTITY_SOURCE": "school-roster", "PILOT_SUMMARY_DAYS": "49",
        "PILOT_ORIGIN": "https://pilot.test", "STATIC_DIR": str(bundle), "DATA_DIR": str(tmp_path / "store"),
    }))
    with pytest.raises(RuntimeError, match="pilot bundle"):
        async with app.router.lifespan_context(app):
            pytest.fail("Mismatched build went live")
    assert not (tmp_path / "store").exists()


async def test_headers_on_health_rejections_and_logout(pilot_env):
    client = await pilot_env.client("student-a")
    health = await client.get("/api/health")
    assert "student-a" not in health.text and "school-one" not in health.text
    rejected = await client.get("/api/me", headers={"Host": "other.test"})
    assert rejected.status_code == 403
    logout = await client.post("/api/auth/logout")
    assert "storage" in logout.headers["clear-site-data"]
    for result in (health, rejected, logout):
        assert "no-store" in result.headers["cache-control"]
        assert "frame-ancestors 'none'" in result.headers["content-security-policy"]
        assert "microphone=()" in result.headers["permissions-policy"]
        assert result.headers["referrer-policy"] == "no-referrer"
