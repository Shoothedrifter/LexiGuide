import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { clientHeaders } from '../../../shared/client-headers'
import {
  disposePages, fields, openPracticePdf, paintPage, reviewedPages, toggleCover, type PageCheck,
} from '../../lib/redact-pdf'
import './pdf-review.css'

type Props = { lang: 'en' | 'zh'; userId: string; role: 'student' | 'teacher' | 'guardian' }
type Item = { id: string; revision: number; own: boolean; status: 'draft' | 'published' | 'private' | 'withdrawn' }
type Question = { id: string; prompt: string; page: number; paragraph: number }
type Document = Item & {
  pages: { page: number; blob: string; quality: string; paragraphs: string[] }[]
  level?: string; purpose?: string; classId?: string; questions?: Question[]; question?: Question
}
type Library = { classes: string[]; items: Item[]; retentionDays: number }
type Copy = (en: string, zh: string) => string
const root = '/api/pilot/materials/pdf'
const path = (item: Item) => '/' + item.id + '/' + item.revision

async function request<T>(suffix: string, signal: AbortSignal, data?: unknown, remove = false): Promise<T> {
  const body = data === undefined ? undefined : JSON.stringify(data)
  if (body && body.length > 128 * 1024) throw Error('File limit')
  const response = await fetch(root + suffix, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(32000)]),
    method: remove ? 'DELETE' : body ? 'POST' : 'GET', headers: clientHeaders(Boolean(body)), body,
    credentials: 'same-origin', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer',
  })
  if (!response.ok) throw Error('Check access and revision')
  return response.json()
}

export function PdfReview({ lang, role, userId }: Props) {
  if (role === 'guardian') return null
  const t: Copy = (en, zh) => lang === 'en' ? en : zh
  return <Workshop key={userId} teacher={role === 'teacher'} t={t} />
}

