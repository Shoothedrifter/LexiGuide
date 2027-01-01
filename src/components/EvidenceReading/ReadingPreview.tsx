import { useEffect, useRef } from 'react'
import type { ReadingLesson } from '../../lib/reading-lessons'
import { loadSettings } from '../../lib/store'
import { backTo } from '../../lib/student-navigation'
import { workOwner } from '../../lib/learner-work'
import { useTabDraft } from '../../hooks/useTabDraft'
import { useTTS } from '../../hooks/useTTS'
import { PageLink } from '../Student/StudentNav'
import { existingAttempt, type Lang } from './reading-api'

export function ReadingPreview({ lang, lesson }: { lang: Lang; lesson: ReadingLesson }) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const [prediction, setPrediction] = useTabDraft('lexiguide.preview.' + workOwner() + '.' + lesson.id)
  const heading = useRef<HTMLHeadingElement>(null)
  const settings = loadSettings()
  const attempt = existingAttempt(lesson)
  const { playback, speak, stop } = useTTS({ enabled: settings.ttsEnabled && !attempt, rate: settings.ttsSpeed,
    engine: settings.ttsEngine, voice: settings.ttsVoice })
  useEffect(() => heading.current?.focus(), [])
  return <main className="lesson-wrap">
    <button type="button" onClick={() => backTo('#read')}>{t('Back to Read', '返回書架')}</button>
    <article className="portal-card preview-story">
      <h1 lang="en" ref={heading} tabIndex={-1}>{lesson.title}</h1>
      <p>{t('Read the story before you start the questions.', '開始答題前，可以先讀故事。')}</p>
      {settings.ttsEnabled && !attempt && <button onClick={() => playback && playback.phase !== 'unavailable' ? stop() :
        speak({ target: { kind: 'task', id: lesson.id }, text: lesson.content, localSpeechOnly: true, lang: 'en' })}>
        {playback && playback.phase !== 'unavailable' ? t('Stop reading aloud', '停止朗讀') : t('Listen first', '先聆聽原文')}
      </button>}
      {playback?.phase === 'unavailable' && <p role="status">{t('Audio unavailable on this device.', '此裝置暫時無法朗讀。')}</p>}
      {lesson.content.split('\n').map(line => <p lang="en" key={line}>{line}</p>)}
      <label htmlFor="preview-prediction">{lesson.prediction[lang]}</label>
      <textarea id="preview-prediction" value={prediction} onChange={e => setPrediction(e.target.value)} maxLength={500} rows={2} />
      <div className="lesson-actions"><PageLink className="lesson-cta" href={lesson.reader}>
        {attempt ? t('Return to my reading', '返回練習') : t('I am ready', '我準備好了')}
      </PageLink></div>
    </article>
  </main>
}
