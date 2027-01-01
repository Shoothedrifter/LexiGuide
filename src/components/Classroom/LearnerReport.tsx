import { useEffect, useRef, useState } from 'react'
import { apiRequest, levelName, type Lang, type Level, type Report } from '../EvidenceReading/reading-api'
import { ReadingScores, skillNames, type Period, type Skill, type Skills, type Translate } from './ClassTrends'

type Evidence = { evidenceRef: string | null; expired: boolean }
export type FollowUp = Evidence & {
  learnerId: string; skillId: Skill; reasonCode: 'repeated-help' | 'fewer-first-matches' | 'check-strategy'
  hints: number; retries: number; helpedReadings: number; clarifications: number; questions: number[]
  support: { lockedLevel: Level | null; version: number }
}
export type Pupil = {
  learnerId: string; started: number; completed: number; completedEarlierStarts: number; sample: number; cardsReviewed: number
  activeSeconds: number | null; skills: Skills; previousSkills: Skills
  readings: (Evidence & { day: string; kind: 'classwork' | 'reading'; pack: string; hints: number })[]
}
type Choice =
  | { kind: 'support'; window: Period; skillId: Skill; learnerId: string; level: number; expectedVersion: number }
  | { kind: 'remind'; assignmentId: string; learnerId: string }
  | { kind: 'publish'; window: Period; skillId: Skill; members: string[]; supportLimit: number
      title: FormDataEntryValue | null; pack: FormDataEntryValue | null
      due: FormDataEntryValue | null; rubric: FormDataEntryValue | null }
export type Controls = {
  lang: Lang; t: Translate; busy: boolean; period: Period
  save: (data: Choice) => Promise<void>; onReport: (attemptId: string) => void
}

function Question({ attempt, questions, lang, t }: Pick<Controls, 'lang' | 't'> & {
  attempt: string; questions: number[]
}) {
  const [report, setReport] = useState<Report | null>()
  useEffect(() => {
    let controller: AbortController | undefined
    function check() {
      controller?.abort()
      if (document.hidden) { setReport(undefined); return }
      controller = new AbortController()
      const { signal } = controller
      apiRequest<Report>('/api/pilot/attempts/' + encodeURIComponent(attempt) + '/report', undefined, signal)
        .then(value => { if (!signal.aborted) setReport(value) })
        .catch(() => { if (!signal.aborted) setReport(null) })
    }
    check()
    const interval = setInterval(check, 15_000)
    document.addEventListener('visibilitychange', check)
    return () => {
      controller?.abort()
      clearInterval(interval)
      document.removeEventListener('visibilitychange', check)
    }
  }, [attempt])
  if (!report) return <p role="status">{report === null ? t('Reading unavailable. Check access.',
    '暫時無法查看閱讀記錄，請檢查權限。') : t('Opening reading…', '正在開啟閱讀記錄…')}</p>
  return <div className="teacher-evidence">
    {questions.map(index => {
      const events = report.events.filter(event => event.question === index)
      const question = report.questions[index]
      if (!events.length || !question) return null
      const picks = events.filter(event => event.action === 'pick')
      const reasons = events.filter(event => event.action === 'reason')
      return <article key={index}>
        <strong>{index + 1} · {question[lang] ?? question.en}</strong>
        <p>{t('Hints requested', '主動索取提示')} · {events.filter(e => e.action === 'hint').length}</p>
        {picks.map(event => <p key={event.seq}>{t('Selected', '已選句子')} · <span lang="en">
          {report.sentences.find(s => s.id === event.value)?.text}</span></p>)}
        {reasons.map(event => <p key={event.seq}>{t('Explanation', '學生解釋')} · <span dir="auto">{event.value}</span></p>)}
      </article>
    })}
  </div>
}

