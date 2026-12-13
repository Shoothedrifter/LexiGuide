/**
 * 设置面板（specs §3 F3）
 * 字号 16-24 / 背景色 4 选 / TTS 开关与语速 / 语音输入开关
 * 全部持久化（localStorage），即时生效
 */

import { useState } from 'react'
import type { PlaybackState } from '../../hooks/useTTS'
import { DEFAULT_SETTINGS, type Settings } from '../../lib/store'
import { VOICE_OPTIONS, type VoiceName } from '../../lib/tts'
import { VOICE_CHARACTERS } from '../../lib/voice-characters'
import { VoiceCharacter } from '../VoiceCharacter/VoiceCharacter'
import './settings.css'

interface Props {
  settings: Settings
  onChange: (s: Settings) => void
  onBack: () => void
  onPreview: (voice: VoiceName) => void
  playback: PlaybackState | null
}

const BG_OPTIONS: Array<{ key: Settings['bgColor']; label: string; swatch: string }> = [
  { key: 'offwhite', label: 'Off-white', swatch: '#fafafa' },
  { key: 'cream', label: 'Cream', swatch: '#fff8e7' },
  { key: 'blue', label: 'Light blue', swatch: '#e3f2fd' },
  { key: 'green', label: 'Light green', swatch: '#e8f5e9' },
]

const PREVIEW_STATUS: Record<PlaybackState['phase'], string> = {
  loading: 'Loading…',
  playing: 'Playing…',
  unavailable: 'Sample unavailable',
}

