import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { gameLink } from '../../lib/game-link'
import { useLocale } from '../../lib/locale'
import { Bay, Skyline } from '../Practice/GameIllustrations'
import { WordQuestion, type Activity, type Entry } from './WordRound'
import './word-games.css'

type Game = { activity: Activity; title: string; entries: Entry[] }
type Pack = Game & { packId: string; packVersion: number; classId: string }
type CheckedList = { entries: Entry[]; errors: number[] }
type Props = {
  busy: boolean; title: string; draft: CheckedList; packs: Pack[]; children: ReactNode
  check: (raw: string) => CheckedList; prepare: (game: Game) => void
}

function activityMinimum(activity: Activity) {
  return activity === 'exam' ? 6 : activity === 'meaning' ? 3 : 1
}

export function playable({ activity, entries }: Game) {
  return entries.length >= activityMinimum(activity) && (activity === 'spelling' ||
    new Set(entries.map(e => e.meaning.trim().toLowerCase())).size >= 3)
}

// Optional games never call the review endpoint or save answers on a shared device.
export function WordGame({ game, teacher, back }: { game: Game; teacher?: boolean; back: () => void }) {
  const { lang, t } = useLocale()
  const [index, move] = useState(0)
  const [known, answer] = useState<boolean>()
  const [score, setScore] = useState(0)
  const title = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => { title.current?.focus() }, [index, known])
  const { activity, entries } = game
  const current = entries[index]
  const spell = activity === 'spelling' || activity === 'exam' && index % 2 === 1
  return <section className="word-game word-round">
    <button onClick={back}>{teacher ? t('Back to the game maker', '返回遊戲製作') : t('Back to class packs', '返回課堂詞包')}</button>
    <h2 ref={title} tabIndex={-1}>{game.title} · {current ? (index + 1) + ' / ' + entries.length : t('Finished', '已完成')}</h2>
    <p>{t('Practice only. Your answers stay here and disappear when you leave.',
      '只供試玩。離開此頁後作答會清除，不計入課堂結果。')}</p>
    <div className="pack-stage">
      {activity === 'spelling' ? <Bay index={index % 2} /> : <Skyline lights={Math.min(11, score)} fog={activity === 'exam'} />}
    </div>
    {!current ? <p role="status">{t('Correct this round', '本輪答對')} · {score} / {entries.length}</p> : known == null ?
      <WordQuestion mode={spell ? 'spell' : 'match'} card={current} pool={entries} lang={lang} disabled={false}
        submit={ok => { answer(ok); if (ok) setScore(n => n + 1) }} /> :
      <div className="word-feedback" role="status">
        <strong>{known ? t('Correct', '答對了') : t('Look again', '再看一看')}</strong>
        <p lang="en">{current.word} · {current.meaning}</p><p lang="en">{current.sentence}</p>
        <button className="pilot-primary" onClick={() => { move(index + 1); answer(undefined) }}>
          {index + 1 === entries.length ? t('See result', '查看結果') : t('Next word', '下一個詞語')}</button>
      </div>}
  </section>
}

