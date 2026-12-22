import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CLIENT_HEADER } from '../shared/client-headers.ts'
import type { MaterialPage, MaterialStatusResponse } from '../shared/materials.ts'
import { createMaterialApi, MaterialRequestError } from '../src/lib/material-api.ts'
import { findMarkdownHighlight, parseMaterialMarkdown, splitMarkdownHighlight } from '../src/lib/material-markdown.ts'
import { clearReaderPosition, loadReaderPosition, MATERIAL_SPEECH_LIMIT, READER_POSITION_KEY, saveReaderPosition, splitMaterialSpeech, splitSentences, splitSpeech } from '../src/lib/material-reader.ts'
import type { ReaderStorage } from '../src/lib/material-reader.ts'

const materialId = '7812393c-889e-4c8d-a480-ebb6693f76ed'
const position = { materialId, revision: 1, pageNumber: 2, segmentId: 'p2-s1', sentenceIndex: 0 }

test('材料阅读位置只持久化坐标，忽略损坏数据与不可用存储', () => {
  const values = new Map<string, string>()
  const storage: ReaderStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value) },
    removeItem: key => { values.delete(key) },
  }
  assert.equal(loadReaderPosition(storage), null)
  const enriched = { ...position, text: 'private worksheet text', file: 'private.pdf' }
  assert.equal(saveReaderPosition(storage, enriched), true)
  assert.deepEqual(loadReaderPosition(storage), position)
  assert.deepEqual(JSON.parse(values.get(READER_POSITION_KEY) ?? ''), position)
  assert.equal(saveReaderPosition(storage, { ...position, pageNumber: 0 }), false)
  assert.equal(clearReaderPosition(storage), true)
  assert.equal(loadReaderPosition(storage), null)
  values.set(READER_POSITION_KEY, '{broken')
  assert.equal(loadReaderPosition(storage), null)
  const unavailable = () => { throw new Error('storage unavailable') }
  const blocked = { getItem: unavailable, setItem: unavailable, removeItem: unavailable }
  assert.equal(loadReaderPosition(blocked), null)
  assert.equal(saveReaderPosition(blocked, position), false)
  assert.equal(clearReaderPosition(blocked), false)
})

test('按语言切句，保留问号、否定词和常见称谓', () => {
  assert.deepEqual(splitSentences('   '), [])
  assert.deepEqual(splitSentences('Dr. Chen uses two examples. Do not skip the evidence. Why?'), [
    'Dr. Chen uses two examples.', 'Do not skip the evidence.', 'Why?',
  ])
  assert.deepEqual(splitSentences('這是第一句。為什麼？', 'zh-Hant'), ['這是第一句。', '為什麼？'])
})

test('每个朗读请求在服务端长度限制内且不会拆开 Unicode 代理对', () => {
  assert.deepEqual(splitSpeech(' A   brief\n sentence. '), ['A brief sentence.'])
  const words = 'Students can compare two pieces of evidence. '.repeat(80).trim()
  const chunks = splitSpeech(words)
  assert.ok(chunks.length > 1)
  assert.ok(chunks.every(chunk => chunk.length <= MATERIAL_SPEECH_LIMIT))
  assert.equal(chunks.join(' '), words)
  const unicode = 'a'.repeat(499) + '𝄞'.repeat(300)
  const unicodeChunks = splitSpeech(unicode)
  assert.ok(unicodeChunks.every(chunk => chunk.length <= MATERIAL_SPEECH_LIMIT && !/[\uD800-\uDFFF]/u.test(chunk)))
  assert.equal(unicodeChunks.join(''), unicode)
})

test('中英混排依次绑定本地语音所需语言，保留已标注的粤语和英式英语', () => {
  assert.deepEqual(splitMaterialSpeech('请先读 English notes，再翻第 2 页。', 'en-GB'), [
    { text: '请先读', lang: 'zh-CN' },
    { text: 'English notes，', lang: 'en-GB' },
    { text: '再翻第 2 页。', lang: 'zh-CN' },
  ])
  assert.deepEqual(splitMaterialSpeech('2026 年的 school project。', 'yue-HK'), [
    { text: '2026 年的', lang: 'yue-HK' },
    { text: 'school project。', lang: 'en' },
  ])
  assert.deepEqual(splitMaterialSpeech('Dr. Chen wrote the notes.', 'en-GB'), [
    { text: 'Dr. Chen wrote the notes.', lang: 'en-GB' },
  ])
})

