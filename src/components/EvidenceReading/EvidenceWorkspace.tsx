import { useLocale } from '../../lib/locale'
import { LanguageSwitch } from '../Student/LanguageSwitch'
import { StudentHeader } from '../Student/StudentNav'
import { BrandLogo } from '../Brand/BrandLogo'
import { ReadingPreview } from './ReadingPreview'
import type { ReadingLesson } from '../../lib/reading-lessons'
import { StudentReading } from './StudentReading'
import { TeacherReport } from './TeacherReport'
import './evidence.css'

export function EvidenceWorkspace({ route, lesson }: { route: string; lesson?: ReadingLesson }) {
  const { lang } = useLocale()
  const teacher = route.startsWith('#city-report')
  const zh = lang === 'zh'
  return <div className="student-home lesson-shell" lang={zh ? 'zh-Hant' : 'en'}>
    {teacher ? <header className="student-bar lesson-bar"><a href="#student-home" aria-label={zh ? '學生首頁' : 'Student home'}><BrandLogo /></a>
      <nav aria-label={zh ? '示範角色' : 'Demo views'}>
        <a href="#read">{zh ? '學生' : 'Student'}</a>
        <a href={route} aria-current="page">{zh ? '教師' : 'Teacher'}</a>
      </nav>
      <LanguageSwitch />
    </header> : <StudentHeader active="Read" />}
    {teacher ? <TeacherReport token={route.split('/')[1] ?? ''} lang={lang} /> : lesson && (route === lesson.preview ? <ReadingPreview key={lesson.pack} lesson={lesson} lang={lang} /> : <StudentReading key={lesson.pack} lesson={lesson} lang={lang} />)}
  </div>
}
