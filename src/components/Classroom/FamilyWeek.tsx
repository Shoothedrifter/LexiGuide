import { useCallback, useEffect, useState } from 'react'
import { clientHeaders } from '../../../shared/client-headers'
import type { Lang, Copy } from '../EvidenceReading/reading-api'
import './family-week.css'

type Item = {
  title: string; version: number
  example: { number: number; question: Copy; prompt: Copy } | null
  words: { term: string; meaning: Copy }[]
  suggestion: Copy | null
}
type Week = {
  summary: { change: Copy | null; difficulty: Copy | null } | null
  coverage: { from: string; to: string; assignments: number; questions: number }
  homePrompt: Copy | null
  releasedItems: Item[]
}
type Props = { lang: Lang; learner: string; role: 'student' | 'guardian' | 'teacher' }
type Result<T> = { path: string; data?: T; error?: number }

// Keep only the current authorized response in memory. Both the full release
// and its weekly projection have to disappear on withdrawal or loss of access.
export function useFamilyRelease<T>(path?: string) {
  const [result, setResult] = useState<Result<T>>()
  const [generation, increment] = useState(0)
  const retry = useCallback(() => increment(n => n + 1), [])
  useEffect(() => {
    if (!path) { setResult(undefined); return }
    let active: AbortController | undefined
    let next: number | undefined
    let etag = ''
    async function update(url: string) {
      const controller = new AbortController()
      active = controller
      const timeout = window.setTimeout(() => controller.abort(), 22000)
      try {
        const headers = clientHeaders()
        if (etag) headers['If-None-Match'] = etag
        const response = await fetch(url, { cache: 'no-store', headers, signal: controller.signal })
        if (active !== controller) return
        if (response.status !== 304) {
          if (!response.ok) {
            setResult({ path: url, error: response.status })
            return
          }
          const data = await response.json() as T
          if (active !== controller) return
          etag = response.headers.get('etag') ?? ''
          setResult({ path: url, data })
        }
        next = window.setTimeout(() => void update(url), etag ? 50 : 5000)
      } catch {
        if (active === controller) setResult({ path: url, error: 1 })
      } finally {
        clearTimeout(timeout)
      }
    }
    function cancel() {
      clearTimeout(next)
      active?.abort()
      active = undefined
      etag = ''
    }
    const hide = () => { cancel(); setResult(undefined) }
    const verify = () => {
      hide()
      if (!document.hidden) void update(path)
    }
    verify()
    document.addEventListener('visibilitychange', verify)
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', verify)
    window.addEventListener('offline', hide)
    window.addEventListener('online', verify)
    return () => {
      cancel()
      document.removeEventListener('visibilitychange', verify)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', verify)
      window.removeEventListener('offline', hide)
      window.removeEventListener('online', verify)
    }
  }, [path, generation])
  return { data: result?.path === path ? result?.data : undefined,
    error: result?.path === path ? result?.error : undefined, retry }
}

function ReleasedWork({ item, lang }: { item: Item; lang: Lang }) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  return <article className="family-item">
    <h4>{item.title} · {t('Shared version', '分享版本')} {item.version}</h4>
    {item.example && <div>
      <strong>{t('Question', '例題')} {item.example.number}</strong>
      <p>{item.example.question[lang]}</p>
      <p>{t('Another way to ask', '換個方式問')} · {item.example.prompt[lang]}</p>
    </div>}
    {item.words.length > 0 && <div>
      <strong>{t('Story words', '故事詞語')}</strong>
      <dl>{item.words.map((word, i) => <div key={i}>
        <dt lang="en">{word.term}</dt><dd>{word.meaning[lang]}</dd>
      </div>)}</dl>
    </div>}
    {item.suggestion && <p>{item.suggestion[lang]}</p>}
  </article>
}

export function FamilyWeek({ lang, learner, role }: Props) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const [preview, setPreview] = useState(false)
  const open = role === 'guardian' || preview
  const { data, error, retry } = useFamilyRelease<Week>(open ?
    '/api/pilot/children/' + encodeURIComponent(learner) + '/week' : undefined)
  const coverage = data?.coverage
  return <section className="family-week">
    {role !== 'guardian' && <div className="pilot-row">
      <button aria-expanded={open} onClick={() => setPreview(!open)}>
        {open ? t('Close family preview', '關閉家長預覽') : t('Preview family week', '預覽家長週報')}
      </button>
    </div>}
    {open && <div className="pilot-paper">
      <h3>{t('Family week', '家庭週報')}</h3>
      {error ? <div className="pilot-row">
        <p role="status">{error === 404 ? t('Family reports need current reading and evaluation approval.',
          '家庭週報需要有效的閱讀和評估同意。') : t('Cannot verify access to the report.', '暫時未能確認週報權限。')}</p>
        <button onClick={retry}>{t('Reload family week', '重新載入週報')}</button>
      </div> : !data || !coverage ? <p role="status">{t('Checking access…', '正在確認權限…')}</p> : <>
        <p className="family-period">{coverage.from} – {coverage.to} · {t('Hong Kong', '香港')}</p>
        {!data.summary ? <p role="status">{t('No work shared for this week.', '本週暫無已分享的作業。')}</p> : <>
          <p>{t('Shared assignments', '已分享作業')} · {coverage.assignments}
            {'　'}{t('Questions recorded', '有記錄的題目')} · {coverage.questions}</p>
          <p>{data.summary.change?.[lang] ?? t('No earlier shared work to compare.', '未有上週分享的作業可供比較。')}</p>
          <div>
            <strong>{t('What took another try?', '哪一步需要再試？')}</strong>
            <p>{data.summary.difficulty?.[lang] ?? t('Too little evidence to identify a difficulty.',
              '暫無足夠記錄指出具體困難。')}</p>
          </div>
          {data.homePrompt && <div className="family-prompt">
            <strong>{t('Try asking in Cantonese', '一起傾一傾')}</strong>
            <p lang="yue-Hant">{data.homePrompt.zh}</p>
            {lang === 'en' && <p>{data.homePrompt.en}</p>}
          </div>}
          {data.releasedItems.map((item, index) => <ReleasedWork key={index} item={item} lang={lang} />)}
        </>}
      </>}
    </div>}
  </section>
}
