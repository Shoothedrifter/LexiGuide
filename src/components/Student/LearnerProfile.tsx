import { progressChanged, useActivityTime } from '../../lib/activity-events'
import { useEffect, useRef, useState } from 'react'
import {
  claimDraft, hasOldDraft, syncLearner, SyncError,
  type Activity, type Change, type LearnerData, type Multiple, type Profile, type Question,
} from '../../lib/learner-sync'
import './learner-profile.css'

type Props = { lang: 'en' | 'zh'; learnerId: string }
type Translator = (en: string, zh: string) => string
type Pending = { change: Change; base: LearnerData; remote?: LearnerData }
const skills = ['reading', 'words', 'writing', 'speaking'] as const
const multi = ['interests', 'difficulties', 'preferences'] as const
const translate = (lang: Props['lang']) => (en: string, zh: string) => lang === 'en' ? en : zh
const names = (t: Translator) => ({
  reading: t('Reading', '閱讀'), words: t('Vocabulary', '詞彙'), writing: t('Writing', '寫作'),
  speaking: t('Speaking', '口語'), 'reading-long': t('Longer reading', '延伸閱讀'),
})

function profileOptions(t: Translator): Record<Multiple, Record<string, string>> {
  return {
    interests: { nature: t('Nature', '大自然'), sports: t('Sport', '運動'), science: t('Science', '科學'),
      art: t('Art', '藝術'), travel: t('Travel', '旅遊') },
    difficulties: { words: t('New words', '生詞'), details: t('Finding details', '找細節'),
      sentences: t('Long sentences', '長句'), ideas: t('Organising ideas', '整理想法') },
    preferences: { examples: t('Examples', '例子'), 'short-steps': t('Short steps', '分小步練習'),
      pictures: t('Pictures', '圖片'), quiet: t('Quiet reading', '安靜閱讀') },
  }
}

function profileSummary(profile: Profile, t: Translator) {
  const options = profileOptions(t)
  return [profile.alias, profile.grade, profile.goal && names(t)[profile.goal],
    profile.minutes && (profile.minutes + t(' minutes', ' 分鐘')),
    ...multi.flatMap(field => profile[field]?.map(key => options[field][key]) ?? []),
  ].filter(Boolean).join(' · ')
}

function PersonalForm({ value, t, save, cancel }: {
  value: Profile | null; t: Translator; save: (profile: Profile) => void; cancel: () => void
}) {
  const [draft, setDraft] = useState<Profile>(value ?? { alias: '', grade: 'F1' })
  const captions = { interests: t('Topics I enjoy', '感興趣的主題'), difficulties: t('I find these tricky', '我想多練習'),
    preferences: t('What helps me', '對我有幫助的方式') }
  const items = profileOptions(t)
  return <form autoComplete="off" onSubmit={event => { event.preventDefault(); save(draft) }}>
    <div className="lp-fields">
      <label>{t('Nickname', '代號')}<input required maxLength={30} value={draft.alias}
        onChange={e => setDraft({ ...draft, alias: e.target.value })} /></label>
      <label>{t('School year', '年級')}<select value={draft.grade}
        onChange={e => setDraft({ ...draft, grade: e.target.value as Profile['grade'] })}>
        {[1, 2, 3].map(n => <option key={n} value={'F' + n}>{t('Form ' + n, '中' + n)}</option>)}
      </select></label>
    </div>
    <p>{t('Use a nickname to keep your full name private. Everything below is optional.', '請使用代號，毋須填寫全名。以下各項均可跳過。')}</p>
    <div className="lp-fields">
      <label>{t('My goal', '學習目標')}<select value={draft.goal ?? ''}
        onChange={e => setDraft({ ...draft, goal: (e.target.value || undefined) as Profile['goal'] })}>
        <option value="">{t('Skip for now', '暫時跳過')}</option>
        {skills.map(id => <option key={id} value={id}>{names(t)[id]}</option>)}
      </select></label>
      <label>{t('Time to practise', '練習時間')}<select value={draft.minutes ?? ''}
        onChange={e => setDraft({ ...draft, minutes: Number(e.target.value) || undefined })}>
        <option value="">{t('Skip for now', '暫時跳過')}</option>
        {[5, 10, 15, 20, 30].map(n => <option key={n} value={n}>{n}{t(' minutes', ' 分鐘')}</option>)}
      </select></label>
    </div>
    {multi.map(field => <fieldset key={field}>
      <legend>{captions[field]}</legend>
      <div className="lp-actions">{Object.entries(items[field]).map(([key, text]) => {
        const selected = draft[field] ?? []
        return <label className="lp-choice" key={key}><input type="checkbox" checked={selected.includes(key)}
          onChange={e => setDraft({ ...draft, [field]: e.target.checked ? [...selected, key] : selected.filter(k => k !== key) })} />
          {text}</label>
      })}</div>
    </fieldset>)}
    <div className="lp-actions">
      <button className="pilot-primary" disabled={!draft.alias.trim()}>{t('Save profile', '儲存檔案')}</button>
      <button type="button" onClick={cancel}>{t('Cancel changes', '取消修改')}</button>
    </div>
  </form>
}

