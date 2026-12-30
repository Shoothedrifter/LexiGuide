import { loadSettings } from '../../lib/store'
import { useTTS } from '../../hooks/useTTS'

export function WordAudio({ text, lang = 'en', label }: { text: string; lang?: 'en' | 'zh-HK'; label: string }) {
  const settings = loadSettings()
  const { playback, speak, stop } = useTTS({ enabled: settings.ttsEnabled, rate: settings.ttsSpeed, voice: settings.ttsVoice, engine: settings.ttsEngine })
  if (!settings.ttsEnabled) return null
  return <><button type="button" onClick={() => playback && playback.phase !== 'unavailable' ? stop() :
    speak({ target: { kind: 'task', id: 'word-' + text }, text, lang, localSpeechOnly: true })}>
    {playback && playback.phase !== 'unavailable' ? 'Stop audio' : label}</button>
    {playback?.phase === 'unavailable' && <span role="status">Local voice unavailable.</span>}</>
}
