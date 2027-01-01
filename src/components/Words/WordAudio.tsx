import { loadSettings } from '../../lib/store'
import { useTTS } from '../../hooks/useTTS'

export function WordAudio({ text, lang = 'en', label, uiLang = 'en' }: { uiLang?: 'en' | 'zh'; text: string; lang?: 'en' | 'zh-HK'; label: string }) {
  const settings = loadSettings()
  const { playback, speak, stop } = useTTS({ enabled: settings.ttsEnabled, rate: settings.ttsSpeed, voice: settings.ttsVoice, engine: settings.ttsEngine })
  if (!settings.ttsEnabled) return null
  return <><button type="button" onClick={() => playback && playback.phase !== 'unavailable' ? stop() :
    speak({ target: { kind: 'task', id: 'word-' + text }, text, lang, localSpeechOnly: true })}>
    {playback && playback.phase !== 'unavailable' ? (uiLang === 'zh' ? '停止播放' : 'Stop audio') : label}</button>
    {playback?.phase === 'unavailable' && <span role="status">{uiLang === 'zh' ? '此裝置暫時無法朗讀。' : 'Local voice unavailable.'}</span>}</>
}