function Harbour({ t }: { t: Translator }) {
  return <svg className="lp-picture" viewBox="0 0 360 180" role="img"
    aria-label={t('Two sailboats near a red lighthouse. Birds fly above the hills.', '兩艘帆船靠近一座紅色燈塔。小鳥在山上飛翔。')}>
    <rect width="360" height="180" fill="#e5f2f3" />
    <circle cx="258" cy="43" r="21" fill="#f8c657" />
    <path d="M0 107 70 61 153 110 219 70 314 115 360 90V135H0Z" fill="#86b3a2" />
    <path d="M0 102 54 90 131 130 238 99 360 119V137H0Z" fill="#4c8474" />
    <path d="M0 120H360V180H0Z" fill="#6cb2c4" />
    <path d="M0 111Q65 97 105 129H0Z" fill="#325953" />
    <path d="M34 111 41 48H60L68 111Z" fill="#bd4829" />
    <path d="M38 75H63L65 89H36Z" fill="#fff7de" />
    <path d="M41 48V33H60V48Z" fill="#ffe5a1" stroke="#244343" strokeWidth="3" />
    <path d="M33 33 51 21 68 33Z" fill="#ad412b" />
    {[0, 1].map(i => <g key={i} transform={i ? 'translate(253 135) scale(.66)' : 'translate(155 153)'}>
      <path d="M-37 -9H40L27 2H-24Z" fill="#284949" />
      <path d="M0 -10V-77" stroke="#244343" strokeWidth="3" />
      <path d="M5 -71 35 -15H5Z" fill="#fffbec" /><path d="M-5 -56 -32 -15H-5Z" fill="#ffcb68" />
    </g>)}
    <path d="M101 34q9 -8 16 2q7 -10 16 -2M170 53q6 -6 13 0q6 -6 13 0" fill="none" stroke="#244343" strokeWidth="3" />
    <path d="M24 144h46M103 164h65M215 149h52M295 162h48" stroke="#def7f5" strokeWidth="3" strokeLinecap="round" />
  </svg>
}

function displayAnswer(item: Question, answer: string, lang: Props['lang']) {
  const option = item.options[['a', 'b', 'c'].indexOf(answer)]
  return !option ? answer : typeof option === 'string' ? option : option[lang]
}

export function LearnerProfile({ lang, learnerId }: Props) {
  const t = translate(lang)
  const [view, setView] = useState<'new' | 'open' | 'closed'>('new')
  const opened = view === 'open'
  return <section className="learner-profile" key={learnerId}>
    <button className="lp-toggle" aria-expanded={opened} onClick={() => setView(opened ? 'closed' : 'open')}>
      {t('My profile and starting checks', '我的檔案與起點練習')}<span aria-hidden="true">{opened ? '−' : '+'}</span>
    </button>
    {view !== 'new' && <div hidden={!opened}><ProfilePanel lang={lang} learnerId={learnerId} /></div>}
  </section>
}

