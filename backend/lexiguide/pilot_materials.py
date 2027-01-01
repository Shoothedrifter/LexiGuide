"""Single-use, pre-reviewed pilot photos. No multipart spool, files or preview store."""
from __future__ import annotations

import asyncio
import hashlib
import io
import json
import os
import struct
import zlib

from fastapi import APIRouter, Request
from PIL import Image

from .errors import ApiError
from .materials import parse_ocr_tsv

# The bundled exercise after all three covers. Browser font rasterization occurs
# only inside those covers. No other image is eligible in synthetic mode.
_SAMPLE = '61c68e01efe0e6d962c279f68c096ad32b2db3199f7dbfd49ff0e91ef73db281'
_PATH = '/api/pilot/materials/photo'
_PNG = b'\x89PNG\r\n\x1a\n'


def _invalid():
    return ApiError(400, 'PHOTO_INVALID', '请核对遮挡区域及图片格式')


def _authorize(request):
    from .access_policy import authorize
    from .identity import principal_for

    pilot = request.app.state.pilot
    settings = pilot.settings
    mode = settings.pilot_material_mode
    if (settings.profile != 'pilot' or not settings.pilot_approval_ref
            or mode not in ('synthetic', 'approved-photo')
            or mode == 'approved-photo' and not settings.pilot_photo_digests):
        raise ApiError(404, 'NOT_FOUND', '材料上传未开放')
    with pilot.transaction(write=False) as db:
        user = principal_for(request, db)
        authorize(db, user, 'photo', user.user_id, 'photos', pilot.now_ms())
    if request.query_params or any(header in request.headers for header in (
            'content-disposition', 'content-encoding', 'content-location', 'x-filename', 'x-file-name')):
        raise _invalid()
    return (_SAMPLE,) if mode == 'synthetic' else settings.pilot_photo_digests


def _check_digest(digest, approved):
    if digest not in approved:
        raise ApiError(403, 'PHOTO_NOT_APPROVED', '此遮挡结果未获批准')


def _review(request):
    headers = request.headers.getlist('x-photo-review')
    if len(headers) != 1 or len(headers[0]) > 2048:
        raise _invalid()
    try:
        review = json.loads(headers[0])
    except (ValueError, RecursionError):
        raise _invalid() from None
    if not isinstance(review, dict) or set(review) not in (
            {'name', 'class', 'score'}, {'name', 'class', 'score', 'extra'}):
        raise _invalid()
    extra = review.get('extra', [])
    if not isinstance(extra, list) or len(extra) > 16:
        raise _invalid()
    return [review['name'], review['class'], review['score'], *extra]


def _validate_chunks(data: bytes):
    """Only a single opaque, non-interlaced 8-bit raster is allowed.

    Pillow alone ignores trailing bytes, extra compressed streams and some
    metadata. Check byte boundaries before decoding the allow-listed pixels.
    """
    if not data.startswith(_PNG) or data[8:16] != b'\0\0\0\rIHDR' or len(data) < 57:
        raise _invalid()
    w, h, bits, color, method, filters, interlace = struct.unpack_from('>IIBBBBB', data, 16)
    if not (1 <= w <= 2048 and 1 <= h <= 2048 and bits == 8 and color in (2, 6)
            and method == filters == interlace == 0):
        raise _invalid()
    expected = h * (1 + w * (3 if color == 2 else 4))
    decoder = zlib.decompressobj()
    pos = 8
    while pos + 12 <= len(data):
        length, tag = struct.unpack_from('>I4s', data, pos)
        end = pos + 12 + length
        if end > len(data) or zlib.crc32(data[pos + 4:end - 4]) != struct.unpack_from('>I', data, end - 4)[0]:
            raise _invalid()
        if tag == b'IEND':
            if length or end != len(data) or expected or not decoder.eof or decoder.unused_data:
                raise _invalid()
            return w, h
        if tag == b'IDAT':
            expected -= len(decoder.decompress(data[pos + 8:end - 4], expected + 1))
            if expected < 0 or decoder.unconsumed_tail or decoder.unused_data:
                raise _invalid()
        elif pos != 8:
            raise _invalid()
        pos = end
    raise _invalid()


