import { useState } from 'react'
import type { LibraryItem } from './demo-api'
import { PageLink } from '../Student/StudentNav'
import { navigate } from '../../lib/student-navigation'
import { useClassroomCopy } from './classroom-copy'

interface Props {
  kind: 'materials' | 'rubrics'
  items: LibraryItem[]
  base: string
  id?: string
  act: (command: object) => Promise<void>
}

export function ReferenceMaterial({ item }: { item: LibraryItem }) {
  const { t } = useClassroomCopy()
  return <details open>
    <summary>{item.title}</summary>
    <strong>{t('Reference only. Not used for scoring.', '參考材料，不參與判題')}</strong>
    <p className="draft-text">{item.text}</p>
  </details>
}

export function ClassLibrary({ kind, items, base, id, act }: Props) {
  const { t, copy, errorMessage } = useClassroomCopy()
  const library = base + '/' + kind
  const item = items.find(i => i.id === id)
  const key = library + '.draft'
  const [draft, setDraft] = useState<{ title: string; text: string }>(() => JSON.parse(sessionStorage.getItem(key) ?? 'null') ?? { title: '', text: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  function update(next: typeof draft) { setDraft(next); sessionStorage.setItem(key, JSON.stringify(next)) }
  const rubric = kind === 'rubrics'
  const label = rubric ? t('Rubrics', '評分準則') : t('Materials', '參考材料')
  return <section className="portal-card classroom-form">
    <PageLink href={item ? library : base}>{item ? t('Back to ', '返回') + label : t('Teacher Today', '教師今日概覽')}</PageLink>
    {!rubric && <p>{t('Reference only. Not used for scoring.', '參考材料，不參與判題')}</p>}
    {item ? <><h2>{item.title}</h2><p className="draft-text">{item.text}</p>
      <PageLink href={base + '/assign/' + kind + '/' + item.id}>{rubric ? t('Set work with this rubric', '使用此評分準則布置作業')
        : t('Set work with this material', '附上此參考材料布置作業')}</PageLink>
      <button onClick={() => { update({ title: item.title + t(' (copy)', '（副本）'), text: item.text }); navigate(library) }}>{t('Copy and edit', '複製並編輯')}</button></> :
      <><h2>{label}</h2>
        {!items.length && <p>{copy(rubric ? 'emptyRubrics' : 'emptyMaterials')}</p>}
        {items.map(i => <p key={i.id}><PageLink href={library + '/' + i.id}>{i.title}</PageLink></p>)}
        <form className="classroom-form" onSubmit={async e => {
          e.preventDefault()
          if (busy) return
          setBusy(true)
          try { await act({ action: rubric ? 'rubric' : 'material', ...draft }); update({ title: '', text: '' }); setError('') }
          catch (e) { setError(e instanceof Error ? e.message : 'Could not save.') }
          finally { setBusy(false) }
        }}><label>{t('Library title', '資料名稱')}<input maxLength={100} required value={draft.title} onChange={e => update({ ...draft, title: e.target.value })} /></label>
          <label>{rubric ? t('Criteria', '準則') : t('Fictional classroom text', '虛構課堂文本')}<textarea maxLength={1000} required value={draft.text} onChange={e => update({ ...draft, text: e.target.value })} /></label>
          <button disabled={busy}>{t('Save to library', '儲存到資料庫')}</button></form>{error && <p role="alert">{errorMessage(error)}</p>}</>}
  </section>
}
