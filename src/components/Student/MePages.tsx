import { useState } from 'react'
import { useLocale } from '../../lib/locale'
import { loadSettings, loadStudent, type Student } from '../../lib/store'
import { readingLessons } from '../../lib/reading-lessons'
import { personalTasks, writingReadyForReview } from '../../lib/writing-tasks'
import { customWritingIds, workOwner } from '../../lib/learner-work'
import { lastCompletion } from '../EvidenceReading/reading-api'
import { NavIcon } from '../Layout/RoleLayout'
import { StartingCheckProgress } from '../Practice/StartingCheck'
import { ReadingCompanion } from './HomeFeature'
import { PageLink } from './StudentNav'
import './my-page.css'

const backgrounds = ['Paper', 'Mint', 'Sky', 'Apricot', 'Lavender'] as const
const colours = ['#fffdf7', '#e3f1e8', '#e1edf7', '#fae8d4', '#eee8f5']
const tabs = [
  ['page', '#me', 'My page', '我的頁面'], ['habits', '#me/habits', 'How I learn', '我的學習方式'],
  ['trophies', '#me/trophies', 'Trophies', '獎章'], ['learning', '#me/progress', 'My learning', '我的學習'],
  ['mood', '#me/mood', 'Effort and mood', '努力與心情'], ['setup', '#me/setup', 'Set up', '個人設定'],
] as const
type Page = typeof tabs[number][0]

export function MeTabs({ active, about, colour }: { active: Page; about?: string; colour?: string }) {
  const { t } = useLocale()
  const student = loadStudent()
  const intro = about ?? (student && localStorage.getItem('lexiguide.profile.about.' + student.studentId))
  const paper = colour ?? (student && localStorage.getItem('lexiguide.profile.background.' + student.studentId))
  return <>
    <header className="me-identity">
      <div className="me-portrait me-profile-card" data-colour={paper}><ReadingCompanion compact /></div>
      <div>
        <h1 aria-label={t('Me', '我的')}>{student?.name ?? t('Me', '我的')}</h1>
        {intro && <p>{intro}</p>}
        <p>{student ? t(student.grade, student.grade.replace('Form ', '中')) : t('Guest · This browser', '訪客 · 此瀏覽器')}</p>
        <div className="me-shortcuts">
          <PageLink href="#practice/school"><NavIcon name="Work" />{t('School practice', '學校練習')}</PageLink>
          <PageLink href="#practice/game"><NavIcon name="More" />{t('Games', '遊戲')}</PageLink>
        </div>
      </div>
    </header>
    <nav className="me-tabs" aria-label={t('Me sections', '個人頁面導覽')}>
      {tabs.map(([id, href, en, zh]) => <PageLink key={id} href={href} aria-current={active === id ? 'page' : undefined}>{t(en, zh)}</PageLink>)}
    </nav>
  </>
}

export function StoryAward() {
  const { t } = useLocale()
  const finished = readingLessons.filter(item => lastCompletion(item))
  return <article className="me-award" data-earned={!!finished.length}>
    <svg viewBox="0 0 72 92" width="68" aria-hidden="true" fill="none" stroke="#273532" strokeWidth="2" strokeLinejoin="round">
      <path fill={finished.length ? '#215d50' : '#b6bdb7'} d="M19 49 10 88l26-12 26 12-9-39Z"/>
      <circle cx="36" cy="35" r="31" fill={finished.length ? '#dfa572' : '#eee8d9'}/>
      <circle cx="36" cy="35" r="26" strokeDasharray="2 4" opacity=".6"/>
      <path d="M36 25q-8-4-16-2v22q8-2 16 2 8-4 16-2V23q-8-2-16 2v22"/>
    </svg>
    <div><h3>{t('Story finisher', '完成故事')}</h3>
      <p>{finished.length ? t('Earned for completing ' + finished.map(item => item.title).join(' and ') + '.',
        '已完成 ' + finished.map(item => item.title).join(' 和 ') + '，獲得此獎章。') : t('Complete a story to earn this badge.', '讀完一篇故事便可獲得此獎章。')}</p></div>
  </article>
}

