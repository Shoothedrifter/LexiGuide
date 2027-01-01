import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { clientHeaders } from '../../../shared/client-headers'
import {
  changeFrame, coverPhoto, openPhoto, openPracticePhoto, photoDigest, prepareRedactedPhoto,
  sampleCovers, validBox, type PhotoBox, type PhotoMasks,
} from '../../lib/redact-photo'
import './photo-review.css'

type Props = { mode: 'off' | 'synthetic' | 'approved-photo'; lang?: 'en' | 'zh' }
type Phase = 'start' | 'editing' | 'preparing' | 'confirm' | 'reading' | 'verify' | 'done'
const required = ['name', 'class', 'score'] as const
const endpoint = '/api/pilot/materials/photo'

export function PhotoReview({ mode, lang = 'en' }: Props) {
  if (mode !== 'synthetic' && mode !== 'approved-photo') return null
  return <ReviewSession key={mode} synthetic={mode === 'synthetic'} zh={lang === 'zh'} />
}

function ReviewSession({ synthetic, zh }: { synthetic: boolean; zh: boolean }) {
  const t = (en: string, cn: string) => zh ? cn : en
  const [phase, setPhase] = useState<Phase>('start')
  const [error, setError] = useState('')
  const [masks, setMasks] = useState<PhotoMasks>({})
  const [box, setBox] = useState<PhotoBox>([0, 0, 0, 0])
  const [checked, setChecked] = useState<boolean[]>([])
  const [result, setResult] = useState<{ text: string; unclear: boolean }>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const source = useRef<HTMLCanvasElement>()
  const origin = useRef<[number, number]>()
  const photo = useRef<{ blob: Blob; url: string; digest: string }>()
  const task = useRef<AbortController>()
  const expiry = useRef<number>()

  const releaseImages = useCallback(() => {
    task.current?.abort()
    task.current = undefined
    if (source.current) source.current.width = 0
    if (canvas.current) canvas.current.width = 0
    if (photo.current) URL.revokeObjectURL(photo.current.url)
    source.current = photo.current = origin.current = undefined
  }, [])
  const clear = useCallback((reason = '') => {
    releaseImages()
    window.clearTimeout(expiry.current)
    setBox([0, 0, 0, 0])
    setMasks({})
    setChecked([])
    setResult(undefined)
    setError(reason)
    setPhase('start')
  }, [releaseImages])

  useEffect(() => {
    const leave = () => clear()
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      window.clearTimeout(expiry.current)
      releaseImages()
    }
  }, [clear, releaseImages])

  useLayoutEffect(() => {
    title.current?.focus()
  }, [phase])

  useLayoutEffect(() => {
    const display = canvas.current
    const page = source.current
    if (!display || !page) return
    display.width = page.width
    display.height = page.height
    const ctx = display.getContext('2d')!
    coverPhoto(ctx, page, masks)
    if (validBox(box, page)) {
      ctx.strokeStyle = '#0064c7'
      ctx.lineWidth = Math.max(3, page.width / 160)
      ctx.setLineDash([ctx.lineWidth * 2, ctx.lineWidth])
      ctx.strokeRect(...box)
    }
  }, [box, masks, phase])

  function reframe(next: HTMLCanvasElement) {
    if (source.current) source.current.width = 0
    source.current = next
    origin.current = undefined
    setBox([0, 0, 0, 0])
    setMasks({})
    setPhase('editing')
  }

  async function start(file?: File) {
    clear()
    const controller = task.current = new AbortController()
    expiry.current = window.setTimeout(() => clear(t('The five-minute review ended. The photo and text were cleared.',
      '五分鐘核對時間已結束，相片及文字已清除。')), 300000)
    setPhase('preparing')
    try {
      const next = synthetic ? await openPracticePhoto() : await openPhoto(file!)
      if (controller.signal.aborted) next.width = 0
      else reframe(next)
    } catch {
      if (!controller.signal.aborted) clear(t('Choose a readable JPG or PNG up to 15 MB.', '請選擇 15 MB 或以下的 JPG 或 PNG。'))
    }
  }

  function point(event: PointerEvent<HTMLCanvasElement>): [number, number] {
    const el = event.currentTarget
    const rect = el.getBoundingClientRect()
    return [
      Math.min(el.width, Math.max(0, Math.round((event.clientX - rect.left) * el.width / rect.width))),
      Math.min(el.height, Math.max(0, Math.round((event.clientY - rect.top) * el.height / rect.height))),
    ]
  }

  function drag(event: PointerEvent<HTMLCanvasElement>) {
    if (!origin.current || !event.isPrimary) return
    const [x, y] = point(event)
    const [left, top] = origin.current
    setBox([Math.min(left, x), Math.min(top, y), Math.abs(x - left), Math.abs(y - top)])
  }

  async function flatten() {
    const page = source.current
    const controller = task.current
    if (!page || !controller || !complete) return
    setPhase('preparing')
    try {
      const blob = await prepareRedactedPhoto(page, masks)
      page.width = 0
      if (controller.signal.aborted) return
      source.current = undefined
      const digest = await photoDigest(blob)
      if (controller.signal.aborted) return
      photo.current = { blob, digest, url: URL.createObjectURL(blob) }
      setChecked([])
      setPhase('confirm')
    } catch {
      if (!controller.signal.aborted) clear(t('Unable to verify the covered photo. Nothing was sent.', '無法核對遮蓋結果，沒有傳送相片。'))
    }
  }

  const confirmed = [0, 1, 2, 3].every(i => checked[i])
  async function read() {
    const prepared = photo.current
    const controller = task.current
    if (!prepared || !controller || !confirmed || phase !== 'confirm') return
    setPhase('reading')
    const options: RequestInit = {
      method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
    }
    try {
      // An unapproved photo stays on this device, even if all boxes were ticked.
      const approval = await fetch(endpoint + '/check', { ...options, body: prepared.digest, headers: clientHeaders() })
      if (!approval.ok || (await approval.json()).approved !== true) {
        if (!controller.signal.aborted) clear(t('Approval was not confirmed. The picture stayed on this device.',
          '未能確認批准，相片沒有離開此裝置。'))
        return
      }
      const response = await fetch(endpoint, {
        ...options, body: prepared.blob,
        headers: { ...clientHeaders(), 'Content-Type': 'image/png', 'X-Photo-Review': JSON.stringify(masks) },
      })
      if (!response.ok) throw Error()
      const data = await response.json()
      if (data.reviewRequired !== true || typeof data.text !== 'string' || !data.text.trim()) throw Error()
      if (!controller.signal.aborted) {
        setResult({ text: data.text, unclear: data.quality !== 'ready' })
        setChecked([])
        setPhase('verify')
      }
    } catch {
      if (!controller.signal.aborted) clear(t('The text could not be read. The preview was cleared.',
        '無法辨認文字，預覽已清除。'))
    }
  }

  const names = { name: t('Name', '姓名'), class: t('Class', '班別'), score: t('Score', '分數') }
  const page = source.current
  const selected = !!page && validBox(box, page)
  const complete = required.every(key => masks[key])
  const headings = {
    start: t('Photo review', '相片核對'), editing: t('Cover personal details', '遮蓋個人資料'),
    preparing: t('Preparing on this device…', '正在此裝置處理…'), confirm: t('Check the covered photo', '核對遮蓋結果'),
    reading: t('Reading text…', '正在辨認文字…'), verify: t('Check every word', '逐字核對'),
    done: t('Checked text', '已核對文字'),
  }
  return <section className="photo-review" aria-labelledby="photo-heading">
    <h2 id="photo-heading" ref={title} tabIndex={-1}>{headings[phase]}</h2>
    {error && <p role="alert">{error}</p>}
    {phase === 'start' && <>
      <p>{t('Cover names, classes and scores before sending anything. Discard the photo if you are unsure.',
        '傳送前請遮蓋姓名、班別及分數。如有疑問，請捨棄相片。')}</p>
      <p>{t('The photo and text clear after five minutes or when you leave.', '相片和文字會在五分鐘後或離開時清除。')}</p>
      {synthetic ? <>
        <p>{t('Only the practice page is available. It uses made-up details.', '本次只可使用虛構資料的練習樣張。')}</p>
        <button className="photo-primary" onClick={() => void start()}>{t('Open practice photo', '開啟練習樣張')}</button>
      </> : <>
        <p>{t('Only an exact copy of a school-approved covered page can be sent. Select a JPG or PNG up to 15 MB.',
          '只可傳送與校方預審遮蓋結果完全相符的相片。請選擇不超過 15 MB 的 JPG 或 PNG。')}</p>
        <label className="photo-file">
          {t('Choose a photo', '選擇相片')}
          <input type="file" accept="image/jpeg,image/png" onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void start(file)
          }} />
        </label>
      </>}
    </>}
    {phase === 'editing' && page && <>
      <p>{t('Drag a box or enter its pixel coordinates. Crop or rotate first. Both clear existing covers.',
        '拖動框選或輸入像素座標。請先裁切或旋轉，兩者均會清除現有遮蓋。')}</p>
      <canvas ref={canvas} aria-label={t('Photo on this device', '本機相片')}
        onPointerDown={event => {
          if (!event.isPrimary) return
          event.currentTarget.setPointerCapture(event.pointerId)
          origin.current = point(event)
          drag(event)
        }}
        onPointerMove={drag}
        onPointerUp={event => { drag(event); origin.current = undefined }}
        onPointerCancel={() => { origin.current = undefined; setBox([0, 0, 0, 0]) }} />
      <fieldset>
        <legend>{t('Selection', '選取範圍')} · {page.width} × {page.height}</legend>
        <div className="photo-fields">
          {[t('Left', '左距'), t('Top', '上距'), t('Width', '寬度'), t('Height', '高度')].map((label, i) =>
            <label key={i}>{label}
              <input type="number" min={0} max={i % 2 ? page.height : page.width} value={box[i]}
                onFocus={event => event.target.select()} onChange={event => {
                  const next: PhotoBox = [...box]
                  next[i] = Number(event.target.value)
                  setBox(next)
                }} />
            </label>)}
        </div>
        <div className="photo-actions">
          <button onClick={() => reframe(changeFrame(page))}>{t('Rotate right', '向右旋轉')}</button>
          <button disabled={!selected} onClick={() => reframe(changeFrame(page, box))}>{t('Crop to selection', '裁切至選取範圍')}</button>
        </div>
      </fieldset>
      <div className="photo-actions">
        {required.map(key => <button key={key} disabled={!selected} onClick={() => {
          setMasks({ ...masks, [key]: box })
          setBox([0, 0, 0, 0])
        }}>{masks[key] && '✓ '}{t('Cover ', '遮蓋')}{names[key]}</button>)}
        <button disabled={!selected || (masks.extra?.length ?? 0) >= 16} onClick={() => {
          setMasks({ ...masks, extra: [...masks.extra ?? [], box] })
          setBox([0, 0, 0, 0])
        }}>{t('Cover other detail', '遮蓋其他資料')}</button>
        <button onClick={() => setMasks({})}>{t('Clear covers', '清除遮蓋')}</button>
      </div>
      {synthetic && <p>
        {t('For this exercise, use the sample covers on the uncropped, upright page.', '本練習請在未裁切的正向樣張套用預設遮蓋。')}
      </p>}
      <div className="photo-actions">
        {synthetic && <button disabled={page.width !== 800 || page.height !== 500}
          onClick={() => { setMasks(sampleCovers); setBox([0, 0, 0, 0]) }}>{t('Cover sample details', '套用預設遮蓋')}</button>}
        <button className="photo-primary" disabled={!complete} onClick={() => void flatten()}>
          {t('Review covered photo', '檢視遮蓋結果')}</button>
      </div>
    </>}
    {photo.current && <img src={photo.current.url} alt={t('Covered photo on this device', '本機已遮蓋相片')} />}
    {phase === 'confirm' && <>
      <p>{t('The school server will check the image fingerprint first. Only an approved image goes to local text recognition.',
        '校方伺服器會先核對圖片摘要。只有已獲批准的圖片才會傳送至校方作本地文字辨認。')}</p>
      {!synthetic && <details><summary>{t('Image fingerprint', '圖片摘要')}</summary><code>{photo.current?.digest}</code></details>}
      {[t('All names are covered.', '姓名已全部遮蓋。'), t('All class details are covered.', '班別已全部遮蓋。'),
        t('All scores are covered.', '分數已全部遮蓋。'), t('I checked the whole page, including handwritten notes and corners.',
          '我已核對整頁，包括手寫記號及邊角。')].map((label, index) =>
        <label key={index} className="photo-check">
          <input type="checkbox" checked={!!checked[index]} onChange={event => {
            const next = [...checked]
            next[index] = event.target.checked
            setChecked(next)
          }} />{label}
        </label>)}
      <button className="photo-primary" disabled={!confirmed} onClick={() => void read()}>
        {t('Read covered photo', '辨認已遮蓋相片')}</button>
    </>}
    {result && <p className="photo-result" lang="en">{result.text}</p>}
    {phase === 'verify' && <>
      {result?.unclear && <p role="status">{t('Some words may be unclear. Discard the photo if any word is wrong.',
        '部分文字可能不清晰。如有錯字，請捨棄相片。')}</p>}
      <label className="photo-check">
        <input type="checkbox" checked={!!checked[0]} onChange={event => setChecked([event.target.checked])} />
        {t('I checked every word against the covered photo.', '我已對照遮蓋後的相片逐字核對。')}
      </label>
      <button className="photo-primary" disabled={!checked[0]} onClick={() => { releaseImages(); setPhase('done') }}>
        {t('Use checked text', '使用已核對文字')}</button>
    </>}
    {phase !== 'start' && <button onClick={() => clear()}>
      {phase === 'done' ? t('Clear text', '清除文字') : t('Discard photo', '捨棄相片')}</button>}
  </section>
}
