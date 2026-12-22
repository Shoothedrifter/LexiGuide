"""Read native PDF text at its rendered positions before planning Markdown."""
from __future__ import annotations

from contextlib import closing
import ctypes
from dataclasses import dataclass
import math
import re
from statistics import median_low
import unicodedata

from pypdfium2 import raw

from .material_layout import CJK_CHARACTER, ORDERED_MARKER, UNORDERED_MARKER, join_source_fragments

_BULLET_GLYPHS = {'\uf06c': '•', '\uf06e': '▪', '\uf077': '▪', '\uf0b7': '•'}
_CONTACT_GLYPHS = {'\uf095': '☎', '\uf0e0': '✉'}
_DIVIDER = re.compile(r'(?:_\s*){8,}$')


@dataclass(slots=True)
class Glyph:
    text: str
    x: float
    y: float
    right: float
    size: float
    bold: bool
    space: int
    run: int


@dataclass(slots=True)
class Line:
    text: str
    x: float
    y: float
    right: float
    size: float
    bold: bool
    heading: str | None = None

    @property
    def is_list(self):
        return bool(UNORDERED_MARKER.match(self.text) or ORDERED_MARKER.match(self.text))


def _glyphs(page, limit):
    glyphs = []
    painted = set()
    with closing(page.get_textpage()) as text_page:
        count = text_page.count_chars()
        matrix = raw.FS_MATRIX()
        x, y = ctypes.c_double(), ctypes.c_double()
        font_name = ctypes.create_string_buffer(128)
        space = run = 0
        uncertain = count > limit
        for index in range(min(count, limit)):
            codepoint = raw.FPDFText_GetUnicode(text_page, index)
            if not 0 < codepoint <= 0x10ffff or 0xd800 <= codepoint <= 0xdfff:
                continue
            character = chr(codepoint)
            if character in '\r\n':
                run += character == '\n'
                space = 0
                continue
            if character.isspace():
                generated = raw.FPDFText_IsGenerated(text_page, index) == 1
                space = max(space, 1 if generated else 2)
                continue
            if not character.isprintable() and character not in _BULLET_GLYPHS and character not in _CONTACT_GLYPHS:
                continue
            if not raw.FPDFText_GetMatrix(text_page, index, ctypes.byref(matrix)):
                continue
            if (not raw.FPDFText_GetCharOrigin(text_page, index, ctypes.byref(x), ctypes.byref(y))
                or not all(math.isfinite(value) for value in (x.value, y.value))):
                continue
            scale = math.hypot(matrix.c, matrix.d)
            size = max(1, raw.FPDFText_GetFontSize(text_page, index) * scale)
            _, _, right, _ = text_page.get_charbox(index)
            weight = raw.FPDFText_GetFontWeight(text_page, index)
            font_size = raw.FPDFText_GetFontInfo(text_page, index, font_name, len(font_name), None)
            font = font_name.value.lower() if 0 < font_size <= len(font_name) else b''
            bold = weight >= 650 or b'bold' in font or b'black' in font or b'heavy' in font
            if b'wingdings' in font or b'symbol' in font:
                character = _BULLET_GLYPHS.get(character, character)
            elif b'fontawesome' in font:
                character = _CONTACT_GLYPHS.get(character, character)
            if not character.isprintable():
                continue
            position = (character, round(x.value, 2), round(y.value, 2))
            if position in painted:
                continue
            painted.add(position)
            uncertain |= character == '\ufffd'
            glyphs.append(Glyph(character, x.value, y.value, right, size, bold, space, run))
            space = 0
    return glyphs, uncertain


def _rows(glyphs):
    # PDF text operators can be emitted out of order and their declared font size
    # is in text space. Compare the rendered baselines and transformed size.
    rows = []
    for glyph in sorted(glyphs, key=lambda item: -item.y):
        if rows:
            anchor = rows[-1][0]
            tolerance = min(2.5, max(.65, .22 * min(anchor.size, glyph.size)))
            if anchor.y - glyph.y <= tolerance:
                rows[-1].append(glyph)
                continue
        rows.append([glyph])
    for row in rows:
        # PDFium supplies the reading order within bidirectional text runs.
        if any(unicodedata.bidirectional(glyph.text) in {'R', 'AL'} for glyph in row):
            row.sort(key=lambda glyph: glyph.run)
        else:
            row.sort(key=lambda glyph: glyph.x)
    return rows


