"""材料服务迁移契约测试：不调用真实模型或外部 OCR。"""
from __future__ import annotations

import asyncio
import io
import json
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from PIL import Image

from lexiguide.config import get_settings
from lexiguide.material_layout import MaterialLayoutAgent
from lexiguide.materials import (
    DocumentParser, MaterialError, MaterialService, create_material_router,
    material_owner, parse_ocr_tsv, sign_owner,
)

ORIGIN = 'http://localhost:5273'
KEY = bytes(range(32))


async def settled(service, owner, material_id):
    for _ in range(300):
        state = await service.status(owner, material_id)
        if state['status'] not in {'queued', 'processing'}:
            return state
        await asyncio.sleep(.01)
    raise AssertionError('材料处理未结束')


async def sample_parser(path, kind, on_page):
    page = {'pageNumber': 1, 'status': 'ready', 'segments': [
        {'segmentId': 'p1-s1', 'order': 1, 'text': 'The students did not water the garden twice.',
         'lang': 'en', 'sourceMethod': 'text', 'quality': 'ready'},
        {'segmentId': 'p1-s2', 'order': 2, 'text': 'They checked three new leaves.',
         'lang': 'en', 'sourceMethod': 'ocr', 'quality': 'ready'},
    ]}
    await on_page(page, 1)
    return {'pages': [page]}


@pytest.mark.asyncio
async def test_upload_idempotency_ownership_and_private_store(tmp_path):
    service = MaterialService(tmp_path, parser=sample_parser)
    await service.initialize()
    try:
        owner, other, request_id = str(uuid4()), str(uuid4()), str(uuid4())
        first = await service.upload(owner, request_id, b'%PDF-dummy')
        material_id = first['materialId']
        await settled(service, owner, material_id)
        assert (await service.upload(owner, request_id, b'%PDF-dummy'))['materialId'] == material_id
        with pytest.raises(MaterialError) as conflict:
            await service.upload(owner, request_id, b'%PDF-changed')
        assert conflict.value.status == 409
        with pytest.raises(MaterialError) as denied:
            await service.status(other, material_id)
        assert denied.value.status == 404
        directory = tmp_path / 'materials' / material_id
        assert directory.stat().st_mode & 0o777 == 0o700
        assert not (directory / 'source').exists()
        assert (directory / 'record.json').stat().st_mode & 0o777 == 0o600
        await service.delete(owner, material_id)
        await service.delete(owner, material_id)
        assert not (directory / 'pages').exists()
        with pytest.raises(MaterialError):
            await service.upload(owner, request_id, b'%PDF-dummy')
    finally:
        await service.close()


@pytest.mark.asyncio
async def test_evidence_requires_owned_adjacent_reviewed_segments(tmp_path):
    service = MaterialService(tmp_path, parser=sample_parser)
    await service.initialize()
    try:
        owner = str(uuid4())
        material_id = (await service.upload(owner, str(uuid4()), b'%PDF-dummy'))['materialId']
        await settled(service, owner, material_id)
        source = {'kind': 'material', 'materialId': material_id, 'revision': 1,
                  'pageNumber': 1, 'segmentIds': ['p1-s2']}
        with pytest.raises(MaterialError) as review:
            await service.load_session_evidence(owner, source, False)
        assert review.value.status == 400
        evidence = await service.load_session_evidence(owner, source, True)
        assert evidence['passages'][0]['citation']['segmentId'] == 'p1-s2'
        assert evidence['passages'][0]['text'].startswith('They checked')
        assert not service.session_available(str(uuid4()), source)
        await service.delete(owner, material_id)
        assert not service.session_available(owner, source)
    finally:
        await service.close()


@pytest.mark.asyncio
async def test_restart_reads_legacy_records_and_preserves_published_pages(tmp_path):
    service = MaterialService(tmp_path, parser=sample_parser)
    await service.initialize()
    owner, request_id = str(uuid4()), str(uuid4())
    material_id = (await service.upload(owner, request_id, b'%PDF-dummy'))['materialId']
    expected = await settled(service, owner, material_id)
    page = await service.page(owner, material_id, 1, 1)
    await service.close()
    restarted = MaterialService(tmp_path, parser=sample_parser)
    await restarted.initialize()
    try:
        assert await restarted.status(owner, material_id) == expected
        assert await restarted.page(owner, material_id, 1, 1) == page
        assert (await restarted.upload(owner, request_id, b'%PDF-dummy'))['materialId'] == material_id
    finally:
        await restarted.close()


