"""Synthetic PDF rehearsal. The pilot accepts exactly two reviewed rasters, never a PDF."""
from __future__ import annotations

import asyncio
import base64
import io
import json
from uuid import uuid4

from fastapi import APIRouter, Request
from PIL import Image

from . import pilot_materials
from .access_policy import deny
from .consents import has_consent, is_synthetic, is_teacher
from .errors import ApiError
from .extensions import eligible, require_extension
from .materials import MAX_PAGES
from .retention import DAY_MS

ROOT = '/api/pilot/materials/pdf'
# Independently rendered RGB of the bundled exercise, after covering the three header fields.
# Bind the page order as well as each entire opaque pixel buffer.
PIXELS = (
    'b7fcc521d3138d1653675d5906348c2777082fc843538638e341cf244e8bda0b',
    '0f28bd126251c4a96208bd4b562b7297c91c9c74806b2f6b96057eaca3764890',
)
QUESTIONS = (
    ('gate', 'What damaged the garden gate?', 1, 'storm'),
    ('time', 'When did Mia fix the gate?', 2, 'sunset'),
)


def _invalid():
    return ApiError(400, 'PDF_INVALID', 'Check both covered pages and review details.')


def _conflict():
    return ApiError(409, 'PDF_STALE', 'Reopen the latest revision.')


def _days(pilot):
    return min(30, pilot.settings.material_retention_days, pilot.settings.retention_days)


def _actor(request, db):
    p = require_extension(request, db, 'pdf')
    if 'student' in p.roles and not is_synthetic(request.app.state.pilot, db, p.user_id, 'photos'):
        deny()
    return p


def _classes(db, pilot, teacher):
    now = pilot.now_ms()
    rows = db.execute("""SELECT t.class_id,s.user_id FROM memberships t
        JOIN memberships s ON t.class_id=s.class_id JOIN users u ON u.id=s.user_id
        WHERE t.user_id=? AND t.granted_ms<=? AND s.granted_ms<=? AND t.revoked_ms IS NULL
        AND s.revoked_ms IS NULL AND u.active=1 AND u.role='student'""", (teacher, now, now))
    return sorted({group for group, learner in rows if is_teacher(db, teacher, learner, now)
                   and eligible(pilot, db, learner) and is_synthetic(pilot, db, learner, 'photos')})


def _visible(db, pilot, p, row):
    if row['owner_id'] == p.user_id:
        return True
    if row['status'] != 'published' or 'student' not in p.roles:
        return False
    now = pilot.now_ms()
    return is_teacher(db, row['owner_id'], p.user_id, now) and db.execute(
        """SELECT count(*) FROM memberships WHERE class_id=? AND user_id IN (?,?)
            AND granted_ms<=? AND revoked_ms IS NULL""", (row['class_id'], p.user_id, row['owner_id'], now)
    ).fetchone()[0] == 2


def _get(db, pilot, p, material_id, revision):
    row = db.execute("""SELECT * FROM ep_revisions WHERE id=? AND revision=? AND created_ms>=?""",
                     (material_id, revision, pilot.now_ms() - _days(pilot) * DAY_MS)).fetchone()
    if not row or not _visible(db, pilot, p, row):
        deny()
    return row


def _summary(row, owner):
    return dict(id=row['id'], revision=row['revision'], own=row['owner_id'] == owner, status=row['status'])


def _questions(pages):
    # Different local OCR versions may group lines differently. Pin to an actual matching paragraph.
    for key, prompt, number, anchor in QUESTIONS:
        for index, text in enumerate(pages[number - 1]['paragraphs'], 1):
            if anchor in text.lower():
                yield dict(id=key, prompt=prompt, page=number, paragraph=index)
                break


def _detail(row, owner):
    data = _summary(row, owner)
    data['pages'] = json.loads(row['pages'])
    if row['question']:
        data['question'] = json.loads(row['question'])
    if row['license']:
        license = json.loads(row['license'])
        data.update(level=license['level'], purpose=license['purpose'])
        if data['own']:
            data['license'] = license
            if row['status'] == 'draft':
                data['questions'] = list(_questions(data['pages']))
            if row['class_id']:
                data['classId'] = row['class_id']
    return data


