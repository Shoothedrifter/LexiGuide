"""B06. Only synthetic identities, photos and OCR fixtures are used here."""
import asyncio
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys

import httpx
from PIL import Image, ImageDraw, ImageFilter, ImageFont, PngImagePlugin
import pytest

from lexiguide.config import get_settings

PHOTO = '/api/pilot/materials/photo'
SAMPLE = '61c68e01efe0e6d962c279f68c096ad32b2db3199f7dbfd49ff0e91ef73db281'
MASKS = {'name': [0, 0, 800, 85], 'class': [0, 400, 256, 100], 'score': [605, 180, 195, 130]}
HEADERS = {'Content-Type': 'image/png', 'X-Photo-Review': json.dumps(MASKS)}
POLICY = {'PILOT_MATERIAL_MODE': 'synthetic', 'PILOT_APPROVAL_REF': 'test'}


def fixture(*, covered=True, meta=False, alpha=False, blur=0):
    image = Image.new('RGB', (800, 500), 'white')
    draw = ImageDraw.Draw(image)
    font = ImageFont.load_default(size=34)
    draw.text((20, 15), 'NAME-SYNTHETIC', fill='red', font=font)
    draw.text((10, 420), 'CLASS-TEST', fill='blue', font=font)
    draw.text((630, 228), '86/100', fill='red', font=font)
    draw.text((24, 150), 'The cat ran into the garden.', fill='black', font=font)
    draw.text((24, 236), 'It was a very sunny day.', fill='black', font=font)
    if blur:
        image = image.filter(ImageFilter.GaussianBlur(blur))
        draw = ImageDraw.Draw(image)
    if covered:
        for x, y, w, h in MASKS.values():
            draw.rectangle((x, y, x + w - 1, y + h - 1), fill='black')
    if alpha:
        image.putalpha(180)
    info = PngImagePlugin.PngInfo()
    if meta:
        info.add_text('Filename', 'SENSITIVE-EXAMPLE.jpeg')
    out = io.BytesIO()
    image.save(out, format='PNG', pnginfo=info)
    return out.getvalue(), hashlib.sha256(struct.pack('>II', 800, 500) + image.convert('RGB').tobytes()).hexdigest()


PNG, APPROVED = fixture()
APPROVAL = {**POLICY, 'PILOT_MATERIAL_MODE': 'approved-photo', 'PILOT_PHOTO_DIGESTS': APPROVED}


def assert_no_artifacts(env):
    files = [p for p in Path(env.pilot.settings.data_dir).rglob('*') if p.is_file()]
    for path in files:
        data = path.read_bytes()
        assert b'\x89PNG\r\n\x1a\n' not in data
        assert b'SENSITIVE-EXAMPLE' not in data and b'into the garden' not in data
        assert path.suffix.lower() not in {'.jpeg', '.jpg', '.png', '.tmp', '.raw'}


def test_photo_and_unapproved_processors_are_off_by_default():
    settings = get_settings({})
    assert getattr(settings, 'pilot_material_mode', None) == 'off'
    assert settings.pilot_photo_digests == () and settings.pilot_approval_ref is None


async def test_disabled_blocks_original_upload_recovery_and_unapproved_channels(pilot_env):
    client = await pilot_env.client('student-a')
    modes = (await client.get('/api/health')).json()['materialModes']
    assert modes == {'photo': 'off', 'pdf': False, 'text': False, 'remoteLayout': False}
    for path in (PHOTO, PHOTO + '/check', '/api/materials', '/api/materials/access', '/api/asr', '/api/tts'):
        assert (await client.post(path, content=PNG, headers=HEADERS)).status_code in (403, 404)
    for path in (PHOTO + '/preview', '/api/materials/last', '/api/materials/last/revisions/1/pages/1/preview'):
        assert (await client.get(path)).status_code == 404
    assert_no_artifacts(pilot_env)


