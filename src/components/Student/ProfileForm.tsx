import { useState } from 'react'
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
  return <main className="student-home"><div className="portal-content">
    <form className="student-profile me-form" onSubmit={e => {
      e.preventDefault()
      if (!name.trim() || busy) return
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
      <h1>{student ? t('Edit learner profile', '編輯學生檔案') : t('Set up your learner profile', '建立學生檔案')}</h1>
      {nextTask && <p>{t('Up next: ', '下一項練習 · ')}<span lang="en">{nextTask}</span></p>}
      <label htmlFor="profile-name">{t('Your first name or nickname', '名字或暱稱')}</label>
      <input id="profile-name" value={name} onChange={e => setName(e.target.value)} maxLength={30} required />
      <label htmlFor="profile-grade">{t('Your form', '年級')}</label>
      <select id="profile-grade" value={grade} onChange={e => setGrade(e.target.value)}>
        {[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={'Form ' + n}>{t('Form ' + n, '中' + n)}</option>)}
      </select>
      {guestReadings.length > 0 && <label><input type="checkbox" checked={keepReading} onChange={e => setKeepReading(e.target.checked)} /> {t('Keep this tab’s reading with my profile', '將此分頁的閱讀紀錄儲存到我的檔案')} ({guestReadings.map(lesson => lesson.title).join(', ')})</label>}
      {guestWork && <label><input type="checkbox" checked={keepWork} onChange={e => setKeepWork(e.target.checked)} /> {t('Keep drafts, word packs and practice progress from this tab', '保留此分頁的草稿、詞包和練習進度')}</label>}
      {error && <p role="alert">{t(error, '未能儲存檔案，請重試。')}</p>}
      <button className="student-primary" disabled={busy || !name.trim()}>{nextTask ? t('Continue', '繼續') : t('Save profile', '儲存檔案')}</button>
    </form></div></main>
}
