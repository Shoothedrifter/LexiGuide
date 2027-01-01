import { useState } from 'react'
import { useLocale } from '../../lib/locale'
import type { Student } from '../../lib/store'
import { PageLink } from './StudentNav'

const backgrounds = ['Paper', 'Mint', 'Sky', 'Apricot', 'Lavender'] as const

export function MeTabs({ active }: { active: 'page' | 'setup' | 'learning' | 'habits' | 'trophies' | 'mood' }) {
  const { t } = useLocale()
  return <nav className="portal-actions me-tabs" aria-label={t('Me sections', '個人頁面導覽')}>
    <PageLink href="#me" aria-current={active === 'page' ? 'page' : undefined}>{t('My page', '我的頁面')}</PageLink>
    <PageLink href="#me/setup" aria-current={active === 'setup' ? 'page' : undefined}>{t('Set up', '個人設定')}</PageLink>
    <PageLink href="#me/progress" aria-current={active === 'learning' ? 'page' : undefined}>{t('My learning', '我的學習')}</PageLink>
    <PageLink href="#me/habits" aria-current={active === 'habits' ? 'page' : undefined}>{t('How I learn', '我的學習方式')}</PageLink>
    <PageLink href="#me/trophies" aria-current={active === 'trophies' ? 'page' : undefined}>{t('Trophies', '獎章')}</PageLink>
    <PageLink href="#me/mood" aria-current={active === 'mood' ? 'page' : undefined}>{t('Effort and mood', '努力與心情')}</PageLink>
  </nav>
}

export function MePage({ student, setup }: { student: Student | null; setup: boolean }) {
  const { t } = useLocale()
  const key = student && 'lexiguide.profile.background.' + student.studentId
  const [colour, setColour] = useState(() => key ? localStorage.getItem(key) : null)
  return <main className="student-home"><div className="portal-content">
    <h1>{t('Me', '我的')}</h1>
    <MeTabs active={setup ? 'setup' : 'page'} />
    {setup ? <section className="portal-card">
      <h2>{t('Set up', '個人設定')}</h2>
      {student && <p>{student.name} · {t(student.grade, student.grade.replace('Form ', '中'))}</p>}
      <PageLink href="#me/profile">{student ? t('Edit learner profile', '編輯學生檔案') : t('Create learner profile', '建立學生檔案')}</PageLink>
      <p><PageLink href="#check">{t('Starting check', '起點評估')}</PageLink></p>
      <h3>{t('Reading and voice', '閱讀與語音')}</h3>
      <p>{t('Change your reading colour, text size, voice or input preferences.', '選擇閱讀背景、字體大小、語音和輸入方式。')}</p>
      <PageLink href="#me/settings">{t('Settings', '設定')}</PageLink>
    </section> : <section className="portal-card me-profile-card" data-colour={colour}>
      <h2>{student?.name ?? t('My page', '我的頁面')}</h2>
      {student && <p>{t(student.grade, student.grade.replace('Form ', '中'))}</p>}
      <div className="portal-actions">
        <PageLink href="#me/profile">{student ? t('Edit learner profile', '編輯學生檔案') : t('Create learner profile', '建立學生檔案')}</PageLink>
        <PageLink href="#practice/school">{t('School practice', '學校練習')}</PageLink>
        <PageLink href="#practice/game">{t('Games', '遊戲')}</PageLink>
        <PageLink href="#me/progress">{t('My Progress', '我的學習進度')}</PageLink><PageLink href="#me/settings">{t('Settings', '設定')}</PageLink>
      </div>
      {key && <label>{t('My page background', '我的頁面背景')} <select value={colour ?? backgrounds[0]} onChange={event => {
        localStorage.setItem(key, event.target.value)
        setColour(event.target.value)
      }}>{backgrounds.map((value, index) => <option key={value} value={value}>{t(value, ['紙白', '薄荷綠', '天藍', '杏色', '薰衣草紫'][index])}</option>)}</select></label>}
    </section>}
  </div></main>
}
