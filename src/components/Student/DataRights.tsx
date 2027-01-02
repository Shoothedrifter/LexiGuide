import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { apiRequest } from '../EvidenceReading/reading-api'
import { clientHeaders } from '../../../shared/client-headers'
import './data-rights.css'

type Props = { rehearsal?: boolean; learnerId: string; onErased: () => void; lang: 'en' | 'zh'; guardian?: boolean; canRead?: boolean }
type Receipt = { id: string; kind: 'erase' | 'export'; status: 'pending' | 'running' | 'done' | 'failed' }

export function DataRights(props: Props) {
  // A guardian changing learners must not carry an invitation or confirmation across.
  return <RightsForm key={props.learnerId} {...props} />
}

function RightsForm({ rehearsal, learnerId, onErased, lang, guardian, canRead = true }: Props) {
  const t = (en: string, zh: string) => lang === 'zh' ? zh : en
  const [erase, setErase] = useState(false)
  const [busy, setBusy] = useState(false)
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState(false)
  const code = useRef<HTMLInputElement>(null)
  const key = useRef('')
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])

  function switchMode(deleting: boolean) {
    key.current = ''
    setErase(deleting)
    setError(false)
    setMessage('')
    code.current?.focus()
  }

  async function getProof() {
    if (!rehearsal || active.current) return
    const operation = new AbortController()
    active.current = operation
    setBusy(true)
    setError(false)
    setMessage('')
    if (code.current) code.current.value = ''
    try {
      const result = await apiRequest<{ code: string }>('/api/auth/rehearsal/reauth', {}, operation.signal)
      if (code.current?.closest('details')?.open && !operation.signal.aborted) code.current.value = result.code
    } catch {
      if (!operation.signal.aborted) {
        setError(true)
        setMessage(t('Could not get a test code. Sign in again.', '未能領取測試碼，請重新登入。'))
      }
    } finally {
      active.current = null
      if (!operation.signal.aborted) setBusy(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (active.current || (!erase && !canRead)) return
    const operation = new AbortController()
    active.current = operation
    setBusy(true)
    setMessage('')
    setError(false)
    const proof = code.current?.value.trim() ?? ''
    if (code.current) code.current.value = ''
    const send = async (suffix: string, body?: object) => {
      const response = await fetch('/api/me/data-requests' + suffix, {
        method: body ? 'POST' : 'GET', signal: operation.signal, credentials: 'same-origin', cache: 'no-store',
        headers: clientHeaders(true),
        body: body && JSON.stringify(body),
      })
      if (!response.ok) throw new Error()
      return response
    }
    try {
      key.current ||= crypto.randomUUID()
      const response = receipt
        ? await send('/' + receipt.id + (receipt.status === 'failed' ? '/retry' : ''),
          receipt.status === 'failed' ? {} : undefined)
        : await send('', { kind: erase ? 'erase' : 'export', learnerId, requestId: key.current,
          ...(erase && { code: proof }) })
      const result: Receipt = await response.json()
      if (operation.signal.aborted) return
      if (erase) {
        setReceipt(result)
        if (result.status === 'done') onErased()
        return
      }
      const file = await (await send('/' + result.id + '/download', { code: proof })).blob()
      if (operation.signal.aborted) return
      const link = document.createElement('a')
      link.href = URL.createObjectURL(file)
      link.download = 'lexiguide-data.json'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
      key.current = ''
      setMessage(t('Download started. Keep the file private.', '已開始下載，請妥善保管檔案。'))
    } catch {
      if (!operation.signal.aborted) {
        setError(true)
        setMessage(erase
          ? t('Deletion could not be confirmed. Contact the school before trying again.',
            '未能確認刪除結果。請先聯絡學校，再決定是否重試。')
          : t('Download unavailable. Check your access and enter a new invitation code.',
            '未能下載。請核對權限，並輸入新的邀請碼。'))
      }
    } finally {
      active.current = null
      if (!operation.signal.aborted) setBusy(false)
    }
  }

  return <details className="data-rights" onToggle={event => {
    if (!event.currentTarget.open && code.current) code.current.value = ''
  }}>
    <summary>{t('Manage data', '管理資料')}</summary>
    <form onSubmit={submit} aria-busy={busy}>
      {receipt ? <div role="status">
        <p>{receipt.status === 'done' ? t('Data deleted.', '資料已刪除。')
          : receipt.status === 'failed'
            ? t('Access is blocked. Deletion is incomplete.', '已停止存取，刪除程序尚未完成。')
            : t('Access is blocked while deletion is in progress.', '刪除程序進行中，已停止存取。')}</p>
        {receipt.status !== 'done' && <>
          <p>{t('Give this request number to your school for follow-up.', '請把這個申請編號交給學校跟進。')}</p>
          <code>{receipt.id}</code>
          {guardian && <button className="btn-secondary" disabled={busy} type="submit">
            {receipt.status === 'failed' ? t('Retry deletion', '重新執行刪除') : t('Check status', '查詢進度')}
          </button>}
        </>}
      </div> : <>
        <p>{erase
          ? t('This removes all reading records, shared reports and summaries. It also signs the learner out on every device.',
            '所有閱讀紀錄、已分享的報告及統計都會刪除，學生亦會在所有裝置登出。')
          : !canRead ? t('Downloads need current reading approval. You can still request deletion.',
            '下載前須先取得有效的閱讀同意。你仍可申請刪除資料。')
          : guardian ? t('You can download only the reading records shared with you.',
            '你只可下載已與你分享的閱讀紀錄。')
          : t('Download your reading records and permitted summaries as a JSON file.',
            '以 JSON 檔案下載你的閱讀紀錄和已獲批准的統計。')}</p>
        <p>{erase ? t('Offline devices clear on their next connection. Downloaded files must be deleted separately.',
          '離線裝置會在下次連線時清理。已下載的檔案須另行刪除。')
          : rehearsal ? t('Get a separate test code to confirm this download.', '請另取測試碼以確認下載。')
          : t('Ask the school for a fresh, one-time code to confirm your identity.',
            '請向學校索取新的一次性邀請碼以確認身份。')}</p>
        {rehearsal && <button type="button" className="btn-secondary" disabled={busy} onClick={getProof}>
          {t('Get confirmation code', '領取操作確認碼')}</button>}
        <label>{rehearsal ? t('Confirmation code', '操作確認碼') : t('New invitation code', '新的邀請碼')}
          <input ref={code} type="password" autoComplete="one-time-code" required maxLength={128} disabled={busy} />
        </label>
        {erase && <label className="data-rights-confirm">
          <input type="checkbox" required disabled={busy} />
          {t('I understand this permanently deletes the learner’s records.', '我明白這會永久刪除學生的紀錄。')}
        </label>}
        <div className="data-rights-actions">
          <button type="submit" disabled={busy || (!erase && !canRead)} className={erase ? 'btn-danger' : 'btn-primary'}>
            {erase ? t('Confirm deletion', '確認刪除') : t('Download data', '下載資料')}
          </button>
          <button type="button" disabled={busy} className={erase ? 'btn-secondary' : 'btn-danger'}
            onClick={() => switchMode(!erase)}>
            {erase ? t('Cancel', '取消') : t('Delete data', '刪除資料')}
          </button>
        </div>
      </>}
      <div role={error ? 'alert' : 'status'}>{busy ? t('Working…', '處理中…') : message}</div>
    </form>
  </details>
}
