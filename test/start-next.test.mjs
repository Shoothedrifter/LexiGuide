import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRuntime } from '../server/index.ts'
import { clientHeaders } from '../shared/client-headers.ts'
import { randomUUID } from 'node:crypto'

test('新服务无密钥开发启动，模板开场可持久化且无需dist', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lexiguide-runtime-'))
  const app = await createRuntime({ mode: 'development', apiKey: undefined, dataDir: dir, port: 0, host: '127.0.0.1', log: () => {} })
  try {
    const body = { requestId: randomUUID(), studentRef: 'stu-test', goalType: 'reading', goalText: 'Understand the story', taskId: 'reading-01', confidenceBefore: 3 }
    const res = await fetch(`${app.url}/api/sessions`, { method: 'POST', headers: clientHeaders(true), body: JSON.stringify(body) })
    assert.equal(res.status, 200)
    const data = await res.json()
    assert.equal(data.session.source, 'fallback')
    assert.equal(data.session.version, 1)
  } finally { await app.close(); await rm(dir, { recursive: true, force: true }) }
})
