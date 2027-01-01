import { useEffect, useRef, useState } from 'react'
import { apiRequest, ReadingError, type Copy, type Lang, type Sentence } from './reading-api'
import './measurement.css'

type Props = { learner: string; lang: Lang }
type Wave = 'baseline' | 'weekly' | 'weekly-2' | 'weekly-3' | 'weekly-4' | 'weekly-5' | 'endline'
type Summary = Record<'num' | 'den' | 'missing' | 'beforePick' | 'afterPick' | 'offers' | 'hints' | 'translations' | 'listens' | 'technicalLoss' | 'withdrawn', number>
type Form = { id: string; learnerId: string; wave: Wave; cohort: 'main' | 'listen'; finished: boolean; available: boolean; summary: Summary | null }
type Check = { id: string; version: number; total: number; index: number; finished: boolean; title: string;
  canTransfer: boolean; hintLimit: number; supportVersion: number; sentences: Sentence[]; question: string; picked: boolean; listen: boolean; level: number; hints?: Copy[]; zh?: string }
type Review = { learnerId: string; attemptId: string; seq: number; question: string; sentence: string; reason: string;
  original: string; decision: 'accepted' | 'needs_step' | 'unsure' | null; explanation: string | null }
const base = '/api/pilot/measurements'
const queue = '/api/pilot/reviews'

function Results({ score, lang }: { score: Summary; lang: Lang }) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const fields = { missing: t('Missing','缺測'), beforePick: t('Before choice','選前轉助'), afterPick: t('After choice','選後轉助'),
    offers: t('Automatic previews','自動預覽'), hints: t('Hints','提示'), translations: t('Translations','翻譯'), listens: t('Read-alouds','朗讀'),
    technicalLoss: t('Technical loss','技術問題'), withdrawn: t('Withdrawn','已撤回') }
  return <div>
    <strong>{t('Independent first choices','首次獨立選對')} · {score.den ? score.num + ' / ' + score.den : t('No responses','未有作答')}</strong>
    <ul>{Object.entries(fields).map(([key, label]) => <li key={key}>{label} · {score[key as keyof Summary]}</li>)}</ul>
  </div>
}

