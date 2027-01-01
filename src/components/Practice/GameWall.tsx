import { useCallback, useEffect, useRef, useState } from 'react'
import { apiRequest, type Lang, ReadingError } from '../EvidenceReading/reading-api'

export type Translate = (en: string, zh: string) => string
export const designs = { kite: ['Kite', '風箏'], leaf: ['Leaf', '樹葉'], sun: ['Sun', '太陽'] } as const
export const captions = {
  curious: ['Stay curious', '保持好奇'], patient: ['One step at a time', '一步一步來'], brave: ['Try something new', '勇於嘗試'],
} as const
const phrases = {
  inspired: ['This inspired me', '給了我靈感'], thanks: ['Thanks for sharing', '多謝分享'], keep: ['Keep going', '繼續努力'],
} as const
type Art = { design: keyof typeof designs; caption: keyof typeof captions }
export type Pin = Art & { id: string; activityId: string; contentVersion: string }
type Entry = Art & { id: string; mine: boolean; showcaseId?: string; phrases: (keyof typeof phrases)[] }
type Room = { classId: string; open: boolean; revision: number; entries: Entry[] }
type Wall = { userId: string; rooms: Room[] }

// An authorization failure clears the previous projection. A late poll never supersedes a write.
export function useGameData<T extends { userId: string }>(path: string, userId: string, poll = false) {
  const [data, setData] = useState<T>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const saving = useRef(false)
  const controller = useRef<AbortController>()
  const load = useCallback(async (command?: object) => {
    if (saving.current) return false
    controller.current?.abort()
    const request = controller.current = new AbortController()
    if (command) {
      saving.current = true
      setBusy(true)
    }
    try {
      const value = await apiRequest<T>(path, command, request.signal)
      if (request.signal.aborted) return false
      if (value.userId !== userId) throw new ReadingError(404, 'Unavailable')
      setData(value)
      setFailed(false)
      return true
    } catch (error) {
      if (!request.signal.aborted) {
        if (!command || (error instanceof ReadingError && [401, 403, 404, 409].includes(error.status))) setData(undefined)
        setFailed(true)
      }
      return false
    } finally {
      if (command) {
        saving.current = false
        if (!request.signal.aborted) setBusy(false)
      }
    }
  }, [path, userId])
  useEffect(() => {
    const refresh = () => { void load() }
    refresh()
    // Only the open wall requests other learners' cards. Remove withdrawn work on a live page too.
    const timer = poll ? window.setInterval(refresh, 1800) : undefined
    window.addEventListener('focus', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
      controller.current?.abort()
    }
  }, [load, poll])
  return { data: data?.userId === userId ? data : undefined, busy, failed, load }
}

export function Artwork({ art, t }: { art: Art; t: Translate }) {
  return <figure className={'game-art game-art-' + art.design}>
    <svg viewBox="0 0 144 80" role="img" aria-label={t(designs[art.design][0], designs[art.design][1])} fill="none" stroke="currentColor"
      strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round">
      {art.design === 'kite' ? <>
        <path d="M81 54q-8 22-24 9T30 67" /><path d="M80 6 107 24 81 55 56 23Z" fill="#fffaf1" />
        <path d="M80 6 81 55 107 24Z" fill="#eeb754" /><path d="m56 23 51 1M62 66l-8-13-4 14Z" />
      </> : art.design === 'leaf' ? <>
        <path d="M53 58Q37 19 100 10Q109 68 53 58Z" fill="#ccdf86" />
        <path d="m38 70 49-46M64 46l-2-15m12 6 14 1" />
      </> : <>
        <circle cx="72" cy="40" r="21" fill="#ffcf62" />
        <path d="M72 6v6m0 56v6M38 40h6m56 0h6M48 16l4 4m40 40 4 4m0-48-4 4M52 60l-4 4" />
      </>}
    </svg>
    <figcaption>{t(captions[art.caption][0], captions[art.caption][1])}</figcaption>
  </figure>
}

