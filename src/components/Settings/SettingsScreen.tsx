/**
 * 设置面板（specs §3 F3）
 * 字号 16-27 / 背景色 / TTS 开关与语速 / 语音输入开关
 * 全部持久化（localStorage），即时生效
 */

import { useState } from 'react'
import type { PlaybackState } from '../../hooks/useTTS'
import { TextControls } from './DeviceSettings'
import { useLocale } from '../../lib/locale'
import { uiText } from '../../lib/ui-copy'
import { BACKGROUND_COLORS, type Settings } from '../../lib/store'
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

const voiceDescriptions: Record<VoiceName, string> = {
  anna: '平靜的女聲', claire: '溫暖活潑', diana: '溫柔的女聲', bella: '沉穩自信',
  alex: '平靜的男聲', benjamin: '低沉的男聲', charles: '渾厚的男聲', david: '開朗的男聲',
}

export function SettingsScreen({ settings, onChange, onBack, onPreview, playback }: Props) {
  const { t, lang } = useLocale()
  const copy = uiText(lang)
  const backgrounds = {
    macaron: t('Warm Macaron', '暖色漸層'), 'off-white': t('Off-white', '米白色'),
    blue: t('Light blue', '淺藍色'), green: t('Light green', '淺綠色'),
  }
  const statuses = { loading: t('Loading…', '載入中…'), playing: t('Playing…', '播放中…'), unavailable: t('Sample unavailable', '未能播放，請重試') }
  const state = (enabled: boolean) => enabled ? t('ON', '開啟') : t('OFF', '關閉')
  const [draft, setDraft] = useState<Settings>(settings)

  const apply = (patch: Partial<Settings>) => {
    const next = { ...draft, ...patch }
    setDraft(next)
    onChange(next)
  }

  return (
    <div className="screen">
      <div className="topbar">
        <h2 style={{ margin: 0 }}>⚙️ {t('Settings', '設定')}</h2>
        <button type="button" className="btn-secondary" onClick={onBack}>
          {copy('back')}
        </button>
      </div>

      <section className="card">
        <h3>{copy('layout')}</h3>
        <TextControls style={draft} onChange={apply} />
      </section>
      {/* 背景色 */}
      <div className="card">
        <p id="background-colour" className="background-heading">{copy('background')}</p>
        <div className="background-options" role="group" aria-labelledby="background-colour">
          {BACKGROUND_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              className={`background-option ${draft.bgColor === color ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => apply({ bgColor: color })}
              aria-pressed={draft.bgColor === color}
            >
              <span
                aria-hidden="true"
                className="background-swatch"
                style={{ background: `var(--bg-${color})` }}
              />
              <span>{backgrounds[color]}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 语音 */}
      <div className="card">
        <p style={{ margin: 0, fontWeight: 'bold' }}>{copy('voice')}</p>
        <div className="form-stack" style={{ gap: '0.8rem', marginTop: '0.6rem' }}>
          <button
            type="button"
            className={draft.ttsEnabled ? 'btn-primary' : 'btn-secondary'}
            onClick={() => apply({ ttsEnabled: !draft.ttsEnabled })}
            aria-pressed={draft.ttsEnabled}
          >
            🔊 {t('Read aloud', '朗讀')} · {state(draft.ttsEnabled)}
          </button>

          {/* 引擎选择：高品质 AI 语音 / 系统语音 */}
          <div>
            <p style={{ margin: '0 0 0.5rem', fontWeight: 'bold' }}>{copy('quality')}</p>
            <div style={{ display: 'flex', gap: '0.7rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className={draft.ttsEngine === 'cosyvoice' ? 'btn-primary' : 'btn-secondary'}
                onClick={() => apply({ ttsEngine: 'cosyvoice' })}
                aria-pressed={draft.ttsEngine === 'cosyvoice'}
              >
                ✨ {t('High quality (AI)', '高音質（人工智能）')}
              </button>
              <button
                type="button"
                className={draft.ttsEngine === 'system' ? 'btn-primary' : 'btn-secondary'}
                onClick={() => apply({ ttsEngine: 'system' })}
                aria-pressed={draft.ttsEngine === 'system'}
                title={t('Google voice, same as Google Translate', '使用 Google 翻譯的語音')}
              >
                🌐 {t('Google voice', 'Google 語音')}
              </button>
            </div>
          </div>

          {/* CosyVoice 音色选择 */}
          {draft.ttsEngine === 'cosyvoice' && (
            <div role="group" aria-labelledby="voice-style" className="voice-style-picker">
              <p id="voice-style" className="voice-style-heading">{copy('voiceStyle')}</p>
              <div className="voice-motion-setting">
                <button
                  type="button"
                  className="btn-secondary voice-motion-button"
                  onClick={() => apply({ characterMotionEnabled: !draft.characterMotionEnabled })}
                  role="switch"
                  aria-checked={draft.characterMotionEnabled}
                  aria-describedby="character-motion-help"
                >
                  {t('Character motion', '角色動作')} <span aria-hidden="true">{state(draft.characterMotionEnabled)}</span>
                </button>
                <p id="character-motion-help">{copy('motionHelp')}</p>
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
                        <span className="voice-character-description">{t(v.description, voiceDescriptions[v.key])}</span>
                      </button>
                      <button
                        type="button"
                        className="btn-secondary voice-preview-button"
                        onClick={() => onPreview(v.key)}
                        aria-label={previewActive ? t(`Stop ${v.label} sample`, '停止試聽 ' + v.label) : t(`Listen to ${v.label}`, '試聽 ' + v.label)}
                      >
                        <span aria-hidden="true">{previewActive ? '■' : '▷'}</span> {previewActive ? copy('stop') : copy('listen')}
                      </button>
                      <span role="status" className="voice-preview-status">
                        {preview && (
                          <>
                            <span className="visually-hidden">{v.label}. </span>
                            {statuses[preview.phase]}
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
              {copy('speed')} · {draft.ttsSpeed.toFixed(1)}x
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
              aria-label={copy('speed')}
              style={{ width: '100%', accentColor: 'var(--primary)' }}
            />
          </div>

          <button
            type="button"
            className={draft.voiceInputEnabled ? 'btn-primary' : 'btn-secondary'}
            onClick={() => apply({ voiceInputEnabled: !draft.voiceInputEnabled })}
            aria-pressed={draft.voiceInputEnabled}
          >
            🎤 {t('Speak my answers', '口述答案')} · {state(draft.voiceInputEnabled)}
          </button>

          {/* 识别语言 */}
          {draft.voiceInputEnabled && (
            <div>
              <p style={{ margin: '0 0 0.5rem', fontWeight: 'bold' }}>{copy('speak')}</p>
              <div style={{ display: 'flex', gap: '0.7rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={draft.asrLanguage === 'auto' ? 'btn-primary' : 'btn-secondary'}
                  onClick={() => apply({ asrLanguage: 'auto' })}
                  aria-pressed={draft.asrLanguage === 'auto'}
                  title={t('Cantonese, Chinese and English mixed', '粵語、普通話和英語混合')}
                >
                  🗣️ 粵語 + English
                </button>
                <button
                  type="button"
                  className={draft.asrLanguage === 'en' ? 'btn-primary' : 'btn-secondary'}
                  onClick={() => apply({ asrLanguage: 'en' })}
                  aria-pressed={draft.asrLanguage === 'en'}
                >
                  🇬🇧 {t('English only', '只用英語')}
                </button>
              </div>
              <p style={{ margin: '0.4rem 0 0', fontSize: '0.85rem', opacity: 0.75 }}>
                {draft.asrLanguage === 'auto'
                  ? copy('mixed')
                  : copy('english')}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