def _column_gutter(rows, width, body_size):
    """Find a sustained empty strip with substantial text on both sides."""
    if len(rows) < 12:
        return None
    extents = [(min(glyph.x for glyph in row), max(glyph.right for glyph in row), row)
               for row in rows]
    left_edge = min(left for left, _, _ in extents)
    right_edge = max(right for _, right, _ in extents)
    center = (left_edge + right_edge) / 2
    padding = max(body_size * .65, 3)
    min_span = width * .13
    candidates = []
    for step in range(-10, 11):
        cut = center + width * step * .024
        left_rows = right_rows = left_only = right_only = crossing = 0
        for left, right, row in extents:
            if right <= cut - padding:
                substantial = right - left >= min_span
                left_rows += substantial
                left_only += substantial
            elif left >= cut + padding:
                substantial = right - left >= min_span
                right_rows += substantial
                right_only += substantial
            elif any(glyph.x < cut + padding and glyph.right > cut - padding for glyph in row):
                crossing += 1
            else:
                left_end = max((glyph.right for glyph in row if glyph.x < cut), default=left)
                right_start = min((glyph.x for glyph in row if glyph.x >= cut), default=right)
                left_rows += left_end - left >= min_span
                right_rows += right - right_start >= min_span
        # Aligned rows alone can be a table or right-aligned dates.
        if (min(left_rows, right_rows) >= 5 and min(left_only, right_only) >= 2
            and crossing * 5 <= len(rows)):
            candidates.append((min(left_rows, right_rows) - crossing * 2, -abs(step), cut))
    return max(candidates)[-1] if candidates else None


def _reading_order(rows, gutter, body_size):
    if gutter is None:
        return rows
    ordered, left_column, right_column = [], [], []
    padding = max(body_size * .65, 3)
    for row in rows:
        if (min(glyph.x for glyph in row) < gutter and max(glyph.right for glyph in row) >= gutter
            and any(glyph.x < gutter + padding and glyph.right > gutter - padding for glyph in row)):
            ordered.extend(left_column)
            ordered.extend(right_column)
            ordered.append(row)
            left_column, right_column = [], []
            continue
        left = [glyph for glyph in row if glyph.x < gutter]
        right = [glyph for glyph in row if glyph.x >= gutter]
        if left:
            left_column.append(left)
        if right:
            right_column.append(right)
    return ordered + left_column + right_column


def _line(glyphs):
    parts = [glyphs[0].text]
    for previous, glyph in zip(glyphs, glyphs[1:]):
        gap = glyph.x - previous.right
        size = min(previous.size, glyph.size)
        cjk_pair = CJK_CHARACTER.fullmatch(previous.text) and CJK_CHARACTER.fullmatch(glyph.text)
        if (glyph.space == 2 and glyph.run == previous.run
            or not cjk_pair and (gap >= .28 * size or glyph.space == 1 and gap >= .13 * size)
            or cjk_pair and gap >= 1.1 * size):
            parts.append(' ')
        parts.append(glyph.text)
    letters = [glyph for glyph in glyphs if glyph.text.isalnum()] or glyphs
    return Line(''.join(parts), min(glyph.x for glyph in glyphs), median_low([glyph.y for glyph in letters]),
                max(glyph.right for glyph in glyphs), median_low([glyph.size for glyph in letters]),
                sum(glyph.bold for glyph in letters) * 4 >= len(letters) * 3)


def _body_style(glyphs):
    return (median_low([glyph.size for glyph in glyphs]),
            sum(glyph.bold for glyph in glyphs) * 2 > len(glyphs))


def _split_title(row, body_size):
    # A large title can sit on the same baseline as small contact text.
    if len(row) < 5 or row[0].size < body_size * 1.6:
        return [row]
    for index, glyph in enumerate(row[1:], 1):
        if glyph.size <= row[0].size * .72:
            if index >= 2 and len(row) - index >= 3:
                return [row[:index], row[index:]]
            break
    return [row]


