import { useRef, useState } from 'react'
import { PageLink } from '../Student/StudentNav'
import { navigate } from '../../lib/student-navigation'
import { loadSettings } from '../../lib/store'
import { shortEmail, type WritingSubmission } from '../../lib/writing-tasks'
import { workOwner } from '../../lib/learner-work'
import { useSTT } from '../../hooks/useSTT'
import { useTTS } from '../../hooks/useTTS'

export const writingSteps = ['understand', 'plan', 'write', 'improve', 'feedback'] as const
type Step = typeof writingSteps[number]
interface Draft {
  notes: string[]
  text: string
  subject?: string
  revision?: WritingSubmission
  initial: string | null
  step: Step
  checks: boolean[]
  exam: boolean
}
const emptyDraft = (): Draft => ({ notes: ['', '', '', ''], text: '', initial: null, step: 'understand', checks: [false, false, false], exam: false })
export const personalWritingKey = (task: string) => 'lexiguide.composition.' + workOwner() + '.' + task
export function resumeWriting(key: string) {
  return restoredDraft(key).step
}
function restoredDraft(key: string): Draft {
  return JSON.parse(sessionStorage.getItem(key + '.unsaved') ?? 'null') ?? readDraft(key)
}
function readDraft(key: string): Draft {
  return JSON.parse(localStorage.getItem(key) ?? 'null') ?? emptyDraft()
}
interface Props {
  title: string
  prompt: string
  audience: string
  recordKey: string
  base: string
  back: string
  step: string
  writingTask?: string
  rubric?: string
  latest?: WritingSubmission | null
  submit?: (message: WritingSubmission) => Promise<void>
}
const labels = ['Understand', 'Plan', 'Write', 'Improve', 'Feedback']
const criteria = ['I named the place or situation.', 'My ideas are in an order the reader can follow.', 'I explained why this detail matters.']

