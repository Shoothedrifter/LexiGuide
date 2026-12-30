import { useRef, useState } from 'react'
import { WordAudio } from '../Words/WordAudio'
import { collectWord } from '../../lib/word-packs'

import type { Gloss, ReadingLesson } from '../../lib/reading-lessons'

export function StoryWord({ lesson, word, sentence, chinese, disabled, onLookup }: {
  lesson: ReadingLesson; word: Gloss; sentence: string; chinese: boolean; disabled: boolean; onLookup: () => Promise<boolean>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [notice, setNotice] = useState('')
  return <div className="story-gloss">
    <button ref={trigger} type="button" aria-haspopup="dialog" disabled={disabled} onClick={async () => {
      if (!await onLookup() || !dialog.current) return
      dialog.current?.showModal()
      setOpen(true)
      setNotice('')
      void collectWord(lesson, word, sentence).then(() => setNotice('Saved to ' + lesson.wordPackTitle + '.'),
        () => setNotice('Could not save this word on this device.'))
    }}>{word.term} · word meaning</button>
    <dialog ref={dialog} aria-label={'Meaning of ' + word.term} onClose={() => { setOpen(false); trigger.current?.focus() }}>
      <h3>{word.term}</h3><p>{word.meaning}</p>{chinese && <p lang="zh-Hant">{word.chinese}</p>}
      {open && <WordAudio text={word.term} label="Hear word" />}
      {open && chinese && <WordAudio text={word.chinese} lang="zh-HK" label="Hear Cantonese meaning" />}
      <blockquote>{sentence}</blockquote><p role="status">{notice}</p>
      <button onClick={() => dialog.current?.close()}>Back to sentence</button>
    </dialog>
  </div>
}
