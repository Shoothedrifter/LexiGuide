"""E06. Browser exercise, pixel boundary, atomic extraction and revision permissions."""
import asyncio
import base64
import io
import json
from pathlib import Path
import shutil

from PIL import Image, ImageDraw, PngImagePlugin
from pypdf import PdfReader
from pypdfium2 import PdfDocument
import pytest

from lexiguide.errors import ApiError
from lexiguide.extensions import set_extension
from lexiguide.retention import DAY_MS

ROOT = '/api/pilot/materials/pdf'
LICENSE = {'rights': True, 'level': 'F2', 'purpose': 'discussion'}
REVIEW = {'classId': 'class-a', 'ocrReviewed': [1, 2], 'questionReviewed': True, 'questionId': 'time'}
PDF = base64.b64decode(json.loads((Path(__file__).resolve().parents[2] / 'src/lib/pdf-exercise.json').read_text())['pdf'])


def raster(image, meta=False):
    out = io.BytesIO()
    info = PngImagePlugin.PngInfo()
    if meta:
        info.add_text('Name', 'PRIVATE-COPY')
    image.save(out, format='PNG', pnginfo=info)
    return base64.b64encode(out.getvalue()).decode()


def pages(*, cover=True, meta=False):
    # Independently render the actual browser fixture, including its invisible layer and annotations.
    result = []
    with PdfDocument(PDF) as document:
        for number, page in enumerate(document, 1):
            bitmap = page.render(scale=1, draw_annots=False)
            image = bitmap.to_pil().convert('RGB')
            if cover:
                ImageDraw.Draw(image).rectangle((0, 0, 799, 85), fill='black')
            result.append(dict(page=number, blob=raster(image, meta), reviewed=True))
    return result


def test_exercise_has_real_hidden_layer_form_and_annotation():
    source = PdfReader(io.BytesIO(PDF))
    assert len(source.pages) == 2 and source.metadata.author == 'PRIVATE-AUTHOR'
    assert 'PRIVATE-HIDDEN-TEXT' in source.pages[1].extract_text()
    assert source.get_fields()['Learner']['/V'] == 'PRIVATE-IDENTITY'
    assert source.pages[1]['/Annots'][0].get_object()['/Contents'] == 'PRIVATE-NOTE'


async def test_closed_by_default_independent_of_photos_and_requires_both_consents(pilot_env):
    student = await pilot_env.client('student-a')
    assert (await student.get(ROOT)).status_code == 404
    set_extension(pilot_env.pilot, 'school-one', 'pdf')
    assert (await student.get('/api/health')).json()['materialModes']['photo'] == 'off'
    assert (await student.get(ROOT)).status_code == 200
    for actor in ('guardian-a', 'student-c'):
        assert (await (await pilot_env.client(actor)).get(ROOT)).status_code == 404
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE consents SET revoked_ms=1 WHERE learner_id='student-a' AND purpose='photos' AND authority='school'")
    assert (await student.get(ROOT)).status_code == 404


@pytest.fixture
async def client(pilot_env):
    set_extension(pilot_env.pilot, 'school-one', 'pdf')
    return await pilot_env.client('student-a')


async def test_incomplete_reordered_modified_or_original_inputs_are_rejected_before_ocr(client):
    a, b = pages()
    for candidate in ([a], [a, {**b, 'reviewed': False}], [a, {**b, 'reviewed': 1}],
                      [b, a], [a, a], [a] * 11, [a, {**b, 'blob': a['blob']}],
                      [a, {**b, 'name': 'PRIVATE-COPY'}], pages(cover=False), pages(meta=True),
                      [a, {**b, 'blob': base64.b64encode(PDF).decode()}],
                      [a, {**b, 'blob': '%%%'}]):
        result = await client.post(ROOT, json={'reviewedPages': candidate})
        assert result.status_code in (400, 403, 413, 422), result.text
        assert 'PRIVATE' not in result.text
    for options in [dict(content=PDF, headers={'Content-Type': 'application/pdf'}),
                    dict(files={'file': ('PRIVATE.pdf', PDF)}),
                    dict(json={'reviewedPages': [a, b]}, headers={'X-Filename': 'PRIVATE'}),
                    dict(json={'reviewedPages': [a, b], 'license': LICENSE})]:
        assert (await client.post(ROOT, **options)).status_code in (400, 403, 415, 422)
    assert (await client.get(ROOT)).json()['items'] == []


async def test_bounded_request(pilot_factory):
    async with pilot_factory(MATERIAL_MAX_BYTES='128') as env:
        set_extension(env.pilot, 'school-one', 'pdf')
        assert (await (await env.client('student-a')).post(ROOT, json={'reviewedPages': pages()})).status_code == 413


