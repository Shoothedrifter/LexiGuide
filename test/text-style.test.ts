import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadSettings } from '../src/lib/store.ts'
import * as speech from '../src/lib/tts-playback.ts'

test('device text settings clamp unsafe values and keep legacy layout preferences', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const stored = { readingLayout: 'spaced', fontSize: 800, fontFamily: 'url(https://invalid)', lineWidth: -1 }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => JSON.stringify(stored) } })
  t.after(() => original ? Object.defineProperty(globalThis, 'localStorage', original) : Reflect.deleteProperty(globalThis, 'localStorage'))
  const settings = loadSettings()
  assert.equal(settings.fontSize, 27)
  assert.equal(settings.readingLayout, 'spaced')
  assert.equal(settings.letterSpacing, 0.09)
  assert.equal(settings.lineHeight, 2.1)
  assert.equal(settings.lineWidth, 30)
  assert.equal(settings.fontFamily, 'sans')
})

test('Cantonese help rejects remote voices and Mandarin even when the device offers those first', () => {
  const voice = (lang: string, localService = true) => ({ name: 'Reader', lang, localService } as SpeechSynthesisVoice)
  const other = [voice('zh-HK', false), voice('cmn-Hans-CN'), voice('zh-TW'), voice('en-US')]
  assert.equal(typeof speech.resolveHelpAudio, 'function')
  assert.equal(speech.resolveHelpAudio('zh', other), null)
  for (const lang of ['yue-Hant-HK', 'zh_HK', 'zh-MO']) {
    const local = voice(lang)
    assert.equal(speech.resolveHelpAudio('zh', [...other, local]), local)
  }
  assert.equal(speech.resolveHelpAudio('en', other), other[3])
})

test('device preferences omit identity, answers, help policy and unsafe markup on every write', async () => {
  const { displayPreferences } = await import('../src/lib/text-style.ts')
  const settings = displayPreferences({ learner: 'a', reason: 'private', hints: 3, independent: false, marking: '<script>', fontSize: 22 })
  assert.deepEqual(settings, { fontSize: 22, readingLayout: 'standard', lineHeight: 1.6, fontWeight: 400, letterSpacing: .05, lineWidth: 66, fontFamily: 'sans', marking: 'off' })
})

test('missing UI translations report the offending key and language', async () => {
  const { missingTranslations, uiCopy } = await import('../src/lib/ui-copy.ts')
  assert.deepEqual(missingTranslations({ action: { en: 'Continue', zh: '  ' }, test: { zh: '測試' } }), ['action.zh', 'test.en'])
  assert.deepEqual(missingTranslations(uiCopy), [])
})

test('reading designer keeps five approved font choices and a non-preset size after reload', async () => {
  const { displayPreferences } = await import('../src/lib/text-style.ts')
  for (const fontFamily of ['sans', 'serif', 'mono', 'verdana', 'system']) {
    const style = displayPreferences({ fontFamily, fontSize: 19, marking: 'grammar' })
    assert.equal(style.fontFamily, fontFamily)
    assert.equal(style.fontSize, 19)
    assert.deepEqual(displayPreferences(style), style)
  }
})