@pytest.mark.asyncio
async def test_http_signed_cookie_origin_upload_and_preview_authorization(tmp_path):
    service = MaterialService(tmp_path, parser=sample_parser)
    await service.initialize()
    deleted = []
    app = FastAPI()
    app.include_router(create_material_router(service, ORIGIN, KEY, on_deleted=deleted.append))
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=ORIGIN) as client:
        assert (await client.post('/api/materials/access')).status_code == 403
        access = await client.post('/api/materials/access', headers={'origin': ORIGIN})
        assert access.status_code == 200
        assert 'HttpOnly' in access.headers['set-cookie']
        assert 'SameSite=Strict' in access.headers['set-cookie']
        assert 'Secure' not in access.headers['set-cookie']
        uploaded = await client.post('/api/materials', headers={'origin': ORIGIN},
            data={'requestId': str(uuid4())}, files={'file': ('x.pdf', b'%PDF-dummy', 'application/pdf')})
        assert uploaded.status_code == 202, uploaded.text
        material_id = uploaded.json()['materialId']
        await asyncio.sleep(.04)
        assert (await client.get(f'/api/materials/{material_id}')).status_code == 200
        cookie = client.cookies.get('lexiguide_material_visitor')
        assert (await client.get(f'/api/materials/{material_id}', headers={'cookie': f'lexiguide_material_visitor={cookie}; lexiguide_material_visitor={cookie}'})).status_code == 404
        assert (await client.delete(f'/api/materials/{material_id}', headers={'origin': 'https://foreign.invalid'})).status_code == 403
        assert (await client.delete(f'/api/materials/{material_id}', headers={'origin': ORIGIN})).status_code == 200
        assert deleted == [material_id]
    await service.close()


@pytest.mark.asyncio
async def test_real_text_and_images_do_not_return_fixture_content(tmp_path):
    parser = DocumentParser(tesseract_path='/definitely/missing/tesseract')
    service = MaterialService(tmp_path, parser=parser)
    await service.initialize()
    try:
        owner = str(uuid4())
        text = (await service.upload(owner, str(uuid4()), b'Actual first paragraph.\n\nSecond paragraph.', kind='text'))['materialId']
        assert (await settled(service, owner, text))['status'] == 'ready'
        page = await service.page(owner, text, 1, 1)
        assert [segment['text'] for segment in page['segments']] == ['Actual first paragraph.', 'Second paragraph.']
        assert all(segment['sourceMethod'] == 'text' for segment in page['segments'])
        image = Image.new('RGB', (40, 50), '#ffffff')
        raw = io.BytesIO()
        image.save(raw, format='PNG')
        material_id = (await service.upload(owner, str(uuid4()), raw.getvalue()))['materialId']
        status = await settled(service, owner, material_id)
        assert status['status'] == 'needs_review'
        page = await service.page(owner, material_id, 1, 1)
        assert page['ocrIssue'] == 'OCR_UNAVAILABLE'
        assert page['segments'] == []
        assert (await service.preview(owner, material_id, 1, 1)).startswith(b'\x89PNG')
    finally:
        await service.close()


def test_ocr_confidence_preserves_negation_numbers_and_coordinates():
    header = 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext'
    def word(text, confidence, paragraph=1, left=20):
        return f'5\t1\t1\t{paragraph}\t1\t1\t{left}\t10\t20\t10\t{confidence}\t{text}'
    parsed = parse_ocr_tsv('\n'.join([header, word('Water', 96), word('garden.', 88),
        word('Do', 97, 2), word('not', 89, 2), word('touch.', 99, 2),
        word('Add', 99, 3), word('2', 88, 3), word('ml.', 99, 3)]), 2, 200, 100)
    assert parsed['status'] == 'needs_review'
    assert [s['quality'] for s in parsed['segments']] == ['ready', 'needs_review', 'needs_review']
    assert parsed['segments'][1]['text'] == 'Do not touch.'
    assert parsed['segments'][0]['boxes'] == [{'x': .1, 'y': .1, 'width': .1, 'height': .1}]


