"""私有材料上传、Python 文档解析及同源阅读接口。

材料目录和 JSON 格式兼容原 Node 服务；解析进程不会运行 JavaScript。
"""
from __future__ import annotations

import asyncio
import base64
import contextlib
import csv
import hashlib
import hmac
import inspect
import io
import json
import math
import multiprocessing
import os
import re
import shutil
from statistics import median_low
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlsplit
from uuid import uuid4

from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

from .errors import ApiError
from .material_layout import MaterialLayoutAgent, join_source_fragments

MaterialError = ApiError
UUID = re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$', re.I)
SEGMENT_ID = re.compile(r'^[a-zA-Z0-9_-]{1,80}$')
COOKIE = 'lexiguide_material_visitor'
PNG = b'\x89PNG\r\n\x1a\n'
PAGE_STATUSES = {'ready', 'needs_review', 'failed'}
WORKING = {'queued', 'processing'}
MAX_PAGES = 10
MAX_CHARS = 24000
MAX_WORDS = 6000
MAX_PREVIEW_BYTES = 24 * 1024 * 1024
DOCUMENT_TIMEOUT = 50
LAYOUT_MODEL_BUDGET_MS = 10000
OCR_HEADER = 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext'
CRITICAL_WORDS = re.compile(r"^(?:no|not|never|none|nothing|neither|nor|cannot|without|mustn't|zero|one|two|three|four|five|six|seven|eight|nine|ten|once|twice|kg|mg|g|km|cm|mm|m|ml|cl|l|s|sec|min|hr|hours?|seconds?|minutes?|degrees?|°[cf]|%)$", re.I)


class MaterialParseError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def _not_found():
    return ApiError(404, 'NOT_FOUND', '材料不存在或不可访问')


def _bad_request(message='上传必须包含请求编号和一份文件或文本'):
    return ApiError(400, 'BAD_REQUEST', message)


def _too_large():
    return ApiError(413, 'PAYLOAD_TOO_LARGE', '上传内容超过大小上限')


def _busy():
    return ApiError(429, 'RATE_LIMITED', '材料服务繁忙，请稍后重试')


def _date(milliseconds: float) -> str:
    return datetime.fromtimestamp(milliseconds / 1000, timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')


def _timestamp(value: str) -> float:
    return datetime.fromisoformat(value.replace('Z', '+00:00')).timestamp() * 1000


def _atomic(directory: Path, name: str, value: Any):
    contents = value if isinstance(value, bytes) else json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode()
    temporary = directory / f'.write-{uuid4()}'
    try:
        with temporary.open('xb') as output:
            os.chmod(temporary, 0o600)
            output.write(contents)
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary, directory / name)
    finally:
        temporary.unlink(missing_ok=True)


def _private_directory(path: Path):
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    if path.is_symlink() or path.resolve() != path.absolute():
        raise ValueError('材料目录不能使用符号链接')
    os.chmod(path, 0o700)


def initialize_material_storage(data_dir: str | Path, static_dir: str | Path | None = None) -> bytes:
    """检查静态目录隔离并读取与旧服务通用的 32 字节签名密钥。"""
    root = Path(data_dir).resolve()
    directory = root / 'materials'
    candidate = directory.resolve()
    for public in [Path('public').resolve(), *([Path(static_dir).resolve()] if static_dir else [])]:
        if candidate == public or candidate in public.parents or public in candidate.parents:
            raise ValueError('材料私有目录不能与静态目录重叠')
    _private_directory(directory)
    key_path = directory / '.visitor-key'
    if key_path.is_symlink():
        raise ValueError('材料签名密钥不能使用符号链接')
    try:
        key = key_path.read_bytes()
    except FileNotFoundError:
        key = os.urandom(32)
        _atomic(directory, '.visitor-key', key)
    if len(key) != 32:
        raise ValueError('材料签名密钥长度无效')
    os.chmod(key_path, 0o600)
    return key


def sign_owner(owner_id: str, signing_key: bytes) -> str:
    return base64.urlsafe_b64encode(hmac.new(signing_key, f'lexiguide-material-visitor:{owner_id}'.encode(), hashlib.sha256).digest()).decode().rstrip('=')


def material_owner(request: Request, signing_key: bytes) -> str | None:
    values = []
    for header in request.headers.getlist('cookie'):
        for pair in header.split(';'):
            name, separator, value = pair.strip().partition('=')
            if separator and name == COOKIE:
                values.append(value)
    if len(values) != 1:
        return None
    parts = values[0].split('.')
    if len(parts) != 2 or not UUID.fullmatch(parts[0]) or not re.fullmatch(r'[A-Za-z0-9_-]{43}', parts[1]):
        return None
    return parts[0] if hmac.compare_digest(sign_owner(parts[0], signing_key), parts[1]) else None


def validate_material_origin(origin: str, host: str = '127.0.0.1', production: bool = False) -> str:
    parsed = urlsplit(origin)
    loopback = parsed.hostname in {'localhost', '127.0.0.1', '::1'}
    if parsed.username or parsed.password or parsed.path not in {'', '/'} or parsed.query or parsed.fragment or not parsed.netloc:
        raise ValueError('MATERIAL_ORIGIN 必须是完整同源地址')
    if parsed.scheme != 'https' and not (parsed.scheme == 'http' and loopback):
        raise ValueError('MATERIAL_ORIGIN 必须使用 HTTPS 或本机 HTTP')
    if production and parsed.scheme == 'http' and host not in {'localhost', '127.0.0.1', '::1'}:
        raise ValueError('生产环境 HTTP 材料服务必须绑定本机地址')
    return f'{parsed.scheme}://{parsed.netloc}'