test('纯中文与日文汉字保持在同一种发音，空白内容无需语音', () => {
  assert.deepEqual(splitMaterialSpeech('翻閱第二頁。', 'zh-Hant-TW'), [{ text: '翻閱第二頁。', lang: 'zh-Hant-TW' }])
  assert.deepEqual(splitMaterialSpeech('日本語の本です。', 'ja-JP'), [{ text: '日本語の本です。', lang: 'ja' }])
  assert.deepEqual(splitMaterialSpeech(' \n '), [])
})

test('材料 Markdown 保留标题、换行、编号和表格，源码中的特殊字符按原文展示', () => {
  const { blocks } = parseMaterialMarkdown([
    '# 课程 1', '', '第一行  ', 'C\\+\\+ ＆ <script>原文</script>', '',
    '- 检查 \\*原文\\*  ', '  接上行', '- 继续', '', '4. 第四项', '6. 第六项', '',
    '| 周次 | 重点 |', '| --- | --- |', '| 1 | A \\| B |',
  ].join('\n'))
  assert.deepEqual(blocks.map(block => block.type), ['heading', 'paragraph', 'list', 'list', 'list', 'table'])
  const [title, paragraph, bullets, fourth, sixth, table] = blocks
  assert.equal(title.type === 'heading' && title.content.text, '课程 1')
  assert.deepEqual(paragraph.type === 'paragraph' && paragraph.lines.map(line => [line.text, line.hardBreak]), [
    ['第一行', true], ['C++ ＆ <script>原文</script>', false],
  ])
  assert.deepEqual(bullets.type === 'list' && bullets.items.map(item => item.map(line => line.text)), [['检查 *原文*', '接上行'], ['继续']])
  assert.equal(fourth.type === 'list' && fourth.start, 4)
  assert.equal(sixth.type === 'list' && sixth.start, 6)
  assert.deepEqual(table.type === 'table' && table.rows[0].map(cell => cell.text), ['1', 'A | B'])
})

test('Markdown 的朗读高亮跨越布局边界并定位重复句的当前一处', () => {
  const { blocks, comparableText } = parseMaterialMarkdown('# 课程\n\n先读第一段。\n\n- 再读一次。\n- 再读一次。')
  const sentences = splitSentences('课程 先读第一段。 • 再读一次。 • 再读一次。', 'zh-CN')
  const first = findMarkdownHighlight(comparableText, sentences, 0)
  assert.ok(first)
  const title = blocks[0]
  const list = blocks[2]
  assert.equal(title.type === 'heading' && splitMarkdownHighlight(title.content, first)[1], '课程')
  assert.equal(list.type, 'list')
  const repeated = findMarkdownHighlight(comparableText, sentences, 2)
  assert.ok(repeated)
  assert.equal(splitMarkdownHighlight(list.items[0][0], repeated)[1], '')
  assert.equal(splitMarkdownHighlight(list.items[1][0], repeated)[1], '再读一次。')

  const numbered = parseMaterialMarkdown('4. 保留原编号。')
  const numberedHighlight = findMarkdownHighlight(numbered.comparableText, ['4) 保留原编号。'], 0)
  const numberedList = numbered.blocks[0]
  assert.equal(numberedList.type === 'list' && splitMarkdownHighlight(numberedList.items[0][0], numberedHighlight)[1], '保留原编号。')
})

const pages = [
  { pageNumber: 1, status: 'ready', hasPreview: true },
  { pageNumber: 2, status: 'ready', hasPreview: true },
] as const
const ready: MaterialStatusResponse = {
  materialId, revision: 1, kind: 'pdf', status: 'ready', pageCount: 2, pages: [...pages], createdAt: '2026-12-13', expiresAt: '2026-12-20',
}
const page: MaterialPage = { ...pages[1], materialId, revision: 1, segments: [] }