@pytest.mark.parametrize('config', [
    {'PILOT_MATERIAL_MODE': 'synthetic'},
    {'PILOT_MATERIAL_MODE': 'approved-photo', 'PILOT_PHOTO_DIGESTS': APPROVED},
    {'PILOT_MATERIAL_MODE': 'approved-photo', 'PILOT_APPROVAL_REF': 'test'},
])
async def test_no_authority_or_no_approved_pixels_keeps_photos_off(pilot_factory, config):
    async with pilot_factory(**config) as env:
        client = await env.client('student-a')
        assert (await client.get('/api/health')).json()['materialModes']['photo'] == 'off'
        assert (await client.post(PHOTO, content=PNG, headers=HEADERS)).status_code in (403, 404)


@pytest.mark.parametrize('authority', ['school', 'guardian'])
async def test_synthetic_is_a_closed_sample_and_needs_both_consents(pilot_factory, authority):
    async with pilot_factory(**POLICY) as env:
        learner = await env.client('student-a')
        assert (await learner.get('/api/health')).json()['materialModes']['photo'] == 'synthetic'
        assert (await learner.post(PHOTO + '/check', content=SAMPLE)).is_success
        assert (await learner.post(PHOTO + '/check', content=APPROVED)).status_code == 403
        assert (await learner.post(PHOTO, content=PNG, headers=HEADERS)).status_code == 403
        assert (await (await env.anonymous()).post(PHOTO + '/check', content=SAMPLE)).status_code == 401
        for user in ('teacher-a', 'guardian-a', 'guardian-none'):
            outsider = await env.client(user)
            assert (await outsider.post(PHOTO + '/check', content=SAMPLE)).status_code in (403, 404)
            assert (await outsider.post(PHOTO, content=PNG, headers=HEADERS)).status_code in (403, 404)
        with env.pilot.transaction(write=True) as db:
            db.execute("""UPDATE consents SET revoked_ms=? WHERE learner_id='student-a'
                          AND authority=? AND purpose='photos'""", (env.pilot.now_ms(), authority))
        assert (await learner.post(PHOTO + '/check', content=SAMPLE)).status_code in (403, 404)
        assert (await learner.post(PHOTO, content=PNG, headers=HEADERS)).status_code in (403, 404)
        assert_no_artifacts(env)


async def test_untrusted_metadata_hidden_pixels_formats_and_unconfirmed_regions_never_reach_ocr(pilot_factory, monkeypatch):
    async def fail_network(*args, **kwargs):
        pytest.fail('No remote processor is approved')
    monkeypatch.setattr(httpx.AsyncHTTPTransport, 'handle_async_request', fail_network)
    async with pilot_factory(**APPROVAL) as env:
        client = await env.client('student-a')
        for data, headers in [
            (PNG, {'Content-Type': 'image/png'}), (PNG, {**HEADERS, 'Content-Type': 'text/plain'}),
            (PNG, {**HEADERS, 'Content-Disposition': 'attachment; filename=SENSITIVE-EXAMPLE.jpeg'}),
            (PNG, {**HEADERS, 'X-Filename': 'SENSITIVE-EXAMPLE.jpeg'}),
            (PNG, {**HEADERS, 'X-Photo-Review': '{"name":[0,0,800,85]}'}),
            (PNG, {**HEADERS, 'X-Photo-Review': json.dumps({**MASKS, 'score': [0, 1, 900, 50]})}),
            (PNG, {**HEADERS, 'X-Photo-Review': json.dumps({**MASKS, 'score': [0, 100, 500, 80]})}),
            (PNG, {**HEADERS, 'X-Photo-Review': json.dumps({**MASKS, 'student': 'student-b'})}),
            (PNG + b'SENSITIVE-EXAMPLE', HEADERS), (PNG[:70], HEADERS), (b'%PDF-1.7', HEADERS),
            (fixture(meta=True)[0], HEADERS), (fixture(alpha=True)[0], HEADERS), (fixture(covered=False)[0], HEADERS),
        ]:
            response = await client.post(PHOTO, content=data, headers=headers)
            assert response.status_code in (400, 403, 415, 422), response.text
            assert 'SENSITIVE-EXAMPLE' not in response.text
        assert (await client.post(PHOTO, files={'file': ('SENSITIVE-EXAMPLE.jpeg', PNG)})).status_code in (400, 415)
        assert (await client.post(PHOTO + '?student=student-b', content=PNG, headers=HEADERS)).status_code == 400
        assert_no_artifacts(env)