def is_material_source(source: Any) -> bool:
    if not isinstance(source, dict) or set(source) - {'kind', 'materialId', 'revision', 'pageNumber', 'segmentIds', 'instructionSegmentId'}:
        return False
    ids = source.get('segmentIds')
    instruction = source.get('instructionSegmentId')
    positive = lambda value: type(value) is int and 0 < value <= 9007199254740991
    return (source.get('kind') == 'material' and isinstance(source.get('materialId'), str)
            and bool(UUID.fullmatch(source['materialId'])) and positive(source.get('revision'))
            and positive(source.get('pageNumber')) and source['pageNumber'] <= MAX_PAGES
            and isinstance(ids, list) and 1 <= len(ids) <= 3
            and all(isinstance(item, str) and SEGMENT_ID.fullmatch(item) for item in ids)
            and len(set(ids)) == len(ids) and ('instructionSegmentId' not in source or isinstance(instruction, str)
            and bool(SEGMENT_ID.fullmatch(instruction)) and instruction not in ids))


def _file_kind(data: bytes) -> str:
    if data.startswith(b'%PDF-'):
        return 'pdf'
    if data.startswith(PNG):
        return 'png'
    if data.startswith(b'\xff\xd8\xff'):
        return 'jpeg'
    raise _bad_request('文件类型必须为 PDF、JPG 或 PNG')


def _result_status(pages: list[dict]) -> str:
    if not 1 <= len(pages) <= MAX_PAGES or any(page.get('pageNumber') != index + 1 or page.get('status') not in PAGE_STATUSES for index, page in enumerate(pages)):
        raise MaterialParseError('PARSE_FAILED')
    return 'ready' if any(page['status'] == 'ready' for page in pages) else 'needs_review' if any(page['status'] == 'needs_review' for page in pages) else 'failed'


def _record_status(record: dict) -> dict:
    keys = ['materialId', 'kind', 'status', 'revision', 'pages', 'createdAt', 'expiresAt', 'errorCode']
    result = {key: record[key] for key in keys if key in record}
    result['pageCount'] = record.get('pageCount', None if record['status'] in WORKING else len(record['pages']))
    return result


