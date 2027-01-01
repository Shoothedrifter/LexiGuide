import { useEffect, useRef } from 'react'
import type { ReadingLesson } from '../../lib/reading-lessons'
import { loadSettings } from '../../lib/store'
import { backTo } from '../../lib/student-navigation'
import { workOwner } from '../../lib/learner-work'
import { useTabDraft } from '../../hooks/useTabDraft'
import { useTTS } from '../../hooks/useTTS'
import { PageLink } from '../Student/StudentNav'
import { existingAttempt, type Lang } from './reading-api'
import { ReaderTools, StoryFacts, usePassageTools } from './ReaderTools'

export function ReadingPreview({ lang, lesson }: { lang: Lang; lesson: ReadingLesson }) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const [prediction, setPrediction] = useTabDraft('lexiguide.preview.' + workOwner() + '.' + lesson.id)
  const heading = useRef<HTMLHeadingElement>(null)
  const draft = useRef<HTMLTextAreaElement>(null)
  const tools = usePassageTools()
  const paragraphs = lesson.content.split('\n')
  const settings = loadSettings()
  const attempt = existingAttempt(lesson)
  const canListen = settings.ttsEnabled && !attempt
  const { playback, speak, stop } = useTTS({ enabled: canListen, rate: settings.ttsSpeed,
    engine: settings.ttsEngine, voice: settings.ttsVoice })
  const playing = playback && playback.phase !== 'unavailable'
  const listen = () => playing ? stop() :
    speak({ target: { kind: 'task', id: lesson.id }, text: lesson.content, localSpeechOnly: true, lang: 'en' })
  useEffect(() => heading.current?.focus(), [])
  return <main className="lesson-wrap reader-page">
    <div className="reading-navigation">
      <button type="button" className="lesson-link" onClick={() => backTo('#read')}>{t('Back to Read', '返回書架')}</button>
      <span>{t('Preview', '預讀')}</span>
    </div>
    <div className="lesson-heading">
      <div><h1 lang="en" ref={heading} tabIndex={-1}>{lesson.title}</h1><StoryFacts lesson={lesson} /></div>
    </div>
    <div className="lesson-columns">
      <section className="question-card preview-prompt" aria-labelledby="preview-title">
        <h2 id="preview-title">{t('Read first', '先讀故事')}</h2>
        <p className="preview-intro">{t('Read the story before you start the questions.', '開始答題前，可以先讀故事。')}</p>
        <div className="preview-prediction">
          <label htmlFor="preview-prediction">{lesson.prediction[lang]}</label>
          <div className="preview-starters">
            {[t('What if', '如果'), t('I wonder why', '我想知道為甚麼'), t('I think', '我認為')].map(starter =>
              <button key={starter} type="button" aria-label={starter} onClick={() => {
                const next = [prediction.trim(), starter].filter(Boolean).join(' ') + (lang === 'en' ? ' ' : '')
                setPrediction(next.slice(0, 500))
                draft.current?.focus()
              }}>{starter}</button>)}
          </div>
          <textarea ref={draft} id="preview-prediction" value={prediction} onChange={e => setPrediction(e.target.value)} maxLength={500} rows={2} />
        </div>
        {playback?.phase === 'unavailable' && <p role="status">{t('Audio unavailable on this device.', '此裝置暫時無法朗讀。')}</p>}
        <div className="lesson-actions">
          {canListen && <button className="lesson-cta" onClick={listen}>
            {playing ? t('Stop reading aloud', '停止朗讀') : t('Listen first', '先聆聽原文')}
          </button>}
          <PageLink className={canListen ? 'reader-secondary' : 'lesson-cta'} href={lesson.reader}>
            {attempt ? t('Return to my reading', '返回練習') : t('I am ready', '我準備好了')}
          </PageLink>
        </div>
        <details><summary>{t('About this story', '故事簡介')}</summary><p>{t(lesson.description, lesson.descriptionZh)}</p></details>
      </section>
      <article className="passage preview-story" data-large={tools.large}>
        <ReaderTools tools={tools} paragraphs={paragraphs.map((_, i) => i + 1)}>
          {canListen && <button onClick={listen}>{playing ? t('Stop', '停止') : t('Listen', '聆聽')}</button>}
        </ReaderTools>
        {paragraphs.map((line, i) => <div className="story-paragraph" key={i} data-focused={tools.focusParagraph === i + 1}>
          <h3>{t('Paragraph', '段落')} {i + 1}</h3><p lang="en">{line}</p>
        </div>)}
      </article>
    </div>
  </main>
}