function Workshop({ teacher, t }: { teacher: boolean; t: Copy }) {
  const [library, setLibrary] = useState<Library>()
  const [doc, setDoc] = useState<Document>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [source, setSource] = useState<{ pages: HTMLCanvasElement[]; previous?: Item }>()
  const active = useRef<AbortController>()
  const pages = useRef<HTMLCanvasElement[]>([])
  const title = useRef<HTMLHeadingElement>(null)

  const clear = useCallback(() => {
    active.current?.abort()
    disposePages(pages.current)
    pages.current = []
    setSource(undefined)
    setDoc(undefined)
    setBusy(false)
    setFailed(false)
  }, [])

  const run = useCallback(async (job: (signal: AbortSignal) => Promise<void>) => {
    active.current?.abort()
    const task = active.current = new AbortController()
    setFailed(false)
    setBusy(true)
    try {
      await job(task.signal)
    } catch {
      if (!task.signal.aborted) {
        clear()
        setLibrary(undefined)
        setFailed(true)
      }
    } finally {
      if (!task.signal.aborted) setBusy(false)
    }
  }, [clear])

  const refresh = useCallback(() => {
    clear()
    void run(async signal => {
      const next = await request<Library>('', signal)
      if (!signal.aborted) setLibrary(next)
    })
  }, [run, clear])

  useEffect(() => {
    refresh()
    const leave = () => { clear(); setLibrary(undefined) }
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      active.current?.abort()
      disposePages(pages.current)
    }
  }, [clear, refresh])

  useEffect(() => {
    if (!source) return
    const expiry = window.setTimeout(refresh, 5 * 60 * 1000)
    return () => window.clearTimeout(expiry)
  }, [source, refresh])

  // Invalidate an open preview after withdrawal, deletion or a change of authorization.
  useEffect(() => {
    if (!doc || busy) return
    const controller = new AbortController()
    let pending = false
    async function verify() {
      if (pending || !doc) return
      pending = true
      try {
        const next = await request<Library>('', controller.signal)
        if (controller.signal.aborted) return
        setLibrary(next)
        if (!next.items.some(item => path(item) === path(doc) && item.status === doc.status)) setDoc(undefined)
      } catch {
        if (!controller.signal.aborted) { clear(); setLibrary(undefined); setFailed(true) }
      } finally {
        pending = false
      }
    }
    const poll = window.setInterval(verify, 5000)
    window.addEventListener('focus', verify)
    return () => { controller.abort(); window.clearInterval(poll); window.removeEventListener('focus', verify) }
  }, [doc, busy, clear])

  useLayoutEffect(() => {
    // Finishing a library fetch must not steal focus from the workspace controls.
    if (!busy && document.activeElement === document.body) title.current?.focus()
  }, [doc, source, busy])

  function open(previous?: Item) {
    clear()
    void run(async signal => {
      const loaded = await openPracticePdf(signal)
      if (signal.aborted) { disposePages(loaded); return }
      pages.current = loaded
      setSource({ pages: loaded, previous })
    })
  }
  function show(suffix: string, data?: unknown) {
    void run(async signal => {
      const next = await request<Document>(suffix, signal, data)
      if (!signal.aborted) setDoc(next)
    })
  }
  function save(checks: PageCheck[], license: unknown) {
    if (!source) return
    const previous = source.previous
    void run(async signal => {
      const payload = {
        reviewedPages: await reviewedPages(source.pages, checks, signal),
        ...(teacher ? { license } : {}),
        ...(previous ? { materialId: previous.id, expectedVersion: previous.revision } : {}),
      }
      const next = await request<Document>('', signal, payload)
      if (signal.aborted) return
      disposePages(pages.current)
      pages.current = []
      setSource(undefined)
      setDoc(next)
    })
  }
  function remove(id: string) {
    void run(async signal => {
      await request('/' + id, signal, undefined, true)
      if (!signal.aborted) refresh()
    })
  }

  const label = {
    private: t('Private reading', '私人閱讀'), draft: t('Teaching draft', '教材草稿'),
    published: t('Class reading', '班級閱讀'), withdrawn: t('Withdrawn', '已撤回'),
  }
  return <section className="pdf-review" aria-busy={busy}>
    <h1 ref={title} tabIndex={-1}>{t('PDF workshop', 'PDF 教材工房')}</h1>
    <p>{t('Practice with a fictional two-page story. Personal PDFs are disabled.',
      '以兩頁虛構故事練習。個人 PDF 已停用。')}</p>
    {library && <p>{t('Covered images and recognized text are kept for ', '遮蓋後的頁面及文字保留 ')}
      {library.retentionDays}{t(library.retentionDays === 1 ? ' day.' : ' days.', ' 天。')}</p>}
    {busy && <p role="status">{t('Checking pages and access…', '正在核對頁面及權限…')}</p>}
    {failed && <p role="alert">{t('Unable to verify the pages or access. The preview was cleared. Refresh the library to check the saved versions.',
      '未能核對頁面或權限，預覽已清除。請重新整理書庫以查看已存版本。')}</p>}
    {source ? <ReviewPages {...{ teacher, t, busy, save }} pages={source.pages} cancel={clear} /> :
      doc ? <Reader key={path(doc) + doc.status} {...{ doc, t, busy, show, remove }} classes={library?.classes ?? []}
        back={refresh} label={label[doc.status]}
        revise={library?.items.some(item => item.id === doc.id && item.revision > doc.revision) ? undefined : () => open(doc)} /> :
        <>
          <div className="pdf-layout">
            <article>
              <h2>{t('The garden gate', '花園的閘門')}</h2>
              <p>{t('Cover the name, class and score on both pages. You can check each image before it leaves this device.',
                '請遮蓋兩頁上的姓名、班別和分數。傳送前可逐頁核對圖片。')}</p>
              <div className="pdf-actions">
                {library && <button className="pdf-primary pilot-primary" disabled={busy} onClick={() => open()}>{t('Open practice PDF', '開啟練習 PDF')}</button>}
                <button onClick={refresh} disabled={busy}>{t('Refresh library', '重新整理書庫')}</button>
              </div>
            </article>
            <article>
              <h2>{teacher ? t('Before you share', '分享前核對') : t('Private reading', '私人閱讀')}</h2>
              <p>{teacher ? t('Confirm permission, purpose and level. Check the recognized text and its source before publishing to a class.',
                '請確認使用權、教學用途及程度。核對辨識文字及試題出處後，再發佈至班級。')
                : t('Only you can open your personal copies. Your teacher cannot use them as class material.', '只有你可以開啟私人副本。老師不能把它們用作班級教材。')}</p>
            </article>
          </div>
          {library && <article><h2>{t('Library', '書庫')} · {library.items.length}</h2>
            {!library.items.length && <p>{t('No saved revisions yet.', '尚未儲存版本。')}</p>}
            {library.items.map(item => <div key={path(item)} className="pdf-actions">
              <button disabled={busy} onClick={() => show(path(item))}>{label[item.status]} · v{item.revision}</button>
              <small>{item.id.slice(0, 8)}</small>
            </div>)}
          </article>}
        </>}
  </section>
}