class MaterialService:
    def __init__(self, data_dir: str | Path, max_bytes: int = 15 * 1024 * 1024,
                 retention_days: float = 7, parser=None, tesseract_path: str = 'tesseract',
                 now: Callable[[], float] | None = None, log: Callable | None = None,
                 layout_agent: MaterialLayoutAgent | None = None):
        self.directory = Path(data_dir).resolve() / 'materials'
        self.incoming = self.directory / '.incoming'
        self.max_bytes = max_bytes
        self.retention_days = retention_days
        self.parser = parser or DocumentParser(tesseract_path)
        self.layout_agent = layout_agent or MaterialLayoutAgent()
        self.now = now or (lambda: time.time() * 1000)
        self.log = log or (lambda event: None)
        self.records: dict[str, dict] = {}
        self.receipts: dict[tuple[str, str], str] = {}
        self._lock = asyncio.Lock()
        self._active: dict[str, asyncio.Task] = {}
        self._uploads = 0
        self._stopping = False

    def _path(self, material_id):
        return self.directory / material_id

    def _expired(self, record):
        return _timestamp(record['expiresAt']) <= self.now()

    def _remember(self, record):
        self.records[record['materialId']] = record
        self.receipts[(record['ownerId'], record['requestId'])] = record['materialId']

    def _update(self, record):
        _atomic(self._path(record['materialId']), 'record.json', record)
        self._remember(record)

    def _require_owned(self, owner_id, material_id, include_deleted=False):
        record = self.records.get(material_id)
        if not record or record['ownerId'] != owner_id or self._expired(record) or (not include_deleted and record['status'] == 'deleted'):
            raise _not_found()
        return record

    async def initialize(self):
        _private_directory(self.directory)
        if self.incoming.is_symlink():
            raise ValueError('上传暂存目录不能使用符号链接')
        shutil.rmtree(self.incoming, ignore_errors=True)
        _private_directory(self.incoming)
        for path in self.directory.iterdir():
            if path.name.startswith('.create-'):
                if path.is_symlink():
                    path.unlink()
                else:
                    shutil.rmtree(path)
            elif UUID.fullmatch(path.name):
                if not path.is_dir() or path.is_symlink():
                    raise ValueError('材料记录目录无效')
                record = json.loads((path / 'record.json').read_text())
                self._validate_record(record, path.name)
                receipt = (record['ownerId'], record['requestId'])
                if receipt in self.receipts:
                    raise ValueError('材料上传回执冲突')
                self._remember(record)
                for temporary in path.glob('.write-*'):
                    temporary.unlink()
        await self.cleanup()
        for record in list(self.records.values()):
            if record['status'] == 'processing':
                self._update({**record, 'status': 'queued'})
        self._pump()

    @staticmethod
    def _validate_record(record, material_id):
        try:
            valid = (record['schemaVersion'] == 1 and record['materialId'] == material_id
                     and UUID.fullmatch(record['ownerId']) and UUID.fullmatch(record['requestId'])
                     and re.fullmatch(r'[a-f0-9]{64}', record['hash'])
                     and record['kind'] in {'pdf', 'jpeg', 'png', 'text'}
                     and record['status'] in WORKING | PAGE_STATUSES | {'deleted'}
                     and record['revision'] == 1 and isinstance(record['pages'], list)
                     and len(record['pages']) <= MAX_PAGES
                     and ('pageCount' not in record or type(record['pageCount']) is int
                          and len(record['pages']) <= record['pageCount'] <= MAX_PAGES)
                     and _timestamp(record['expiresAt']) > _timestamp(record['createdAt'])
                     and all(page['pageNumber'] == i + 1 and page['status'] in PAGE_STATUSES
                             and type(page['hasPreview']) is bool
                             and page.get('ocrIssue') in {None, 'OCR_UNAVAILABLE', 'OCR_FAILED'}
                             for i, page in enumerate(record['pages'])))
        except (KeyError, TypeError, ValueError, OverflowError):
            valid = False
        if not valid:
            raise ValueError('材料记录格式无效')

    async def upload(self, owner_id: str, request_id: str, data: bytes, *, kind: str | None = None,
                     filename: str | None = None, content_type: str | None = None, _reserved: bool = False):
        if not _reserved:
            if self._stopping or self._uploads >= 4:
                raise _busy()
            self._uploads += 1
        temporary = self.incoming / f'upload-{uuid4()}.tmp'
        try:
            if not UUID.fullmatch(request_id):
                raise _bad_request()
            if len(data) > self.max_bytes:
                raise _too_large()
            if not data:
                raise _bad_request('文件为空')
            if kind != 'text':
                kind = _file_kind(data)
            elif len(data.decode('utf-8')) > 6000 or b'\0' in data:
                raise _bad_request('粘贴文本为空或包含无效字符')
            digest = hashlib.sha256(data).hexdigest()
            with temporary.open('xb') as output:
                os.chmod(temporary, 0o600)
                output.write(data)
                output.flush()
                os.fsync(output.fileno())
            async with self._lock:
                if self._stopping:
                    raise _busy()
                previous_id = self.receipts.get((owner_id, request_id.lower()))
                if previous_id:
                    previous = self.records[previous_id]
                    if previous['status'] == 'deleted' or self._expired(previous):
                        raise _not_found()
                    if previous['kind'] != kind or previous['hash'] != digest:
                        raise ApiError(409, 'IDEMPOTENCY_CONFLICT', '上传请求标识已用于其他材料')
                    return _record_status(previous)
                pending = [record for record in self.records.values() if record['status'] in WORKING]
                if len(pending) >= 32 or sum(record['ownerId'] == owner_id for record in pending) >= 2:
                    raise _busy()
                now = self.now()
                record = {'schemaVersion': 1, 'materialId': str(uuid4()), 'ownerId': owner_id,
                          'requestId': request_id.lower(), 'hash': digest, 'kind': kind,
                          'status': 'queued', 'revision': 1, 'pages': [], 'createdAt': _date(now),
                          'expiresAt': _date(now + self.retention_days * 86400000)}
                staging = self.directory / f'.create-{record["materialId"]}'
                _private_directory(staging)
                try:
                    os.replace(temporary, staging / 'source')
                    _atomic(staging, 'record.json', record)
                    os.replace(staging, self._path(record['materialId']))
                    self._remember(record)
                finally:
                    shutil.rmtree(staging, ignore_errors=True)
            self._pump()
            return _record_status(record)
        finally:
            temporary.unlink(missing_ok=True)
            if not _reserved:
                self._uploads -= 1

    async def upload_from_request(self, owner_id: str, request: Request):
        if self._stopping or self._uploads >= 4:
            raise _busy()
        self._uploads += 1
        try:
            request_id, data, kind = await _receive_form(request, self.max_bytes)
            return await self.upload(owner_id, request_id, data, kind=kind, _reserved=True)
        finally:
            self._uploads -= 1

    async def status(self, owner_id, material_id):
        return _record_status(self._require_owned(owner_id, material_id))

    def _require_page(self, owner_id, material_id, revision, page_number):
        record = self._require_owned(owner_id, material_id)
        if type(page_number) is not int or page_number < 1 or record['revision'] != revision or page_number > len(record['pages']):
            raise _not_found()
        return record['pages'][page_number - 1]

    async def page(self, owner_id, material_id, revision, page_number):
        async with self._lock:
            self._require_page(owner_id, material_id, revision, page_number)
            return json.loads((self._path(material_id) / 'pages' / f'{page_number}.json').read_text())

    async def preview(self, owner_id, material_id, revision, page_number):
        async with self._lock:
            if not self._require_page(owner_id, material_id, revision, page_number)['hasPreview']:
                raise _not_found()
            return (self._path(material_id) / 'pages' / f'{page_number}.png').read_bytes()

    def session_available(self, owner_id, source):
        if not is_material_source(source):
            return False
        record = self.records.get(source['materialId'])
        page = record['pages'][source['pageNumber'] - 1] if record and source['pageNumber'] <= len(record['pages']) else None
        return bool(record and record['ownerId'] == owner_id and record['revision'] == source['revision']
                    and record['status'] != 'deleted' and not self._expired(record)
                    and page and page['status'] != 'failed')

    async def with_session_access(self, owner_id, source, action):
        async with self._lock:
            if not self.session_available(owner_id, source):
                raise _not_found()
            result = action()
            return await result if inspect.isawaitable(result) else result

    async def load_session_evidence(self, owner_id, source, ocr_reviewed):
        if not is_material_source(source):
            raise _bad_request('请选择有效的材料段落')
        async def read():
            page = json.loads((self._path(source['materialId']) / 'pages' / f'{source["pageNumber"]}.json').read_text())
            def find(segment_id):
                segment = next((item for item in page['segments'] if item['segmentId'] == segment_id), None)
                if not segment or segment['quality'] != 'ready' or segment['sourceMethod'] == 'fixture' or not segment['text'].strip():
                    raise _bad_request('请选择已通过识别检查的段落')
                if segment['sourceMethod'] == 'ocr' and not ocr_reviewed:
                    raise _bad_request('请先对照原图确认识别文字')
                return segment
            selections = [find(item) for item in source['segmentIds']]
            instruction = find(source['instructionSegmentId']) if source.get('instructionSegmentId') else None
            if any(current['order'] != previous['order'] + 1 for previous, current in zip(selections, selections[1:])):
                raise _bad_request('请选择同页相邻的段落')
            if sum(len(item['text']) for item in [*selections, *([instruction] if instruction else [])]) > 1800:
                raise _bad_request('所选材料太长，请减少段落')
            def evidence(segment):
                return {'citation': {'materialId': source['materialId'], 'revision': source['revision'],
                        'pageNumber': source['pageNumber'], 'segmentId': segment['segmentId'], 'order': segment['order']}, 'text': segment['text']}
            return {'source': source, 'passages': [evidence(item) for item in selections],
                    **({'instruction': evidence(instruction)} if instruction else {})}
        return await self.with_session_access(owner_id, source, read)

    async def delete(self, owner_id, material_id):
        async with self._lock:
            record = self._require_owned(owner_id, material_id, include_deleted=True)
            if record['status'] != 'deleted':
                self._update({**record, 'status': 'deleted', 'pages': []})
            if job := self._active.get(material_id):
                job.cancel()
            (self._path(material_id) / 'source').unlink(missing_ok=True)
            shutil.rmtree(self._path(material_id) / 'pages', ignore_errors=True)

    async def cleanup(self):
        async with self._lock:
            for record in list(self.records.values()):
                material_id = record['materialId']
                if self._expired(record):
                    if job := self._active.get(material_id):
                        job.cancel()
                    shutil.rmtree(self._path(material_id), ignore_errors=True)
                    self.records.pop(material_id, None)
                    self.receipts.pop((record['ownerId'], record['requestId']), None)
                elif record['status'] not in WORKING:
                    (self._path(material_id) / 'source').unlink(missing_ok=True)
                    if record['status'] == 'deleted' or not record['pages']:
                        shutil.rmtree(self._path(material_id) / 'pages', ignore_errors=True)

    def _pump(self):
        while not self._stopping and len(self._active) < 2:
            record = next((item for item in self.records.values() if item['status'] == 'queued'
                           and item['materialId'] not in self._active and not self._expired(item)), None)
            if not record:
                return
            material_id = record['materialId']
            job = asyncio.create_task(self._process(material_id))
            self._active[material_id] = job
            def finished(task, identity=material_id):
                self._active.pop(identity, None)
                if not task.cancelled() and task.exception():
                    with contextlib.suppress(Exception):
                        self.log({'event': 'material_processing_failed'})
                self._pump()
            job.add_done_callback(finished)

    async def _publish(self, material_id, page, page_count):
        async with self._lock:
            current = self.records.get(material_id)
            if not current or current['status'] != 'processing' or self._expired(current):
                return
            number = page.get('pageNumber')
            if (type(page_count) is not int or not 1 <= page_count <= MAX_PAGES
                or current.get('pageCount', page_count) != page_count or type(number) is not int
                or not 1 <= number <= page_count or number > len(current['pages']) + 1
                or page.get('status') not in PAGE_STATUSES):
                raise MaterialParseError('PARSE_FAILED')
            if number <= len(current['pages']):
                return
            output = self._path(material_id) / 'pages'
            _private_directory(output)
            summary = {'pageNumber': number, 'status': page['status'], 'hasPreview': 'preview' in page,
                       **({'ocrIssue': page['ocrIssue']} if page.get('ocrIssue') else {})}
            _atomic(output, f'{number}.json', {'materialId': material_id, 'revision': current['revision'], **summary, 'segments': page['segments']})
            if preview := page.get('preview'):
                _atomic(output, f'{number}.png', preview)
            else:
                (output / f'{number}.png').unlink(missing_ok=True)
            self._update({**current, 'pageCount': page_count, 'pages': [*current['pages'], summary]})

    async def _process(self, material_id):
        async with self._lock:
            record = self.records.get(material_id)
            if not record or record['status'] != 'queued' or self._expired(record):
                return
            self._update({**record, 'status': 'processing'})
        published = len(record['pages'])
        deadline = time.monotonic() + DOCUMENT_TIMEOUT
        model_budget_ms = LAYOUT_MODEL_BUDGET_MS
        completed, error_code = False, 'PARSE_FAILED'
        try:
            async def on_page(page, page_count):
                nonlocal published, model_budget_ms
                number = page.get('pageNumber')
                if type(number) is int and number <= published:
                    await self._publish(material_id, page, page_count)
                    return
                segments = page['segments']
                if segments:
                    started = time.monotonic()
                    # Keep time for publishing and the next extraction message.
                    remaining_ms = int((deadline - started - 2) * 1000)
                    markdown = await self.layout_agent.format_page(
                        [segment.get('_layoutText', segment['text']) for segment in segments],
                        hints=[segment.get('_layoutHeadings', {}) for segment in segments],
                        timeout_ms=max(0, min(model_budget_ms, remaining_ms)))
                    model_budget_ms -= int((time.monotonic() - started) * 1000)
                    formatted = [{**{key: value for key, value in segment.items()
                                     if key not in {'_layoutText', '_layoutHeadings'}},
                                  'markdown': body}
                                 for segment, body in zip(segments, markdown, strict=True)]
                    page = {**page, 'segments': formatted}
                await self._publish(material_id, page, page_count)
                published += 1
            async with asyncio.timeout(DOCUMENT_TIMEOUT):
                result = await self.parser(self._path(material_id) / 'source', record['kind'], on_page)
                _result_status(result['pages'])
                for page in result['pages']:
                    await on_page(page, len(result['pages']))
                completed = True
        except asyncio.CancelledError:
            raise
        except MaterialParseError as error:
            error_code = error.code
        except TimeoutError:
            error_code = 'PDF_TIMEOUT' if record['kind'] == 'pdf' else 'OCR_FAILED'
        except Exception:
            pass
        async with self._lock:
            current = self.records.get(material_id)
            if not current or current['status'] != 'processing' or self._expired(current):
                return
            status = _result_status(current['pages']) if completed else 'failed'
            self._update({**current, 'status': status, **({'errorCode': error_code} if status == 'failed' else {})})
            (self._path(material_id) / 'source').unlink(missing_ok=True)

    async def close(self):
        self._stopping = True
        jobs = list(self._active.values())
        for job in jobs:
            job.cancel()
        await asyncio.gather(*jobs, return_exceptions=True)
        async with self._lock:
            pass


