import { lazy, Suspense, type ComponentType } from 'react'
import type { Lang } from '../EvidenceReading/reading-api'
import './preview-page.css'

import type { WorkInquiry } from '../Classroom/FamilyWork'

type Props = { lang: Lang; role: 'student' | 'teacher' | 'guardian'; userId: string; inquiry?: WorkInquiry; explicitContact?: boolean }
const previews: Record<string, { title: [string, string]; Page: ComponentType<Props> }> = {
  words: { title: ['Word packs', '詞彙包'], Page: lazy(() => import('./WordReviews').then(m => ({ default: m.WordReviews }))) },
  writing: { title: ['Writing workshop', '寫作工房'], Page: lazy(() => import('../Classroom/RubricEditor').then(m => ({ default: m.RubricEditor }))) },
  exams: { title: ['Exam practice', '校測與模擬練習'], Page: lazy(() => import('../Practice/MockPractice').then(m => ({ default: m.MockPractice }))) },
  messages: { title: ['School inbox', '校內信箱'], Page: lazy(() => import('../Classroom/TeacherInbox').then(m => ({ default: m.TeacherInbox }))) },
  games: { title: ['Practice games', '練習遊戲'], Page: lazy(() => import('../Practice/GameLibrary').then(m => ({ default: m.GameLibrary }))) },
  wall: { title: ['Class wall', '班級作品牆'], Page: lazy(() => import('../Practice/GameLibrary').then(m => ({ default: m.GameLibrary }))) },
  pdf: { title: ['PDF workshop', 'PDF 教材工房'], Page: lazy(() => import('../MaterialReader/PdfReview').then(m => ({ default: m.PdfReview }))) },
  chinese: { title: ['Chinese subject', '中文科'], Page: lazy(() => import('../Practice/ChineseSubject').then(m => ({ default: m.ChineseSubject }))) },
}

export const currentPreview = () => location.hash.startsWith('#preview-') ? location.hash.slice(9) : ''

export function PreviewLinks({ allowed, disabled, lang }: { allowed: string[]; disabled: boolean; lang: Lang }) {
  const options = Object.entries(previews).filter(([key]) => allowed.includes(key))
  if (!options.length) return null
  return <nav className="preview-links" aria-label={lang === 'en' ? 'School previews' : '校內試用'}>
    <h2>{lang === 'en' ? 'School previews' : '校內試用'}</h2>
    <div>{options.map(([key, item]) => <button key={key} disabled={disabled} onClick={() => {
      location.hash = 'preview-' + key
    }}>
      {item.title[lang === 'en' ? 0 : 1]}
      <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M3 10h14m-6-6 6 6-6 6" />
      </svg>
    </button>)}</div>
  </nav>
}

export function PreviewPage({ feature, inquiry, explicitContact, ...props }: Props & { feature: string }) {
  const Page = previews[feature]?.Page
  return <main className="pilot-desk pilot-preview">
    <Suspense fallback={<p role="status">{props.lang === 'en' ? 'Opening…' : '正在開啟…'}</p>}>
      {Page && <Page {...props} {...(feature === 'messages' ? { inquiry, explicitContact } : {})} />}
    </Suspense>
  </main>
}
