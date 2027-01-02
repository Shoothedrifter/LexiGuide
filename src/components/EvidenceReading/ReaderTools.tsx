import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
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

export function ReaderTools({ tools, paragraphs, children, markings, markingNote }: {
  tools: ReturnType<typeof usePassageTools>; paragraphs: number[]; children?: ReactNode; markings?: boolean
  markingNote?: string
}) {
  const { t } = useLocale()
  const bar = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<number>()
  // The passage uses a different scale from the page. Measure the actual text,
  // including device changes made while the reader stays open.
  useLayoutEffect(() => {
    const line = bar.current?.closest('.passage')?.querySelector('.story-paragraph :is(.story-sentence,p)')
    if (!line) return
    const measure = () => setSize(Math.round(parseFloat(getComputedStyle(line).fontSize)))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(line)
    return () => observer.disconnect()
  }, [tools.large, paragraphs[0], markings])
  const active = tools.large || tools.focusParagraph !== 0 || (markings && tools.marking !== 'off')
  return <div className="reader-tools" ref={bar} role="group" aria-label={t('Passage tools', '原文工具')}>
    <div className="reader-tool-status">
      <span>{t('This passage', '此篇原文')} {size && <strong aria-live="polite">{size} px</strong>}</span>
      <button type="button" disabled={!active} onClick={() => {
        tools.setLarge(false)
        tools.setFocusParagraph(0)
        if (markings) tools.setMarking('off')
      }}>{t('Clear tools', '清除調整')}</button>
    </div>
    {children}
    <button type="button" aria-pressed={tools.large} onClick={() => tools.setLarge(!tools.large)}>
      <span aria-hidden="true">Tᵀ</span> {t('Enlarge passage', '放大原文')}
    </button>
    <select aria-label={t('Focus on a paragraph', '選擇聚焦段落')} value={tools.focusParagraph}
      onChange={event => tools.setFocusParagraph(Number(event.target.value))}>
      <option value={0}>{t('All paragraphs', '全部段落')}</option>
      {paragraphs.map(p => <option key={p} value={p}>{t('Paragraph ', '段落 ') + p}</option>)}
    </select>
    {markings && (['syllables', 'morphemes', 'grammar'] as const).map(mode =>
      <button type="button" key={mode} aria-pressed={tools.marking === mode}
        onClick={() => tools.setMarking(tools.marking === mode ? 'off' : mode)}>
        {{ syllables: t('Syl·la·bles', '音節'), morphemes: t('Word parts', '詞素'), grammar: t('Nouns, verbs', '詞類') }[mode]}
      </button>)}
    {markings && tools.marking !== 'off' && <p>{t('Only selected words have markings.', '只有已標註的詞語會改變。')}</p>}
    {!markings && markingNote && <p>{markingNote}</p>}
  </div>
}
