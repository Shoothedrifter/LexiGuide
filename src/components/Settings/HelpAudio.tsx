import { useEffect } from 'react'
import { useTTS } from '../../hooks/useTTS'
import { uiText } from '../../lib/ui-copy'
import { DEFAULT_SETTINGS, loadSettings } from '../../lib/store'

interface Props {
  lang: 'en' | 'zh'
  text: string
  id: string
  label?: string
  speechLang?: 'en' | 'zh-HK'
}
// The caller supplies only help that is already visible and allowed for this question.
export function HelpAudio({ lang, text, id, label, speechLang = 'zh-HK' }: Props) {
  const copy = uiText(lang)
  const settings = import.meta.env.MODE === 'pilot' ? DEFAULT_SETTINGS : loadSettings()
  const { playback, speak, stop } = useTTS({
    enabled: settings.ttsEnabled, rate: settings.ttsSpeed, engine: 'system', voice: settings.ttsVoice,
  })
  useEffect(() => () => stop(), [id, text, stop])
  if (!settings.ttsEnabled) return null
  const unavailable = playback?.phase === 'unavailable'
  const playing = playback && !unavailable
  return <div className="help-controls">
    <button type="button" onClick={() => playing ? stop() : speak({
      target: { kind: 'task', id }, text, lang: speechLang, localSpeechOnly: true,
    })}>{playing ? copy('stopAudio') : unavailable ? copy('retryAudio') : label ?? copy('cantonese')}</button>
    {unavailable && <span role="status">{copy('unavailableAudio')}</span>}
  </div>
}