export function GameWall({ userId, teacher, lang, pins = [], back }: {
  userId: string; teacher: boolean; lang: Lang; pins?: Pin[]; back?: () => void
}) {
  const t: Translate = (en, zh) => lang === 'en' ? en : zh
  const { data, busy, failed, load } = useGameData<Wall>('/api/pilot/game-wall', userId, true)
  const [pending, confirm] = useState<{ classId: string; id: string; revision: number }>()
  return <div className="game-flow">
    {back && <button onClick={back}>{t('All games', '所有練習')}</button>}
    <h1>{t('Class wall', '班級牆')}</h1>
    <p>{teacher ? t('Open a wall to let this class share cards. Pausing hides them from classmates.',
      '開啟後，這班的同學可分享卡片。暫停時，同學的卡片將隱藏。') :
      t('Classmates and teachers see only your chosen picture and phrase. You can withdraw your card at any time.',
        '同學和老師只會看見你選的圖案和短語。你隨時可以撤回卡片。')}</p>
    {failed && <p role="alert">{t('Wall unavailable. Checking access again…', '未能載入班級牆，正在重新檢查權限…')}</p>}
    {!data && !failed && <p role="status">{t('Opening…', '正在開啟…')}</p>}
    {data && !data.rooms.length && <p>{t('No class available.', '未有可用班別。')}</p>}
    {data?.rooms.map(room => {
      const send = (action: string, extra?: object) => load({ action, classId: room.classId, expectedRevision: room.revision, ...extra })
      const ready = pins.filter(pin => !room.entries.some(e => e.showcaseId === pin.id))
      return <section className="game-room game-panel game-flow" key={room.classId}>
        <header className="game-row">
          <h2>{room.classId}</h2>
          <strong className="game-note">{room.open ? t('Open', '已開啟') : t('Paused', '已暫停')}</strong>
          {teacher && <button disabled={busy} onClick={() => void send(room.open ? 'pause' : 'open')}>
            {room.open ? t('Pause wall', '暫停班級牆') : t('Open wall', '開啟班級牆')}
          </button>}
        </header>
        {!room.open ? <p>{t('Sharing is paused.', '分享已暫停。')}</p> :
          !room.entries.length && <p>{t('No shared cards yet.', '未有已分享的卡片。')}</p>}
        <div className="game-grid">{room.entries.map(entry => <article key={entry.id} className="game-flow">
          <Artwork art={entry} t={t} />
          {entry.phrases.map(phrase => <p className="game-note" key={phrase}>{t(phrases[phrase][0], phrases[phrase][1])}</p>)}
          {entry.mine ? <button disabled={busy} onClick={() => void send('withdraw', { id: entry.id })}>
            {t('Withdraw', '撤回')}</button> : !teacher && <div className="game-row">
            {Object.entries(phrases).map(([phrase, text]) => <button key={phrase} disabled={busy}
              onClick={() => void send('react', { id: entry.id, phrase })}>{t(text[0], text[1])}</button>)}
          </div>}
        </article>)}</div>
        {!teacher && room.open && ready.length > 0 && <>
          <h3>{t('Choose a private card to share', '選擇要分享的私人卡片')}</h3>
          <div className="game-grid">{ready.map(pin => <article className="game-flow" key={pin.id}>
            <Artwork art={pin} t={t} />
            {pending?.classId === room.classId && pending.id === pin.id && pending.revision === room.revision ?
              <div className="game-flow">
                <p>{t('Show this picture and phrase to everyone in ', '向全班展示此圖案和短語，班別為 ')}{room.classId}?</p>
                <div className="game-row">
                  <button disabled={busy} onClick={async () => {
                    await send('share', { showcaseId: pin.id })
                    confirm(undefined)
                  }}>{t('Confirm sharing', '確認分享')}</button>
                  <button disabled={busy} onClick={() => confirm(undefined)}>{t('Cancel', '取消')}</button>
                </div>
              </div> :
              <button disabled={busy} onClick={() => confirm({ classId: room.classId, id: pin.id, revision: room.revision })}>
                {t('Share with ', '分享至 ')}{room.classId}</button>}
          </article>)}</div>
        </>}
        {!teacher && room.open && !pins.length && <p>{t('Add a card to your private showcase after a game.',
          '完成練習後，你可以把卡片加入私人精選。')}</p>}
      </section>
    })}
  </div>
}
