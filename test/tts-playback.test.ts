import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { createPlaybackController, type PlaybackRequest, type PlaybackState, type TTSOptions } from '../src/lib/tts-playback.ts'

const options: TTSOptions = { enabled: true, engine: 'cosyvoice', voice: 'anna', rate: 1 }
const message = (id: string): PlaybackRequest => ({ target: { kind: 'message', id }, text: 'What makes you think that?' })
const flush = () => new Promise<void>((resolve) => setImmediate(resolve))

function playbackFixture(t: TestContext) {
  const audioElements: FakeAudio[] = []
  const utterances: FakeUtterance[] = []
  const revokedUrls: string[] = []
  const changes: Array<PlaybackState | null> = []
  let cancellations = 0
  let playError: DOMException | undefined
  class FakeAudio {
    onplaying: (() => void) | null = null
    onended: (() => void) | null = null
    onpause: (() => void) | null = null
    onerror: (() => void) | null = null
    paused = false
    readonly url: string
    constructor(url: string) {
      this.url = url
      audioElements.push(this)
    }
    play() { return playError ? Promise.reject(playError) : Promise.resolve() }
    pause() { this.paused = true }
    load() {}
    removeAttribute() {}
  }
  class FakeUtterance {
    onstart: (() => void) | null = null
    onend: (() => void) | null = null
    onerror: (() => void) | null = null
  }
  const globals = {
    Audio: FakeAudio,
    SpeechSynthesisUtterance: FakeUtterance,
    window: {
      setTimeout: (callback: () => void, delay: number) => setTimeout(callback, delay),
      clearTimeout: (timer: ReturnType<typeof setTimeout>) => clearTimeout(timer),
      speechSynthesis: {
        getVoices: () => [{ name: 'Google US English', lang: 'en-US' }],
        speak: (utterance: FakeUtterance) => utterances.push(utterance),
        cancel: () => { cancellations += 1 },
      },
    },
  }
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous)
      else Reflect.deleteProperty(globalThis, key)
    })
  }
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(URL, 'revokeObjectURL', (url: string) => revokedUrls.push(url))
  const controller = createPlaybackController((state) => changes.push(state))
  return {
    controller, audioElements, utterances, changes, revokedUrls,
    get cancellations() { return cancellations },
    rejectPlayback(error?: DOMException) { playError = error },
  }
}

test('同文的不同消息各有目标，实际播放才进入 playing，迟到响应不能覆盖新消息', async (t) => {
  const f = playbackFixture(t)
  type AudioResponse = Pick<Response, 'ok' | 'blob'>
  const requests: Array<{ signal: AbortSignal | undefined; respond: (value: AudioResponse) => void }> = []
  t.mock.method(globalThis, 'fetch', (_url: string, init: RequestInit) => {
    return new Promise<AudioResponse>((respond) => requests.push({ signal: init.signal ?? undefined, respond }))
  })
  f.controller.play(message('first'), options, 500)
  t.mock.timers.tick(500)
  f.controller.play(message('second'), options)
  assert.equal(requests[0].signal?.aborted, true)

  requests[1].respond({ ok: true, blob: async () => new Blob(['second']) })
  await flush()
  assert.equal(f.changes.at(-1)?.phase, 'loading')
  const [audio] = f.audioElements
  audio.onplaying?.()
  const playing = f.changes.at(-1)
  assert.equal(playing?.phase, 'playing')
  assert.deepEqual(playing?.target, { kind: 'message', id: 'second' })
  audio.onplaying?.()
  assert.equal(f.changes.at(-1), playing)

  requests[0].respond({ ok: true, blob: async () => new Blob(['first']) })
  await flush()
  assert.equal(f.audioElements.length, 1)
  assert.equal(f.changes.at(-1), playing)
  audio.onended?.()
  assert.equal(f.changes.at(-1), null)
  assert.deepEqual(f.revokedUrls, [audio.url])
})

test('停止会取消自动和重试计时，Google 降级由实际 start 事件更新', async (t) => {
  const f = playbackFixture(t)
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }))
  f.controller.play(message('scheduled'), options, 500)
  f.controller.stop()
  t.mock.timers.tick(500)
  assert.equal(fetchMock.mock.callCount(), 0)

  f.controller.play(message('retry'), options)
  await flush()
  f.controller.stop()
  t.mock.timers.tick(800)
  assert.equal(fetchMock.mock.callCount(), 1)

  f.controller.play(message('fallback'), options)
  await flush()
  t.mock.timers.tick(800)
  await flush()
  assert.equal(fetchMock.mock.callCount(), 3)
  assert.equal(f.changes.at(-1)?.phase, 'loading')
  const [utterance] = f.utterances
  utterance.onstart?.()
  assert.equal(f.changes.at(-1)?.channel, 'google')
  assert.equal(f.changes.at(-1)?.phase, 'playing')
  const lateEnd = utterance.onend
  f.controller.stop()
  assert.equal(f.cancellations, 1)
  f.controller.play(message('latest'), options, 500)
  lateEnd?.()
  assert.equal(f.changes.at(-1)?.target.id, 'latest')
  f.controller.stop()
})

test('试听在关闭朗读时仍可手动发起，被浏览器拦截后不会触发角色或降级音色', async (t) => {
  const f = playbackFixture(t)
  const fetchMock = t.mock.method(globalThis, 'fetch')
  f.rejectPlayback(new DOMException('Autoplay blocked', 'NotAllowedError'))
  const preview: PlaybackRequest = {
    target: { kind: 'preview', id: 'benjamin' },
    text: 'What makes you think that?',
    voice: 'benjamin',
    sampleUrl: '/benjamin.mp3',
  }
  f.controller.play(preview, { ...options, enabled: false })
  assert.equal(f.audioElements.length, 1)
  assert.equal(f.changes.at(-1)?.phase, 'loading')
  await flush()
  assert.equal(f.changes.at(-1)?.phase, 'unavailable')
  assert.equal(f.changes.at(-1)?.voice, 'benjamin')
  assert.equal(f.utterances.length, 0)
  assert.equal(fetchMock.mock.callCount(), 0)
  assert.equal(f.audioElements[0].paused, true)

  f.rejectPlayback()
  f.controller.play(preview, { ...options, enabled: false })
  const audio = f.audioElements[1]
  audio.onplaying?.()
  assert.equal(f.changes.at(-1)?.channel, 'sample')
  assert.equal(f.changes.at(-1)?.phase, 'playing')
  audio.onended?.()
  assert.equal(f.changes.at(-1), null)
})
