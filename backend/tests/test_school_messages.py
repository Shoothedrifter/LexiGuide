from uuid import uuid4

import pytest

from lexiguide.extensions import set_extension
from lexiguide.retention import DAY_MS

ROOT = "/api/pilot/threads"
DRAFT = "/api/pilot/teacher-drafts"


@pytest.fixture
async def inbox(pilot_env):
    set_extension(pilot_env.pilot, "school-one", "messages")
    return [await pilot_env.client(who) for who in ("teacher-a", "guardian-a", "guardian-b")]


async def thread(client):
    response = await client.get(ROOT)
    assert response.status_code == 200, response.text
    return response.json()["threads"][0]


def message(**kwargs):
    return dict(requestId=str(uuid4()), topic="reading", text="Try another page.", confirmed=True) | kwargs


async def test_private_notes_and_templates_have_no_send_effect(inbox, pilot_env):
    teacher, guardian, other = inbox
    key = (await thread(teacher))["id"]
    for version in range(2):
        data = {"text": f"Private {version}", "expectedVersion": version}
        assert (await teacher.put(f"{ROOT}/{key}/note", json=data)).status_code == 200
    assert (await teacher.put(f"{ROOT}/{key}/note", json=data)).status_code == 409
    assert (await thread(teacher))["note"]["text"] == "Private 1"
    assert (await thread(guardian))["note"]["text"] == ""
    assert (await guardian.post(DRAFT, json={})).status_code == 404
    for kind in ["facts", "levels", "worksheet", "lesson", "notice"]:
        res = await teacher.post(DRAFT, json={"threadId": key, "kind": kind, "lang": "zh"})
        assert res.status_code == 200
        assert set(res.json()) == {"draft", "sources"} and res.json()["sources"]
        assert "Private" not in res.text
    assert not pilot_env.rows("SELECT * FROM em_messages")
    assert key != (await thread(other))["id"]


async def test_preview_confirmation_receipts_read_and_reply(inbox, pilot_env):
    teacher, guardian, other = inbox
    key = (await thread(teacher))["id"]
    url = f"{ROOT}/{key}/messages"
    body = message()
    for change in [{"confirmed": False}, {"recipient": "guardian-b"}, {"topic": "other"}, {"text": "  "}]:
        assert (await teacher.post(url, json=body | change)).status_code == 400
    assert (await other.post(url, json=body)).status_code == 404
    first = await teacher.post(url, json=body)
    assert first.status_code == 200
    assert (await teacher.post(url, json=body)).json() == first.json()
    assert (await teacher.post(url, json=body | {"text": "changed"})).status_code == 409
    assert len(pilot_env.rows("SELECT * FROM em_messages")) == 1
    row = await thread(guardian)
    assert row["unread"] == 1 and row["needsReply"] and row["messages"][0]["text"] == body["text"]
    assert (await guardian.post(f"{ROOT}/{key}/read", json={"through": row["messages"][0]["id"]})).is_success
    assert (await thread(guardian))["unread"] == 0
    assert (await guardian.post(url, json=message(text="Thank you"))).is_success
    assert (await thread(teacher))["needsReply"]
    assert not (await thread(other))["messages"]


async def test_revocation_rebind_and_expiry(inbox, pilot_env):
    teacher, guardian, other = inbox
    key = (await thread(teacher))["id"]
    url = f"{ROOT}/{key}/messages"
    assert (await teacher.post(url, json=message())).is_success
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE guardians SET revoked_ms=1 WHERE guardian_id='guardian-a'")
    assert (await guardian.get(ROOT)).status_code == 404
    assert (await teacher.post(url, json=message())).status_code == 404
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute(
            "UPDATE guardians SET revoked_ms=NULL, granted_ms=granted_ms+1 WHERE guardian_id='guardian-a'"
        )
    pilot_env.advance(2)
    assert not (await thread(guardian))["messages"]
    assert (await guardian.post(url, json=message())).status_code == 404
    pilot_env.advance(31 * DAY_MS)
    pilot_env.app.state.reading.cleanup()
    assert not pilot_env.rows("SELECT * FROM em_messages")


async def test_unapproved_and_student_messaging_is_closed(pilot_env):
    assert (await (await pilot_env.client("teacher-a")).get(ROOT)).status_code == 404
    set_extension(pilot_env.pilot, "school-one", "messages")
    assert (await (await pilot_env.client("student-a")).get(ROOT)).status_code == 404