function Portfolio() {
  const { t } = useLocale()
  const owner = workOwner()
  const key = 'lexiguide.profile.shelf.' + owner
  const works = readingLessons.filter(item => lastCompletion(item)).map(item => ({
    href: item.reader, title: item.title, label: t('Reading', '閱讀'),
  }))
  // Show only saved personal writing, never a classroom submission or an unsaved draft.
  for (const id of [...Object.keys(personalTasks), ...customWritingIds(owner)]) {
    try {
      const draft = JSON.parse(localStorage.getItem('lexiguide.composition.' + owner + '.' + id) ?? 'null')
      if (draft?.step !== 'feedback' || !writingReadyForReview(draft.revision ?? draft, id === 'email')) continue
      const title = personalTasks[id as keyof typeof personalTasks]?.title ?? draft.custom?.prompt
      if (typeof title === 'string' && title.trim()) works.push({
        href: '#write/task/' + id + '/feedback', title, label: t('Writing', '寫作'),
      })
    } catch { /* An unreadable draft should not hide other work. */ }
  }
  const [selected, setSelected] = useState<string[]>(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(key) ?? 'null')
      if (Array.isArray(stored)) return works.filter(w => stored.includes(w.href)).slice(0, 4).map(w => w.href)
    } catch { /* Use the current learner's available work. */ }
    return works.slice(0, 4).map(w => w.href)
  })
  return <section>
    <h2>{t('Work I am proud of', '我引以為傲的作品')}</h2>
    <p>{works.length ? t('Pick up to 4 to show on your page.', '選擇最多四份作品放在我的頁面。') :
      t('Complete a story or finish a piece of writing to add it here.', '讀完一篇故事或完成一篇寫作，就可以放在這裏。')}</p>
    <div className="me-shelf">
      {works.filter(w => selected.includes(w.href)).map(w => <PageLink href={w.href} key={w.href}>
        <strong lang="en">{w.title}</strong><small>{w.label}</small></PageLink>)}
      {!works.length && <PageLink href="#read"><NavIcon name="Read" />{t('Choose a story', '選擇故事')}</PageLink>}
    </div>
    <div className="me-options">{works.map(w => {
      const visible = selected.includes(w.href)
      return <button key={w.href} lang="en" aria-pressed={visible} disabled={!visible && selected.length >= 4} onClick={() => {
        const next = visible ? selected.filter(href => href !== w.href) : [...selected, w.href]
        localStorage.setItem(key, JSON.stringify(next))
        setSelected(next)
      }}>{w.title}</button>
    })}</div>
  </section>
}

export function MePage({ student, setup }: { student: Student | null; setup: boolean }) {
  const { t } = useLocale()
  const key = student && 'lexiguide.profile.background.' + student.studentId
  const aboutKey = student && 'lexiguide.profile.about.' + student.studentId
  const [colour, setColour] = useState(() => (key && localStorage.getItem(key)) || backgrounds[0])
  const [about, setAbout] = useState(() => (aboutKey && localStorage.getItem(aboutKey)) || '')
  const edit = <PageLink href="#me/profile">{student ? t('Edit learner profile', '編輯學生檔案') : t('Create learner profile', '建立學生檔案')}</PageLink>
  const { fontSize } = loadSettings()
  const settings = <PageLink href="#me/settings">{t('Settings', '設定')}</PageLink>
  const change = (next: string) => {
    if (key) localStorage.setItem(key, next)
    setColour(next)
  }
  const labels = ['紙白', '薄荷綠', '天藍', '杏色', '薰衣草紫']
  return <main className="student-home me-space">
    <MeTabs active={setup ? 'setup' : 'page'} about={about} colour={colour} />
    {setup ? <div className="me-columns">
      <section><h2>{t('My answers', '我的答案')}</h2>
        <p>{t('These settings and checks stay in this browser.', '設定與起點練習只會儲存在此瀏覽器。')}</p>
        <div className="me-answer"><div><small>{t('Name and year', '名字與年級')}</small>
          <strong>{student ? student.name + ' · ' + t(student.grade, student.grade.replace('Form ', '中')) : t('Guest', '訪客')}</strong></div>{edit}</div>
        <div className="me-answer"><div><strong>{t('Reading and voice', '閱讀與語音')}</strong>
          <p>{t('Choose a reading layout, voice or input language.', '選擇閱讀排版、語音或輸入語言。')}</p></div>{settings}</div>
        <div className="me-answer"><div><strong>{t('Reading sample', '試讀')} · {fontSize} px</strong>
          <p className="reading-sample" lang="en">The ferry takes us across the harbour.</p></div>
          <PageLink href="#me/fit">{t('Compare three layouts', '比較三種排版')}</PageLink>
        </div>
      </section>
      <StartingCheckProgress />
    </div> : <div className="me-columns">
      <div className="me-stack">
        <Portfolio />
        <section><h2>{t('Best trophies', '精選獎章')}</h2><StoryAward /></section>
        <PageLink href="#me/progress">{t('My Progress', '我的學習進度')}</PageLink>
      </div>
      <section className="me-custom"><h2>{t('Design my page', '設計我的頁面')}</h2>
        {key && aboutKey && <>
          <label>{t('One line about me', '用一句話介紹自己')}
            <input maxLength={80} value={about} onChange={e => { setAbout(e.target.value); localStorage.setItem(aboutKey, e.target.value) }} />
          </label>
          <p>{t('Saved in this browser. Leave out contact details.', '只儲存在此瀏覽器。請勿填寫聯絡資料。')}</p>
          <label>{t('My page background', '我的頁面背景')}
            <select value={colour} onChange={event => change(event.target.value)}>
              {backgrounds.map((value, index) => <option key={value} value={value}>{t(value, labels[index])}</option>)}
            </select>
          </label>
          <div className="me-swatches">{backgrounds.map((value, index) => <button key={value} aria-label={t(value, labels[index])}
            aria-pressed={value === colour} style={{ backgroundColor: colours[index] }} onClick={() => change(value)} />)}</div>
        </>}
        {edit}{settings}
      </section>
    </div>}
  </main>
}
