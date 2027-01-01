import { useRef, useState } from 'react'
import { shortEmail } from '../../lib/writing-tasks'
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
  const [filter, setFilter] = useState('')
  const query = filter.trim().toLowerCase()
  const visible = items.filter(entry => entry.title.toLowerCase().includes(query))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  function update(next: typeof draft) { setDraft(next); sessionStorage.setItem(key, JSON.stringify(next)) }
  const rubric = kind === 'rubrics'
  const label = rubric ? t('Rubrics', '評分準則') : t('Materials', '參考材料')
  const input = useRef<HTMLInputElement>(null)
  const samples = [
    { title: t('Personal account', '個人經歷'), text: t('Describe the place, order the events and include one concrete detail.', '描述地點，按順序交代事件，並寫出一項具體細節。') },
    { title: t('Short email', '短電郵'), text: t(shortEmail.rubric, '寫清楚電郵主旨、見面時間和地點，並在結尾請對方回覆。') },
  ]
  function duplicate(source: typeof draft) {
    if ((draft.title || draft.text) && !window.confirm(t('Replace the current draft with this copy?', '以此副本取代目前的草稿？'))) return
    const suffix = t(' (copy)', '（副本）')
    update({ title: source.title.slice(0, 100 - suffix.length) + suffix, text: source.text })
    setError('')
    if (item) navigate(library)
    else input.current?.focus()
  }
  const assign = (entry: LibraryItem) => <PageLink href={base + '/assign/' + kind + '/' + entry.id}>
    {rubric ? t('Set work with this rubric', '使用此評分準則布置作業') : t('Set work with this material', '附上此參考材料布置作業')}
  </PageLink>
  const copyLabel = t('Copy and edit', '複製並編輯')
  const reference = t('Reference only. Not used for scoring.', '參考材料，不參與判題')
  if (item) return <section className="class-studio">
    <PageLink href={library}>{t('Back to ', '返回') + label}</PageLink>
    <h1>{item.title}</h1>
    <article className="portal-card class-reading">
      <h2>{t('Read-only teacher preview', '教師唯讀預覽')}</h2>
      {!rubric && <strong>{reference}</strong>}
      <p className="draft-text">{item.text}</p>
      <div className="class-links">{assign(item)}<button onClick={() => duplicate(item)}>{copyLabel}</button></div>
    </article>
  </section>

  const catalogue = <section className="portal-card classroom-form">
    {rubric && <section aria-label={t('Rubric templates', '評分準則範本')}>
      <h2>{t('Use a template', '使用範本')}</h2>
      {samples.map(sample => <article className="class-example" key={sample.title}>
        <strong>{sample.title}</strong><p>{sample.text}</p>
        <button disabled={busy} onClick={() => duplicate(sample)}>{copyLabel}</button>
      </article>)}
    </section>}
    <h2>{t('Library', '資料庫')} · {items.length}</h2>
    {!items.length && <p>{copy(rubric ? 'emptyRubrics' : 'emptyMaterials')}</p>}
    {items.length > 1 && <label>{t('Filter by title', '按名稱篩選')}
      <input type="search" value={filter} onChange={e => setFilter(e.target.value)} />
    </label>}
    {items.length > 0 && !visible.length && <p role="status">{t('No matching titles.', '沒有符合的名稱。')}</p>}
    {visible.map(entry => <article key={entry.id} className="class-entry">
      <strong><PageLink href={library + '/' + entry.id}>{entry.title}</PageLink></strong>
      <div className="class-links">
        <PageLink href={library + '/' + entry.id}>{t('Preview', '預覽')}</PageLink>
        {assign(entry)}
      </div>
    </article>)}
  </section>
  return <section className="class-studio">
    <header className="class-links"><h1>{label}</h1><PageLink href={base}>{t('Teacher Today', '教師今日概覽')}</PageLink></header>
    <p className="class-tip">{rubric ? t('Copy a template or write your own criteria. Save a copy to use it in an assignment.',
      '複製範本或自行編寫準則，儲存後即可用於布置作業。') : reference}</p>
    <div className="class-pair">
      {rubric && catalogue}
      <form className="portal-card classroom-form" onSubmit={async e => {
        e.preventDefault()
        if (busy) return
        setBusy(true)
        try {
          await act({ action: rubric ? 'rubric' : 'material', title: draft.title, text: draft.text })
          update({ title: '', text: '' })
          setFilter('')
          setError('')
        }
        catch (e) { setError(e instanceof Error ? e.message : 'Could not save.') }
        finally { setBusy(false) }
      }}>
        <h2>{t('Add your own', '自行新增')}</h2>
        <label>{t('Library title', '資料名稱')}<input ref={input} disabled={busy} maxLength={100} required value={draft.title} onChange={e => update({ ...draft, title: e.target.value })} /></label>
        <label>{rubric ? t('Criteria', '準則') : t('Fictional classroom text', '虛構課堂文本')}
          <textarea disabled={busy} rows={6} maxLength={1000} required value={draft.text} onChange={e => update({ ...draft, text: e.target.value })} />
        </label>
        <small>{rubric ? t('One criterion per line. Save up to 1,000 characters here and use up to 500 in an assignment.', '每行寫一項準則。資料庫可儲存 1,000 字，布置作業時最多使用 500 字。') : t('Use fictional details and text you have permission to share.', '請使用虛構資料及有權分享的文字。')} · {draft.text.length}/1000</small>
        <button className="class-primary" disabled={busy || !draft.title.trim() || !draft.text.trim()}>{t('Save to library', '儲存到資料庫')}</button>
        {error && <p role="alert">{errorMessage(error)}</p>}
      </form>
      {!rubric && catalogue}
    </div>
  </section>
}