def _validated_rgb(data: bytes, masks: list, approved: tuple[str, ...]):
    try:
        width, height = _validate_chunks(data)
        with Image.open(io.BytesIO(data), formats=['PNG']) as decoded:
            if decoded.mode == 'RGBA' and decoded.getextrema()[3] != (255, 255):
                raise _invalid()
            with decoded.convert('RGB') as image:
                for box in masks:
                    if not isinstance(box, list) or len(box) != 4 or any(type(v) is not int for v in box):
                        raise _invalid()
                    x, y, w, h = box
                    if not (0 <= x < x + w <= width and 0 <= y < y + h <= height):
                        raise _invalid()
                    with image.crop((x, y, x + w, y + h)) as area:
                        if area.getbbox() is not None:
                            raise _invalid()
                pixels = image.tobytes()
    except (OSError, ValueError, SyntaxError, zlib.error, struct.error):
        raise _invalid() from None
    digest = hashlib.sha256(struct.pack('>II', width, height))
    digest.update(pixels)
    _check_digest(digest.hexdigest(), approved)
    # Send only reconstructed pixels to the local process, never the upload container.
    return width, height, pixels


async def _local_ocr(width: int, height: int, pixels: bytes, executable: str):
    from .materials import MaterialParseError
    try:
        process = await asyncio.create_subprocess_exec(
            executable, 'stdin', 'stdout', '--oem', '1', '--psm', '3', '-l', 'eng', 'tsv',
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
            env={**{k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TESSDATA_PREFIX') if k in os.environ},
                 'OMP_THREAD_LIMIT': '1'})
        try:
            async with asyncio.timeout(12):
                tsv, _ = await process.communicate(f'P6\n{width} {height}\n255\n'.encode() + pixels)
        finally:
            if process.returncode is None:
                try:
                    process.kill()
                except ProcessLookupError:
                    pass
                await process.wait()
        if process.returncode or len(tsv) > 2 * 1024 * 1024:
            raise ValueError()
        result = parse_ocr_tsv(tsv.decode('utf-8'), 1, width, height)
    except (OSError, ValueError, MaterialParseError, TimeoutError):
        raise ApiError(503, 'OCR_UNAVAILABLE', '本地文字识别暂不可用') from None
    text = '\n'.join(segment['text'] for segment in result['segments'])
    if not text.strip():
        raise ApiError(422, 'OCR_EMPTY', '无法辨认文字，请重新核对图片')
    return {'quality': result['status'], 'reviewRequired': True, 'text': text}


def pilot_material_router() -> APIRouter:
    from .app import cancellable, read_body

    router = APIRouter()
    slots = asyncio.Semaphore(2)

    @router.post(_PATH + '/check')
    async def preflight(request: Request):
        approved = _authorize(request)
        digest = await read_body(request, 64)
        _check_digest(digest.decode('ascii', errors='replace'), approved)
        _authorize(request)
        return {'approved': True}

    @router.post(_PATH)
    async def photo(request: Request):
        approved = _authorize(request)
        if request.headers.getlist('content-type') != ['image/png']:
            raise ApiError(415, 'PHOTO_FORMAT', '只允许遮挡后重新编码的 PNG')
        masks = _review(request)
        if slots.locked():
            raise ApiError(429, 'PHOTO_BUSY', '请稍后重试')
        settings = request.app.state.pilot.settings
        async with slots:
            data = await read_body(request, settings.material_max_bytes)
            width, height, pixels = await asyncio.to_thread(_validated_rgb, data, masks, approved)
            del data
            _authorize(request)
            result = await cancellable(request, _local_ocr(width, height, pixels, settings.tesseract_path))
            del pixels
            _authorize(request)
            return result

    return router