export function WritingStudio({ title, prompt, audience, recordKey, base, back, step: requested, writingTask, rubric, latest, submit }: Props) {
  const recovery = recordKey + '.unsaved'
  const [draft, setDraft] = useState<Draft>(() => restoredDraft(recordKey))
  const saved = useRef(localStorage.getItem(recordKey))
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(() => !!sessionStorage.getItem(recovery))
  const [sending, setSending] = useState(false)
  const [voiceText, setVoiceText] = useState('')
  const step = writingSteps.includes(requested as Step) ? requested as Step : 'understand'
  const settings = loadSettings()
  const stt = useSTT(setVoiceText, settings.voiceInputEnabled && !draft.exam && step === 'write', settings.asrLanguage)
  const { playback, speak, stop } = useTTS({ rate: settings.ttsSpeed, enabled: !draft.exam && settings.ttsEnabled, voice: settings.ttsVoice, engine: settings.ttsEngine })
  const email = writingTask === shortEmail.writingTask
  const firstEmail = { subject: draft.subject ?? '', text: draft.text }
  const revisingEmail = email && (step === 'improve' || step === 'feedback')
  const message = revisingEmail ? draft.revision ?? firstEmail : firstEmail
  const { text, subject = '' } = message
  const checks = email ? shortEmail.checks : criteria
  const ready = Boolean(text.trim() && (!email || subject.trim()))
  const submitted = !!latest && latest.text === (email ? text : text.trim()) && (!email || latest.subject === subject)
  const count = text.trim().split(/\s+/).filter(Boolean).length
  function save(next: Draft, replaceConflict = false) {
    setDraft(next)
    try {
      if (!replaceConflict && (conflict || localStorage.getItem(recordKey) !== saved.current)) {
        sessionStorage.setItem(recovery, JSON.stringify(next))
        setConflict(true)
        return false
      }
      const raw = JSON.stringify(next)
      localStorage.setItem(recordKey, raw)
      saved.current = raw
      sessionStorage.removeItem(recovery)
      setError('')
      setConflict(false)
      return true
    } catch {
      setError('Saving is unavailable. Keep this page open and copy your draft.')
      return false
    }
  }
  function editMessage(change: Partial<WritingSubmission>) {
    if (revisingEmail) save({ ...draft, step, revision: { ...message, ...change } })
    else save({ ...draft, step, ...change })
  }
  function go(to: Step) {
    stop()
    const next = { ...draft, step: to }
    if (to === 'improve') {
      if (email) next.revision ??= firstEmail
      else next.initial ??= draft.text
    }
    if (save(next)) navigate(base + '/' + to)
  }
  async function send() {
    if (!submit || sending || submitted || !ready || !save(draft)) return
    setSending(true)
    try { await submit(email ? { subject, text } : { text }) }
    catch (cause) { setError((cause instanceof Error ? cause.message : 'Could not submit this version.') + ' Your draft is saved.') }
    finally { setSending(false) }
  }
  return <main className="student-home"><div className="portal-content writing-studio">
    <PageLink href={back}>{submit ? 'My classwork' : 'All writing tasks'}</PageLink>
    <h1>{title}</h1><p>{labels[writingSteps.indexOf(step)]} · {writingSteps.indexOf(step) + 1} of 5</p>
    <section className="portal-card">
      {error && <p role="alert">{error}</p>}
      {conflict && <div role="alert"><p>This draft changed in another tab. Your copy is kept here.</p>
        <button onClick={() => {
          saved.current = localStorage.getItem(recordKey)
          sessionStorage.removeItem(recovery)
          setDraft(readDraft(recordKey)); setConflict(false)
        }}>Use saved version</button> <button onClick={() => save(draft, true)}>Keep my version</button></div>}
      {step === 'understand' && <><h2>Understand the task</h2><p>{prompt}</p><p>Reader · {audience}</p>{rubric && <p>Success criteria · {rubric}</p>}
        <label><input type="checkbox" checked={draft.exam} onChange={e => save({ ...draft, step, exam: e.target.checked })} /> Independent writing (typing only)</label>
        <button onClick={() => go('plan')}>I understand</button></>}
      {step === 'plan' && <><h2>Plan your ideas</h2>{draft.notes.map((note, i) => <div key={i}>
        <label>{email ? shortEmail.notes[i] : 'Plan note ' + (i + 1)}<input value={note} maxLength={500} onChange={e => save({ ...draft, step, notes: draft.notes.map((n, j) => i === j ? e.target.value : n) })} /></label>
        {!email && i > 0 && <button onClick={() => {
          const notes = [...draft.notes]
          ;[notes[i - 1], notes[i]] = [notes[i], notes[i - 1]]
          save({ ...draft, step, notes })
        }}>Move note {i + 1} up</button>}</div>)}<button onClick={() => go('write')}>Start writing</button></>}
      {(step === 'write' || step === 'improve') && <><h2>{step === 'write' ? 'Your draft' : 'Revise your draft'}</h2>
        {draft.notes.some(Boolean) && <details open><summary>My plan</summary><ol>{draft.notes.filter(Boolean).map((n, i) => <li key={i}>{n}</li>)}</ol></details>}
        {email && <label>Email subject<input value={subject} maxLength={120} required onChange={e => editMessage({ subject: e.target.value })} /></label>}
        <div><label htmlFor="writing-body">{email ? (step === 'write' ? 'First email draft' : 'Revised email') : 'Story draft'}</label>
          <textarea id="writing-body" rows={8} maxLength={12000} value={text} spellCheck={!draft.exam}
          onChange={e => editMessage({ text: e.target.value })} /></div><p>{count} words</p>
        {!draft.exam && settings.ttsEnabled && text && <button onClick={() => playback && playback.phase !== 'unavailable' ? stop() :
          speak({ target: { kind: 'task', id: recordKey }, text, localSpeechOnly: true })}>
          {playback && playback.phase !== 'unavailable' ? 'Stop listening' : 'Listen to my draft'}</button>}
        {step === 'write' && stt.supported && !draft.exam && <button disabled={stt.processing} onClick={() => stt.listening ? void stt.onFinish() : stt.toggle()}>
          {stt.listening ? 'Finish dictation' : 'Dictate a sentence'}</button>}
        {step === 'write' && voiceText && !draft.exam && <><label>Review dictation<input value={voiceText} onChange={e => setVoiceText(e.target.value)} /></label>
          <button onClick={() => { editMessage({ text: (text + ' ' + voiceText).trim().slice(0, 12000) }); setVoiceText('') }}>Add to draft</button></>}
        {step === 'write' ? <button disabled={!ready} onClick={() => go('improve')}>{email && draft.revision ? 'Return to my revision' : 'I have a draft'}</button> : <>
          <p>{email ? 'Read the invitation as Sam. Could you turn up at the right place with the right thing?' : 'Choose one moment and add a detail your reader can picture.'}</p>
          {checks.map((label, i) => <label key={label}><input type="checkbox" checked={draft.checks[i]} onChange={e =>
            save({ ...draft, step, checks: draft.checks.map((c, j) => i === j ? e.target.checked : c) })} /> {label}</label>)}
          <button disabled={email && !ready} onClick={() => go('feedback')}>Get feedback</button></>}</>}
      {step === 'feedback' && ((email ? !ready : count < 8) ? <><h2>Add a little more</h2><p>{email ? 'Give your invitation a subject and a message for Sam.' : 'Write at least one complete idea with a detail before reviewing it.'}</p>
        <button onClick={() => go(email ? 'improve' : 'write')}>Back to my draft</button></> : <><h2>Review your changes</h2>
        <p>{draft.checks.filter(Boolean).length} of 3 self-checks marked.</p>
        <dl><dt>Content</dt><dd>Your opening: “{text.split(/[.!?。！？]/)[0].slice(0, 140)}”. {email ? 'Does Sam know why you are writing?' : 'Can the reader picture the moment?'}</dd>
          <dt>Language</dt><dd>{email ? 'Is your request for a reply polite and easy to answer?' : 'Read one sentence aloud and check that each verb describes the time you mean.'}</dd>
          <dt>Organisation</dt><dd>{draft.notes.filter(Boolean).length} plan notes. Compare their order with your draft.</dd>
          <dt>Audience</dt><dd>Your reader is {audience.toLowerCase()}. Would they need any detail explained?</dd></dl>
        <h3>First draft</h3>{email && <p>Subject · {firstEmail.subject}</p>}<p className="draft-text">{email ? firstEmail.text : draft.initial ?? draft.text}</p>
        <h3>Current version</h3>{email && <p>Subject · {subject}</p>}<p className="draft-text">{text}</p>
        <button onClick={() => go(email ? 'improve' : 'write')}>Change my draft</button>
        {submit && <button disabled={sending || submitted} onClick={() => void send()}>{submitted ? 'Version submitted' : 'Submit to demo teacher'}</button>}</>)}
      <div className="portal-actions">
        {writingSteps.indexOf(step) > 0 && <button onClick={() => go(writingSteps[writingSteps.indexOf(step) - 1])}>Back one step</button>}
        <button onClick={() => { if (save({ ...draft, step })) navigate(back) }}>Save and leave</button>
      </div>
    </section>
  </div></main>
}
