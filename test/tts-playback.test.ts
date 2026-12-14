import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { createPlaybackController, type PlaybackOutcome, type PlaybackRequest, type PlaybackState, type TTSOptions } from '../src/lib/tts-playback.ts'

const options: TTSOptions = { enabled: true, engine: 'cosyvoice', voice: 'anna', rate: 1 }
const message = (id: string): PlaybackRequest => ({ target: { kind: 'message', id }, text: 'What makes you think that?' })
const flush = () => new Promise<void>((resolve) => setImmediate(resolve))

function playbackFixture(t: TestContext) {
  const audioElements: FakeAudio[] = []
  const utterances: FakeUtterance[] = []
  const revokedUrls: string[] = []
  const changes: Array<PlaybackState | null> = []
  type Voice = Pick<SpeechSynthesisVoice, 'name' | 'lang' | 'localService'> & Partial<Pick<SpeechSynthesisVoice, 'default' | 'voiceURI'>>
  let voices: Voice[] = [{ name: 'Google US English', lang: 'en-US', localService: false }]
  let cancellations = 0
  let playError: DOMException | undefined
  class FakeAudio {
    onplaying: (() => void) | null = null
    onended: (() => void) | null = null
    onpause: (() => void) | null = null
    onerror: (() => void) | null = null
    paused = false
    ended = false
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
    voice: Voice | null = null
    lang = ''
    readonly text: string
    constructor(text: string) {
      this.text = text
    }
  }
  const globals = {
    Audio: FakeAudio,
    SpeechSynthesisUtterance: FakeUtterance,
    window: {
      setTimeout: (callback: () => void, delay: number) => setTimeout(callback, delay),
      clearTimeout: (timer: ReturnType<typeof setTimeout>) => clearTimeout(timer),
      speechSynthesis: {
        getVoices: () => voices,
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
    setVoices(list: Voice[]) { voices = list },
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

test('材料朗读选择本机英语语音，自然结束可启动下一句，停止后忽略迟到的完成事件', (t) => {
  const f = playbackFixture(t)
  const fetchMock = t.mock.method(globalThis, 'fetch')
  const localEnglish = { name: 'Local English', lang: 'en-GB', localService: true }
  f.setVoices([
    { name: 'Google US English', lang: 'en-US', localService: false },
    { name: 'Local Chinese', lang: 'zh-HK', localService: true },
    localEnglish,
  ])
  const outcomes: PlaybackOutcome[] = []
  const read = (id: string, text: string, onFinish: (outcome: PlaybackOutcome) => void) => {
    f.controller.play({ target: { kind: 'material', id }, text, localSpeechOnly: true, onFinish }, options)
  }
  read('first', 'The girl opens her book.', (outcome) => {
    outcomes.push(outcome)
    if (outcome === 'ended') read('second', 'Then she finds the worksheet.', ended => outcomes.push(ended))
  })
  const [first] = f.utterances
  assert.equal(first.voice, localEnglish)
  first.onstart?.()
  assert.equal(f.changes.at(-1)?.channel, 'local')
  first.onend?.()
  const second = f.utterances[1]
  assert.equal(second.text, 'Then she finds the worksheet.')
  assert.equal(f.changes.at(-1)?.target.id, 'second')

  const lateEnd = second.onend
  f.controller.stop()
  lateEnd?.()
  assert.deepEqual(outcomes, ['ended', 'stopped'])
  assert.equal(f.changes.at(-1), null)
  assert.equal(f.cancellations, 1)
  assert.equal(fetchMock.mock.callCount(), 0)
})

test('缺少本机英语音色时材料朗读反馈不可用，保留远程音色与语音 API 隔离', (t) => {
  const f = playbackFixture(t)
  const fetchMock = t.mock.method(globalThis, 'fetch')
  const outcomes: PlaybackOutcome[] = []
  f.controller.play({
    target: { kind: 'material', id: 'page-2' }, text: 'This is uploaded text.', localSpeechOnly: true,
    onFinish: outcome => outcomes.push(outcome),
  }, options)
  assert.equal(f.changes.at(-1)?.phase, 'unavailable')
  assert.deepEqual(outcomes, ['unavailable'])
  assert.equal(f.utterances.length, 0)
  assert.equal(fetchMock.mock.callCount(), 0)
})

test('材料朗读按语言选择本机音色，名称匹配只在相同语言内生效', (t) => {
  const f = playbackFixture(t)
  const fetchMock = t.mock.method(globalThis, 'fetch')
  const cantonese = { name: 'Hong Kong (Enhanced)', lang: 'zh_HK', localService: true }
  f.setVoices([
    { name: 'Alex (Premium)', lang: 'en-US', localService: true },
    { name: 'Mandarin (Premium)', lang: 'zh-TW', localService: true },
    { name: 'Cantonese (Natural)', lang: 'yue-HK', localService: false },
    cantonese,
  ])
  f.controller.play({
    target: { kind: 'material', id: 'chinese' }, text: '今日上堂。',
    localSpeechOnly: true, lang: 'yue-HK',
  }, { ...options, voice: 'alex' })
  assert.equal(f.utterances[0].voice, cantonese)
  assert.equal(f.utterances[0].lang, 'zh-HK')
  f.utterances[0].onend?.()
  assert.equal(fetchMock.mock.callCount(), 0)

  const outcomes: PlaybackOutcome[] = []
  f.setVoices([
    { name: 'Samantha', lang: 'en-US', localService: true },
    { name: 'Mandarin', lang: 'zh-CN', localService: true },
    { name: 'Cantonese (Premium)', lang: 'zh-HK', localService: false },
  ])
  f.controller.play({
    target: { kind: 'material', id: 'chinese' }, text: '今日上堂。',
    localSpeechOnly: true, lang: 'zh-HK', onFinish: outcome => outcomes.push(outcome),
  }, options)
  assert.deepEqual(outcomes, ['unavailable'])
  assert.equal(f.utterances.length, 1)
  assert.equal(fetchMock.mock.callCount(), 0)
})

test('材料朗读跳过特效音色并优先匹配已选音色、质量标签或系统默认', (t) => {
  const f = playbackFixture(t)
  const fred = { name: 'Fred', lang: 'en-US', localService: true }
  const samantha = { name: 'Samantha', lang: 'en-US', localService: true }
  const alex = { name: 'Alex (Enhanced)', lang: 'en-US', localService: true }
  const sarah = { name: 'Sarah (Premium)', lang: 'en-US', localService: true }
  const effects = { name: 'Albert', lang: 'en-US', localService: true, default: true }
  const normalDefault = { name: 'System default', lang: 'en-US', localService: true, default: true }
  const request = { target: { kind: 'material' as const, id: 'page' }, text: 'Listen again.', localSpeechOnly: true }

  f.setVoices([effects, fred, samantha])
  f.controller.play(request, options)
  assert.equal(f.utterances.at(-1)?.voice, samantha)

  f.setVoices([effects, fred, samantha, normalDefault])
  f.controller.play(request, options)
  assert.equal(f.utterances.at(-1)?.voice, normalDefault)

  f.setVoices([effects, normalDefault, alex, sarah])
  f.controller.play(request, options)
  assert.equal(f.utterances.at(-1)?.voice, sarah)
  f.controller.play(request, { ...options, voice: 'alex' })
  assert.equal(f.utterances.at(-1)?.voice, alex)

  f.setVoices([effects, { name: 'Bells (English US)', lang: 'en-US', localService: true }])
  f.controller.play(request, options)
  assert.equal(f.changes.at(-1)?.phase, 'unavailable')
  assert.equal(f.utterances.length, 4)
})

test('音频正常结束前触发 pause 仍报告自然结束，换句取消旧请求，仅通知一次', async (t) => {
  const f = playbackFixture(t)
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, blob: async () => new Blob(['audio']) }))
  const outcomes: PlaybackOutcome[] = []
  function play(id: string) {
    f.controller.play({
      target: { kind: 'material', id }, text: 'Read the sentence.',
      onFinish: outcome => outcomes.push(outcome),
    }, options)
  }

  play('first')
  await flush()
  const [first] = f.audioElements
  first.onplaying?.()
  first.ended = true
  first.onpause?.()
  assert.deepEqual(outcomes, [])
  first.onended?.()
  assert.deepEqual(outcomes, ['ended'])

  play('second')
  await flush()
  const lateEnd = f.audioElements[1].onended
  play('third')
  lateEnd?.()
  assert.deepEqual(outcomes, ['ended', 'stopped'])
  assert.equal(f.changes.at(-1)?.target.id, 'third')
  f.controller.stop()
  assert.deepEqual(outcomes, ['ended', 'stopped', 'stopped'])
})
