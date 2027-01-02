import { useLayoutEffect, useRef } from 'react'
import { useLocale } from '../../lib/locale'
import { ReadingCompanion } from '../Student/HomeFeature'

type Audience = 'student' | 'guardian' | 'teacher'

// Home guidance never initiates an attempt, opens a timed report or reads learner data.
export function HomeHelp({ role }: { role: Audience }) {
  const { t } = useLocale()
  const dialog = useRef<HTMLDialogElement>(null)
  const dock = useRef<HTMLDivElement>(null)
  // Keep the help shortcut clear of controls and expanded reading advice, including after text zoom.
  useLayoutEffect(() => {
    const anchor = dock.current
    const content = anchor?.closest('.role-layout')?.querySelector('.role-content')
    if (!anchor || !content) return
    let frame = 0
    const place = () => {
      const box = anchor.getBoundingClientRect()
      const targets = content.querySelectorAll('a,button,input,select,summary,textarea,.reading-coach[open]')
      const overlap = Array.from(targets, element => element.getBoundingClientRect()).filter(rect =>
        rect.width && rect.bottom > box.top && rect.top < box.bottom && rect.left < box.right && rect.right > box.left)
      anchor.classList.toggle('compact', overlap.length > 0)
      anchor.classList.toggle('covered', overlap.some(rect => rect.right > box.right - box.height))
    }
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(place)
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(content)
    observer.observe(anchor)
    window.addEventListener('scroll', schedule, { passive: true })
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', schedule)
      cancelAnimationFrame(frame)
    }
  }, [])
  const label = t('Ask Pip', '問問 Pip')
  const tips = role === 'teacher' ? [
    [t('Who needs a check-in?', '哪些學生需要跟進？'),
      t('Look under “Check in with”. Open a report to see the question and the learner’s response before deciding what to do.', '先看「需跟進的學生」。開啟報告，查看原題和學生的回應，再決定如何協助。')],
    [t('What can families see?', '家長可以看到甚麼？'),
      t('Open a submitted version in Classwork. Choose the examples and activity to share, then confirm that version.', '到班級作業開啟已提交的版本，選擇要分享的例題和活動，再確認版本。')],
  ] : role === 'guardian' ? [
    [t('How can we read together?', '怎樣一起讀？'),
      t('Choose a sentence together. Ask your child which word helped them understand it. Give them time to show you.', '一起挑選一句，問問孩子哪個詞幫助理解句意，再給孩子一點時間指出來。')],
    [t('Where is the latest work?', '最新的作業在哪裡？'),
      t('Check Shared classwork for the version your school shared. A new submission appears only after it is shared with you.', '請到「已分享的作業」查看版本。再次提交的作業要等學校分享後才會顯示。')],
  ] : [
    [t('Where do I start?', '從哪裏開始？'),
      t('Choose a reading on your home page. Preview a story before you start, or continue a reading you have already opened.', '在首頁選擇閱讀。可以先預覽故事，或繼續上次的閱讀。')],
    [t('How do I find evidence?', '怎樣找證據？'),
      t('Read the question, then jump to the story. Select one sentence and return to the question to check your choice.', '先讀問題，再跳到故事。選一句原文，然後返回問題核對選擇。')],
    [t('Can I make the words easier to read?', '怎樣讓文字更易讀？'),
      t('Use A+ at the top for larger text. Open Reading layout to change the spacing or font.', '按頁頂的 A+ 放大文字，或開啟閱讀排版調整間距和字體。')],
  ]
  return <>
    <div className="help-dock" ref={dock}>
      <button type="button" className="home-help" aria-haspopup="dialog" aria-label={label} onClick={() => dialog.current?.showModal()}>
        <ReadingCompanion compact /><span>{label}</span>
      </button>
    </div>
    <dialog className="home-help-dialog" aria-label={label} ref={dialog}>
      <header><h2>{label}</h2><button type="button" onClick={() => dialog.current?.close()}>{t('Close', '關閉')}</button></header>
      {tips.map(([question, answer]) => <details key={question}>
        <summary>{question}</summary><p>{answer}</p>
      </details>)}
    </dialog>
  </>
}
