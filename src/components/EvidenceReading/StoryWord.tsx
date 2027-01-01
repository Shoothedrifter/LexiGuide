import { useRef, useState } from 'react'
import type { Marking } from '../../lib/text-style'
import { useLocale } from '../../lib/locale'
import { WordAudio } from '../Words/WordAudio'
import { collectWord } from '../../lib/word-packs'

import type { Gloss, ReadingLesson } from '../../lib/reading-lessons'

export function StoryWord({ lang, lesson, word, sentence, sentenceId, chinese, disabled, onLookup }: {
  lang: 'en' | 'zh'; lesson: ReadingLesson; word: Gloss; sentence: string; sentenceId: string; chinese: boolean; disabled: boolean; onLookup: () => Promise<boolean>
}) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [notice, setNotice] = useState<'saved' | 'failed' | ''>('')
  return <div className="story-gloss">
    <button ref={trigger} type="button" aria-haspopup="dialog" disabled={disabled} onClick={async () => {
      if (!await onLookup() || !dialog.current) return
      dialog.current?.showModal()
      setOpen(true)
      setNotice('')
      void collectWord(lesson, word, sentence, sentenceId).then(() => setNotice('saved'),
        () => setNotice('failed'))
    }}>{word.term} · {t('word meaning', '詞義')}</button>
    <dialog ref={dialog} aria-label={t('Meaning of ', '詞義 · ') + word.term} onClose={() => {
      setOpen(false)
      // The close event can arrive after the next keyboard action.
      if (document.activeElement === document.body) trigger.current?.focus()
    }}>
      <h3 lang="en">{word.term}</h3><p lang="en">{word.meaning}</p>{chinese && <p lang="zh-Hant">{word.chinese}</p>}
      {open && <WordAudio sentenceId={sentenceId} uiLang={lang} text={word.term} label={t('Hear word', '聆聽單詞')} />}
      {open && chinese && <WordAudio sentenceId={sentenceId} uiLang={lang} text={word.chinese} lang="zh-HK" label={t('Hear Cantonese meaning', '聆聽粵語詞義')} />}
      <blockquote lang="en">{sentence}</blockquote><p role="status">{notice === 'saved' ? t('Saved to ' + lesson.wordPackTitle + '.', '已儲存至故事詞包。')
        : notice === 'failed' && t('Could not save this word on this device.', '無法在此裝置儲存單詞。')}</p>
      <button onClick={() => dialog.current?.close()}>{t('Back to sentence', '返回句子')}</button>
    </dialog>
  </div>
}

// Exact sentence + ID allow-list. Never guess boundaries from spelling or annotate a new revision automatically.
interface WordNote {
  sentence: string
  term: string
  syllables?: string
  morphemes?: string
  grammar?: [string, string]
}
const notes: Record<string, WordNote> = {
  p1s1: { sentence: 'Leo moved to a new city last month.', term: 'city', syllables: 'cit·y', grammar: ['noun', '名詞'] },
  p1s4: { sentence: 'The people walked fast.', term: 'walked', morphemes: 'walk·ed', grammar: ['verb', '動詞'] },
  p2s2: { sentence: 'He sat on a bench and watched the birds.', term: 'birds', morphemes: 'bird·s', grammar: ['noun', '名詞'] },
  seed1: { sentence: 'Bea and Tom put a seed shelf outside their classroom.', term: 'classroom', syllables: 'class·room', morphemes: 'class·room', grammar: ['noun', '名詞'] },
  seed5: { sentence: 'By lunchtime, all the bean seeds were gone.', term: 'lunchtime', syllables: 'lunch·time', morphemes: 'lunch·time', grammar: ['noun', '名詞'] },
  seed6: { sentence: 'Bea left a notebook for people to write their names if they wanted beans.', term: 'notebook', syllables: 'note·book', morphemes: 'note·book', grammar: ['noun', '名詞'] },
}
function annotated(note: WordNote, mode: Marking, zh: boolean) {
  if (mode === 'off') return
  if (mode === 'grammar') return note.grammar && note.term + ' (' + note.grammar[zh ? 1 : 0] + ')'
  return note[mode]
}

export function hasAnnotations(sentences: { id: string; text: string }[]) {
  return sentences.some(s => notes[s.id]?.sentence === s.text)
}

export function StoryText({ text, sentenceId, enabled, mode }: { text: string; sentenceId: string; enabled: boolean; mode: Marking }) {
  const { lang } = useLocale()
  const note = notes[sentenceId]
  const visual = enabled && mode && note?.sentence === text && annotated(note, mode, lang === 'zh')
  if (!visual) return <span lang="en">{text}</span>
  const [before, after] = text.split(note.term)
  return <span lang="en">
    <span className="visually-hidden">{text}</span>
    <span aria-hidden="true">{before}<mark data-annotation={mode}>{visual}</mark>{after}</span>
  </span>
}