function ExternalGames({ entries }: { entries: Entry[] }) {
  const { t } = useLocale()
  const [name, rename] = useState('')
  const [url, setUrl] = useState('')
  const [checked, check] = useState(false)
  const [links, setLinks] = useState<{ name: string; href: string }[]>([])
  const [copy, setCopy] = useState<'ok' | 'manual'>()
  const field = useRef<HTMLTextAreaElement>(null)
  const text = entries.map(entry => entry.word).join('\n')
  const safe = gameLink(url)
  function preview() {
    check(true)
    if (!safe || !name.trim()) return
    setLinks([{ name: name.trim(), href: safe }, ...links.filter(link => link.href !== safe)])
    setUrl(''); rename(''); check(false)
  }
  return <>
    <h2>{t('Games from other sites', '其他網站的遊戲')}</h2>
    <div className="game-maker-grid">
      <section className="pilot-paper">
        <h3>{t('Add a link to preview', '加入連結以供預覽')}</h3>
        <label>{t('Game link', '遊戲連結')}<input type="url" value={url} maxLength={1024} placeholder="https://wordwall.net/resource/…"
          onChange={e => { setUrl(e.target.value); check(false) }} /></label>
        <label>{t('Display name', '顯示名稱')}<input value={name} maxLength={80} onChange={e => { rename(e.target.value); check(false) }} /></label>
        <button className="pilot-primary" onClick={preview}>{t('Check link', '檢查連結')}</button>
        {checked && <p role="alert">{!safe ? t('Use an HTTPS activity link from a supported site. Embed code is not accepted.',
          '請使用支援網站的 HTTPS 活動連結。不可輸入嵌入程式碼。') : t('Add a display name.', '請輸入顯示名稱。')}</p>}
        <small>Wordwall · LearningApps · H5P · Genially · Kahoot! · Blooket</small>
      </section>
      <aside className="pilot-paper"><h3>{t('What to know', '注意事項')}</h3>
        <p>{t('We check the address format and remove query parameters. Only open a game after you have reviewed its source.',
          '只核對網址格式並移除查詢參數。請先確認來源，再開啟遊戲。')}</p>
        <p>{t('Links stay in this preview. Students receive nothing. The other site sets its own rules and keeps its scores.',
          '連結只留在預覽中，不會發給學生。外部網站自行管理規則和分數。')}</p></aside>
    </div>
    <section className="pilot-paper">
      <h3>{t('Your preview list', '你的預覽清單')} · {links.length}</h3>
      {!links.length && <p>{t('No links yet.', '尚未加入連結。')}</p>}
      {links.map(link => <div key={link.href} className="word-line">
        <div><a href={link.href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{link.name} ↗</a><p>{link.href}</p></div>
        <button onClick={() => setLinks(links.filter(other => other !== link))}>{t('Remove link', '移除連結')}</button>
      </div>)}
    </section>
    <section className="pilot-paper">
      <h3>{t('Copy a word list', '複製詞表')}</h3>
      {!entries.length ? <p>{t('Choose a valid word list in the game maker first.', '請先在遊戲製作頁選擇有效詞表。')}</p> : <>
        <label>{t('Words only', '只包括單詞')}<textarea ref={field} readOnly value={text} rows={Math.min(entries.length, 6)} /></label>
        <p>{t('Check the words for personal information first. Meanings, sentences, class names and results are excluded.',
          '請先檢查單詞有沒有個人資料。內容不包括詞義、原句、班名或結果。')}</p>
        <button onClick={async () => {
          try { await navigator.clipboard.writeText(text); setCopy('ok') }
          catch { field.current?.select(); setCopy('manual') }
        }}>{t('Copy words', '複製單詞')}</button>
        {copy && <p role="status">{copy === 'ok' ? t('Words copied.', '已複製單詞。') : t('Select Copy on your device.', '請用裝置的複製功能。')}</p>}
      </>}
    </section>
  </>
}

export function WordGameMaker({ children, busy, title, draft, packs, check, prepare }: Props) {
  const { t } = useLocale()
  const [panel, select] = useState<'packs' | 'make' | 'sites'>('packs')
  const [activity, choose] = useState<Activity>('meaning')
  const [source, setSource] = useState('draft')
  const [custom, setCustom] = useState('')
  const [name, rename] = useState<string>()
  const [playing, play] = useState(false)
  const [replace, confirm] = useState(false)
  const toolbar = useRef<HTMLDivElement>(null)
  const tab = useRef<HTMLButtonElement>(null)
  const focusAfter = useRef(false)
  useLayoutEffect(() => {
    if (focusAfter.current && !playing) {
      tab.current?.focus()
      toolbar.current?.scrollIntoView({ block: 'nearest' })
      focusAfter.current = false
    }
  }, [playing, panel])
  const choices: [Activity, string, string][] = [
    ['spelling', t('Spell the words', '拼寫單詞'), t('Shark Bay', '鯊魚灣')],
    ['meaning', t('Know the meanings', '掌握詞義'), t('Night Market', '夜市')],
    ['exam', t('Review before a test', '考前溫習'), t('Foggy night · 6+ words', '霧夜 · 最少六詞')],
  ]
  const edition = (p: Pack) => p.packId + ':' + p.packVersion
  const pack = packs.find(p => edition(p) === source)
  const list = source === 'draft' ? draft : source === 'paste' ? check(custom) : { entries: pack?.entries || [], errors: [] }
  const valid = !list.errors.length && list.entries.length > 0 && list.entries.length <= 30
  const game = { title: name ?? pack?.title ?? title, activity, entries: list.entries }
  const ready = valid && playable(game)
  if (playing && ready) return <WordGame game={game} teacher back={() => { focusAfter.current = true; play(false) }} />
  return <>
    <div ref={toolbar} className="word-actions game-switch">
      {(['packs','make','sites'] as const).map((id, i) =>
        <button key={id} ref={id === panel ? tab : undefined} disabled={busy} aria-pressed={panel === id}
          onClick={() => { select(id); play(false); confirm(false) }}>
          {[t('Class packs', '班級詞包'), t('Make a game', '製作遊戲'), t('Games from other sites', '外部遊戲')][i]}
        </button>)}
    </div>
    {panel === 'packs' ? children : <div className="game-maker">
      {panel === 'sites' ? <ExternalGames entries={valid ? list.entries : []} /> : <>
        <h2>{t('Turn your words into a game', '把詞表變成遊戲')}</h2>
        <p>{t('Choose a goal and a word list. Try the game before you prepare a class pack.',
          '選擇目標和詞表，試玩後可準備課堂詞包。')}</p>
        <div className="game-maker-grid">
          <section className="pilot-paper">
            <h3>{t('1. What should students learn?', '1. 學習目標')}</h3>
            <div className="word-actions">{choices.map(([id,label,scene]) =>
              <button key={id} aria-pressed={activity === id} aria-label={label} onClick={() => { choose(id); confirm(false) }}>
                {label}<small>{scene}</small></button>)}</div>
            <h3>{t('2. Which words?', '2. 使用哪些詞語？')}</h3>
            <label>{t('Word source', '詞語來源')}<select value={source} onChange={e => { setSource(e.target.value); rename(undefined); confirm(false) }}>
              <option value="draft">{t('Current draft', '目前草稿')}</option>
              <option value="paste">{t('Type or paste words', '輸入或貼上詞語')}</option>
              {packs.map(p => <option value={edition(p)} key={edition(p)}>{p.title} · v{p.packVersion} · {p.classId}</option>)}
            </select></label>
            {source === 'paste' && <label>{t('Word | Meaning | Sentence | Syllables', '單詞 | 詞義 | 原句 | 音節')}
              <textarea value={custom} rows={6} maxLength={24000} placeholder="garden | A place to grow plants. | Our garden is small. | gar·den"
                onChange={e => { setCustom(e.target.value); confirm(false) }} /></label>}
            <h3>{t('3. Name it', '3. 遊戲名稱')}</h3>
            <label>{t('Game name', '名稱')}<input maxLength={80} value={game.title} onChange={e => { rename(e.target.value); confirm(false) }} /></label>
            <div className="word-actions">
              <button onClick={() => play(true)} disabled={!ready || !game.title.trim()}>{t('Play a preview', '試玩')}</button>
              <button className="pilot-primary" disabled={!ready || !game.title.trim()} onClick={() => {
                if (source !== 'draft' && !replace) { confirm(true); return }
                prepare(game); select('packs'); confirm(false); setSource('draft'); rename(undefined); focusAfter.current = true
              }}>{replace ? t('Replace draft', '取代草稿') : t('Prepare class pack', '準備課堂詞包')}</button>
            </div>
            {replace && <p role="alert">{t('Replace your current draft with these words? No pack will be sent.', '要用這些詞語取代草稿嗎？不會派發詞包。')}</p>}
            <small>{t('This prepares a new draft. Check the class and words before you assign it. The game is optional practice.',
              '這只會建立新草稿。派發前請核對班別和詞語，遊戲屬自選練習。')}</small>
          </section>
          <aside className="pilot-paper">
            <h3>{t('Words in this game', '遊戲詞語')} · {list.entries.length}</h3>
            {!ready && <p role="status">{list.errors.length ? t('Check the format and duplicates on lines ', '檢查格式及重複詞語，行號 ') + list.errors.join(', ') :
              t('Use ' + activityMinimum(activity) + ' to 30 words' + (activity === 'spelling' ? '.' : ' with at least three distinct meanings.'),
                '請使用 ' + activityMinimum(activity) + ' 至 30 個詞語' + (activity === 'spelling' ? '。' : '，包括最少三個不同詞義。'))}</p>}
            {list.entries.slice(0,30).map(e => <div key={e.word} className="word-line" lang="en"><div>
              <strong>{e.syllables.join('·')}</strong><p>{e.meaning}</p></div></div>)}
          </aside>
        </div>
        <h3>{t('Assigned editions', '已派發的版本')} · {packs.length}</h3>
        {packs.map(p => <p key={edition(p)}>{p.title} · v{p.packVersion} · {p.classId}</p>)}
      </>}
    </div>}
  </>
}
