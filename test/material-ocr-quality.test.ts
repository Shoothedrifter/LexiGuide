import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseOcrTsv } from '../server/materials/ocr.ts'

const header = 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext'
const tsv = (...rows: string[]) => [header, '1\t1\t0\t0\t0\t0\t0\t0\t200\t100\t-1\t', ...rows].join('\n')
function word(text: string, confidence: number, {
  block = 1, paragraph = 1, line = 1, left = 20, top = 10, width = 20, height = 10,
} = {}) {
  return [5, 1, block, paragraph, line, 1, left, top, width, height, confidence, text].join('\t')
}

test('OCR 按原有段落和行顺序保留文字与来源框', () => {
  const result = parseOcrTsv(tsv(
    word('Check', 95),
    word('the', 96, { left: 40 }),
    word('leaves.', 96, { line: 2, top: 30, width: 40 }),
    word('Record', 95, { paragraph: 2 }),
    word('the', 96, { paragraph: 2, left: 40 }),
    word('size.', 96, { paragraph: 2, left: 60 }),
  ), 2, 200, 100)

  assert.equal(result.status, 'ready')
  assert.deepEqual(result.segments.map(({ segmentId, text, sourceMethod }) => ({ segmentId, text, sourceMethod })), [
    { segmentId: 'p2-s1', text: 'Check the leaves.', sourceMethod: 'ocr' },
    { segmentId: 'p2-s2', text: 'Record the size.', sourceMethod: 'ocr' },
  ])
  assert.deepEqual(result.segments[0].boxes?.map(box => [
    Math.round(box.x * 200), Math.round(box.y * 100), Math.round(box.width * 200), Math.round(box.height * 100),
  ]), [
    [20, 10, 40, 10],
    [20, 30, 40, 10],
  ])
})

test('OCR 对影响题意的否定词、数量和单位采用更严的置信度阈值', () => {
  const result = parseOcrTsv(tsv(
    word('Water', 96),
    word('the', 96),
    word('garden.', 88),
    word('Do', 97, { paragraph: 2 }),
    word('not', 89, { paragraph: 2 }),
    word('touch.', 99, { paragraph: 2 }),
    word('Add', 99, { paragraph: 3 }),
    word('2', 88, { paragraph: 3 }),
    word('ml.', 99, { paragraph: 3 }),
    word('Add', 99, { paragraph: 4 }),
    word('2', 99, { paragraph: 4 }),
    word('ml.', 89, { paragraph: 4 }),
  ), 1, 200, 100)

  assert.equal(result.status, 'needs_review')
  assert.deepEqual(result.segments.map(({ quality }) => quality), ['ready', 'needs_review', 'needs_review', 'needs_review'])
  assert.equal(result.segments[1].text, 'Do not touch.')
})

test('低平均置信度、单个弱词和空白页都要求核对', () => {
  const result = parseOcrTsv(tsv(
    word('Circle', 84),
    word('answer.', 83),
    word('Circle', 99, { paragraph: 2 }),
    word('answer.', 60, { paragraph: 2 }),
    word('before', 97, { paragraph: 2 }),
    word('leaving.', 99, { paragraph: 2 }),
  ), 1, 200, 100)

  assert.equal(result.status, 'needs_review')
  assert.ok(result.segments.every(({ quality }) => quality === 'needs_review'))
  assert.deepEqual(parseOcrTsv(tsv(), 1, 200, 100), { status: 'needs_review', segments: [] })
  assert.throws(() => parseOcrTsv('unstructured output', 1, 200, 100), { message: 'OCR_FAILED' })
})