def _heading_hints(lines: list[tuple[str, float]], body_height: float) -> dict[int, str]:
    if body_height <= 0:
        return {}
    return {index: 'h1' if height >= body_height * 1.55 else 'h2'
            for index, (text, height) in enumerate(lines, 1)
            if height >= body_height * 1.27 and 1 <= len(text) <= 100}


def parse_ocr_tsv(tsv: str, page_number: int, width: int, height: int) -> dict:
    rows = tsv.splitlines()
    if not rows or rows[0].rstrip() != OCR_HEADER or type(width) is not int or type(height) is not int or min(width, height) <= 0:
        raise MaterialParseError('OCR_FAILED')
    paragraphs: dict[str, list[dict]] = {}
    measured_line_heights = {}
    word_count = character_count = 0
    incomplete = False
    for fields in csv.reader(rows[1:], delimiter='\t', quoting=csv.QUOTE_NONE):
        if len(fields) >= 10 and fields[0] == '4' and fields[9].isascii() and fields[9].isdecimal() and len(fields[9]) <= 6:
            measured_line_heights[tuple(fields[1:5])] = min(int(fields[9]) / height, 1)
        if not fields or fields[0] != '5' or len(fields) < 12:
            continue
        text = re.sub(r'\s+', ' ', ' '.join(fields[11:])).strip()
        if not text:
            continue
        word_count += 1
        character_count += len(text) + 1
        if word_count > MAX_WORDS or character_count > MAX_CHARS:
            incomplete = True
            break
        try:
            left, top, box_width, box_height, score = map(float, fields[6:11])
        except ValueError:
            left = top = box_width = box_height = score = float('nan')
        confidence = score if math.isfinite(score) and 0 <= score <= 100 else 0
        box = None
        if all(math.isfinite(value) for value in (left, top, box_width, box_height)):
            x, y, right, bottom = max(left, 0), max(top, 0), min(left + box_width, width), min(top + box_height, height)
            if right > x and bottom > y:
                box = {'x': x / width, 'y': y / height, 'width': (right - x) / width, 'height': (bottom - y) / height}
        paragraphs.setdefault(tuple(fields[1:4]), []).append({
            'text': text, 'confidence': confidence, 'line': fields[4], 'box': box})
    passages = []
    for paragraph, words in paragraphs.items():
        current, length = [], 0
        for word in words:
            if length >= 1200 and word['line'] != current[-1]['line']:
                passages.append((paragraph, current))
                current, length = [], 0
            current.append(word)
            length += len(word['text']) + 1
        if current:
            passages.append((paragraph, current))
    segments = []
    layouts = []
    for order, (paragraph, words) in enumerate(passages, 1):
        boxes = {}
        lines = {}
        line_heights = {}
        review = incomplete or sum(word['confidence'] for word in words) / len(words) < 85
        for word in words:
            lines.setdefault(word['line'], []).append(word['text'])
            normalized = word['text'].replace('’', "'")
            normalized = re.sub(r'^[^\w%°]+|[^\w%°]+$', '', normalized)
            critical = any(character.isdecimal() for character in normalized) or bool(CRITICAL_WORDS.fullmatch(normalized)) or normalized.lower().endswith("n't")
            review = review or not word['box'] or word['confidence'] < (90 if critical else 70)
            if word['box']:
                box = word['box']
                line_heights.setdefault(word['line'], []).append(box['height'])
                previous = boxes.get(word['line'])
                if previous:
                    x, y = min(box['x'], previous['x']), min(box['y'], previous['y'])
                    box = {'x': x, 'y': y, 'width': max(box['x'] + box['width'], previous['x'] + previous['width']) - x,
                           'height': max(box['y'] + box['height'], previous['y'] + previous['height']) - y}
                boxes[word['line']] = box
        layout_lines = [(join_source_fragments(tokens),
                         measured_line_heights.get((*paragraph, line)) or
                         (median_low(line_heights[line]) if line in line_heights else 0))
                        for line, tokens in lines.items()]
        layouts.append(layout_lines)
        segments.append({'segmentId': f'p{page_number}-s{order}', 'order': order,
                         'text': ' '.join(word['text'] for word in words), 'lang': 'en', 'sourceMethod': 'ocr',
                         'quality': 'needs_review' if review else 'ready', 'boxes': list(boxes.values()),
                         '_layoutText': '\n'.join(text for text, _ in layout_lines)})
    heights = [height for lines in layouts for _, height in lines if height > 0]
    body_height = median_low(heights) if heights else 0
    for segment, lines in zip(segments, layouts, strict=True):
        segment['_layoutHeadings'] = _heading_hints(lines, body_height)
    return {'segments': segments, 'status': 'ready' if segments and all(segment['quality'] == 'ready' for segment in segments) else 'needs_review'}


