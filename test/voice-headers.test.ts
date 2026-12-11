import { test } from 'node:test'
import assert from 'node:assert/strict'
import { synthesize } from '../src/lib/tts.ts'
import { transcribe } from '../src/lib/asr.ts'

test('TTS 补公共头并保持原音色与音频格式', async (t) => {
  const old = globalThis.fetch
  t.after(() => { globalThis.fetch = old })
  let init: RequestInit | undefined
  globalThis.fetch = async (_url, options) => { init = options; return new Response(new Blob(['mp3'])) }
  await synthesize('What do you think?', 'anna', 1)
  assert.equal(new Headers(init?.headers).get('X-LexiGuide-Client'), 'web')
  assert.equal(JSON.parse(String(init?.body)).voice, 'FunAudioLLM/CosyVoice2-0.5B:anna')
})
test('ASR 只补公共头，不手设 multipart Content-Type', async (t) => {
  const old = globalThis.fetch
  t.after(() => { globalThis.fetch = old })
  let init: RequestInit | undefined
  globalThis.fetch = async (_url, options) => { init = options; return Response.json({ text: 'A new city' }) }
  assert.equal(await transcribe(new Blob(['voice']), 'auto'), 'A new city')
  assert.equal(new Headers(init?.headers).get('X-LexiGuide-Client'), 'web')
  assert.equal(new Headers(init?.headers).has('Content-Type'), false)
  assert.ok(init?.body instanceof FormData)
  assert.equal(init.body.get('model'), 'Qwen/Qwen3-ASR-1.7B')
})