async def test_upload_rechecks_authorization_after_local_extraction(pilot_factory, monkeypatch):
    from lexiguide import pilot_materials
    async with pilot_factory(**APPROVAL) as env:
        client = await env.client('student-a')

        async def revoke_during_ocr(*args):
            with env.pilot.transaction(write=True) as db:
                db.execute("UPDATE consents SET revoked_ms=? WHERE learner_id='student-a' AND purpose='photos'",
                           (env.pilot.now_ms(),))
            return {'text': 'NEVER-RETURN', 'quality': 'ready', 'reviewRequired': True}

        monkeypatch.setattr(pilot_materials, '_local_ocr', revoke_during_ocr)
        result = await client.post(PHOTO, content=PNG, headers=HEADERS)
        assert result.status_code in (403, 404) and 'NEVER-RETURN' not in result.text
        assert_no_artifacts(env)


async def test_local_extraction_requires_manual_review_without_previews_or_external_processing(pilot_factory, monkeypatch):
    if not shutil.which('tesseract'):
        pytest.skip('This integration check needs local Tesseract')
    async def fail_network(*args, **kwargs):
        pytest.fail('No remote processor is approved')
    monkeypatch.setattr(httpx.AsyncHTTPTransport, 'handle_async_request', fail_network)
    async with pilot_factory(**APPROVAL) as env:
        client = await env.client('student-a')
        assert (await client.post(PHOTO + '/check', content=APPROVED)).is_success
        result = await client.post(PHOTO, content=PNG, headers=HEADERS)
        assert result.status_code == 200, result.text
        assert 'no-store' in result.headers['cache-control']
        data = result.json()
        assert set(data) == {'text', 'quality', 'reviewRequired'} and data['reviewRequired'] is True
        assert 'garden' in data['text'] and 'SYNTHETIC' not in data['text']
        assert (await client.get(PHOTO + '/preview')).status_code == 404
        assert_no_artifacts(env)


async def test_missing_engine_and_oversize_do_not_fall_back_to_network(pilot_factory):
    async with pilot_factory(**APPROVAL, TESSERACT_PATH='/not-an-engine') as env:
        result = await (await env.client('student-a')).post(PHOTO, content=PNG, headers=HEADERS)
        assert result.status_code == 503 and 'not-an-engine' not in result.text
        assert_no_artifacts(env)
    async with pilot_factory(**APPROVAL, MATERIAL_MAX_BYTES='128') as env:
        result = await (await env.client('student-a')).post(PHOTO, content=PNG, headers=HEADERS)
        assert result.status_code == 413
        assert_no_artifacts(env)


@pytest.mark.skipif(os.name == 'nt', reason='POSIX subprocess and signals')
async def test_cancel_kills_active_ocr_and_restart_cannot_restore_image(pilot_factory, tmp_path):
    pid = tmp_path / 'engine.pid'
    executable = tmp_path / 'slow-ocr'
    executable.write_text(f'#!{sys.executable}\nimport os, sys, time\nsys.stdin.buffer.read()\n'
                          f'open({str(pid)!r}, "w").write(str(os.getpid()))\ntime.sleep(25)\n')
    executable.chmod(0o700)
    async with pilot_factory(**APPROVAL, TESSERACT_PATH=str(executable)) as env:
        client = await env.client('student-a')
        pending = asyncio.create_task(client.post(PHOTO, content=PNG, headers=HEADERS))
        for _ in range(300):
            if pid.is_file() or pending.done():
                break
            await asyncio.sleep(.03)
        assert pid.is_file()
        assert_no_artifacts(env)
        pending.cancel()
        with pytest.raises(asyncio.CancelledError):
            await pending
        with pytest.raises(ProcessLookupError):
            os.kill(int(pid.read_text()), 0)
        assert_no_artifacts(env)
    # Re-open the same on-disk pilot directory through the actual app lifespan.
    async with env.app.router.lifespan_context(env.app):
        assert_no_artifacts(env)