def _run_tesseract(preview: bytes, mode: int, executable: str, timeout: float) -> str:
    try:
        process = subprocess.Popen([executable, 'stdin', 'stdout', '--oem', '1', '--psm', str(mode),
                                    '-l', 'eng+chi_tra+chi_sim', 'tsv'],
                                   stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                   env={**{key: os.environ[key] for key in ('PATH', 'TESSDATA_PREFIX', 'SystemRoot') if key in os.environ}, 'OMP_THREAD_LIMIT': '1'})
        try:
            output, _ = process.communicate(preview, timeout=timeout)
        except BaseException:
            process.kill()
            process.communicate()
            raise
        if process.returncode or len(output) > 2 * 1024 * 1024:
            raise MaterialParseError('OCR_FAILED')
        return output.decode('utf-8')
    except (FileNotFoundError, PermissionError):
        raise MaterialParseError('OCR_UNAVAILABLE') from None
    except (subprocess.TimeoutExpired, UnicodeError, OSError):
        raise MaterialParseError('OCR_FAILED') from None


def _recognize(preview: bytes, page_number: int, executable: str) -> dict:
    from PIL import Image
    try:
        with Image.open(io.BytesIO(preview)) as image:
            width, height = image.size
        deadline = time.monotonic() + 12
        primary = parse_ocr_tsv(_run_tesseract(preview, 3, executable, 12), page_number, width, height)
        count = lambda result: sum(len(segment['text'].split()) for segment in result['segments'])
        remaining = deadline - time.monotonic()
        if count(primary) < 5 and remaining >= .25:
            with contextlib.suppress(MaterialParseError):
                sparse = parse_ocr_tsv(_run_tesseract(preview, 11, executable, remaining), page_number, width, height)
                if count(sparse) > count(primary):
                    primary = {'status': 'needs_review', 'segments': [{**segment, 'quality': 'needs_review'} for segment in sparse['segments']]}
        return {'pageNumber': page_number, 'preview': preview, **primary}
    except MaterialParseError as error:
        return {'pageNumber': page_number, 'preview': preview, 'status': 'needs_review', 'segments': [],
                'ocrIssue': 'OCR_UNAVAILABLE' if error.code == 'OCR_UNAVAILABLE' else 'OCR_FAILED'}


