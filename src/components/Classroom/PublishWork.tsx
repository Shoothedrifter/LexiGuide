import { useState } from 'react'
import { shortEmail } from '../../lib/writing-tasks'
import { cityLesson, readingLessons } from '../../lib/reading-lessons'
import { ReferenceMaterial } from './ClassLibrary'
import { PublicationReview } from './PublicationReview'
import { useClassroomCopy } from './classroom-copy'
import type { CheckPreview, Kind, LibraryItem } from './demo-api'

const templates: Record<Kind, { title: string; prompt: string; rubric: string }> = {
  reading: { title: cityLesson.title, prompt: 'Select evidence from the story and explain your choice.', rubric: 'Link the evidence to the question.' },
  check: { title: 'On the Ferry', prompt: 'Open the reading and choose “Try an independent question”. Finish or explicitly leave the check before submitting.', rubric: 'Record independent attempts and requests for help separately.' },
  writing: { title: 'A place I remember', prompt: 'Write a short account of a place you remember for a new classmate.', rubric: 'Describe the place, order the events and include one concrete detail.' },
  words: { title: 'Places in a city', prompt: 'Use bench and park in two sentences about a place you know.', rubric: 'Use each word in context.' },
}
interface Draft {
  title: string
  prompt: string
  rubric: string
  pupil: string
  due: string
  pack?: string
  writingTask?: string
}
interface Props { checkPreview?: CheckPreview; source?: LibraryItem; collection?: string; token: string; roster: Record<string, string>; onPublish: (data: object) => Promise<void> }
export function PublishWork({ checkPreview, token, roster, source, collection, onPublish }: Props) {
  const { t, activityName, errorMessage, copy } = useClassroomCopy()
  const [kind, setKind] = useState<Kind>('writing')
  const key = (k: Kind) => 'lexiguide.demo.publish.' + token + '.' + k + '.' + (source?.id ?? '')
  function load(k: Kind): Draft {
    const saved: Draft | null = JSON.parse(sessionStorage.getItem(key(k)) ?? 'null')
    return {
      ...templates[k], pupil: 'all', due: '',
      ...(collection === 'rubrics' && source ? { rubric: source.text } : {}),
      ...(k === 'reading' || k === 'check' ? { pack: cityLesson.pack } : {}),
      ...saved,
    }
  }
  const [form, setForm] = useState(() => load(kind))
  const [busy, setBusy] = useState(false)
  const [reviewing, review] = useState('')
  const audience = JSON.stringify([token, form.pupil, roster, source?.id, collection])
  const [error, setError] = useState('')
  const needsPack = kind === 'reading' || kind === 'check'
  const packs = kind === 'check' ? (checkPreview?.pack === cityLesson.pack ? [checkPreview] : []) : readingLessons
  const preview = needsPack ? packs.find(lesson => lesson.pack === form.pack) : undefined
  const missingPack = needsPack && !preview
  // A library entry may contain 1,000 characters. Keep the original when adapting it for an assignment.
  const criteriaTooLong = Array.from(form.rubric).length > 500

  function update(name: keyof Draft, value: string) {
    const next = { ...form, [name]: value }
    if (name === 'pack' && readingLessons.some(lesson => lesson.title === form.title)) {
      next.title = readingLessons.find(lesson => lesson.pack === value)?.title ?? form.title
    }
    if (name === 'writingTask') {
      const template = value === shortEmail.writingTask ? shortEmail : templates.writing
      next.title = template.title
      next.prompt = template.prompt
      next.rubric = collection === 'rubrics' && source ? source.text : template.rubric
    }
    sessionStorage.setItem(key(kind), JSON.stringify(next)); setForm(next)
  }
  return <form className="class-studio" onSubmit={async e => {
    e.preventDefault()
    if (busy || missingPack || criteriaTooLong) return
    if (![form.title, form.prompt, form.rubric].every(value => value.trim())) {
      setError('empty-fields')
      return
    }
    if (needsPack && new FormData(e.currentTarget).get('pack') !== preview?.pack) {
      setError('Choose an available reading for this activity.')
      return
    }
    if (reviewing !== audience || (e.nativeEvent as SubmitEvent).submitter?.getAttribute('name') !== 'confirmPublication') {
      setError('')
      review(audience)
      return
    }
    review('')
    setBusy(true)
    try {
      await onPublish({
        action: 'publish', kind, title: form.title, prompt: form.prompt, rubric: form.rubric, pupil: form.pupil, due: form.due,
        ...(preview ? { pack: preview.pack } : {}),
        ...(kind === 'writing' && form.writingTask ? { writingTask: form.writingTask } : {}),
        ...(source ? { [collection === 'materials' ? 'materialId' : 'rubricId']: source.id } : {}),
      })
      sessionStorage.removeItem(key(kind))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not publish.') }
    finally { setBusy(false) }
  }}>
    <h1>{t('Set work', '布置作業')}</h1>
    <div className="class-pair">
      <section className="portal-card classroom-form">
        <h2>{t('What kind of work?', '作業類別')}</h2>
        {source && (collection === 'materials' ? <ReferenceMaterial item={source} />
          : <p>{t('From the class library', '來自課室資料庫')} · {source.title}</p>)}
        <label>{t('Activity', '活動')} <select value={kind} onChange={e => {
          const k = e.target.value as Kind
          setKind(k); setForm(load(k)); setError('')
        }}>{(Object.keys(templates) as Kind[]).map(k => <option key={k} value={k}>{activityName(k)}</option>)}</select></label>
        {kind === 'writing' && <label>{t('Writing task', '寫作任務')} <select value={form.writingTask ?? ''} onChange={e => update('writingTask', e.target.value)}>
          <option value="">{t('Personal account', '個人經歷')} · {templates.writing.title}</option>
          <option value={shortEmail.writingTask}>{t('Short email', '短電郵')} · {shortEmail.title}</option>
        </select></label>}
        {needsPack && <>
          <label>{t('Story', '故事')} <select name="pack" required value={preview?.pack ?? ''} onChange={e => update('pack', e.target.value)}>
            {!preview && <option disabled value="">{t('Choose an available reading', '請選擇可用的閱讀題包')}</option>}
            {packs.map(lesson => <option key={lesson.pack} value={lesson.pack} lang="en">{lesson.title}</option>)}
          </select></label>
          {preview ? <section className="pack-preview" aria-label={t('Reading pack preview', '閱讀題包預覽')}>
            <h3>{t('Reading pack preview', '閱讀題包預覽')}</h3>
            <strong lang="en">{preview.title} · {preview.pack}</strong>
            {kind === 'check' && <p>{t('Students open A New City and choose “Try an independent question” to read this passage.',
              '學生先開啟 A New City，再選「試一道獨立題」閱讀以下短文。')}</p>}
            <p className="draft-text" lang="en">{preview.content}</p>
          </section> : <p role="alert">{t('This reading version is unavailable. Choose another story before publishing.',
            '此閱讀版本暫時無法使用。請選擇其他故事後再發佈。')}</p>}
        </>}
        <label>{t('Title', '作業名稱')} <input required maxLength={100} value={form.title} onChange={e => update('title', e.target.value)} /></label>
        <label>{t('Instructions', '作業指示')} <textarea required maxLength={1000} value={form.prompt} onChange={e => update('prompt', e.target.value)} /></label>
        <label>{t('Success criteria', '完成準則')} <textarea required aria-invalid={criteriaTooLong} aria-describedby={criteriaTooLong ? 'criteria-limit' : undefined} value={form.rubric} onChange={e => update('rubric', e.target.value)} /></label>
        {criteriaTooLong && <p id="criteria-limit" role="alert">{t(
          'Shorten the criteria to 500 characters before publishing. Your library copy stays the same.',
          '請把完成準則縮短至 500 字再發佈。資料庫的原文會保留。')}</p>}
      </section>
      <section className="portal-card classroom-form">
        <h2>{t('Recipients and date', '對象與日期')}</h2>
        <label>{t('Assign to', '指派給')} <select value={form.pupil} onChange={e => update('pupil', e.target.value)}><option value="all">{t('Whole class', '全班')}</option>
          {Object.entries(roster).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <label>{t('Due date', '截止日期')} <input type="date" value={form.due} required onChange={e => update('due', e.target.value)} /></label>
        <section className="class-tip" aria-label={t('Check before publishing', '發佈前核對')}>
          <strong>{t('Check before publishing', '發佈前核對')}</strong>
          <p>{activityName(kind)} · {form.title}</p>
          <p>{form.pupil === 'all' ? t('Whole class', '全班') : roster[form.pupil]} · {form.due || t('Choose a date', '請選擇日期')}</p>
          {preview && <p lang="en">{preview.title} · {preview.pack}</p>}
          {source && <p>{collection === 'materials' ? t('Reference only', '只供參考') : t('Rubric', '評分準則')} · {source.title}</p>}
        </section>
        {error && <p role="alert">{error === 'empty-fields' ? copy('checkInstructions') : errorMessage(error)}</p>}
        <button className="class-primary" disabled={busy || missingPack || criteriaTooLong}>{t('Publish assignment', '發佈作業')}</button>
        {reviewing === audience && <PublicationReview t={t} primary="class-primary" cancel={() => review('')}>
          <p>{activityName(kind)} · {form.title}</p>
          <p>{form.pupil === 'all' ? t('Whole class', '全班') : roster[form.pupil]} · {form.due}</p>
          {preview && <p>{preview.title} · {preview.pack}</p>}
          {source && <p>{collection === 'materials' ? t('Reference only', '只供參考') : t('Rubric', '評分準則')} · {source.title}</p>}
        </PublicationReview>}
      </section>
    </div>
  </form>
}