export function SettingsScreen({ settings, onChange, onBack, onPreview, playback }: Props) {
  const [draft, setDraft] = useState<Settings>(settings)

  const apply = (patch: Partial<Settings>) => {
    const next = { ...draft, ...patch }
    setDraft(next)
    onChange(next)
  }

  return (
    <div className="screen">
      <div className="topbar">
        <h2 style={{ margin: 0 }}>⚙️ Settings</h2>
        <button type="button" className="btn-secondary" onClick={onBack}>
          ← Back
        </button>
      </div>

      {/* 字号 */}
      <div className="card">
        <label htmlFor="font" style={{ fontWeight: 'bold', display: 'block' }}>
          Text size: {draft.fontSize}px
        </label>
        <input
          id="font"
          type="range"
          min={16}
          max={24}
          step={1}
          value={draft.fontSize}
          onChange={(e) => apply({ fontSize: Number(e.target.value) })}
          aria-label="Text size in pixels"
          style={{ width: '100%', accentColor: 'var(--primary)' }}
        />
        <button
          type="button"
          className="btn-secondary"
          onClick={() => apply({ fontSize: DEFAULT_SETTINGS.fontSize })}
        >
          Reset text size
        </button>
      </div>

      {/* 背景色 */}
      <div className="card">
        <p style={{ marginTop: 0, fontWeight: 'bold', marginBlock: '0 0.6rem' }}>Background colour</p>
        <div style={{ display: 'flex', gap: '0.7rem', flexWrap: 'wrap' }}>
          {BG_OPTIONS.map((b) => (
            <button
              key={b.key}
              type="button"
              className={draft.bgColor === b.key ? 'btn-primary' : 'btn-secondary'}
              onClick={() => apply({ bgColor: b.key })}
              aria-pressed={draft.bgColor === b.key}
              style={{ flexDirection: 'column', gap: '0.3rem' }}
            >
              <span
                aria-hidden="true"
                style={{
                  display: 'inline-block',
                  width: 28, height: 28,
                  borderRadius: 6,
                  background: b.swatch,
                  border: '2px solid var(--muted)',
                }}
              />
              <span>{b.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 语音 */}
      <div className="card">
        <p style={{ margin: 0, fontWeight: 'bold' }}>Voice</p>
        <div className="form-stack" style={{ gap: '0.8rem', marginTop: '0.6rem' }}>
          <button
            type="button"
            className={draft.ttsEnabled ? 'btn-primary' : 'btn-secondary'}
            onClick={() => apply({ ttsEnabled: !draft.ttsEnabled })}
            aria-pressed={draft.ttsEnabled}
          >
            🔊 Read aloud: {draft.ttsEnabled ? 'ON' : 'OFF'}
          </button>

          {/* 引擎选择：高品质 AI 语音 / 系统语音 */}
          <div>
            <p style={{ margin: '0 0 0.5rem', fontWeight: 'bold' }}>Voice quality</p>
            <div style={{ display: 'flex', gap: '0.7rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className={draft.ttsEngine === 'cosyvoice' ? 'btn-primary' : 'btn-secondary'}
                onClick={() => apply({ ttsEngine: 'cosyvoice' })}
                aria-pressed={draft.ttsEngine === 'cosyvoice'}
              >
                ✨ High quality (AI)
              </button>
              <button
                type="button"
                className={draft.ttsEngine === 'system' ? 'btn-primary' : 'btn-secondary'}
                onClick={() => apply({ ttsEngine: 'system' })}
                aria-pressed={draft.ttsEngine === 'system'}
                title="Google voice, same as Google Translate"
              >
                🌐 Google voice
              </button>
            </div>
          </div>

          {/* CosyVoice 音色选择 */}
          {draft.ttsEngine === 'cosyvoice' && (
            <div role="group" aria-labelledby="voice-style" className="voice-style-picker">
              <p id="voice-style" className="voice-style-heading">Voice style</p>
              <div className="voice-motion-setting">
                <button
                  type="button"
                  className="btn-secondary voice-motion-button"
                  onClick={() => apply({ characterMotionEnabled: !draft.characterMotionEnabled })}
                  role="switch"
                  aria-checked={draft.characterMotionEnabled}
                  aria-describedby="character-motion-help"
                >
                  Character motion <span aria-hidden="true">{draft.characterMotionEnabled ? 'On' : 'Off'}</span>
                </button>
                <p id="character-motion-help">One small movement when the voice starts.</p>
              </div>
              <div className="voice-character-options">
                {VOICE_OPTIONS.map((v) => {
                  const selected = draft.ttsVoice === v.key
                  const preview = playback?.target.kind === 'preview' && playback.target.id === v.key
                    ? playback
                    : null
                  const previewActive = preview?.phase === 'playing' || preview?.phase === 'loading'

                  return (
                    <div key={v.key} className="voice-character-option" data-selected={selected}>
                      <button
                        type="button"
                        className="voice-character-select"
                        onClick={() => apply({ ttsVoice: v.key })}
                        aria-pressed={selected}
                      >
                        <span className="voice-character-art" style={{ backgroundColor: VOICE_CHARACTERS[v.key].backdrop }}>
                          <VoiceCharacter
                            voice={v.key}
                            className="voice-settings-portrait"
                            motionEnabled={draft.characterMotionEnabled}
                            playbackId={preview?.phase === 'playing' ? preview.requestId : null}
                          />
                        </span>
                        <span className="voice-character-name">
                          {v.label}
                          {selected && <span aria-hidden="true">✓</span>}
                        </span>
                        <span className="voice-character-description">{v.description}</span>
                      </button>
                      <button
                        type="button"
                        className="btn-secondary voice-preview-button"
                        onClick={() => onPreview(v.key)}
                        aria-label={previewActive ? `Stop ${v.label} sample` : `Listen to ${v.label}`}
                      >
                        <span aria-hidden="true">{previewActive ? '■' : '▷'}</span> {previewActive ? 'Stop' : 'Listen'}
                      </button>
                      <span role="status" className="voice-preview-status">
                        {preview && (
                          <>
                            <span className="visually-hidden">{v.label}. </span>
                            {PREVIEW_STATUS[preview.phase]}
                          </>
                        )}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          <div>
            <label htmlFor="rate" style={{ fontWeight: 'bold', display: 'block' }}>
              Reading speed: {draft.ttsSpeed.toFixed(1)}x
            </label>
            <input
              id="rate"
              type="range"
              min={0.8}
              max={1.2}
              step={0.1}
              value={draft.ttsSpeed}
              disabled={!draft.ttsEnabled}
              onChange={(e) => apply({ ttsSpeed: Number(e.target.value) })}
              aria-label="Reading speed"
              style={{ width: '100%', accentColor: 'var(--primary)' }}
            />
          </div>

          <button
            type="button"
            className={draft.voiceInputEnabled ? 'btn-primary' : 'btn-secondary'}
            onClick={() => apply({ voiceInputEnabled: !draft.voiceInputEnabled })}
            aria-pressed={draft.voiceInputEnabled}
          >
            🎤 Speak my answers: {draft.voiceInputEnabled ? 'ON' : 'OFF'}
          </button>

          {/* 识别语言 */}
          {draft.voiceInputEnabled && (
            <div>
              <p style={{ margin: '0 0 0.5rem', fontWeight: 'bold' }}>I speak…</p>
              <div style={{ display: 'flex', gap: '0.7rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={draft.asrLanguage === 'auto' ? 'btn-primary' : 'btn-secondary'}
                  onClick={() => apply({ asrLanguage: 'auto' })}
                  aria-pressed={draft.asrLanguage === 'auto'}
                  title="Cantonese, Chinese and English mixed"
                >
                  🗣️ 粵語 + English
                </button>
                <button
                  type="button"
                  className={draft.asrLanguage === 'en' ? 'btn-primary' : 'btn-secondary'}
                  onClick={() => apply({ asrLanguage: 'en' })}
                  aria-pressed={draft.asrLanguage === 'en'}
                >
                  🇬🇧 English only
                </button>
              </div>
              <p style={{ margin: '0.4rem 0 0', fontSize: '0.85rem', opacity: 0.75 }}>
                {draft.asrLanguage === 'auto'
                  ? 'You can mix Cantonese, Chinese and English freely.'
                  : 'Best punctuation and accuracy for pure English answers.'}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