@pytest.mark.skipif(not shutil.which('tesseract'), reason='Local Tesseract required')
async def test_real_ocr_preserves_only_redrawn_pixels_private_revisions_and_erasure(client, pilot_env):
    owner = client
    one = await owner.post(ROOT, json={'reviewedPages': pages()})
    assert one.status_code == 200, one.text
    detail = one.json()
    path = ROOT + '/' + detail['id']
    assert detail['revision'] == 1 and detail['status'] == 'private'
    assert 'hammer' in one.text and 'rabbits' in one.text and 'PRIVATE' not in one.text
    for page in detail['pages']:
        raw = base64.b64decode(page['blob'])
        assert b'PRIVATE' not in raw and b'%PDF' not in raw
        image = Image.open(io.BytesIO(raw))
        assert image.mode == 'RGB' and not image.info and not image.crop((0, 0, 800, 86)).getbbox()
        assert image.tobytes() == Image.open(io.BytesIO(base64.b64decode(pages()[page['page'] - 1]['blob']))).tobytes()
    for actor in ('teacher-a', 'guardian-a', 'student-b'):
        outsider = await pilot_env.client(actor)
        assert (await outsider.get(path + '/1')).status_code == 404
        assert (await outsider.delete(path)).status_code == 404
        assert (await outsider.post(path + '/1/publish', json=REVIEW)).status_code == 404
    assert (await owner.post(path + '/1/publish', json=REVIEW)).status_code == 404
    update = {'materialId': detail['id'], 'expectedVersion': 1, 'reviewedPages': pages()}
    assert (await owner.post(ROOT, json=update)).json()['revision'] == 2
    assert (await owner.post(ROOT, json=update)).status_code == 409
    assert (await owner.get(path + '/1')).json() == detail
    from lexiguide.pdf_materials import export, erase
    with pilot_env.pilot.transaction(write=True) as db:
        assert len(export(db, 'student-a', pilot_env.time)) == 2
        assert not export(db, 'student-b', pilot_env.time)
        erase(db, 'student-a')
    assert (await owner.get(path + '/1')).status_code == 404
    assert (await owner.post(ROOT, json={**update, 'expectedVersion': 2})).status_code == 404


@pytest.fixture
def simulated_ocr(monkeypatch):
    from lexiguide import pilot_materials

    async def local(*args):
        return {'text': 'A storm broke the gate.\nMia fixed the gate before sunset.', 'quality': 'needs_review',
                'reviewRequired': True}

    monkeypatch.setattr(pilot_materials, '_local_ocr', local)


async def test_teacher_must_check_license_ocr_and_questions_before_class_release(client, pilot_env, simulated_ocr):
    teacher = await pilot_env.client('teacher-a')
    assert (await teacher.get(ROOT)).json()['classes'] == ['class-a']
    upload = {'reviewedPages': pages()}
    for license in ({}, {**LICENSE, 'rights': False}, {**LICENSE, 'purpose': 'ads'}, {**LICENSE, 'level': 'F8'}):
        assert (await teacher.post(ROOT, json={**upload, 'license': license})).status_code == 400
    upload['license'] = LICENSE
    draft = (await teacher.post(ROOT, json=upload)).json()
    path = ROOT + '/' + draft['id']
    assert draft['status'] == 'draft' and draft['pages'][1]['quality'] == 'needs_review'
    assert (await client.get(path + '/1')).status_code == 404
    for refusal in (dict(ocrReviewed=[1]), dict(questionReviewed=False), dict(questionId='unseen'), dict(classId='class-b')):
        assert (await teacher.post(path + '/1/publish', json={**REVIEW, **refusal})).status_code in (400, 404)
    assert (await client.get(ROOT)).json()['items'] == []
    assert (await teacher.post(path + '/1/publish', json=REVIEW)).is_success
    first = (await client.get(path + '/1')).json()
    assert first['question']['page'] == 2 and first['question']['paragraph'] == 2
    assert 'sunset' in first['pages'][1]['paragraphs'][1]
    assert 'classId' not in first and 'license' not in first and 'questions' not in first
    assert (await (await pilot_env.client('student-b')).get(path + '/1')).status_code == 404
    assert (await client.delete(path)).status_code == 404
    assert (await teacher.post(ROOT, json={**upload, 'materialId': draft['id'], 'expectedVersion': 1})).is_success
    assert (await client.get(path + '/2')).status_code == 404
    assert (await client.get(path + '/1')).json() == first
    assert (await teacher.post(path + '/1/withdraw', json={})).is_success
    assert (await client.get(path + '/1')).status_code == 404
    assert (await teacher.post(path + '/1/publish', json=REVIEW)).status_code == 409
    assert (await teacher.post(path + '/2/publish', json=REVIEW)).is_success
    assert (await teacher.delete(path)).is_success
    for who in (client, teacher):
        for revision in ('1', '2'):
            assert (await who.get(path + '/' + revision)).status_code == 404