export function Assessments({ learner, teacher, lang }: Props & { teacher: boolean }) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const waves: Record<Wave, string> = {
    baseline: t('Baseline','基線測量'), weekly: t('Week 1','第 1 週'), 'weekly-2': t('Week 2','第 2 週'),
    'weekly-3': t('Week 3','第 3 週'), 'weekly-4': t('Week 4','第 4 週'), 'weekly-5': t('Week 5','第 5 週'),
    endline: t('Endline','終測'),
  }
  const [forms, setForms] = useState<Form[]>([])
  const [check, setCheck] = useState<Check>()
  const [choice, setChoice] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [noVoice, setNoVoice] = useState(false)
  const generation = useRef(0)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => () => { generation.current++; window.speechSynthesis?.cancel() }, [])
  useEffect(() => { heading.current?.focus() }, [check?.id, check?.index])

  // A teacher can narrow support without changing the answer version.
  useEffect(() => {
    if (!check || busy) return
    const controller = new AbortController()
    async function verify() {
      if (!check || document.hidden) return
      const request = generation.current
      try {
        const current = await apiRequest<Check>(base + '/' + check.id + '/start', {}, controller.signal)
        if (controller.signal.aborted || request !== generation.current) return
        if (current.finished) { void run(); return }
        if (current.version !== check.version || current.supportVersion !== check.supportVersion ||
            current.level !== check.level) {
          if (current.index !== check.index) setChoice('')
          setCheck(current)
        }
      } catch (e) {
        if (request === generation.current && e instanceof ReadingError && [401,403,404,409].includes(e.status)) {
          setCheck(undefined)
          setForms([])
          setError(true)
          window.speechSynthesis?.cancel()
        }
      }
    }
    const timer = setInterval(verify, 4000)
    document.addEventListener('visibilitychange', verify)
    return () => {
      controller.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', verify)
    }
  }, [check, busy])

  async function run(operation?: () => Promise<Check | undefined>) {
    const request = ++generation.current
    setBusy(true)
    setError(false)
    try {
      const updated = await operation?.()
      if (generation.current !== request) return
      if (updated && !updated.finished) {
        if (updated.index !== check?.index || updated.id !== check?.id) {
          setChoice('')
          setNoVoice(false)
          window.speechSynthesis?.cancel()
        }
        setCheck(updated)
      } else {
        setCheck(undefined)
        window.speechSynthesis?.cancel()
        const result = await apiRequest<{ forms: Form[] }>(base)
        if (request === generation.current) setForms(result.forms.filter(f => f.learnerId === learner))
      }
    } catch {
      if (request !== generation.current) return
      setError(true)
      setForms([])
      setCheck(undefined)
      window.speechSynthesis?.cancel()
    } finally { if (request === generation.current) setBusy(false) }
  }

  function submit(action: string, value = '', voice?: SpeechSynthesisVoice) {
    if (!check || busy) return
    void run(async () => {
      const updated = await apiRequest<Check>(base + '/' + check.id + '/actions',
        { requestId: crypto.randomUUID(), version: check.version, supportVersion: check.supportVersion, action, value })
        .catch(error => {
          if (error instanceof ReadingError && error.status === 409)
            return apiRequest<Check>(base + '/' + check.id + '/start', {})
          throw error
        })
      if (voice && updated.listen && updated.index === check.index && heading.current?.isConnected) {
        const speech = new SpeechSynthesisUtterance([updated.question, ...updated.sentences.map(s => s.text)].join(' '))
        speech.voice = voice
        speech.lang = voice.lang
        speech.onerror = event => { if (!['interrupted', 'canceled'].includes(event.error)) setNoVoice(true) }
        window.speechSynthesis.cancel()
        window.speechSynthesis.speak(speech)
      }
      return updated
    })
  }
  function listen() {
    const voice = window.speechSynthesis?.getVoices().find(v => v.localService && /^en(-|$)/i.test(v.lang))
    setNoVoice(!voice)
    if (voice) submit('listen', '', voice)
  }
  return <details className="assessment skill-panel" onToggle={e => {
    if (e.currentTarget.open) void run()
    else { generation.current++; setCheck(undefined); setForms([]); window.speechSynthesis?.cancel() }
  }}>
    <summary>{t('Independent assessments','獨立測量')}</summary>
    {error && <p role="alert">{t('Access or progress changed. Reopen to check the latest version.','權限或進度已改變，請重新開啟查看最新版本。')}</p>}
    {!check && !error && <div className="pilot-paper">
      {teacher && <form onSubmit={event => {
        event.preventDefault()
        const values = new FormData(event.currentTarget)
        void run(async () => {
          await apiRequest(base, { learnerId: learner, wave: values.get('wave'), listen: values.has('listen') })
          return undefined
        })
      }}>
        <label>{t('Assessment','測量時段')}<select name="wave">{Object.entries(waves).map(([value, label]) =>
          <option value={value} key={value}>{label}</option>)}</select></label>
        <label className="probe-line"><input type="checkbox" name="listen" />
          {t('Approved local read-aloud · separate group','獲准使用本機朗讀 · 獨立分組')}</label>
        <p>{t('Once assigned, the text and group are fixed. Only reviewed or local rehearsal forms are available.',
          '分配後文章與組別固定。只可選用已審核或本機演練題組。')}</p>
        <button disabled={busy}>{t('Assign assessment','分配測量')}</button>
      </form>}
      {!forms.length && !busy && <p>{t('No assessments assigned.','未有分配測量。')}</p>}
      {forms.map(form => <section className="pilot-row" key={form.id}>
        <div><h3>{waves[form.wave]} · {form.cohort === 'listen' ? t('Read-aloud','朗讀組') : t('Independent','獨立組')}</h3>
          {form.summary && <Results score={form.summary} lang={lang} />}
          {!form.available && <p>{t('Response window closed.','作答期限已過。')}</p>}
        </div>
        {!teacher && form.available && !form.finished && <button disabled={busy}
          onClick={() => void run(() => apiRequest<Check>(base + '/' + form.id + '/start', {}))}>
          {t('Open assessment','開始或繼續測量')}</button>}
      </section>)}
    </div>}
    {check && <div className="pilot-paper">
      <h3 tabIndex={-1} ref={heading} lang="en">{check.title} · {check.index + 1} / {check.total}</h3>
      <p>{t('Only your first choice counts. Switching to practice records this item as assisted.',
        '只計首次選擇。轉用練習後，本題會記為已用支援。')}</p>
      <fieldset disabled={busy}><legend lang="en">{check.question}</legend>
        {check.zh && <p lang="zh-Hant">{check.zh}</p>}
        {check.sentences.map(s => <label key={s.id} className="probe-line">
          <input type="radio" name="evidence" value={s.id} checked={choice === s.id} onChange={() => setChoice(s.id)} />
          <span lang="en">{s.text}</span>
        </label>)}
        {check.hints?.map((hint, index) => <p key={index}>{hint[lang]}</p>)}
        <div className="lesson-actions">
          <button className="pilot-primary" disabled={!choice} onClick={() => submit('pick', choice)}>{t('Save choice','儲存選擇')}</button>
          {check.picked ? <button onClick={() => submit('next')}>{t('Next item','確認並繼續')}</button>
            : <button onClick={() => submit('skip-check')}>{t('Skip this item','跳過此題')}</button>}
          {check.level === 1 ? check.canTransfer && <button onClick={() => submit('use-help')}>{t('Switch to practice','轉用練習')}</button> : <>
            {(check.hints?.length ?? 0) < check.hintLimit && <button onClick={() => submit('hint')}>{t('Get a hint','取得提示')}</button>}
            {!check.zh && <button onClick={() => submit('translate')}>{t('Show Chinese question','顯示中文題目')}</button>}
          </>}
          {check.listen && <><button onClick={listen}>{noVoice ? t('Retry audio','重試朗讀') : t('Listen','朗讀')}</button>
            <button onClick={() => window.speechSynthesis?.cancel()}>{t('Stop audio','停止朗讀')}</button></>}
        </div>
        {noVoice && <p role="status">{t('Local English voice unavailable. You can continue in text.','沒有本機英語語音，可繼續閱讀文字。')}</p>}
        {check.picked && <p role="status">{t('First choice saved.','已儲存首次選擇。')}</p>}
      </fieldset>
      <button disabled={busy} onClick={() => void run()}>{t('Save and leave','保留進度並離開')}</button>
    </div>}
  </details>
}

