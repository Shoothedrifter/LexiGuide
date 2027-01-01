import { useLocale } from '../../lib/locale'
import { LanguageSwitch } from '../Student/LanguageSwitch'
import { StudentLayout } from '../Student/StudentNav'
import { NavIcon, RoleLayout } from '../Layout/RoleLayout'
import { ReadingPreview } from './ReadingPreview'
import type { ReadingLesson } from '../../lib/reading-lessons'
import { StudentReading } from './StudentReading'
import { TeacherReport } from './TeacherReport'
import './evidence.css'

export function EvidenceWorkspace({ route, lesson }: { route: string; lesson?: ReadingLesson }) {
  const { lang } = useLocale()
  const teacher = route.startsWith('#city-report')
  const zh = lang === 'zh'
  if (!teacher && lesson) return <StudentLayout active="Read">
    <div className="student-home lesson-shell" lang={zh ? 'zh-Hant' : 'en'}>
      {route === lesson.preview ? <ReadingPreview key={lesson.pack} lesson={lesson} lang={lang} />
        : <StudentReading key={lesson.pack} lesson={lesson} lang={lang} />}
    </div>
  </StudentLayout>
  return <RoleLayout label={zh ? '示範角色' : 'Demo views'}
    identity={<a className="role-badge" href="#student-home">{zh ? '學生首頁' : 'Student home'}</a>}
    tools={<LanguageSwitch />}
    navigation={<>
      <a href="#read"><NavIcon name="Read" /><span>{zh ? '學生' : 'Student'}</span></a>
      <a href={route} aria-current="page"><NavIcon name="Reports" /><span>{zh ? '教師' : 'Teacher'}</span></a>
    </>}>
    <div className="student-home lesson-shell" lang={zh ? 'zh-Hant' : 'en'}>
      <TeacherReport token={route.split('/')[1] ?? ''} lang={lang} />
    </div>
  </RoleLayout>
}
