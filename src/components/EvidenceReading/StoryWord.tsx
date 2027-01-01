import { useRef, useState } from 'react'
import { WordAudio } from '../Words/WordAudio'
import { collectWord } from '../../lib/word-packs'

import type { Gloss, ReadingLesson } from '../../lib/reading-lessons'

export function StoryWord({ lang, lesson, word, sentence, chinese, disabled, onLookup }: {
  lang: 'en' | 'zh'; lesson: ReadingLesson; word: Gloss; sentence: string; chinese: boolean; disabled: boolean; onLookup: () => Promise<boolean>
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
      void collectWord(lesson, word, sentence).then(() => setNotice('saved'),
        () => setNotice('failed'))
    }}>{word.term} · {t('word meaning', '詞義')}</button>
    <dialog ref={dialog} aria-label={t('Meaning of ', '詞義 · ') + word.term} onClose={() => { setOpen(false); trigger.current?.focus() }}>
      <h3 lang="en">{word.term}</h3><p lang="en">{word.meaning}</p>{chinese && <p lang="zh-Hant">{word.chinese}</p>}
      {open && <WordAudio uiLang={lang} text={word.term} label={t('Hear word', '聆聽單詞')} />}
      {open && chinese && <WordAudio uiLang={lang} text={word.chinese} lang="zh-HK" label={t('Hear Cantonese meaning', '聆聽粵語詞義')} />}
      <blockquote lang="en">{sentence}</blockquote><p role="status">{notice === 'saved' ? t('Saved to ' + lesson.wordPackTitle + '.', '已儲存至故事詞包。')
        : notice === 'failed' && t('Could not save this word on this device.', '無法在此裝置儲存單詞。')}</p>
      <button onClick={() => dialog.current?.close()}>{t('Back to sentence', '返回句子')}</button>
    </dialog>
  </div>
}