test('材料客户端先建立访客身份，再用稳定请求编号上传文件并读取受授权资源', async () => {
  const requests: Array<{ path: string; init: RequestInit }> = []
  const responses = [
    Response.json({ ok: true }), Response.json(ready, { status: 202 }), Response.json(ready),
    Response.json(page), new Response('png mock', { headers: { 'Content-Type': 'image/png' } }), Response.json({ ok: true }),
  ]
  const api = createMaterialApi(async (path, init = {}) => {
    requests.push({ path: String(path), init })
    const response = responses.shift()
    assert.ok(response)
    return response
  })
  const file = new File(['%PDF-1.7'], 'worksheet.pdf', { type: 'application/pdf' })
  const userSignal = new AbortController()
  assert.deepEqual(await api.upload(file, 'same-request-id', userSignal.signal), ready)
  assert.deepEqual(await api.status(materialId), ready)
  assert.deepEqual(await api.page(materialId, 1, 2), page)
  assert.equal((await api.preview(materialId, 1, 2)).type, 'image/png')
  await api.remove(materialId)
  assert.deepEqual(requests.map(({ path, init }) => [init.method, path]), [
    ['POST', '/api/materials/access'],
    ['POST', '/api/materials'],
    ['GET', `/api/materials/${materialId}`],
    ['GET', `/api/materials/${materialId}/revisions/1/pages/2`],
    ['GET', `/api/materials/${materialId}/revisions/1/pages/2/preview`],
    ['DELETE', `/api/materials/${materialId}`],
  ])
  const upload = requests[1].init
  assert.ok(upload.body instanceof FormData)
  assert.equal(upload.body.get('requestId'), 'same-request-id')
  assert.equal(upload.body.get('file'), file)
  for (const { init } of requests) {
    const headers = new Headers(init.headers)
    assert.equal(headers.get(CLIENT_HEADER), 'web')
    assert.equal(headers.get('Content-Type'), null)
    assert.equal(init.credentials, 'same-origin')
  }
  userSignal.abort()
  assert.equal(upload.signal?.aborted, true)
})

test('材料客户端区分失效材料并拒绝错页响应', async () => {
  const unavailable = createMaterialApi(async () => Response.json({ error: { code: 'NOT_FOUND' } }, { status: 404 }))
  await assert.rejects(unavailable.status(materialId), (error: unknown) =>
    error instanceof MaterialRequestError && error.status === 404 && error.code === 'NOT_FOUND')
  const wrongPage = createMaterialApi(async () => Response.json(page))
  await assert.rejects(wrongPage.page(materialId, 1, 1), /Invalid material page/)
})

test('材料客户端接受 JPG 和 PNG，保留 OCR 的逐段可信度和原图坐标', async () => {
  const recognized: MaterialPage = {
    materialId, revision: 1, pageNumber: 1, status: 'needs_review', hasPreview: true,
    segments: [
      { segmentId: 'p1-o1', order: 1, text: 'A clear sentence.', markdown: '### A clear sentence.', lang: 'en', sourceMethod: 'ocr', quality: 'ready' },
      {
        segmentId: 'p1-o2', order: 2, text: 'An unclear sentence.', lang: 'en', sourceMethod: 'ocr',
        quality: 'needs_review', boxes: [{ x: 0.1, y: 0.2, width: 0.5, height: 0.1 }],
      },
    ],
  }
  for (const [kind, name, mime] of [
    ['jpeg', 'page.jpg', 'image/jpeg'],
    ['png', 'page.png', 'image/png'],
  ] as const) {
    const uploaded = { ...ready, kind, status: 'needs_review', pageCount: 1, pages: [
      { pageNumber: 1, status: 'needs_review', hasPreview: true },
    ] }
    const file = new File(['image content'], name, { type: mime })
    const api = createMaterialApi(async (path, init) => {
      if (String(path).endsWith('/access')) return Response.json({ ok: true })
      if (init?.method === 'POST') {
        assert.ok(init.body instanceof FormData)
        assert.equal(init.body.get('file'), file)
        return Response.json(uploaded, { status: 202 })
      }
      return Response.json(recognized)
    })
    assert.equal((await api.upload(file, 'ocr-request-id')).kind, kind)
    assert.deepEqual(await api.page(materialId, 1, 1), recognized)
  }

  const badBounds = structuredClone(recognized)
  badBounds.segments[1].boxes![0].x = -0.1
  const invalid = createMaterialApi(async () => Response.json(badBounds))
  await assert.rejects(invalid.page(materialId, 1, 1), /Invalid material page/)
})

test('材料客户端区分 PDF 总页数与已发布页', async () => {
  const processing = { ...ready, status: 'processing', pages: [pages[0]] }
  const failed = { ...processing, status: 'failed' }
  for (const state of [processing, failed, ready]) {
    const api = createMaterialApi(async () => Response.json(state))
    assert.deepEqual(await api.status(materialId), state)
  }
  for (const invalid of [
    { ...processing, pages: [pages[1]] },
    { ...processing, pageCount: 0 },
    { ...processing, status: 'ready' },
  ]) {
    const api = createMaterialApi(async () => Response.json(invalid))
    await assert.rejects(api.status(materialId), /Invalid material status/)
  }
})