function ProfilePanel({ lang, learnerId }: Props) {
  const t = translate(lang)
  const [data, setData] = useState<LearnerData>()
  const [editing, setEditing] = useState(false)
  const [activity, setActivity] = useState<Activity>()
  const [restart, setRestart] = useState(false)
  const [value, setValue] = useState('')
  const [legacy, setLegacy] = useState<ReturnType<typeof claimDraft>>()
  const [legacyError, setLegacyError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<Pending>()
  const [problem, setProblem] = useState<'access' | 'network' | 'invalid'>()
  const heading = useRef<HTMLHeadingElement>(null)
  const step = activity && !restart ? data?.progress[activity]?.step ?? 0 : 0
  const progress = activity && data?.progress[activity]
  useActivityTime(learnerId, progress && progress.status === 'draft' ? progress.activityId : undefined, '.lp-editor')
  const items = activity && data?.checks[activity]

  function reset(next?: Activity) {
    setEditing(false)
    setActivity(next)
    setValue('')
    setRestart(false)
    setLegacy(undefined)
    setLegacyError(false)
    setPending(undefined)
    setProblem(undefined)
  }

  async function send(change?: Change, base = data) {
    if (busy) return
    setBusy(true)
    setProblem(undefined)
    setPending(undefined)
    try {
      const fresh = await syncLearner(learnerId, change && base ? { change, base } : undefined)
      setData(fresh)
      if (change && 'profile' in change) progressChanged(true)
      else if (change && (change.status === 'submitted' || (change.status === 'draft' && change.responses.length === 1))) {
        progressChanged()
      }
      if (change && 'activity' in change && change.status !== 'skipped') {
        const next = fresh.progress[change.activity]?.step ?? 0
        if (legacy && next >= legacy.values.length) {
          legacy.remove()
          setLegacy(undefined)
        }
        setValue(legacy?.values[next] ?? '')
        setRestart(false)
      } else reset()
    } catch (error) {
      let failure = error
      if (change && base && error instanceof SyncError && error.status === 409) {
        try {
          const remote = await syncLearner(learnerId)
          setPending({ change, base, remote })
          return
        } catch (retry) { failure = retry }
      }
      if (failure instanceof SyncError && [401, 403, 404].includes(failure.status)) {
        reset()
        setData(undefined)
        setProblem('access')
      } else if (failure instanceof SyncError && failure.status === 400) {
        setProblem('invalid')
      } else {
        if (change && base) setPending({ change, base })
        setProblem('network')
      }
    } finally { setBusy(false) }
  }

  useEffect(() => { void send() }, [learnerId])
  useEffect(() => { heading.current?.focus() }, [step, activity, editing, restart, data])

  function check(id: Activity, questions: Question[]) {
    const current = data?.progress[id]
    const state = current?.status === 'submitted' ? t('View response', '查看回應')
      : current?.status === 'draft' ? t('Continue', '繼續') + ' · ' + current.step + ' / ' + questions.length
      : current?.status === 'skipped' ? t('Skipped · Try now', '已跳過 · 現在試試')
      : t('Start', '開始')
    const label = names(t)[id]
    const description = {
      reading: t('4 questions', '4 題'), words: t('6 words', '6 個詞'), writing: t('3 sentences', '3 句'),
      speaking: t('Picture self-check', '看圖自評'), 'reading-long': t('3 passages · About 10 min', '3 篇短文 · 約 10 分鐘'),
    }
    return <button key={id} aria-label={t(label + ' check', label + '練習')} onClick={() => reset(id)}>
      <span><strong>{label}</strong><small>{description[id]}</small></span><span>{state}</span>
    </button>
  }

  function exercise(id: Activity, questions: Question[]) {
    const item = questions[step]
    const previous = restart ? [] : progress?.responses ?? []
    const finished = progress?.status === 'submitted' && !restart
    const last = step + 1 === questions.length
    const canClaim = !progress && !legacy && hasOldDraft(learnerId, id)
    return <>
      <div className="lp-actions">
        <button onClick={() => reset()}>{t('All starting checks', '所有起點練習')}</button>
        <h3 tabIndex={-1} ref={heading}>{names(t)[id]}</h3>
      </div>
      {finished ? <>
        <ol>{previous.map((answer, i) => <li key={i}>{displayAnswer(questions[i], answer, lang)}</li>)}</ol>
        <p className="lp-note">{progress.suggestion?.[lang]}</p>
        <button onClick={() => setRestart(true)}>{t('Try again from the start', '從頭再試')}</button>
      </> : item && <>
        <p className="lesson-kicker" role="status">
          {t('Question ' + (step + 1) + ' of ' + questions.length, '第 ' + (step + 1) + ' 題，共 ' + questions.length + ' 題')}
        </p>
        {item.text && <p className="lp-passage" lang="en">{item.text}</p>}
        {id === 'speaking' && <><Harbour t={t} /><p>{t('Self-check only. No recording.', '只作自評，不會錄音。')}</p></>}
        {id === 'writing' && previous.length > 0 && <p className="lp-passage" lang="en">{previous.join(' ')}</p>}
        {canClaim && <div className="lp-note">
          <p>{t('An older personal draft is on this device. Confirm it belongs to you to review it before saving.',
            '這部裝置有一份舊的個人草稿。請先確認它屬於你，再查看和儲存。')}</p>
          <button onClick={() => {
            const draft = claimDraft(learnerId, id, item)
            setLegacyError(!draft)
            if (draft) { setLegacy(draft); setValue(draft.values[0]) }
          }}>{t('This draft is mine', '這是我的草稿')}</button>
          {legacyError && <p role="alert">{t('This draft does not fit this check. You can start fresh.',
            '這份草稿不適用於本練習。你可以重新作答。')}</p>}
        </div>}
        <fieldset className="lp-question" key={step}>
          <legend>{item.question[lang]}</legend>
          {id === 'writing' ? <label>{t('My sentence', '我的句子')}
            <input autoComplete="off" maxLength={500} value={value} onChange={e => setValue(e.target.value)} /></label>
            : item.options.map((option, i) => <label key={i} className="lp-choice">
              <input type="radio" name="check-response" checked={value === 'abc'[i]} onChange={() => setValue('abc'[i])} />
              {typeof option === 'string' ? <span lang="en">{option}</span> : option[lang]}</label>)}
        </fieldset>
        <div className="lp-actions">
          <button className="pilot-primary" disabled={!value.trim()} onClick={() => send({
            activity: id, status: last ? 'submitted' : 'draft', responses: [...previous, value.trim()],
          })}>{last ? t('Finish check', '完成練習') : t('Save and continue', '儲存並繼續')}</button>
          {progress?.submitted ? <button onClick={() => {
            if (restart) reset(id)
            else void send({ activity: id, status: 'cancel', responses: [] })
          }}>{t('Cancel changes', '取消修改')}</button> :
            <button onClick={() => send({ activity: id, status: 'skipped', responses: [] })}>
              {t('Skip this check', '跳過這項練習')}</button>}
        </div>
      </>}
    </>
  }

  function conflict({ change, remote }: Pending) {
    if (!remote) return null
    const saved = 'profile' in change ? remote.profile && profileSummary(remote.profile, t) : remote.progress[change.activity]?.responses
      .map((v, i) => displayAnswer(remote.checks[change.activity]![i], v, lang)).join(' · ')
    return <div className="lp-note" role="alert">
      <p>{t('Another device saved changes. Your version is still shown above.', '另一部裝置已儲存修改。上方仍顯示你的版本。')}</p>
      <p>{t('Saved version', '已儲存版本')} · {saved || t('No response', '未有回應')}</p>
      <div className="lp-actions">
        <button onClick={() => { setData(remote); reset(activity) }}>{t('Use saved version', '使用已儲存版本')}</button>
        <button onClick={() => send(change, remote)}>{t('Keep my version', '保留我的版本')}</button>
      </div>
    </div>
  }

  return <div className="lp-body">
    {data && <fieldset className="lp-editor" disabled={busy || !!pending}>
      {editing ? <PersonalForm value={data.profile} t={t} save={profile => send({ profile })} cancel={() => reset()} />
        : activity && items ? exercise(activity, items) : <>
          <div className="lp-actions">
            {data.profile && <><strong>{data.profile.alias}</strong><span>{data.profile.grade}</span></>}
            <button onClick={() => setEditing(true)}>{data.profile ? t('Edit profile', '編輯檔案') : t('Set up profile', '建立檔案')}</button>
          </div>
          <details><summary>{t('How is my information used?', '我的資料有甚麼用途？')}</summary>
            <p>{t('Your profile and saved answers follow your school account between devices. Font and voice stay on this device. Leave out personal and medical information.',
              '檔案及已儲存的回應可隨學校帳戶在不同裝置使用。字體與語音設定只留在本機。請勿填寫私人或醫療資料。')}</p>
          </details>
          {data.checks.reading && <>
            <h3 tabIndex={-1} ref={heading}>{t('Starting checks', '起點練習')}</h3>
            <p>{t('Sample exercises awaiting teacher review. They suggest where to start. Skip any check without a score.',
              '示例練習尚待教師審核，只用來建議起點。任何一項均可跳過，不計分。')}</p>
            <div className="lp-list">{skills.map(id => check(id, data.checks[id]!))}</div>
            {data.checks['reading-long'] && <div className="lp-list lp-long">
              {check('reading-long', data.checks['reading-long'])}</div>}
          </>}
        </>}
    </fieldset>}
    {busy && <p role="status">{t('Syncing…', '正在同步…')}</p>}
    {pending?.remote && conflict(pending)}
    {problem === 'network' && <div role="alert">
      <p>{pending ? t('Not saved. Keep this page open and retry when connected.', '尚未儲存。請保持本頁開啟，重新連線後再試。')
        : t('Unable to load your profile. Check your connection.', '未能載入檔案。請檢查網絡連線。')}</p>
      <button onClick={() => send(pending?.change, pending?.base)}>
        {pending ? t('Retry save', '重試儲存') : t('Reload profile', '重新載入檔案')}</button>
      {pending && <button onClick={() => reset()}>{t('Discard unsaved changes', '放棄未儲存的修改')}</button>}
    </div>}
    {problem === 'invalid' && <p role="alert">{t('Check the fields and try again.', '請檢查輸入內容後重試。')}</p>}
    {problem === 'access' && <p role="alert">{t('Access changed. Reopen your workspace.', '權限已變更，請重新開啟工作區。')}</p>}
  </div>
}