def _validate_upload(data, teacher):
    expected = {'reviewedPages'}
    if teacher:
        expected.add('license')
        license = data.get('license')
        if (not isinstance(license, dict) or set(license) != {'rights', 'purpose', 'level'}
                or license['rights'] is not True or license['level'] not in ('F1', 'F2', 'F3')
                or license['purpose'] not in ('discussion', 'close-reading')):
            raise _invalid()
    if 'materialId' in data:
        expected.update(('materialId', 'expectedVersion'))
        if (not isinstance(data['materialId'], str) or len(data['materialId']) != 36
                or type(data.get('expectedVersion')) is not int or data['expectedVersion'] < 1):
            raise _invalid()
    pages = data.get('reviewedPages')
    if (set(data) != expected or not isinstance(pages, list) or len(pages) != len(PIXELS)
            or len(pages) > MAX_PAGES):
        raise _invalid()
    rasters = []
    for number, page in enumerate(pages, 1):
        if (not isinstance(page, dict) or set(page) != {'page', 'blob', 'reviewed'}
                or page['reviewed'] is not True or type(page['page']) is not int
                or page['page'] != number or not isinstance(page['blob'], str)):
            raise _invalid()
        try:
            raw = base64.b64decode(page['blob'], validate=True)
            rasters.append(pilot_materials._validated_rgb(raw, [[0, 0, 800, 86]], (PIXELS[number - 1],)))
        except (ValueError, ApiError) as error:
            if isinstance(error, ApiError) and error.status == 403:
                raise ApiError(403, 'PDF_UNAPPROVED', 'Only the covered practice pages are available.') from None
            raise _invalid() from None
    return rasters


def _encode(width, height, pixels):
    out = io.BytesIO()
    with Image.frombytes('RGB', (width, height), pixels) as image:
        image.save(out, format='PNG')
    return base64.b64encode(out.getvalue()).decode()


def _check_version(db, pilot, p, data):
    if 'materialId' not in data:
        return
    latest = db.execute("""SELECT max(revision) FROM ep_revisions WHERE id=? AND owner_id=? AND created_ms>=?""",
                        (data['materialId'], p.user_id, pilot.now_ms() - _days(pilot) * DAY_MS)).fetchone()[0]
    if latest is None:
        deny()
    if latest != data['expectedVersion']:
        raise _conflict()