@pytest.mark.asyncio
async def test_cleanup_expiry_and_cancel_never_publish_deleted_material(tmp_path):
    started = asyncio.Event()
    stopped = asyncio.Event()
    async def blocked(path, kind, on_page):
        started.set()
        try:
            await asyncio.Event().wait()
        finally:
            stopped.set()
    service = MaterialService(tmp_path, parser=blocked)
    await service.initialize()
    owner = str(uuid4())
    material_id = (await service.upload(owner, str(uuid4()), b'%PDF-dummy'))['materialId']
    await started.wait()
    await service.delete(owner, material_id)
    await asyncio.wait_for(stopped.wait(), 1)
    assert json.loads((tmp_path / 'materials' / material_id / 'record.json').read_text())['status'] == 'deleted'
    await service.close()


def reading_pdf(count=2, graphics_only=False):
    objects = ['<< /Type /Catalog /Pages 2 0 R /Lang (en-GB) >>',
               f'<< /Type /Pages /Count {count} /Kids [' + ' '.join(f'{4+i*2} 0 R' for i in range(count)) + '] >>',
               '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
    for index in range(count):
        content = '0.2 0.4 0.6 rg 500 698 24 24 re f 0 g'
        if not graphics_only:
            content += ('\nBT /F1 20 Tf 72 698 Td (A school garden) Tj ET'
                        '\nBT /F1 12 Tf 72 652 Td (The students checked the seedlings after lunch.) Tj ET'
                        '\nBT /F1 12 Tf 72 638 Td (They did not water the soil twice.) Tj ET'
                        '\nBT /F1 12 Tf 72 592 Td (Two plants grew beside the window.) Tj ET')
        objects.extend([f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents {5+index*2} 0 R >>',
                        f'<< /Length {len(content)} >>\nstream\n{content}\nendstream'])
    return _pdf_objects(objects)


def _pdf_objects(objects):
    pdf = '%PDF-1.7\n'
    offsets = []
    for index, value in enumerate(objects, 1):
        offsets.append(len(pdf))
        pdf += f'{index} 0 obj\n{value}\nendobj\n'
    xref = len(pdf)
    pdf += f'xref\n0 {len(objects)+1}\n0000000000 65535 f \n'
    pdf += ''.join(f'{offset:010d} 00000 n \n' for offset in offsets)
    pdf += f'trailer\n<< /Size {len(objects)+1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n'
    return pdf.encode()


def fragmented_pdf():
    # Some PDF exporters use fractional matrices and a large raw font size.
    # "Observe" also spans two positioned text runs within one visual word.
    content = r'''q
1 0 0 -1 0 792 cm
BT /F2 480 Tf .05 0 0 -.05 72 40 Tm (Field Journal) Tj ET
BT /F2 240 Tf .05 0 0 -.05 72 84 Tm (OBSERVATIONS) Tj ET
BT /F1 240 Tf .05 0 0 -.05 72 102 Tm (Ob) Tj ET
BT /F1 240 Tf .05 0 0 -.05 88.2 102 Tm (serve plant growth without) Tj ET
BT /F1 240 Tf .05 0 0 -.05 72 116 Tm (moving the seedlings.) Tj ET
BT /F2 240 Tf .05 0 0 -.05 72 146 Tm (NEXT STEPS) Tj ET
BT /F1 240 Tf .05 0 0 -.05 72 164 Tm (\225) Tj ET
BT /F1 240 Tf .05 0 0 -.05 86 164 Tm (Check three plants) Tj ET
BT /F1 240 Tf .05 0 0 -.05 86 177 Tm (before lunch.) Tj ET
BT /F1 240 Tf .05 0 0 -.05 72 192 Tm (\225) Tj ET
BT /F1 240 Tf .05 0 0 -.05 86 192 Tm (Record the dates.) Tj ET
Q'''
    return _pdf_objects([
        '<< /Type /Catalog /Pages 2 0 R /Lang (en-GB) >>',
        '<< /Type /Pages /Count 1 /Kids [5 0 R] >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents 6 0 R >>',
        f'<< /Length {len(content)} >>\nstream\n{content}\nendstream',
    ])


@pytest.mark.asyncio
async def test_native_pdf_restores_scaled_font_layout_and_fragmented_words(tmp_path):
    service = MaterialService(tmp_path, tesseract_path='/definitely/missing/tesseract')
    await service.initialize()
    try:
        owner = str(uuid4())
        material_id = (await service.upload(owner, str(uuid4()), fragmented_pdf()))['materialId']
        state = await settled(service, owner, material_id)
        assert state['status'] == 'ready', state
        page = await service.page(owner, material_id, 1, 1)
        assert all(segment['sourceMethod'] == 'pdf' for segment in page['segments'])
        markdown = '\n\n'.join(segment['markdown'] for segment in page['segments'])
        lines = markdown.splitlines()
        assert '# Field Journal' in lines
        assert '## OBSERVATIONS' in lines
        assert '## NEXT STEPS' in lines
        assert any(line.startswith('Observe plant growth without') for line in lines)
        assert any(line.startswith('- Check three plants') for line in lines)
        assert '- Record the dates.' in lines
        order = ('Field Journal', 'OBSERVATIONS', 'Observe plant growth without', 'moving the seedlings.',
                 'NEXT STEPS', 'Check three plants', 'before lunch.', 'Record the dates.')
        assert sorted(order, key=markdown.index) == list(order)
        assert 'Ob serve' not in markdown
    finally:
        await service.close()


@pytest.mark.asyncio
async def test_native_pdf_reads_each_column_below_a_full_width_title(tmp_path):
    title = 'A field guide for the school garden'
    left = [
        'The north garden starts beside the wall',
        'The next garden bed holds three herbs',
        'A row of green pots lines the pathway',
        'The students measure the stems each day',
        'Another set of seedlings grows indoors',
        'The garden closes at the end of the day',
    ]
    right = [
        'Bring a small notebook',
        'Use a ruler with marks',
        'Draw one leaf per page',
        'Record dates in pencil',
        'Ask the teacher first',
        'Leave tools on the rack',
    ]
    stream = [f'BT /F1 24 Tf 125 750 Td ({title}) Tj ET']
    for index, (left_line, right_line) in enumerate(zip(left, right, strict=True)):
        stream.append(f'BT /F1 10 Tf 58 {700 - index * 24} Td ({left_line}) Tj ET')
        stream.append(f'BT /F1 14 Tf 335 {694 - index * 24} Td ({right_line}) Tj ET')
    content = '\n'.join(stream)
    data = _pdf_objects([
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Count 1 /Kids [4 0 R] >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>',
        f'<< /Length {len(content)} >>\nstream\n{content}\nendstream',
    ])
    service = MaterialService(tmp_path)
    await service.initialize()
    try:
        owner = str(uuid4())
        material_id = (await service.upload(owner, str(uuid4()), data))['materialId']
        assert (await settled(service, owner, material_id))['status'] == 'ready'
        page = await service.page(owner, material_id, 1, 1)
        markdown = '\n\n'.join(segment['markdown'] for segment in page['segments'])
        expected_order = [title, *left, *right]
        assert sorted(expected_order, key=markdown.index) == expected_order
        assert [line for line in markdown.splitlines() if line.startswith('#')] == [f'# {title}']
    finally:
        await service.close()


@pytest.mark.asyncio
async def test_real_multipage_pdf_paragraphs_previews_limits_and_passwords(tmp_path):
    from pypdf import PdfReader, PdfWriter
    service = MaterialService(tmp_path, tesseract_path='/definitely/missing/tesseract')
    await service.initialize()
    try:
        owner = str(uuid4())
        async def upload(data):
            material_id = (await service.upload(owner, str(uuid4()), data))['materialId']
            return material_id, await settled(service, owner, material_id)
        material_id, result = await upload(reading_pdf())
        assert result['status'] == 'ready', result
        assert result['pageCount'] == 2
        for number in (1, 2):
            page = await service.page(owner, material_id, 1, number)
            assert [item['text'] for item in page['segments']] == [
                'A school garden', 'The students checked the seedlings after lunch. They did not water the soil twice.',
                'Two plants grew beside the window.']
            assert all(item['sourceMethod'] == 'pdf' and item['lang'] == 'en-GB' for item in page['segments'])
            assert page['segments'][0]['markdown'] == '# A school garden'
            assert page['segments'][1]['markdown'] == (
                'The students checked the seedlings after lunch.  \nThey did not water the soil twice.')
            assert all('_layoutText' not in item and '_layoutHeadings' not in item for item in page['segments'])
            with Image.open(io.BytesIO(await service.preview(owner, material_id, 1, number))) as preview:
                assert max(preview.size) <= 1400
                assert preview.getpixel((904, 145))[:3] != (255, 255, 255)
        _, over_limit = await upload(reading_pdf(11))
        assert over_limit['errorCode'] == 'PDF_PAGE_LIMIT'
        _, invalid = await upload(b'%PDF-corrupt')
        assert invalid['errorCode'] == 'PDF_INVALID'
        writer = PdfWriter()
        writer.append(PdfReader(io.BytesIO(reading_pdf())))
        writer.encrypt('private')
        encrypted = io.BytesIO()
        writer.write(encrypted)
        _, password = await upload(encrypted.getvalue())
        assert password['errorCode'] == 'PDF_PASSWORD_REQUIRED'
        scanned_id, scanned = await upload(reading_pdf(1, graphics_only=True))
        assert scanned['status'] == 'needs_review'
        assert (await service.page(owner, scanned_id, 1, 1))['ocrIssue'] == 'OCR_UNAVAILABLE'
    finally:
        await service.close()


@pytest.mark.asyncio
async def test_restart_resumes_unfinished_pages_without_replacing_published_revision(tmp_path):
    first_published = asyncio.Event()
    async def interrupted(path, kind, on_page):
        await on_page({'pageNumber': 1, 'status': 'ready', 'segments': [
            {'segmentId': 'p1-s1', 'order': 1, 'text': 'Original immutable page.',
             'lang': 'en', 'sourceMethod': 'pdf', 'quality': 'ready'}]}, 2)
        first_published.set()
        await asyncio.Event().wait()
    service = MaterialService(tmp_path, parser=interrupted)
    await service.initialize()
    owner = str(uuid4())
    material_id = (await service.upload(owner, str(uuid4()), b'%PDF-dummy'))['materialId']
    await first_published.wait()
    assert (await service.status(owner, material_id))['pageCount'] == 2
    assert (await service.page(owner, material_id, 1, 1))['segments'][0]['text'] == 'Original immutable page.'
    await service.close()
    async def resumed(path, kind, on_page):
        pages = [{'pageNumber': number, 'status': 'ready', 'segments': [
            {'segmentId': f'p{number}-s1', 'order': 1, 'text': f'Restarted page {number}',
             'lang': 'en', 'sourceMethod': 'pdf', 'quality': 'ready'}]} for number in (1, 2)]
        for page in pages:
            await on_page(page, 2)
        return {'pages': pages}
    restarted = MaterialService(tmp_path, parser=resumed)
    await restarted.initialize()
    try:
        result = await settled(restarted, owner, material_id)
        assert result['pageCount'] == 2 and result['status'] == 'ready'
        assert (await restarted.page(owner, material_id, 1, 1))['segments'][0]['text'] == 'Original immutable page.'
        assert (await restarted.page(owner, material_id, 1, 2))['segments'][0]['text'] == 'Restarted page 2'
    finally:
        await restarted.close()


@pytest.mark.asyncio
async def test_expiry_purges_previews_sources_and_receipts(tmp_path):
    now = [1700000000000]
    service = MaterialService(tmp_path, parser=sample_parser, now=lambda: now[0])
    await service.initialize()
    owner = str(uuid4())
    material_id = (await service.upload(owner, str(uuid4()), b'%PDF-dummy'))['materialId']
    await settled(service, owner, material_id)
    now[0] += 8 * 86400000
    with pytest.raises(MaterialError) as expired:
        await service.status(owner, material_id)
    assert expired.value.status == 404
    await service.cleanup()
    assert not (tmp_path / 'materials' / material_id).exists()
    assert not service.receipts
    await service.close()


@pytest.mark.asyncio
async def test_multipart_rejects_ambiguous_parts_and_dynamic_providers_work(tmp_path):
    service = MaterialService(tmp_path, parser=sample_parser, max_bytes=100)
    await service.initialize()
    app = FastAPI()
    app.include_router(create_material_router(lambda: service, ORIGIN, lambda: KEY))
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=ORIGIN) as client:
        headers = {'origin': ORIGIN}
        await client.post('/api/materials/access', headers=headers)
        invalid = await client.post('/api/materials', headers=headers, data={'requestId': str(uuid4()), 'text': 'words'},
            files={'file': ('x.pdf', b'%PDF-dummy')})
        assert invalid.status_code == 400
        too_big = await client.post('/api/materials', headers=headers, data={'requestId': str(uuid4())},
            files={'file': ('x.pdf', b'%PDF-' + b'0' * 100)})
        assert too_big.status_code == 413
        assert list(service.incoming.iterdir()) == []
        pasted = await client.post('/api/materials', headers=headers,
            files=[('requestId', (None, str(uuid4()))), ('text', (None, 'Actual text\r\nnext line'))])
        assert pasted.status_code == 202
    await service.close()


