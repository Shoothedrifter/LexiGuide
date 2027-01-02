"""Check actual PostgreSQL transaction and schema behavior on a disposable schema."""
import psycopg
import pytest

from lexiguide.config import Settings
from lexiguide.pilot_db import PilotDB, SCHEMA_VERSION


@pytest.fixture
def pilot(tmp_path, round_database_url):
    if not round_database_url:
        pytest.skip("Set LEXIGUIDE_TEST_POSTGRES_URL for PostgreSQL tests")
    return PilotDB(Settings(profile="pilot", data_dir=str(tmp_path), pilot_database_url=round_database_url))


def test_restart_after_upgrade_and_invalid_write(pilot):
    pilot.initialize(through=1)
    with pilot.transaction(write=True) as db:
        db.execute("INSERT INTO schools VALUES (?)", ("first",))
    pilot.initialize()
    pilot.initialize()
    with pytest.raises(psycopg.errors.ForeignKeyViolation):
        with pilot.transaction(write=True) as db:
            db.execute("INSERT INTO schools VALUES ('temporary')")
            db.execute("INSERT INTO users(id,school_id,role) VALUES ('learner','missing','student')")
    with pilot.transaction() as db:
        assert db.execute("SELECT id FROM schools").fetchall() == [("first",)]
        assert db.execute("SELECT max(version) FROM schema_migrations").fetchone()[0] == SCHEMA_VERSION
        assert db.execute("SHOW transaction_read_only").fetchone()[0] == "on"
    assert not pilot.path.exists()


def test_postgres_parameters_and_pack_prefix_are_literal(pilot):
    pilot.initialize()
    with pilot.transaction(write=True) as db:
        db.executemany("INSERT OR IGNORE INTO schools VALUES (?)",
                       [("one_by.v1",), ("one%by.v1",), ("oneXby.v1",), ("one_by.v1",)])
    with pilot.transaction() as db:
        for prefix in ("one_by", "one%by"):
            row, = db.execute("SELECT id AS schoolId FROM schools WHERE id GLOB ?", (prefix + ".v*",))
            assert dict(row) == {"schoolId": prefix + ".v1"}
        assert db.execute("SELECT :fact AS value, '100%?' AS label", {"fact": "a'b"}).fetchone() == ("a'b", "100%?")
