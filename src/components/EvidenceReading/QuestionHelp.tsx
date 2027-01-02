import { useRef } from 'react'
import type { ReadingLesson } from '../../lib/reading-lessons'
import type { ClarifyKind, Lang, Reading } from './reading-api'

interface Props {
  reading: Reading
  lesson: ReadingLesson
  lang: Lang
  disabled: boolean
  open: boolean
  onOpen: (open: boolean) => void
  onAsk: (kind: ClarifyKind) => void
  onEvidence?: () => void
}

export function QuestionHelp({ reading, lesson, lang, disabled, open, onOpen, onAsk, onEvidence }: Props) {
  const toggle = useRef<HTMLButtonElement>(null)
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  if (reading.checking || reading.help.level === 1 || !['evidence', 'reason'].includes(reading.stage)) return null
  const answer = reading.clarification
  const option = (kind: ClarifyKind, label: string) =>
    <button type="button" aria-disabled={disabled} aria-pressed={answer?.kind === kind}
      onClick={() => { if (!disabled) onAsk(kind) }}>{label}</button>
  const close = () => { onOpen(false); toggle.current?.focus() }
  return <div className="question-help" onKeyDown={e => {
    if (open && e.key === 'Escape') { e.preventDefault(); close() }
  }}>
    <button ref={toggle} type="button" aria-expanded={open} aria-controls="question-help-options"
      disabled={!open && disabled} onClick={() => onOpen(!open)}>{t('I don’t understand', '我不明白')}</button>
    <div id="question-help-options" hidden={!open}>
      {open && <>
        <div className="help-controls">
          {option('question', t('Rephrase the question', '換句話說明題意'))}
          {reading.help.level >= 3 && option('word', t('Word meanings', '查看詞義'))}
          {option('step', t('What do I do next?', '下一步怎樣做？'))}
        </div>
        <div role="status" aria-atomic="true">
          {answer?.kind === 'word' && reading.help.level >= 3 && <dl>{Object.values(lesson.glosses).sort((a, b) => a.term.localeCompare(b.term, 'en')).map(word =>
            <div key={word.term}><dt lang="en">{word.term}</dt><dd>{t(word.meaning, word.chinese)}</dd></div>
          )}</dl>}
          {answer && answer.kind !== 'word' && <p>{answer.text[lang]}</p>}
        </div>
        <div className="help-controls">
          {onEvidence && <button type="button" disabled={disabled} onClick={() => {
            onOpen(false)
            onEvidence()
          }}>{t('Go to my evidence', '回看我選的證據')}</button>}
          <button type="button" className="lesson-link" onClick={close}>{t('Back to the question', '返回本題')}</button>
        </div>
      </>}
    </div>
  </div>
}