def test_private_storage_preserves_signing_key_and_rejects_static_overlap(tmp_path):
    from lexiguide.materials import initialize_material_storage, validate_material_origin
    directory = tmp_path / 'data'
    key = initialize_material_storage(directory)
    assert len(key) == 32
    assert initialize_material_storage(directory) == key
    assert (directory / 'materials' / '.visitor-key').stat().st_mode & 0o777 == 0o600
    with pytest.raises(ValueError):
        initialize_material_storage(directory, directory)
    with pytest.raises(ValueError):
        validate_material_origin('http://localhost:5273', '0.0.0.0', production=True)


@pytest.mark.asyncio
@pytest.mark.parametrize('format,kind', [('PNG', 'png'), ('JPEG', 'jpeg'), ('PDF', 'pdf')])
async def test_local_ocr_recognizes_real_printed_negation_and_preserves_original_preview(tmp_path, format, kind):
    import shutil
    from PIL import ImageDraw, ImageFont
    executable = shutil.which('tesseract')
    if executable is None:
        pytest.skip('当前系统未安装本地 Tesseract；不可用分支已单独验证')
    image = Image.new('RGB', (1200, 300), '#ffffff')
    draw = ImageDraw.Draw(image)
    font = ImageFont.load_default(size=38)
    draw.text((45, 50), 'The students did not water the garden twice.', font=font, fill='#000000')
    draw.text((45, 125), 'They checked the plants after lunch.', font=font, fill='#000000')
    raw = io.BytesIO()
    image.save(raw, format=format)
    service = MaterialService(tmp_path, tesseract_path=executable)
    await service.initialize()
    try:
        owner = str(uuid4())
        material_id = (await service.upload(owner, str(uuid4()), raw.getvalue()))['materialId']
        state = await settled(service, owner, material_id)
        assert state['kind'] == kind
        assert state['status'] in {'ready', 'needs_review'}, state
        page = await service.page(owner, material_id, 1, 1)
        assert page['hasPreview'] and not page.get('ocrIssue')
        assert all(segment['sourceMethod'] == 'ocr' and segment['boxes'] for segment in page['segments'])
        text = ' '.join(segment['text'] for segment in page['segments'])
        assert 'did not water' in text and 'twice' in text, text
        assert all(segment['markdown'] for segment in page['segments'])
        assert (await service.preview(owner, material_id, 1, 1)).startswith(b'\x89PNG')
    finally:
        await service.close()


