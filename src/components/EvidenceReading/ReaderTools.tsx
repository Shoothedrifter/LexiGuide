import { useState, useSyncExternalStore, type ReactNode } from 'react'
import { getMarking, subscribeMarking, type Marking } from '../../lib/text-style'
import { useLocale } from '../../lib/locale'
import type { ReadingLesson } from '../../lib/reading-lessons'
import './reader.css'

export function StoryFacts({ lesson }: { lesson: ReadingLesson }) {
  const { t } = useLocale()
  const count = lesson.wordCount ?? lesson.content.trim().split(/\s+/).length
  return <p className="story-facts">{[lesson.grade, count + t(' words', ' 詞'),
    lesson.minutes && lesson.minutes + t(' min', ' 分鐘')].filter(Boolean).join(' · ')}</p>
}

export function usePassageTools() {
  const deviceMarking = useSyncExternalStore(subscribeMarking, getMarking)
  const [marking, setMarking] = useState<Marking>()
  const [large, setLarge] = useState(false)
  const [focusParagraph, setFocusParagraph] = useState(0)
  return { marking: marking ?? deviceMarking ?? 'off', setMarking, large, setLarge, focusParagraph, setFocusParagraph }
}

export function ReaderTools({ tools, paragraphs, children, markings }: {
  tools: ReturnType<typeof usePassageTools>; paragraphs: number[]; children?: ReactNode; markings?: boolean
}) {
  const { t } = useLocale()
  return <div className="reader-tools">
    {children}
    <button type="button" aria-pressed={tools.large} onClick={() => tools.setLarge(!tools.large)}>
      <span aria-hidden="true">Tᵀ</span> {t('Larger text', '放大文字')}
    </button>
    <select aria-label={t('Focus on a paragraph', '選擇聚焦段落')} value={tools.focusParagraph}
      onChange={event => tools.setFocusParagraph(Number(event.target.value))}>
      <option value={0}>{t('Focus', '聚焦')}</option>
      {paragraphs.map(p => <option key={p} value={p}>{t('Paragraph ', '段落 ') + p}</option>)}
    </select>
    {markings && (['syllables', 'morphemes', 'grammar'] as const).map(mode =>
      <button type="button" key={mode} aria-pressed={tools.marking === mode}
        onClick={() => tools.setMarking(tools.marking === mode ? 'off' : mode)}>
        {{ syllables: t('Syl·la·bles', '音節'), morphemes: t('Word parts', '詞素'), grammar: t('Nouns, verbs', '詞類') }[mode]}
      </button>)}
  </div>
}