def _extract_image(path: str, kind: str, executable: str) -> dict:
    from PIL import Image, ImageOps, UnidentifiedImageError
    Image.MAX_IMAGE_PIXELS = 16_000_000
    try:
        with Image.open(path) as source:
            if source.format.lower() != kind or getattr(source, 'n_frames', 1) != 1:
                raise MaterialParseError('IMAGE_INVALID')
            if source.width * source.height > 16_000_000:
                raise MaterialParseError('IMAGE_TOO_LARGE')
            source.load()
            image = ImageOps.exif_transpose(source)
            image.thumbnail((1850, 2200), Image.Resampling.LANCZOS)
            background = Image.new('RGB', image.size, 'white')
            if image.mode in {'RGBA', 'LA'} or image.mode == 'P' and 'transparency' in image.info:
                rgba = image.convert('RGBA')
                background.paste(rgba, mask=rgba.getchannel('A'))
            else:
                background.paste(image.convert('RGB'))
            output = io.BytesIO()
            background.save(output, 'PNG')
            preview = output.getvalue()
    except MaterialParseError:
        raise
    except Image.DecompressionBombError:
        raise MaterialParseError('IMAGE_TOO_LARGE') from None
    except (UnidentifiedImageError, OSError, ValueError):
        raise MaterialParseError('IMAGE_INVALID') from None
    return _recognize(preview, 1, executable)


