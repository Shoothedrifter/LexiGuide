/**
 * 设置面板（specs §3 F3）
 * 字号 16-27 / 背景色 / TTS 开关与语速 / 语音输入开关
 * 全部持久化（localStorage），即时生效
 */

import type { PlaybackState } from '../../hooks/useTTS'
import { cityLesson } from '../../lib/reading-lessons'
import { defaultStyle, fonts, layoutPreset, READER_FONTS, type TextStyle } from '../../lib/text-style'
import { PageLink } from '../Student/StudentNav'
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
  const apply = (patch: Partial<Settings>) => onChange({ ...settings, ...patch })

  const presets: [string, TextStyle][] = [
    [t('Default', '預設'), defaultStyle],
    [t('Airy', '寬鬆'), { ...defaultStyle, ...layoutPreset('spaced') }],
    [t('Book', '書本'), { ...defaultStyle, fontFamily: 'serif', lineHeight: 1.8, letterSpacing: .02 }],
    [t('Strong', '粗體'), { ...defaultStyle, fontWeight: 700 }],
    [copy('short-lines'), { ...defaultStyle, ...layoutPreset('short-lines') }],
  ]
  return (
    <main className="screen reading-settings">
      <div className="topbar">
        <button type="button" className="settings-return" onClick={onBack}>{copy('back')}</button>
        <h1>{t('Make the words yours', '設計適合你的閱讀排版')}</h1>
        <p>{t('Try a layout and adjust the text. Changes apply as you go.', '先選一種排版，再調整文字。更改會即時套用。')}</p>
        <PageLink className="compare-layouts" href="#me/fit">{t('Compare three layouts', '比較三種排版')}</PageLink>
      </div>
      <div className="layout-designer">
        <section className="settings-preview" aria-label={t('Live preview', '即時預覽')} lang="en">
          <h2>{cityLesson.title}</h2>
          <p className="reading-sample">{cityLesson.content.split('\n')[0]}<span>{'\n' + cityLesson.content.split('\n').slice(1).join('\n')}</span></p>
        </section>
        <section className="settings-controls">
          <h2>{t('Start from', '從預設樣式開始')}</h2>
          <div className="layout-options">{presets.map(([label, preset]) =>
            <button type="button" key={label} onClick={() => apply({ ...preset, fontSize: settings.fontSize })}
              aria-pressed={Object.keys(preset).every(k => k === 'fontSize' || settings[k as keyof TextStyle] === preset[k as keyof TextStyle])}>
              {label}</button>)}</div>
          <TextControls style={settings} onChange={apply} sample={false} />
          <details className="settings-extra"><summary>{t('Compare font samples', '比較字體樣本')}</summary>
          <div className="layout-fonts">
            {READER_FONTS.map(font => <button type="button" key={font} style={{ fontFamily: fonts[font] }}
              aria-pressed={settings.fontFamily === font} onClick={() => apply({ fontFamily: font })}>
              {copy(font)} <span lang="en">· A New City</span>
            </button>)}
          </div>
          </details>
        </section>
      </div>
      {/* 背景色 */}
      <div className="card">
        <p id="background-colour" className="background-heading">{copy('background')}</p>
        <div className="background-options" role="group" aria-labelledby="background-colour">
          {BACKGROUND_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              className={`background-option ${settings.bgColor === color ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => apply({ bgColor: color })}
              aria-pressed={settings.bgColor === color}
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
      <details className="card settings-extra">
        <summary>{copy('voice')}</summary>
        <div className="form-stack" style={{ gap: '0.8rem', marginTop: '0.6rem' }}>
          <button
            type="button"
            className={settings.ttsEnabled ? 'btn-primary' : 'btn-secondary'}
            onClick={() => apply({ ttsEnabled: !settings.ttsEnabled })}
            aria-pressed={settings.ttsEnabled}
          >
            🔊 {t('Read aloud', '朗讀')} · {state(settings.ttsEnabled)}
          </button>

          {/* 引擎选择：高品质 AI 语音 / 系统语音 */}
          <div>
            <p style={{ margin: '0 0 0.5rem', fontWeight: 'bold' }}>{copy('quality')}</p>
            <div style={{ display: 'flex', gap: '0.7rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className={settings.ttsEngine === 'cosyvoice' ? 'btn-primary' : 'btn-secondary'}
                onClick={() => apply({ ttsEngine: 'cosyvoice' })}
                aria-pressed={settings.ttsEngine === 'cosyvoice'}
              >
                ✨ {t('High quality (AI)', '高音質（人工智能）')}
              </button>
              <button
                type="button"
                className={settings.ttsEngine === 'system' ? 'btn-primary' : 'btn-secondary'}
                onClick={() => apply({ ttsEngine: 'system' })}
                aria-pressed={settings.ttsEngine === 'system'}
                title={t('Google voice, same as Google Translate', '使用 Google 翻譯的語音')}
              >
                🌐 {t('Google voice', 'Google 語音')}
              </button>
            </div>
          </div>

          {/* CosyVoice 音色选择 */}
          {settings.ttsEngine === 'cosyvoice' && (
            <div role="group" aria-labelledby="voice-style" className="voice-style-picker">
              <p id="voice-style" className="voice-style-heading">{copy('voiceStyle')}</p>
              <div className="voice-motion-setting">
                <button
                  type="button"
                  className="btn-secondary voice-motion-button"
                  onClick={() => apply({ characterMotionEnabled: !settings.characterMotionEnabled })}
                  role="switch"
                  aria-checked={settings.characterMotionEnabled}
                  aria-describedby="character-motion-help"
                >
                  {t('Character motion', '角色動作')} <span aria-hidden="true">{state(settings.characterMotionEnabled)}</span>
                </button>
                <p id="character-motion-help">{copy('motionHelp')}</p>
              </div>
              <div className="voice-character-options">
                {VOICE_OPTIONS.map((v) => {
                  const selected = settings.ttsVoice === v.key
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
                            motionEnabled={settings.characterMotionEnabled}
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
              {copy('speed')} · {settings.ttsSpeed.toFixed(1)}x
            </label>
            <input
              id="rate"
              type="range"
              min={0.8}
              max={1.2}
              step={0.1}
              value={settings.ttsSpeed}
              disabled={!settings.ttsEnabled}
              onChange={(e) => apply({ ttsSpeed: Number(e.target.value) })}
              aria-label={copy('speed')}
              style={{ width: '100%', accentColor: 'var(--primary)' }}
            />
          </div>

        </div>
      </details>
      <details className="card settings-extra">
        <summary>{t('Voice input', '語音輸入')}</summary>
        <div className="form-stack">
          <button
            type="button"
            className={settings.voiceInputEnabled ? 'btn-primary' : 'btn-secondary'}
            onClick={() => apply({ voiceInputEnabled: !settings.voiceInputEnabled })}
            aria-pressed={settings.voiceInputEnabled}
          >
            🎤 {t('Speak my answers', '口述答案')} · {state(settings.voiceInputEnabled)}
          </button>

          {/* 识别语言 */}
          {settings.voiceInputEnabled && (
            <div>
              <p style={{ margin: '0 0 0.5rem', fontWeight: 'bold' }}>{copy('speak')}</p>
              <div style={{ display: 'flex', gap: '0.7rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={settings.asrLanguage === 'auto' ? 'btn-primary' : 'btn-secondary'}
                  onClick={() => apply({ asrLanguage: 'auto' })}
                  aria-pressed={settings.asrLanguage === 'auto'}
                  title={t('Cantonese, Chinese and English mixed', '粵語、普通話和英語混合')}
                >
                  🗣️ 粵語 + English
                </button>
                <button
                  type="button"
                  className={settings.asrLanguage === 'en' ? 'btn-primary' : 'btn-secondary'}
                  onClick={() => apply({ asrLanguage: 'en' })}
                  aria-pressed={settings.asrLanguage === 'en'}
                >
                  🇬🇧 {t('English only', '只用英語')}
                </button>
              </div>
              <p style={{ margin: '0.4rem 0 0', fontSize: '0.85rem', opacity: 0.75 }}>
                {settings.asrLanguage === 'auto'
                  ? copy('mixed')
                  : copy('english')}
              </p>
            </div>
          )}
        </div>
      </details>
    </main>
  )
}
