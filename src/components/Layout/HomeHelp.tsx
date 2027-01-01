import { useLayoutEffect, useRef } from 'react'
import { useLocale } from '../../lib/locale'
import { ReadingCompanion } from '../Student/HomeFeature'

type Audience = 'student' | 'guardian' | 'teacher'

// Home guidance never initiates an attempt, opens a timed report or reads learner data.
export function HomeHelp({ role }: { role: Audience }) {
  const { t } = useLocale()
  const dialog = useRef<HTMLDialogElement>(null)
  const dock = useRef<HTMLDivElement>(null)
  // Keep the help shortcut out of the way of real controls, including after text zoom.
  useLayoutEffect(() => {
    const anchor = dock.current
    const content = anchor?.closest('.role-layout')?.querySelector('.role-content')
    if (!anchor || !content) return
    let frame = 0
    const place = () => {
      const box = anchor.getBoundingClientRect()
      const controls = content.querySelectorAll('a,button,input,select,summary,textarea')
      const overlap = Array.from(controls, element => element.getBoundingClientRect()).filter(rect =>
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
      t('Try the first step in today’s plan. For a different story, open Read and preview a passage before you choose.', '先試試今日計劃的第一步。想換個故事，可到「閱讀」先預覽再選擇。')],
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