def _extract_pdf(path: str, executable: str, publish):
    from pypdf import PdfReader
    import pypdfium2 as pdfium
    from .material_pdf import pdf_segments

    try:
        reader = PdfReader(path, strict=True)
        if reader.is_encrypted:
            raise MaterialParseError('PDF_PASSWORD_REQUIRED')
        page_count = len(reader.pages)
        if not 1 <= page_count <= MAX_PAGES:
            raise MaterialParseError('PDF_PAGE_LIMIT' if page_count > MAX_PAGES else 'PDF_INVALID')
        language = str(reader.trailer['/Root'].get('/Lang', 'en'))
        if not re.fullmatch(r'[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,3}', language, re.I):
            language = 'en'
        total_bytes = 0
        with pdfium.PdfDocument(path) as document:
            for index, page in enumerate(reader.pages):
                pdf_page = document[index]
                try:
                    segments, uncertain = pdf_segments(pdf_page, index + 1, language, max_chars=MAX_CHARS)
                    text = ' '.join(segment['text'] for segment in segments)
                    useful = sum(character.isalnum() for character in text)
                    use_ocr = not useful or text.count('\ufffd') * 3 > useful
                    if 0 < useful <= 32:
                        use_ocr = use_ocr or bool(page.images)
                    width, height = pdf_page.get_size()
                    if not all(math.isfinite(value) and value > 0 for value in (width, height)):
                        raise MaterialParseError('PDF_INVALID')
                    scale = min(3 if use_ocr else 2, (1800 if use_ocr else 1400) / max(width, height))
                    bitmap = pdf_page.render(scale=scale, may_draw_forms=False, fill_color=(255, 255, 255, 255), draw_annots=False)
                    try:
                        output = io.BytesIO()
                        bitmap.to_pil().save(output, 'PNG')
                        preview = output.getvalue()
                    finally:
                        bitmap.close()
                finally:
                    pdf_page.close()
                total_bytes += len(preview)
                if total_bytes > MAX_PREVIEW_BYTES:
                    raise MaterialParseError('PDF_PREVIEW_LIMIT')
                parsed = _recognize(preview, index + 1, executable) if use_ocr else {
                    'pageNumber': index + 1, 'status': 'needs_review' if uncertain or not segments else 'ready',
                    'segments': segments, 'preview': preview}
                publish(parsed, page_count)
    except MaterialParseError:
        raise
    except Exception:
        raise MaterialParseError('PDF_INVALID') from None


def _document_worker(connection, path: str, kind: str, executable: str):
    # 独立进程组使删除/超时同时停止 Tesseract 子进程。
    if hasattr(os, 'setsid'):
        os.setsid()
    def publish(page, page_count):
        connection.send(('page', page, page_count))
    try:
        if kind == 'pdf':
            _extract_pdf(path, executable, publish)
        elif kind in {'jpeg', 'png'}:
            publish(_extract_image(path, kind, executable), 1)
        elif kind == 'text':
            text = Path(path).read_text('utf-8')
            paragraphs = [part.strip() for part in re.split(r'\n\s*\n', text) if part.strip()]
            publish({'pageNumber': 1, 'status': 'ready', 'segments': [
                {'segmentId': f'p1-s{index}', 'order': index, 'text': paragraph,
                 'lang': 'en', 'sourceMethod': 'text', 'quality': 'ready'}
                for index, paragraph in enumerate(paragraphs, 1)]}, 1)
        else:
            raise MaterialParseError('PARSE_FAILED')
        connection.send(('complete',))
    except MaterialParseError as error:
        connection.send(('failed', error.code))
    except Exception:
        with contextlib.suppress(BrokenPipeError, OSError):
            connection.send(('failed', 'PARSE_FAILED'))
    finally:
        connection.close()


class DocumentParser:
    def __init__(self, tesseract_path='tesseract'):
        self.tesseract_path = tesseract_path

    async def __call__(self, path, kind, on_page):
        context = multiprocessing.get_context('spawn')
        receiving, sending = context.Pipe(duplex=False)
        process = context.Process(target=_document_worker, args=(sending, str(path), kind, self.tesseract_path), daemon=False)
        process.start()
        sending.close()
        pages = []
        try:
            async with asyncio.timeout(DOCUMENT_TIMEOUT):
                while True:
                    try:
                        message = await asyncio.to_thread(receiving.recv)
                    except EOFError:
                        raise MaterialParseError('PARSE_FAILED') from None
                    if message[0] == 'page':
                        pages.append(message[1])
                        await on_page(message[1], message[2])
                    elif message[0] == 'failed':
                        raise MaterialParseError(message[1])
                    elif message[0] == 'complete':
                        return {'pages': pages}
        except TimeoutError:
            raise MaterialParseError('PDF_TIMEOUT' if kind == 'pdf' else 'OCR_FAILED') from None
        finally:
            if process.is_alive():
                # setsid 在启动之后发生；只在确认子进程已创建自己的进程组时杀整组。
                try:
                    import signal
                    if hasattr(os, 'getpgid') and os.getpgid(process.pid) == process.pid:
                        os.killpg(process.pid, signal.SIGKILL)
                    else:
                        process.kill()
                except ProcessLookupError:
                    pass
            await asyncio.to_thread(process.join, 2)
            receiving.close()
            if not process.is_alive():
                process.close()


class _MaterialLimits:
    def __init__(self):
        self.buckets = {}

    def take(self, kind, key):
        now = time.monotonic()
        self.buckets = {identity: bucket for identity, bucket in self.buckets.items() if bucket[1] > now}
        identity = (kind, key)
        count, expires = self.buckets.get(identity, (0, now + 60))
        maximum = {'materialAccess': 20, 'materialUpload': 12, 'materialRead': 60}[kind]
        if count + 1 > maximum:
            raise ApiError(429, 'RATE_LIMITED', '请求过于频繁，请稍后重试')
        self.buckets[identity] = (count + 1, expires)