def router():
    from .app import cancellable, read_body, read_json
    routes = APIRouter()
    slots = asyncio.Semaphore(2)

    @routes.get(ROOT)
    async def library(request: Request):
        pilot = request.app.state.pilot
        with pilot.transaction() as db:
            p = _actor(request, db)
            rows = db.execute("""SELECT id,revision,owner_id,status,class_id FROM ep_revisions
                WHERE created_ms>=? AND (owner_id=? OR (status='published' AND class_id IN (
                SELECT class_id FROM memberships WHERE user_id=? AND revoked_ms IS NULL)))
                ORDER BY created_ms DESC,revision DESC""",
                              (pilot.now_ms() - _days(pilot) * DAY_MS, p.user_id, p.user_id))
            return {'retentionDays': _days(pilot), 'items': [_summary(r, p.user_id) for r in rows if _visible(db, pilot, p, r)],
                    'classes': _classes(db, pilot, p.user_id) if 'teacher' in p.roles else []}

    @routes.get(ROOT + '/{material_id}/{revision}')
    async def read(request: Request, material_id: str, revision: int):
        pilot = request.app.state.pilot
        with pilot.transaction() as db:
            p = _actor(request, db)
            return _detail(_get(db, pilot, p, material_id, revision), p.user_id)

    @routes.post(ROOT)
    async def upload(request: Request):
        pilot = request.app.state.pilot
        with pilot.transaction() as db:
            p = _actor(request, db)
        if request.headers.getlist('content-type') != ['application/json']:
            raise ApiError(415, 'PDF_FORMAT', 'Only redrawn practice pages can be processed.')
        if request.query_params or any(k in request.headers for k in (
                'content-disposition', 'content-encoding', 'content-location', 'x-filename', 'x-file-name')):
            raise _invalid()
        if slots.locked():
            raise ApiError(429, 'PDF_BUSY', 'Please try again shortly.')
        async with slots:
            try:
                data = json.loads(await read_body(request, min(128 * 1024, pilot.settings.material_max_bytes)))
                if not isinstance(data, dict):
                    raise ValueError()
            except (ValueError, RecursionError):
                raise _invalid() from None
            rasters = await asyncio.to_thread(_validate_upload, data, 'teacher' in p.roles)
            del data['reviewedPages']
            pages = []
            for number, raster in enumerate(rasters, 1):
                with pilot.transaction() as db:
                    p = _actor(request, db)
                    _check_version(db, pilot, p, data)
                result = await cancellable(request, pilot_materials._local_ocr(*raster, pilot.settings.tesseract_path))
                pages.append(dict(page=number, quality=result['quality'], paragraphs=result['text'].splitlines(),
                                  blob=await asyncio.to_thread(_encode, *raster)))
            if await request.is_disconnected():
                raise ApiError(499, 'PDF_CANCELLED', 'Cancelled.')
            # No preview rows or disk staging. Publish both pages in one transaction, after a final check.
            with pilot.transaction(write=True) as db:
                p = _actor(request, db)
                _check_version(db, pilot, p, data)
                key, revision = data.get('materialId') or str(uuid4()), data.get('expectedVersion', 0) + 1
                db.execute("""INSERT INTO ep_revisions(id,revision,owner_id,created_ms,pages,license,status)
                              VALUES (?,?,?,?,?,?,?)""",
                           (key, revision, p.user_id, pilot.now_ms(), json.dumps(pages),
                            json.dumps(data['license']) if 'license' in data else None,
                            'draft' if 'teacher' in p.roles else 'private'))
                return _detail(_get(db, pilot, p, key, revision), p.user_id)

    @routes.post(ROOT + '/{material_id}/{revision}/publish')
    async def publish(request: Request, material_id: str, revision: int):
        data = await read_json(request)
        pilot = request.app.state.pilot
        with pilot.transaction(write=True) as db:
            p = _actor(request, db)
            row = _get(db, pilot, p, material_id, revision)
            if 'teacher' not in p.roles or row['owner_id'] != p.user_id:
                deny()
            if row['status'] != 'draft':
                raise _conflict()
            if (set(data) != {'classId', 'ocrReviewed', 'questionReviewed', 'questionId'}
                    or data['questionReviewed'] is not True or data['ocrReviewed'] != [1, 2]
                    or any(type(number) is not int for number in data['ocrReviewed'])):
                raise _invalid()
            if data['classId'] not in _classes(db, pilot, p.user_id):
                deny()
            question = next((q for q in _questions(json.loads(row['pages'])) if q['id'] == data['questionId']), None)
            if not question:
                raise _invalid()
            db.execute("""UPDATE ep_revisions SET status='published',class_id=?,question=?,reviewed_ms=?
                        WHERE id=? AND revision=?""",
                       (data['classId'], json.dumps(question), pilot.now_ms(), material_id, revision))
            return _detail(_get(db, pilot, p, material_id, revision), p.user_id)

    @routes.post(ROOT + '/{material_id}/{revision}/withdraw')
    async def withdraw(request: Request, material_id: str, revision: int):
        pilot = request.app.state.pilot
        with pilot.transaction(write=True) as db:
            p = _actor(request, db)
            row = _get(db, pilot, p, material_id, revision)
            if 'teacher' not in p.roles or row['owner_id'] != p.user_id:
                deny()
            if row['status'] != 'published':
                raise _conflict()
            db.execute("UPDATE ep_revisions SET status='withdrawn' WHERE id=? AND revision=?", (material_id, revision))
            return _detail(_get(db, pilot, p, material_id, revision), p.user_id)

    @routes.delete(ROOT + '/{material_id}')
    async def remove(request: Request, material_id: str):
        pilot = request.app.state.pilot
        with pilot.transaction(write=True) as db:
            p = _actor(request, db)
            if not db.execute('DELETE FROM ep_revisions WHERE id=? AND owner_id=?', (material_id, p.user_id)).rowcount:
                deny()
            return {'deleted': True}

    return routes


def erase(db, learner):
    db.execute('DELETE FROM ep_revisions WHERE owner_id=?', (learner,))


def cleanup(db, cutoff):
    db.execute('DELETE FROM ep_revisions WHERE created_ms<?', (cutoff,))


def export(db, learner, now, *, days=7):
    if not has_consent(db, learner, 'photos', now):
        return []
    return [_detail(row, learner) for row in db.execute(
        "SELECT * FROM ep_revisions WHERE owner_id=? AND status='private' AND created_ms>=? ORDER BY id,revision",
        (learner, now - min(30, days) * DAY_MS))]