async def test_revoked_class_and_retention_remove_access(client, pilot_env, simulated_ocr):
    teacher = await pilot_env.client('teacher-a')
    draft = (await teacher.post(ROOT, json={'license': LICENSE, 'reviewedPages': pages()})).json()
    path = ROOT + '/' + draft['id'] + '/1'
    assert (await teacher.post(path + '/publish', json=REVIEW)).is_success
    assert (await client.get(path)).is_success
    with pilot_env.pilot.transaction(write=True) as db:
        db.execute("UPDATE memberships SET revoked_ms=1 WHERE user_id='student-a'")
    assert (await client.get(path)).status_code == 404
    from lexiguide.pdf_materials import cleanup
    with pilot_env.pilot.transaction(write=True) as db:
        cleanup(db, pilot_env.time + 31 * DAY_MS - 30 * DAY_MS)
    assert not pilot_env.rows('SELECT 1 FROM ep_revisions')


@pytest.mark.parametrize('mode', ['second-page', 'cancel', 'revoke'])
async def test_never_store_partial_work(client, pilot_env, monkeypatch, mode):
    from lexiguide import pilot_materials
    count = 0
    entered = asyncio.Event()

    async def local(*args):
        nonlocal count
        count += 1
        if count == 2:
            entered.set()
            if mode == 'second-page':
                raise ApiError(503, 'OCR_UNAVAILABLE', 'Failed')
            if mode == 'cancel':
                await asyncio.Event().wait()
            if mode == 'revoke':
                set_extension(pilot_env.pilot, 'school-one', 'pdf', False)
        return {'text': 'Safe exercise', 'quality': 'ready'}

    monkeypatch.setattr(pilot_materials, '_local_ocr', local)
    pending = asyncio.create_task(client.post(ROOT, json={'reviewedPages': pages()}))
    if mode == 'cancel':
        await asyncio.wait_for(entered.wait(), 3)
        pending.cancel()
        with pytest.raises(asyncio.CancelledError):
            await pending
    else:
        assert (await pending).status_code == (503 if mode == 'second-page' else 404)
    assert not pilot_env.rows('SELECT 1 FROM ep_revisions')


async def test_short_retention_and_withdrawn_photo_consent_also_bound_exports(pilot_factory, simulated_ocr):
    from lexiguide.pdf_materials import export
    async with pilot_factory(MATERIAL_RETENTION_DAYS='1') as env:
        set_extension(env.pilot, 'school-one', 'pdf')
        owner = await env.client('student-a')
        saved = (await owner.post(ROOT, json={'reviewedPages': pages()})).json()
        path = ROOT + '/' + saved['id'] + '/1'
        with env.pilot.transaction(write=True) as db:
            assert export(db, 'student-a', env.time, days=1)
            assert not export(db, 'student-a', env.time + DAY_MS + 1, days=1)
        env.advance(DAY_MS + 1)
        owner = await env.client('student-a')
        assert (await owner.get(path)).status_code == 404
        assert (await owner.get(ROOT)).json()['items'] == []
        assert (await owner.post(ROOT, json={'reviewedPages': pages()})).is_success
        with env.pilot.transaction(write=True) as db:
            db.execute("UPDATE consents SET revoked_ms=1 WHERE learner_id='student-a' AND purpose='photos' AND authority='guardian'")
            assert not export(db, 'student-a', env.time, days=1)


async def test_queue_is_bounded_and_does_not_stage_an_extra_upload(client, pilot_env, monkeypatch):
    from lexiguide import pilot_materials
    entered = asyncio.Event()
    count = 0

    async def slow(*args):
        nonlocal count
        count += 1
        if count == 2:
            entered.set()
        await asyncio.Event().wait()

    monkeypatch.setattr(pilot_materials, '_local_ocr', slow)
    payload = {'reviewedPages': pages()}
    active = [asyncio.create_task(client.post(ROOT, json=payload)) for _ in range(2)]
    try:
        await asyncio.wait_for(entered.wait(), 3)
        assert (await asyncio.wait_for(client.post(ROOT, json=payload), 3)).status_code == 429
    finally:
        for task in active:
            task.cancel()
        await asyncio.gather(*active, return_exceptions=True)
    assert not pilot_env.rows('SELECT 1 FROM ep_revisions')