async def test_real_blurred_text_requires_review(pilot_factory):
    if not shutil.which('tesseract'):
        pytest.skip('This integration check needs local Tesseract')
    # OCR scores vary between platforms. Try a narrow range of real defocus levels.
    samples = [fixture(blur=b) for b in (2, 2.1, 2.2, 1.9, 2.3, 2.4)]
    config = {**APPROVAL, 'PILOT_PHOTO_DIGESTS': ','.join(digest for _, digest in samples)}
    async with pilot_factory(**config) as env:
        client = await env.client('student-a')
        for pixels, _ in samples:
            response = await client.post(PHOTO, content=pixels, headers=HEADERS)
            if response.status_code == 422:
                continue
            assert response.is_success and response.json()['reviewRequired'] is True
            if response.json()['quality'] == 'needs_review':
                assert_no_artifacts(env)
                return
        pytest.fail('Could not verify a low-confidence OCR result on this engine')


async def test_crash_between_decode_and_ocr_leaves_no_material_to_restore(pilot_factory):
    # Stop an isolated worker abruptly after it accepts the raster. No teardown,
    # finally block or scheduled sweep can run in that process.
    async with pilot_factory(**APPROVAL) as env:
        root = env.pilot.settings.data_dir
    worker = '''
import asyncio, os, sys
import httpx
from test_pilot_materials import APPROVAL, HEADERS, PHOTO, PNG
from lexiguide import pilot_materials
from lexiguide.app import create_app
from lexiguide.config import get_settings
from lexiguide.identity import issue_invitation

async def crash(*args):
    os._exit(42)

async def run():
    pilot_materials._local_ocr = crash
    settings = get_settings(dict(APPROVAL, APP_PROFILE='pilot', PILOT_STORAGE='sqlite-legacy', NODE_ENV='development',
        DATA_DIR=sys.argv[1], PILOT_ORIGIN='https://pilot.test', PILOT_IDENTITY_SOURCE='school-roster',
        PILOT_SUMMARY_DAYS='49'))
    app = create_app(settings)
    async with app.router.lifespan_context(app):
        pilot = app.state.pilot
        pilot.now_ms = lambda: 1_800_000_000_000
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=settings.pilot_origin,
                headers={'Origin': settings.pilot_origin, 'X-LexiGuide-Client': 'web'}) as client:
            code = issue_invitation(pilot, 'student-a')
            (await client.post('/api/auth/redeem', json={'code': code})).raise_for_status()
            (await client.post(PHOTO, content=PNG, headers=HEADERS)).raise_for_status()

asyncio.run(run())
'''
    result = subprocess.run([sys.executable, '-c', worker, root], cwd=Path(__file__).parent,
                            capture_output=True, timeout=12)
    assert result.returncode == 42, result.stderr
    assert_no_artifacts(env)
    async with env.app.router.lifespan_context(env.app):
        assert_no_artifacts(env)


async def test_pdf_hidden_text_and_plain_text_never_enter_photo_processing(pilot_factory):
    from pypdf import PdfWriter
    from pypdf.generic import DecodedStreamObject, NameObject

    writer = PdfWriter()
    page = writer.add_blank_page(width=300, height=300)
    stream = DecodedStreamObject()
    stream.set_data(b"BT 3 Tr (PRIVATE-HIDDEN-SYNTHETIC) Tj ET")
    page[NameObject("/Contents")] = stream
    pdf = io.BytesIO()
    writer.write(pdf)
    assert b"PRIVATE-HIDDEN-SYNTHETIC" in pdf.getvalue()
    async with pilot_factory(**POLICY) as env:
        student = await env.client('student-a')
        for mime, data in [('application/pdf', pdf.getvalue()), ('text/plain', b'PRIVATE-HIDDEN-SYNTHETIC')]:
            for path in (PHOTO, '/api/materials'):
                result = await student.post(path, headers={**HEADERS, 'Content-Type': mime}, content=data)
                assert result.status_code in (404, 415)
                assert 'PRIVATE-HIDDEN-SYNTHETIC' not in result.text
        assert_no_artifacts(env)