function ReviewPages({ teacher, pages, t, busy, save, cancel }: {
  teacher: boolean; pages: HTMLCanvasElement[]; t: Copy; busy: boolean
  save: (checks: PageCheck[], license: unknown) => void; cancel: () => void
}) {
  const [page, setPage] = useState(0)
  const [checks, setChecks] = useState<PageCheck[]>(() => pages.map(() => ({ masks: {}, reviewed: false })))
  const [rights, setRights] = useState(false)
  const [purpose, setPurpose] = useState('')
  const [level, setLevel] = useState('')
  const canvas = useRef<HTMLCanvasElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const current = checks[page]
  const complete = checks.every(check => check.reviewed) && (!teacher || Boolean(rights && purpose && level))
  const change = (next: PageCheck) => setChecks(checks.map((check, i) => i === page ? next : check))

  useLayoutEffect(() => {
    const display = canvas.current!
    paintPage(display, pages[page], current)
    return () => { display.width = 0 }
  }, [pages, page, current])
  useLayoutEffect(() => { heading.current?.focus() }, [page])

  return <article className="pdf-layout pdf-inspect">
    <div className="pdf-column">
      <h2 ref={heading} tabIndex={-1}>{t('Page ' + (page + 1) + ' of 2', '第 ' + (page + 1) + ' 頁，共 2 頁')}</h2>
      <p>{t('Cover each header field, then check the full page. Changing a cover resets this page’s check.',
        '請逐一遮蓋頁首資料，再核對整頁。更改遮蓋後需要重新確認這一頁。')}</p>
      <canvas ref={canvas} role="img" aria-label={t('Practice scan with name, class and score across the top',
        '練習掃描頁，頁首依次為姓名、班級及分數')} />
      <div className="pdf-actions">{fields.map(field => {
        const covered = Boolean(current.masks[field])
        return <button key={field} disabled={busy} aria-pressed={covered} onClick={() => change(toggleCover(current, field))}>
          {t((covered ? 'Uncover ' : 'Cover ') + field,
            (covered ? '取消遮蓋' : '遮蓋') + { name: '姓名', class: '班級', score: '分數' }[field])}
        </button>
      })}</div>
      <label><input type="checkbox" disabled={busy || fields.some(f => !current.masks[f])}
        checked={current.reviewed} onChange={e => change({ ...current, reviewed: e.target.checked })} />
        {t('I checked this covered page', '我已核對本頁的遮蓋結果')}</label>
      <div className="pdf-actions">
        <button disabled={busy} onClick={() => setPage(1 - page)}>{t('Go to page ' + (2 - page), '前往第 ' + (2 - page) + ' 頁')}</button>
        <span role="status">{checks.filter(c => c.reviewed).length} / 2 {t('checked', '已核對')}</span>
      </div>
    </div>
    <div className="pdf-column">
      {teacher && <fieldset disabled={busy}>
        <legend>{t('Teaching use', '教材用途')}</legend>
        <label><input type="checkbox" checked={rights} onChange={e => setRights(e.target.checked)} />
          {t('I have permission to use this exercise', '我有權使用這份練習')}</label>
        <label>{t('Teaching purpose', '教學用途')}
          <select value={purpose} onChange={e => setPurpose(e.target.value)}>
            <option value="">{t('Choose a purpose', '選擇用途')}</option>
            <option value="discussion">{t('Discussion', '課堂討論')}</option>
            <option value="close-reading">{t('Close reading', '精讀')}</option>
          </select>
        </label>
        <label>{t('Suggested level', '建議程度')}
          <select value={level} onChange={e => setLevel(e.target.value)}>
            <option value="">{t('Choose a level', '選擇程度')}</option>
            {['F1', 'F2', 'F3'].map(value => <option key={value}>{value}</option>)}
          </select>
        </label>
      </fieldset>}
      <p>{t('Only the two covered images will be sent for local OCR. The PDF stays here. This preview closes after five minutes.',
        '只會傳送兩張遮蓋後的圖片作本地文字辨識。PDF 留在裝置上。預覽將於五分鐘後關閉。')}</p>
      <div className="pdf-actions">
        <button className="pdf-primary pilot-primary" disabled={busy || !complete} onClick={() => save(checks, { rights, purpose, level })}>
          {t('Read covered pages', '辨識已遮蓋頁面')}</button>
        <button onClick={cancel}>{t('Discard PDF', '放棄 PDF')}</button>
      </div>
    </div>
  </article>
}