@pytest.mark.asyncio
async def test_upload_uses_layout_agent_once_and_keeps_original_evidence(tmp_path):
    class LayoutModel:
        def __init__(self):
            self.requests = []

        async def chat(self, request):
            self.requests.append(request)
            return {'text': '{"blocks":[[1,1,1,"h1"],[1,2,3,"p"]]}'}

    model = LayoutModel()
    settings = get_settings({'SILICONFLOW_API_KEY': 'test-key', 'MATERIAL_LAYOUT_MODEL_ENABLED': '1'})
    service = MaterialService(tmp_path, layout_agent=MaterialLayoutAgent(settings, model))
    await service.initialize()
    try:
        owner = str(uuid4())
        original = '植物观察\n记录了三片新叶，\n没有浇水。'
        material_id = (await service.upload(owner, str(uuid4()), original.encode(), kind='text'))['materialId']
        assert (await settled(service, owner, material_id))['status'] == 'ready'
        segment, = (await service.page(owner, material_id, 1, 1))['segments']
        assert segment['markdown'] == '# 植物观察\n\n记录了三片新叶，没有浇水。'
        assert segment['text'] == original
        assert len(model.requests) == 1
        source = {'kind': 'material', 'materialId': material_id, 'revision': 1,
                  'pageNumber': 1, 'segmentIds': [segment['segmentId']]}
        evidence = await service.load_session_evidence(owner, source, False)
        assert evidence['passages'][0]['text'] == original
    finally:
        await service.close()
