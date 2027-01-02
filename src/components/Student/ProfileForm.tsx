import { useEffect, useRef, useState } from 'react'
import { useLocale } from '../../lib/locale'
import { attachGuestWork, hasGuestWork } from '../../lib/learner-work'
import type { Student } from '../../lib/store'
import { readingLessons } from '../../lib/reading-lessons'
import { guestReadingInTab, keepGuestReading } from '../EvidenceReading/reading-api'

interface Props {
  student: Student | null
  busy: boolean
  nextTask?: string
  onBack: () => void
  onSave: (name: string, grade: string) => Student
  onSaved?: () => void
}

export function ProfileForm({ student, busy, nextTask, onBack, onSave, onSaved }: Props) {
  const { t } = useLocale()
  const [name, setName] = useState(student?.name ?? '')
  const [grade, setGrade] = useState(student?.grade ?? 'Form 3')
  const [keepReading, setKeepReading] = useState(true)
  const [keepWork, setKeepWork] = useState(true)
  const guestWork = !student && hasGuestWork()
  const [error, setError] = useState('')
  const guestReadings = student ? [] : readingLessons.filter(lesson => guestReadingInTab(lesson))
  const hasTransfer = guestReadings.length > 0 || guestWork
  const separateTransfer = hasTransfer && !nextTask
  const [review, setReview] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [review])
  const year = t(grade, grade.replace('Form ', '中'))
  return <main className="student-home"><div className="portal-content">
    <form className="student-profile me-form" onSubmit={e => {
      e.preventDefault()
      if (!name.trim() || busy) return
      if (separateTransfer && !review) {
        setReview(true)
        return
      }
      try {
        const profile = onSave(name.trim(), grade)
        if (keepReading) for (const lesson of guestReadings) {
          const attempt = guestReadingInTab(lesson)
          if (attempt) keepGuestReading(profile.studentId, lesson, attempt)
        }
        if (guestWork && keepWork) attachGuestWork(profile.studentId)
        onSaved?.()
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Could not save your profile.')
      }
    }}>
      <button type="button" className="student-back" onClick={onBack}>{nextTask ? t('← Back', '← 返回') : t('Cancel', '取消')}</button>
      {separateTransfer && <p className="profile-step">{t('Step ', '步驟 ')}{review ? 2 : 1} / 2</p>}
      <h1 ref={heading} tabIndex={-1}>{review ? t('Which work is yours?', '哪些是你的練習？')
        : student ? t('Edit learner profile', '編輯學生檔案') : t('Set up your learner profile', '建立學生檔案')}</h1>
      {nextTask && <p>{t('Up next: ', '下一項練習 · ')}<span lang="en">{nextTask}</span></p>}
      {review ? <p className="profile-nameplate">{name.trim()} · {year}</p> : <>
        <p>{t('Your profile stays in this browser. Use a nickname to keep your full name private.',
          '檔案只會儲存在此瀏覽器。可使用暱稱，毋須填寫全名。')}</p>
        <label htmlFor="profile-name">{t('Your first name or nickname', '名字或暱稱')}</label>
        <input autoComplete="off" id="profile-name" value={name} onChange={e => setName(e.target.value)} maxLength={30} required />
        <label htmlFor="profile-grade">{t('Your form', '年級')}</label>
        <select id="profile-grade" value={grade} onChange={e => setGrade(e.target.value)}>
          {[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={'Form ' + n}>{t('Form ' + n, '中' + n)}</option>)}
        </select>
      </>}
      {hasTransfer && (!separateTransfer || review) && <fieldset className="profile-transfer">
        <legend>{t('Only keep work you did in this tab. You can leave everything unchecked.',
          '請只選取自己在此分頁完成的練習。所有選項都可略過。')}</legend>
        {guestReadings.length > 0 && <label><input type="checkbox" checked={keepReading} onChange={e => setKeepReading(e.target.checked)} />
          <span>{t('Keep this tab’s reading with my profile', '將此分頁的閱讀紀錄儲存到我的檔案')} ({guestReadings.map(lesson => lesson.title).join(', ')})</span></label>}
        {guestWork && <label><input type="checkbox" checked={keepWork} onChange={e => setKeepWork(e.target.checked)} />
          <span>{t('Keep drafts, word packs and practice progress from this tab', '保留此分頁的草稿、詞包和練習進度')}</span></label>}
      </fieldset>}
      {error && <p role="alert">{t(error, '未能儲存檔案，請重試。')}</p>}
      <div className="portal-actions">
        {review && <button type="button" className="student-back" onClick={() => setReview(false)}>{t('Previous step', '上一步')}</button>}
        <button className="student-primary" disabled={busy || !name.trim()}>
          {separateTransfer && !review ? t('Choose what to keep', '選擇要保留的練習')
            : nextTask ? t('Continue', '繼續') : t('Save profile', '儲存檔案')}
        </button>
      </div>
    </form></div></main>
}