function Reader({ doc, label, classes, t, busy, show, back, revise, remove }: {
  doc: Document; label: string; classes: string[]; t: Copy; busy: boolean
  show: (suffix: string, data: unknown) => void; back: () => void; revise?: () => void; remove: (id: string) => void
}) {
  const [checked, setChecked] = useState<number[]>([])
  const [group, setGroup] = useState('')
  const [selection, setSelection] = useState('')
  const [verified, setVerified] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const question = doc.question ?? doc.questions?.find(q => q.id === selection)
  const anchor = (page: number, paragraph: number) => 'pdf-' + doc.id + '-' + doc.revision + '-' + page + '-' + paragraph
  const source = question && <div className="pdf-question">
    <strong lang="en">{question.prompt}</strong>
    <span>v{doc.revision} · {t('Page ', '頁 ')}{question.page} · {t('Paragraph ', '段 ')}{question.paragraph}</span>
    <button onClick={() => document.getElementById(anchor(question.page, question.paragraph))?.focus()}>
      {t('Go to source', '返回原文')}</button>
  </div>

  return <article>
    <div className="pdf-actions"><button disabled={busy} onClick={back}>{t('Back to library', '返回書庫')}</button>
      <strong>{label} · v{doc.revision}</strong></div>
    <h2>{t('The garden gate', '花園的閘門')}</h2>
    {doc.level && <p>{doc.level} · {doc.purpose === 'discussion' ? t('Discussion', '課堂討論') : t('Close reading', '精讀')}
      {doc.classId && ' · ' + doc.classId}</p>}
    {doc.status === 'private' && <p>{t('Only you can open this personal reading.', '只有你可以開啟這份私人閱讀。')}</p>}
    {doc.question && source}
    <p>{t('OCR can miss words. Compare the text with each covered image.', '文字辨識可能有誤。請逐頁對照圖片及文字。')}</p>
    {doc.pages.map(page => {
      const image = 'data:image/png;base64,' + page.blob
      return <section key={page.page}>
        <h3>{t('Page ', '頁 ')}{page.page}</h3>
        {page.quality !== 'ready' && <p role="alert">{t('Low OCR confidence. Check the words carefully before using this page.',
          '文字辨識信心較低，使用前請仔細核對。')}</p>}
        <img alt={t('Covered scan of page ', '已遮蓋掃描頁 ') + page.page} src={image} />
        <a href={image} download={'reading-v' + doc.revision + '-p' + page.page + '.png'}>
          {t('Download covered page ', '下載已遮蓋頁面 ')}{page.page}</a>
        {page.paragraphs.map((text, i) => <p key={i} lang="en" tabIndex={-1} className="pdf-paragraph"
          id={anchor(page.page, i + 1)}>{text}</p>)}
        {doc.status === 'draft' && <label><input type="checkbox" disabled={busy} checked={checked.includes(page.page)}
          onChange={e => setChecked(e.target.checked ? [...checked, page.page] : checked.filter(n => n !== page.page))} />
          {t('I checked the OCR on page ', '我已核對文字辨識結果，第 ')}{page.page}</label>}
      </section>
    })}
    {doc.status === 'draft' && <fieldset disabled={busy}>
      <legend>{t('Prepare a class reading', '製作班級閱讀教材')}</legend>
      <label>{t('Class for this lesson', '授課班級')}
        <select value={group} onChange={e => setGroup(e.target.value)}>
          <option value="">{t('Choose a class', '選擇班級')}</option>
          {classes.map(id => <option key={id}>{id}</option>)}
        </select>
      </label>
      <label>{t('Reading question', '閱讀問題')}
        <select value={selection} onChange={e => { setSelection(e.target.value); setVerified(false) }}>
          <option value="">{t('Choose a question', '選擇問題')}</option>
          {doc.questions?.map(q => <option key={q.id} value={q.id} lang="en">{q.prompt}</option>)}
        </select>
      </label>
      {!doc.questions?.length && <p role="alert">{t('No source matched the OCR. Keep this revision private.',
        '未能從辨識文字定位原文，本版本不能發佈。')}</p>}
      {source}
      <label><input type="checkbox" checked={verified} disabled={!question} onChange={e => setVerified(e.target.checked)} />
        {t('I checked the question and source', '我已核對試題及原文')}</label>
      {group && question && <p>{t('Class reading', '班級閱讀')} · {group} · v{doc.revision} · {checked.length}/{doc.pages.length} {t('checked', '已核對')}</p>}
      <button className="pdf-primary pilot-primary" disabled={!question || !verified || !classes.includes(group) || checked.length !== doc.pages.length}
        onClick={() => show(path(doc) + '/publish', {
          classId: group, questionId: selection, questionReviewed: verified, ocrReviewed: [...checked].sort(),
        })}>{t('Publish to class', '發佈至班級')}</button>
    </fieldset>}
    {doc.own && <div className="pdf-actions">
      {doc.status === 'published' && <button disabled={busy} onClick={() => show(path(doc) + '/withdraw', {})}>
        {t('Withdraw from class', '從班級撤回')}</button>}
      {revise && <button disabled={busy} onClick={revise}>{t('Create new revision', '建立新版本')}</button>}
      {deleting ? <>
        <strong>{t('This removes every version and all its source links.', '將會刪除所有版本及其原文連結。')}</strong>
        <button disabled={busy} onClick={() => remove(doc.id)}>{t('Confirm deletion', '確認刪除')}</button>
        <button disabled={busy} onClick={() => setDeleting(false)}>{t('Keep material', '保留教材')}</button>
      </> : <button disabled={busy} onClick={() => setDeleting(true)}>{t('Delete all revisions', '刪除所有版本')}</button>}
    </div>}
  </article>
}