def _looks_like_heading(line, body_size, body_bold):
    text = line.text
    if line.is_list or not 1 <= len(text) <= 95 or not any(character.isalnum() for character in text):
        return False
    # Headings generally occupy a single short baseline. Whole-sentence callouts
    # still read as paragraphs even when they use a heavier font.
    if text.endswith(('.', '。', '!', '！', '?', '？', ';', '；')):
        return False
    return (line.size >= body_size * 1.14
            or line.bold and not body_bold and len(text) <= 65
            or text.isupper() and len(text) <= 48 and sum(c.isalpha() for c in text) >= 4)


def _passages(lines, body_size):
    passages = []
    current = []
    length = 0
    dense = len(lines) >= 12
    for line in lines:
        if current:
            previous = current[-1]
            gap = previous.y - line.y
            new_column = gap < -.5 * body_size
            new_block = (gap > max(previous.size, line.size) * 1.75
                         or abs(line.x - previous.x) > 2.7 * body_size and gap > .5 * body_size)
            next_section = line.heading and length >= 360 and new_block
            if length >= 1200 or new_column or (next_section if dense else new_block):
                passages.append(current)
                current, length = [], 0
        current.append(line)
        length += len(line.text) + 1
    if current:
        passages.append(current)
    return passages


def _layout_lines(passage, body_size, right_margin):
    source = []
    headings = {}
    for index, line in enumerate(passage):
        previous = passage[index - 1] if index else None
        if (previous and not line.heading and not previous.heading and not line.is_list
            and 0 < previous.y - line.y <= 1.75 * max(previous.size, line.size)
            and (previous.is_list and line.x > previous.x + .4 * body_size
                 or abs(previous.x - line.x) <= .75 * body_size
                 and previous.right >= right_margin - body_size * 2
                 and not previous.text.endswith(('.', '。', '!', '！', '?', '？')))):
            source[-1] = _join_lines([source[-1], line.text])
            continue
        if (previous and not previous.heading and not line.heading and not previous.is_list and not line.is_list
            and previous.y - line.y > 1.75 * max(previous.size, line.size)):
            source.append('')
        source.append(line.text)
        if line.heading:
            headings[len(source)] = line.heading
    return '\n'.join(source), headings


def _join_lines(lines):
    parts = [lines[0]]
    for previous, current in zip(lines, lines[1:]):
        if previous.endswith('-') and previous[-2:-1].isalpha() and current[:1].isalpha():
            parts[-1] += current
        else:
            parts.append(current)
    return join_source_fragments(parts)


def pdf_segments(page, page_number, language, *, max_chars):
    glyphs, uncertain = _glyphs(page, max_chars)
    if not glyphs:
        return [], uncertain
    letters = [glyph for glyph in glyphs if glyph.text.isalnum()] or glyphs
    body_style = _body_style(letters)
    body_size = body_style[0]
    rows = _rows(glyphs)
    gutter = _column_gutter(rows, page.get_width(), body_size)
    rows = _reading_order(rows, gutter, body_size)
    lines = [_line(fragment) for row in rows for fragment in _split_title(row, body_size)]
    lines = [line for line in lines if not _DIVIDER.fullmatch(line.text)]
    if not lines:
        return [], uncertain
    left_style = right_style = body_style
    if gutter is not None:
        left_letters = [glyph for glyph in letters if glyph.right <= gutter]
        right_letters = [glyph for glyph in letters if glyph.x >= gutter]
        if left_letters and right_letters:
            left_style = _body_style(left_letters)
            right_style = _body_style(right_letters)
    for line in lines:
        style = body_style
        if gutter is not None:
            if line.right <= gutter:
                style = left_style
            elif line.x >= gutter:
                style = right_style
        if _looks_like_heading(line, *style):
            line.heading = 'h1' if line.size >= style[0] * 1.55 else 'h2'
    right_margin = sorted(line.right for line in lines)[int((len(lines) - 1) * .8)]
    segments = []
    for order, passage in enumerate(_passages(lines, body_size), 1):
        layout, headings = _layout_lines(passage, body_size, right_margin)
        text = layout if len(lines) >= 12 else _join_lines([line.text for line in passage])
        segments.append({'segmentId': f'p{page_number}-s{order}', 'order': order,
                         'text': text,
                         'lang': language, 'sourceMethod': 'pdf', 'quality': 'needs_review' if uncertain else 'ready',
                         '_layoutText': layout, '_layoutHeadings': headings})
    return segments, uncertain
