import { Harbour } from '../Practice/Harbour'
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

const steps = ['identity', 'topics', 'support', 'plan', 'review'] as const
type ProfileStep = typeof steps[number]
type EditStep = Exclude<ProfileStep, 'review'>

function labels(t: Translator) {
  return {
    identity: t('Nickname and school year', '代號與年級'),
    topics: t('Topics I enjoy', '感興趣的主題'),
    support: t('Learning support', '學習支援'),
    plan: t('My goal and time', '學習目標與時間'),
    review: t('Review my profile', '核對我的檔案'),
  }
}

function ProfileOverview({ profile, t, edit }: {
  profile: Profile; t: Translator; edit: (step: EditStep) => void
}) {
  const options = profileOptions(t)
  const titles = labels(t)
  const selected = (field: Multiple) => profile[field]?.map(key => options[field][key]).join(t(', ', '、'))
  const row = (step: EditStep, change: string, lines: (string | undefined)[]) =>
    <div>
      <div><small>{titles[step]}</small>
        {lines.some(Boolean) ? lines.map((line, i) => line && <strong key={i}>{line}</strong>)
          : <span>{t('Not set', '未設定')}</span>}</div>
      <button type="button" onClick={() => edit(step)}>{change}</button>
    </div>
  const skills = selected('difficulties')
  const supports = selected('preferences')
  return <div className="lp-overview">
    {row('identity', t('Edit profile', '編輯檔案'), [profile.alias, profile.grade])}
    {row('topics', t('Change topics', '更改主題'), [selected('interests')])}
    {row('support', t('Change support', '更改支援'), [
      skills && t('Practise · ', '多練習 · ') + skills, supports && t('Helpful · ', '有幫助 · ') + supports,
    ])}
    {row('plan', t('Change goal and time', '更改目標與時間'), [
      profile.goal && names(t)[profile.goal],
      profile.minutes ? profile.minutes + t(' minutes', ' 分鐘') : undefined,
    ])}
  </div>
}

