import { useEffect, useState } from 'react'
import { StudentHeader } from '../Student/StudentNav'
import { BrandLogo } from '../Brand/BrandLogo'
import { loadSettings } from '../../lib/store'
import { ReadingPreview } from './ReadingPreview'
import type { ReadingLesson } from '../../lib/reading-lessons'
import { StudentReading } from './StudentReading'
import { TeacherReport } from './TeacherReport'
import type { Lang } from './reading-api'
import './evidence.css'

export function EvidenceWorkspace({ route, lesson }: { route: string; lesson?: ReadingLesson }) {
  const [lang, setLang] = useState<Lang>(() => localStorage.getItem('lexiguide.reading.language') === 'zh' ? 'zh' : 'en')
  const teacher = route.startsWith('#city-report')
  const zh = lang === 'zh'
  useEffect(() => {
    const settings = loadSettings()
    document.body.dataset.bg = settings.bgColor
    document.body.dataset.readingLayout = settings.readingLayout ?? 'standard'
    document.documentElement.style.setProperty('--font-scale', String(settings.fontSize / 18))
  }, [])
  const languageButton = <button type="button" onClick={() => {
    const next = zh ? 'en' : 'zh'
    setLang(next)
    localStorage.setItem('lexiguide.reading.language', next)
  }}>{zh ? 'English' : '繁中'}</button>
  return <div className="student-home lesson-shell" lang={zh ? 'zh-Hant' : 'en'}>
    {teacher ? <header className="student-bar lesson-bar"><a href="#student-home" aria-label={zh ? '學生首頁' : 'Student home'}><BrandLogo /></a>
      <nav aria-label={zh ? '示範角色' : 'Demo views'}>
        <a href="#read">{zh ? '學生' : 'Student'}</a>
        <a href={route} aria-current="page">{zh ? '教師' : 'Teacher'}</a>
      </nav>
      {languageButton}
    </header> : <StudentHeader active="Read" zh={zh}>{languageButton}</StudentHeader>}
    {teacher ? <TeacherReport token={route.split('/')[1] ?? ''} lang={lang} /> : lesson && (route === lesson.preview ? <ReadingPreview key={lesson.pack} lesson={lesson} lang={lang} /> : <StudentReading key={lesson.pack} lesson={lesson} lang={lang} />)}
  </div>
}