export function ExplanationReviews({ learner, lang }: Props) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const decisions = { accepted: t('Accepted','已接納'), needs_step: t('Needs another step','尚欠一步'), unsure: t('Unsure','未能確定') }
  const [items, setItems] = useState<Review[]>([])
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  async function refresh(item?: Review, data?: FormData) {
    setBusy(true)
    setError(false)
    try {
      if (item && data) await apiRequest(queue + '/' + item.attemptId + '/' + item.seq,
        { decision: data.get('decision'), explanation: data.get('note') })
      const result = await apiRequest<{ items: Review[] }>(queue)
      setItems(result.items.filter(row => row.learnerId === learner))
    } catch { setItems([]); setError(true) }
    finally { setBusy(false) }
  }
  return <details className="assessment skill-panel" onToggle={e => {
    if (e.currentTarget.open) void refresh()
    else setItems([])
  }}>
    <summary>{t('Review explanations','覆核解釋')}</summary>
    {error && <p role="alert">{t('Unable to update. Reopen to refresh.','未能更新，請重新開啟。')}</p>}
    {!busy && !error && <p role="status">{t('Pending','待覆核')} · {items.filter(i => !i.decision).length}</p>}
    {items.map(item => <article className="pilot-paper" key={item.attemptId + item.seq}>
      <h3 lang="en">{item.question}</h3><blockquote lang="en">{item.sentence}</blockquote>
      <p>{t('Original result · Needs review','原判 · 待覆核')}</p>
      <p>{item.reason}</p>
      {item.decision ? <p>{decisions[item.decision]} · {item.explanation}</p> : <form onSubmit={event => {
        event.preventDefault()
        void refresh(item, new FormData(event.currentTarget))
      }}>
        <label>{t('Review decision','覆核結果')}<select required name="decision" defaultValue="">
          <option disabled value="">{t('Choose a result','請選擇')}</option>
          {Object.entries(decisions).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
        <label>{t('Review note','覆核原因')}<textarea required maxLength={500} name="note" /></label>
        <button disabled={busy}>{t('Save review','儲存覆核')}</button>
      </form>}
    </article>)}
  </details>
}