function PersonalForm({ value, t, save, cancel, initial }: {
  value: Profile | null; t: Translator; save: (profile: Profile) => void; cancel: () => void; initial: EditStep
}) {
  const [draft, setDraft] = useState<Profile>(value ?? { alias: '', grade: 'F1' })
  const [step, setStep] = useState<ProfileStep>(initial)
  const [revisiting, setRevisiting] = useState(!!value)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [step])
  const index = steps.indexOf(step)
  const review = step === 'review'
  const captions = { interests: t('Choose any topics you like', '選擇你喜歡的主題'), difficulties: t('I find these tricky', '我想多練習'),
    preferences: t('What helps me', '對我有幫助的方式') }
  const items = profileOptions(t)
  const skipping = !revisiting && ((step === 'topics' && !draft.interests?.length) ||
    (step === 'support' && !draft.difficulties?.length && !draft.preferences?.length) ||
    (step === 'plan' && !draft.minutes && !draft.goal))
  const next = revisiting ? 'review' : steps[index + 1]
  function choices(field: Multiple) {
    const selected = draft[field] ?? []
    return <fieldset>
      <legend>{captions[field]}</legend>
      <div className="lp-actions">{Object.entries(items[field]).map(([key, text]) =>
        <label className="lp-choice" key={key}><input type="checkbox" checked={selected.includes(key)}
          onChange={e => setDraft({ ...draft, [field]: e.target.checked ? [...selected, key] : selected.filter(k => k !== key) })} />
          {text}</label>)}</div>
    </fieldset>
  }
  return <form autoComplete="off" onSubmit={event => {
    event.preventDefault()
    if (!draft.alias.trim()) return
    if (review) save(draft)
    else setStep(next)
  }}>
    <div className="lp-steps">
      <span>{t('Step ', '步驟 ')}{index + 1} / {steps.length}</span>
      <progress aria-label={t('Profile steps', '建檔步驟')} max={steps.length} value={index + 1} />
    </div>
    <h3 ref={heading} tabIndex={-1}>{labels(t)[step]}</h3>
    {step === 'identity' && <>
      <p>{t('Use a nickname to keep your full name private. Only these two fields are required.',
        '請使用代號，毋須填寫全名。只須填寫這兩項。')}</p>
      <div className="lp-fields">
        <label>{t('Nickname', '代號')}<input required maxLength={30} value={draft.alias}
          onChange={e => setDraft({ ...draft, alias: e.target.value })} /></label>
        <label>{t('School year', '年級')}<select value={draft.grade}
          onChange={e => setDraft({ ...draft, grade: e.target.value as Profile['grade'] })}>
          {[1, 2, 3].map(n => <option key={n} value={'F' + n}>{t('Form ' + n, '中' + n)}</option>)}
        </select></label>
      </div>
    </>}
    {step === 'topics' && <>
      <p>{t('Optional. We look for stories on these topics when they are available.', '選填。有合適的文章時，我們會按你的興趣推薦。')}</p>
      {choices('interests')}
    </>}
    {step === 'support' && <>
      <p>{t('Optional. Pick as many or as few as you like.', '選填。你可以選擇多項，也可以不選。')}</p>
      {choices('difficulties')}{choices('preferences')}
    </>}
    {step === 'plan' && <>
      <p>{t('Both choices are optional. Your practice time helps us plan how much to do today.',
        '兩項均可跳過。練習時間有助安排今天的練習量。')}</p>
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
    </>}
    {review && <ProfileOverview profile={draft} t={t} edit={section => { setRevisiting(true); setStep(section) }} />}
    <div className="lp-actions">
      <button className="pilot-primary" disabled={!draft.alias.trim()}>{review ? t('Save profile', '儲存檔案')
        : skipping ? t('Skip this step', '跳過這一步') : next === 'review' ? t('Review profile', '核對檔案') : t('Next step', '下一步')}</button>
      {!revisiting && index > 0 && <button type="button" onClick={() => setStep(steps[index - 1])}>
        {t('Previous step', '上一步')}</button>}
      <button type="button" onClick={cancel}>{t('Cancel changes', '取消修改')}</button>
    </div>
  </form>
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
  const [editing, setEditing] = useState<EditStep>()
  const [activity, setActivity] = useState<Activity>()
  const [restart, setRestart] = useState(false)
  const [value, setValue] = useState('')
  const [legacy, setLegacy] = useState<ReturnType<typeof claimDraft>>()
  const [legacyError, setLegacyError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<Pending>()
  const [problem, setProblem] = useState<'access' | 'network' | 'invalid'>()
  const heading = useRef<HTMLHeadingElement>(null)
  const question = useRef<HTMLFieldSetElement>(null)
  const passage = useRef<HTMLParagraphElement>(null)
  const notice = useRef<HTMLDivElement>(null)
  const completed = skills.filter(id => data?.progress[id]?.submitted).length
  const step = activity && !restart ? data?.progress[activity]?.step ?? 0 : 0
  const progress = activity && data?.progress[activity]
  useActivityTime(learnerId, progress && progress.status === 'draft' ? progress.activityId : undefined, '.lp-editor')
  const items = activity && data?.checks[activity]

  function reset(next?: Activity) {
    setEditing(undefined)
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
  useEffect(() => { if (pending) notice.current?.focus() }, [pending])

  function check(id: Activity, questions: Question[]) {
    const current = data?.progress[id]
    const state = current?.status === 'submitted' ? t('View response', '查看回應')
      : current?.status === 'draft' ? t('Continue', '繼續') + ' · ' + current.step + ' / ' + questions.length
      : current?.status === 'skipped' ? t('Skipped · Try now', '已跳過 · 現在試試')
      : t('Start', '開始')
    const label = names(t)[id]
    const description = {
      reading: t('Find clues in a story', '在故事中找線索'), words: t('Match words and meanings', '辨認詞義'),
      writing: t('Describe a place, one sentence at a time', '逐句描述一個地方'),
      speaking: t('Picture self-check · No recording', '看圖自評 · 不錄音'),
      'reading-long': t('3 passages · About 10 min', '3 篇短文 · 約 10 分鐘'),
    }
    return <button key={id} aria-label={t(label + ' check', label + '練習')} onClick={() => reset(id)}>
      <span><strong>{label}</strong><small>{description[id]} · {t(questions.length + (questions.length === 1 ? ' question' : ' questions'), questions.length + ' 題')}</small></span><span>{state}</span>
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
        {id === 'reading-long' && <button onClick={() => question.current?.focus()}>{t('Jump to question', '跳至題目')}</button>}
        {item.text && <p className="lp-passage" ref={passage} tabIndex={-1} lang="en">{item.text}</p>}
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
        <fieldset className="lp-question" key={step} ref={question} tabIndex={-1}>
          <legend>{item.question[lang]}</legend>
          {id === 'writing' ? <label>{t('My sentence', '我的句子')}
            <input autoComplete="off" maxLength={500} value={value} onChange={e => setValue(e.target.value)} /></label>
            : item.options.map((option, i) => <label key={i} className="lp-choice">
              <input type="radio" name="check-response" checked={value === 'abc'[i]} onChange={() => setValue('abc'[i])} />
              {typeof option === 'string' ? <span lang="en">{option}</span> : option[lang]}</label>)}
        </fieldset>
        <div className="lp-actions">
          {id === 'reading-long' && <button onClick={() => passage.current?.focus()}>{t('Back to passage', '返回原文')}</button>}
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
    return <div className="lp-note" role="alert" ref={notice} tabIndex={-1}>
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
      {editing ? <PersonalForm initial={editing} value={data.profile} t={t} save={profile => send({ profile })} cancel={() => reset()} />
        : activity && items ? exercise(activity, items) : <>
          <h3 ref={heading} tabIndex={-1}>{t('My profile', '我的檔案')}</h3>
          {data.profile ? <ProfileOverview profile={data.profile} t={t} edit={setEditing} />
            : <button onClick={() => setEditing('identity')}>{t('Set up profile', '建立檔案')}</button>}
          <details><summary>{t('How is my information used?', '我的資料有甚麼用途？')}</summary>
            <p>{t('Your profile and saved answers follow your school account between devices. Font and voice stay on this device. Leave out personal and medical information.',
              '檔案及已儲存的回應可隨學校帳戶在不同裝置使用。字體與語音設定只留在本機。請勿填寫私人或醫療資料。')}</p>
          </details>
          {data.checks.reading && <>
            <h3>{t('Starting checks', '起點練習')}</h3>
            <p>{t('These samples suggest where to start and still need teacher review. You can skip or repeat any check. They do not count towards independent scores.',
              '示例練習尚待教師審核，只用來建議起點。你可以跳過或重做任何一項，結果不計入獨立測量。')}</p>
            <strong>{t(completed + ' of 4 short checks completed', '已完成 ' + completed + ' / 4 項短練習')}</strong>
            <div className="lp-list">{skills.map(id => check(id, data.checks[id]!))}</div>
            {data.checks['reading-long'] && <div className="lp-list lp-long">
              {check('reading-long', data.checks['reading-long'])}</div>}
          </>}
        </>}
    </fieldset>}
    {busy && <p role="status">{t('Syncing…', '正在同步…')}</p>}
    {pending?.remote && conflict(pending)}
    {problem === 'network' && <div role="alert" ref={notice} tabIndex={-1}>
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
