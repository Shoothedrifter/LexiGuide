import { useEffect, useState } from 'react'
import { BrandLogo } from '../Brand/BrandLogo'
import { loadSettings } from '../../lib/store'
import { StudentReading } from './StudentReading'
import { TeacherReport } from './TeacherReport'
import type { Lang } from './reading-api'
import './evidence.css'

export function EvidenceWorkspace({ route }: { route: string }) {
  const [lang, setLang] = useState<Lang>(() => localStorage.getItem('lexiguide.reading.language') === 'zh' ? 'zh' : 'en')
  const teacher = route.startsWith('#city-report')
  const zh = lang === 'zh'
  useEffect(() => {
    const settings = loadSettings()
    document.body.dataset.bg = settings.bgColor
    document.documentElement.style.setProperty('--font-scale', String(settings.fontSize / 18))
  }, [])
  return <div className="student-home lesson-shell" lang={zh ? 'zh-Hant' : 'en'}>
    <header className="student-bar lesson-bar"><a href="#student-home" aria-label={zh ? '學生首頁' : 'Student home'}><BrandLogo /></a>
      <nav aria-label={zh ? '示範角色' : 'Demo views'}>
        <a href="#read-city" aria-current={!teacher ? 'page' : undefined}>{zh ? '學生' : 'Student'}</a>
        <a href={teacher ? route : '#city-report'} aria-current={teacher ? 'page' : undefined}>{zh ? '教師' : 'Teacher'}</a>
      </nav>
      <button type="button" onClick={() => { const next = zh ? 'en' : 'zh'; setLang(next); localStorage.setItem('lexiguide.reading.language', next) }}>{zh ? 'English' : '繁中'}</button>
    </header>
    {teacher ? <TeacherReport token={route.split('/')[1] ?? ''} lang={lang} /> : <StudentReading lang={lang} />}
  </div>
}