export function Observation({ item, pupil, lang, t, period, save, onReport, busy, initialInspect }: Controls & {
  item: FollowUp; pupil: Pupil; initialInspect?: boolean
}) {
  const [inspect, show] = useState(!!initialInspect)
  const { skillId, learnerId, support, evidenceRef } = item
  const before = pupil.previousSkills[skillId]
  const current = pupil.skills[skillId]
  const [selected, select] = useState('')
  const supportMenu = useRef<HTMLSelectElement>(null)
  return <article className="teacher-observation">
    <h4>{learnerId} · {skillNames[skillId][lang]}</h4>
    {evidenceRef && <div className="teacher-actions">
        <button autoFocus={initialInspect} aria-expanded={inspect} onClick={() => show(!inspect)}>{inspect
          ? t('Hide question', '收起題目') : t('Inspect question', '查看題目')}</button>
        <button onClick={() => onReport(evidenceRef)}>{t('Full reading report', '完整閱讀報告')}</button>
      </div>}
    {(inspect || !evidenceRef) && <>
      {item.reasonCode === 'fewer-first-matches' && before && <p>
        {t('First choices correct without help', '未用提示並首次選對')} · {before.num} / {before.den} → {current.num} / {current.den}
      </p>}
      {item.reasonCode === 'repeated-help' && <p>{t('Readings with hints among the last three',
        '最近最多三篇中使用了提示的篇數')} · {item.helpedReadings}</p>}
      <p>{t('Hints', '主動提示')} {item.hints} · {t('Retries', '重新選句')} {item.retries} · {t('Clarifications', '提問')} {item.clarifications}</p>
      {!evidenceRef ? <p>{t('Original reading expired. Only the counts remain.', '原始作答已到期，只保留統計。')}</p> : <>
        <p className="teacher-suggestion">{item.reasonCode === 'repeated-help'
          ? t('Ask which clue helped. Try a similar question together.', '問哪個線索有幫助，再一起試一道相近的題目。')
          : t('Compare the chosen line with the question. Ask which words support the choice.',
            '把所選句子和問題比較，請學生指出支持選擇的詞語。')}</p>
        <Question key={evidenceRef} attempt={evidenceRef} questions={item.questions} t={t} lang={lang} />
        <div className="teacher-actions">
          <label>{t('Set support', '設定支援')}
            <select ref={supportMenu} value={selected} onChange={event => select(event.target.value)} disabled={busy}>
              <option value="">{support.lockedLevel ? levelName[support.lockedLevel][lang] : t('Learner choice', '學生自選')}</option>
              {([1, 2, 3, 4] as const).filter(n => n !== support.lockedLevel).map(n =>
                <option key={n} value={n}>{n} · {levelName[n][lang]}</option>)}
            </select>
          </label>
          {selected && <button disabled={busy} onClick={() => {
            select('')
            supportMenu.current?.focus()
          }}>{t('Cancel change', '取消更改')}</button>}
          <button className="pilot-primary" disabled={busy || !selected} onClick={() => void save({
            kind: 'support', window: period, skillId, learnerId, level: Number(selected), expectedVersion: support.version,
          })}>{t('Confirm support', '確認支援')}</button>
        </div>
        <small>{t('Applies to this skill across readings. Assignment limits and independent checks still apply.',
          '適用於各篇閱讀的同一技能。作業上限與獨立練習規則仍然生效。')}</small>
      </>}
    </>}
  </article>
}

export function LearnerReport({ pupil, lang, t, onReport }: Pick<Controls, 'lang' | 't' | 'onReport'> & { pupil: Pupil }) {
  return <details className="teacher-pupil">
    <summary>{pupil.learnerId} · {pupil.sample ? t('Questions', '已作答題數') + ' ' + pupil.sample
      : t('No valid sample', '無有效樣本')}</summary>
    <p>{t('Completed / started', '已完成／已開始')} · {pupil.started ? pupil.completed + ' / ' + pupil.started : '—'}
      {'　'}{t('Cards reviewed', '已複習詞卡')} · {pupil.cardsReviewed}</p>
    {pupil.completedEarlierStarts > 0 && <p>{t('Earlier tasks completed this period', '本期完成的早前任務')}
      {' · '}{pupil.completedEarlierStarts}</p>}
    <p>{t('Active time', '活動時間')} · {pupil.activeSeconds === null
      ? t('Unknown', '未知') : pupil.activeSeconds + t(' s', ' 秒')}</p>
    <ReadingScores lang={lang} skills={pupil.skills} previousSkills={pupil.previousSkills} />
    {pupil.readings.map((entry, i) => <div className="teacher-actions" key={entry.evidenceRef ?? i}>
      <span>{entry.day} · {entry.kind === 'classwork' ? t('Classwork', '課堂作業') : t('Personal reading', '個人閱讀')} · {entry.pack} · {t('Hints', '提示')} {entry.hints}</span>
      {entry.evidenceRef ? <button onClick={() => onReport(entry.evidenceRef!)}>
        {t('Reading evidence', '查看作答')}</button> : <span>{t('Original reading expired', '原始作答已到期')}</span>}
    </div>)}
  </details>
}
