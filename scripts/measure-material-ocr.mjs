import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { cpus, tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { clientHeaders } from '../shared/client-headers.ts'
import { startApp } from '../server/app.ts'
import { loadConfig } from '../server/config.ts'
import { createMaterialRuntime } from '../server/materials/runtime.ts'
import { splitSentences } from '../src/lib/material-reader.ts'
import { makeDefocusedPng, makeOcrFixtures, passages } from '../test/material-ocr-fixture.ts'
import { makeReadingPdf, printedPages } from '../test/material-pdf-fixture.ts'

const repetitions = Number(process.argv[2] ?? 5)
assert.ok(Number.isInteger(repetitions) && repetitions >= 1 && repetitions <= 20,
  'Usage: node scripts/measure-material-ocr.mjs [repetitions 1..20]')

const origin = 'http://localhost:5273'
const materialPath = '/api/materials'
const pollMs = 30
const deadlineMs = 20000
const fixtures = makeOcrFixtures()
const png = ['Reading homework', passages.png, 'Read the story again.']
const jpeg = ['Homework notes', passages.jpeg, 'Read the opening paragraph again.']
const scan = ['Class worksheet', passages.scan, 'Underline the first two details.']
const damaged = ['Practice notes', 'Read 2 lines. Do not skip.', 'The pencil is beside the book.']
const cases = [
  { name: 'text.pdf', bytes: makeReadingPdf(), expected: printedPages, methods: ['pdf', 'pdf'], critical: [printedPages[0][1], printedPages[1][2]] },
  { name: 'scanned.pdf', expected: [scan], methods: ['ocr'], critical: [passages.scan] },
  { name: 'mixed.pdf', expected: [[passages.text], scan], methods: ['pdf', 'ocr'], critical: [passages.text, passages.scan] },
  { name: 'homework.jpg', expected: [jpeg], methods: ['ocr'], critical: [passages.jpeg] },
  { name: 'rotated.jpg', expected: [jpeg], methods: ['ocr'], critical: [passages.jpeg] },
  { name: 'worksheet.png', expected: [png], methods: ['ocr'], critical: [passages.png] },
  { name: 'defocused.png', bytes: await makeDefocusedPng(),
    expected: [png], methods: ['ocr'], critical: [passages.png], expectedReview: true },
  { name: 'low-confidence.png', expected: [damaged], methods: ['ocr'], critical: [damaged[1]], expectedReview: true },
  { name: 'blank.png', expected: [[]], methods: [], critical: [], expectedReview: true },
]

const normalize = text => text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim()

function editDistance(reference, sample) {
  const expected = Array.from(reference)
  const actual = Array.from(sample)
  let prior = Array.from({ length: actual.length + 1 }, (_, i) => i)
  for (const [i, character] of expected.entries()) {
    const row = [i + 1]
    for (const [j, value] of actual.entries()) {
      row.push(Math.min(prior[j + 1] + 1, row[j] + 1, prior[j] + Number(value !== character)))
    }
    prior = row
  }
  return prior.at(-1)
}

function distribution(values) {
  const sorted = values.filter(value => value !== null).sort((a, b) => a - b)
  if (!sorted.length) return { n: 0, p50: null, p95: null }
  const at = percentile => Math.round(sorted[Math.ceil(sorted.length * percentile) - 1])
  return { n: sorted.length, p50: at(0.50), p95: at(0.95) }
}

function score(definition, pages) {
  let edits = 0
  let characters = 0
  let completeOrder = true
  let correctRoute = true
  const critical = []
  const quality = []
  for (const [index, expected] of definition.expected.entries()) {
    const page = pages.get(index + 1)
    assert.ok(page, definition.name + ' did not publish page ' + (index + 1))
    const reference = normalize(expected.join(' '))
    const text = normalize(page.segments.map(segment => segment.text).join(' '))
    edits += editDistance(reference, text)
    characters += Array.from(reference).length
    let offset = 0
    for (const line of expected) {
      const key = normalize(line)
      const match = text.indexOf(key, offset)
      if (match < 0) completeOrder = false
      else offset = match + key.length
    }
    if (definition.methods[index]) {
      correctRoute &&= page.segments.length > 0 && page.segments.every(segment => segment.sourceMethod === definition.methods[index])
    }
    if (definition.critical[index]) {
      const target = normalize(definition.critical[index])
      critical.push({
        exact: text.includes(target),
        readable: page.segments.some(segment => segment.quality === 'ready' && normalize(segment.text).includes(target)),
      })
    }
    quality.push({ pageNumber: page.pageNumber, status: page.status, ready: page.segments.filter(segment => segment.quality === 'ready').length,
      needsReview: page.segments.filter(segment => segment.quality === 'needs_review').length })
  }
  return { edits, characters, completeOrder, correctRoute, critical, quality,
    reviewDetected: quality.some(page => page.status === 'needs_review' || page.needsReview > 0) }
}

const base = loadConfig({})
const executable = process.env.TESSERACT_PATH?.trim() || base.tesseractPath
const languageCheck = spawnSync(executable, ['--list-langs'], { encoding: 'utf8', timeout: 3000 })
assert.ok(languageCheck.status === 0 && /^eng[ \t\r]*$/m.test(languageCheck.stdout), 'Tesseract with English data is required')

const dataDir = await mkdtemp(join(tmpdir(), 'lexiguide-ocr-bench-'))
let runtime
let app
try {
  runtime = await createMaterialRuntime({ ...base, mode: 'development', materialOrigin: origin, dataDir, tesseractPath: executable }, () => {})
  // Fine-grained status polling is isolated to this benchmark.
  app = await startApp({ host: '127.0.0.1', port: 0, materials: runtime,
    limits: { global: 60000, ip: 60000, materialRead: 60000, materialUpload: 1000 },
  })
  const request = (path, method = 'GET', cookie, body) => fetch(app.url + path, {
    method, body, signal: AbortSignal.timeout(deadlineMs),
    headers: { ...clientHeaders(), ...(method === 'GET' ? {} : { Origin: origin }), ...(cookie ? { Cookie: cookie } : {}) },
  })
  const access = await request(materialPath + '/access', 'POST')
  assert.equal(access.status, 200)
  const cookie = access.headers.get('set-cookie').split(';', 1)[0]
  await access.json()

  async function measure(definition) {
    const name = definition.name
    const type = name.endsWith('.pdf') ? 'application/pdf' : name.endsWith('.jpg') ? 'image/jpeg' : 'image/png'
    const form = new FormData()
    form.set('requestId', randomUUID())
    form.set('file', new Blob([definition.bytes ?? fixtures[name]], { type }), name)
    const start = performance.now()
    const uploaded = await request(materialPath, 'POST', cookie, form)
    const acknowledged = performance.now()
    assert.equal(uploaded.status, 202)
    const queued = await uploaded.json()
    const path = materialPath + '/' + queued.materialId
    const pages = new Map()
    let firstReadable = null
    let firstConfirmed = null
    let documentReady = null
    for (const end = acknowledged + deadlineMs; performance.now() < end; await delay(pollMs)) {
      const response = await request(path, 'GET', cookie)
      assert.equal(response.status, 200)
      const status = await response.json()
      const finished = status.status !== 'queued' && status.status !== 'processing'
      if (finished && documentReady === null) documentReady = performance.now()
      for (const { pageNumber } of status.pages) {
        if (pages.has(pageNumber)) continue
        const pageResponse = await request([path, 'revisions', status.revision, 'pages', pageNumber].join('/'), 'GET', cookie)
        assert.equal(pageResponse.status, 200)
        const page = await pageResponse.json()
        pages.set(pageNumber, page)
        const candidates = page.segments.filter(segment => segment.quality === 'ready'
          && splitSentences(segment.text, segment.lang).length > 0)
        if (firstReadable === null && candidates.length) firstReadable = performance.now()
        const critical = definition.critical[pageNumber - 1]
        if (firstConfirmed === null && critical && candidates.some(segment => normalize(segment.text).includes(normalize(critical)))) firstConfirmed = performance.now()
      }
      if (finished) break
    }
    assert.notEqual(documentReady, null, name)
    const relative = (time, marker) => time === null ? null : time - marker
    return {
      ...score(definition, pages), uploadedMs: acknowledged - start,
      firstReadableFromAckMs: relative(firstReadable, acknowledged),
      firstReadableFromUploadMs: relative(firstReadable, start),
      firstConfirmedFromAckMs: relative(firstConfirmed, acknowledged),
      documentFromAckMs: relative(documentReady, acknowledged),
    }
  }

  const runs = new Map(cases.map(definition => [definition.name, []]))
  for (let repeat = 0; repeat < repetitions; repeat++) {
    for (const definition of cases) runs.get(definition.name).push(await measure(definition))
  }

  const version = spawnSync(executable, ['--version'], { encoding: 'utf8', timeout: 3000 })
  const records = cases.map(definition => {
    const samples = runs.get(definition.name)
    const characterEdits = samples.reduce((sum, item) => sum + item.edits, 0)
    const referenceCharacters = samples.reduce((sum, item) => sum + item.characters, 0)
    const critical = samples.flatMap(item => item.critical)
    return {
      case: definition.name, expectedReview: definition.expectedReview === true, attempts: repetitions,
      referenceCharacters, characterEdits,
      normalizedCER: referenceCharacters ? characterEdits / referenceCharacters : null,
      completeOrderMatches: samples.filter(item => item.completeOrder).length,
      correctRoutes: samples.filter(item => item.correctRoute).length,
      reviewDetected: samples.filter(item => item.reviewDetected).length,
      criticalExact: critical.filter(item => item.exact).length,
      criticalReadable: critical.filter(item => item.readable).length,
      criticalChecks: critical.length,
      uploadedMs: distribution(samples.map(item => item.uploadedMs)),
      firstReadableFromAckMs: distribution(samples.map(item => item.firstReadableFromAckMs)),
      firstReadableFromUploadMs: distribution(samples.map(item => item.firstReadableFromUploadMs)),
      firstConfirmedFromAckMs: distribution(samples.map(item => item.firstConfirmedFromAckMs)),
      documentFromAckMs: distribution(samples.map(item => item.documentFromAckMs)),
      pageQuality: samples[0].quality,
    }
  })
  console.log(JSON.stringify({
    environment: { platform: process.platform, arch: process.arch, cpu: cpus()[0]?.model,
      node: process.version, engine: version.stdout?.split('\n')[0] },
    method: { repetitions, pollMs, concurrency: 1, nearestRank: true,
      cerNormalization: 'NFKC, lowercase and collapsed spaces; punctuation retained',
      firstReadable: 'first published ready passage with at least one sentence',
      firstConfirmed: 'first published ready passage with intact expected worksheet text',
      scope: 'local material HTTP API, without browser, TTS or model' },
    records,
  }, null, 2))
} finally {
  await Promise.all([app?.close(), runtime?.service.close()])
  await rm(dataDir, { recursive: true, force: true })
}