async def _receive_form(request: Request, max_bytes: int):
    if not re.match(r'^multipart/form-data\s*(?:;|$)', request.headers.get('content-type', ''), re.I):
        raise _bad_request('上传必须使用 multipart/form-data 格式')
    total_limit = max(max_bytes, 24000) + 40 * 1024
    try:
        if int(request.headers.get('content-length', '0')) > total_limit:
            raise _too_large()
    except ValueError:
        raise _bad_request('上传格式无效') from None
    # 先限制完整流，随后使用标准 multipart 解析；上传体绝不会无限进入内存或磁盘。
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > total_limit:
            raise _too_large()
    async def replay():
        yield bytes(body)
    try:
        parser = MultiPartParser(request.headers, replay(), max_files=1, max_fields=2, max_part_size=24001)
        form = await parser.parse()
    except (MultiPartException, ValueError):
        raise _bad_request('上传不完整或格式无效') from None
    try:
        items = form.multi_items()
        if any(isinstance(value, str) and len(value) > 6000 for _, value in items):
            raise _too_large()
        if len(items) != 2:
            raise _bad_request()
        ids = [value for name, value in items if name == 'requestId' and isinstance(value, str)]
        if len(ids) != 1 or not UUID.fullmatch(ids[0]):
            raise _bad_request()
        payloads = [(name, value) for name, value in items if name != 'requestId']
        if len(payloads) != 1:
            raise _bad_request()
        name, value = payloads[0]
        if name == 'file' and isinstance(value, UploadFile):
            data = await value.read(max_bytes + 1)
            if len(data) > max_bytes:
                raise _too_large()
            return ids[0].lower(), data, None
        if name == 'text' and isinstance(value, str):
            if len(value) > 6000 or len(value.encode('utf-8')) > 24000:
                raise _too_large()
            text = value.replace('\r\n', '\n').replace('\r', '\n').strip()
            if not text or '\0' in text:
                raise _bad_request('粘贴文本为空或包含无效字符')
            return ids[0].lower(), text.encode('utf-8'), 'text'
        raise _bad_request()
    finally:
        await form.close()


def create_material_router(service: MaterialService, origin: str, signing_key: bytes,
                           on_deleted=None, limiter=None) -> APIRouter:
    router = APIRouter()
    limits = limiter or _MaterialLimits()
    get_service = lambda: service() if callable(service) else service
    get_key = lambda: signing_key() if callable(signing_key) else signing_key
    def write_origin(request):
        if request.headers.get('origin') != origin:
            raise ApiError(403, 'FORBIDDEN', '材料写入请求必须来自允许的同源页面')
    def take(kind, request, owner=None):
        limits.take(kind, owner if owner is not None else getattr(request.state, 'ip', request.client.host if request.client else 'unknown'))
    def error_response(error):
        return JSONResponse({'error': {'code': error.code, 'message': str(error)}}, status_code=error.status,
                            headers={'cache-control': 'no-store'})
    def handle(function):
        # Router 自身支持独立测试，主应用的相同 ApiError handler 也可直接使用。
        async def endpoint(request: Request):
            try:
                return await function(request)
            except ApiError as error:
                return error_response(error)
        return endpoint
    async def access(request):
        write_origin(request)
        take('materialAccess', request)
        owner = material_owner(request, get_key()) or str(uuid4())
        secure = not (urlsplit(origin).scheme == 'http' and urlsplit(origin).hostname in {'localhost', '127.0.0.1', '::1'})
        cookie = f'{COOKIE}={owner}.{sign_owner(owner, get_key())}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=2592000' + ('; Secure' if secure else '')
        return JSONResponse({'ok': True}, headers={'set-cookie': cookie, 'cache-control': 'no-store'})
    async def upload(request):
        write_origin(request)
        owner = material_owner(request, get_key())
        if not owner:
            raise ApiError(403, 'FORBIDDEN', '请先建立材料访问凭证')
        ip = getattr(request.state, 'ip', request.client.host if request.client else 'unknown')
        limits.take('materialUpload', f'ip:{ip}')
        limits.take('materialUpload', f'owner:{owner}')
        result = await get_service().upload_from_request(owner, request)
        return JSONResponse(result, status_code=202, headers={'cache-control': 'no-store'})
    async def material(request):
        if request.method == 'DELETE':
            write_origin(request)
        owner = material_owner(request, get_key())
        identity = request.path_params['material_id']
        if not owner or not UUID.fullmatch(identity):
            raise _not_found()
        take('materialRead', request, owner)
        if request.method == 'DELETE':
            await get_service().delete(owner, identity)
            if on_deleted:
                result = on_deleted(identity)
                if inspect.isawaitable(result):
                    await result
            return JSONResponse({'ok': True}, headers={'cache-control': 'no-store'})
        return JSONResponse(await get_service().status(owner, identity), headers={'cache-control': 'no-store'})
    async def page(request):
        owner = material_owner(request, get_key())
        params = request.path_params
        if not owner or not UUID.fullmatch(params['material_id']) or not all(re.fullmatch(r'[1-9]\d*', params[key]) and int(params[key]) <= 9007199254740991 for key in ('revision', 'page_number')):
            raise _not_found()
        take('materialRead', request, owner)
        args = (owner, params['material_id'], int(params['revision']), int(params['page_number']))
        if request.url.path.endswith('/preview'):
            return Response(await get_service().preview(*args), media_type='image/png', headers={
                'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff'})
        return JSONResponse(await get_service().page(*args), headers={'cache-control': 'no-store'})
    router.add_api_route('/api/materials/access', handle(access), methods=['POST'])
    router.add_api_route('/api/materials', handle(upload), methods=['POST'])
    router.add_api_route('/api/materials/{material_id}', handle(material), methods=['GET', 'DELETE'])
    router.add_api_route('/api/materials/{material_id}/revisions/{revision}/pages/{page_number}', handle(page), methods=['GET'])
    router.add_api_route('/api/materials/{material_id}/revisions/{revision}/pages/{page_number}/preview', handle(page), methods=['GET'])
    return router
