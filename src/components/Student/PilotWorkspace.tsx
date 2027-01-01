import { PreviewLinks, PreviewPage, currentPreview } from './PreviewPage'
import { TeacherToday, TeacherReminders } from '../Classroom/TeacherToday'
import { DailyProgress } from './DailyProgress'
import { TodayPlan } from './TodayPlan'
import { FamilyWeek } from '../Classroom/FamilyWeek'
import { SchoolClassroom } from '../Classroom/SchoolClassroom'
import { LearnerProfile } from './LearnerProfile'
import { Assessments, ExplanationReviews } from '../EvidenceReading/Measurement'
import { SkillSupport } from '../EvidenceReading/SkillSupport'
import { bindWorkspaceOwner } from '../../../shared/client-headers'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { fetchPracticePacks, readingLessons } from '../../lib/reading-lessons'
import { apiRequest, ReadingError, type Lang } from '../EvidenceReading/reading-api'
import { StudentReading } from '../EvidenceReading/StudentReading'
import { TeacherReport } from '../EvidenceReading/TeacherReport'
import { PhotoReview } from '../MaterialReader/PhotoReview'
import { DataRights } from './DataRights'
import type { Principal } from './SignIn'

type Item = { attemptId: string; pack: string; classwork?: boolean }
type Attempt = Item & { version: number; sharedVersion: number | null; shareAudience?: string }
type Approval = { id: string; version: string; purpose: 'reading' | 'evaluation' | 'photos' }
type Learner = { id: string; availablePacks: string[]; canMeasure: boolean; canRead: boolean; canPhoto: boolean; attempts: Attempt[]; summaries: Item[]; approvals: Approval[] }
type Workspace = { extensions?: string[]; userId: string; learners: Learner[]; photoMode: 'off' | 'synthetic' | 'approved-photo' }
type Score = { numerator: number; denominator: number; offers: number; hints: number; clarifications: number }
type Summary = { practice: Score; check: Score }
type View = { kind: 'reading' | 'report'; item: Item } | { kind: 'summary'; item: Item; data: Summary }
type Props = { user: Principal; lang: Lang; onExpired: () => void; onErased: () => void }
const lessonFor = (item: Item) => readingLessons.find(l => l.pack === item.pack)
const path = (item: Item) => '/api/pilot/attempts/' + encodeURIComponent(item.attemptId)

export function PilotWorkspace({ user, lang, onExpired, onErased }: Props) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  useLayoutEffect(() => bindWorkspaceOwner(user.userId), [user.userId])
  const role = user.roles[0]
  const student = role === 'student'
  const guardian = role === 'guardian'
  const [catalogue, setCatalogue] = useState<typeof readingLessons>([])
  useEffect(() => {
    const controller = new AbortController()
    fetchPracticePacks(controller.signal).then(setCatalogue).catch(() => {
      if (!controller.signal.aborted) setProblem(true)
    })
    return () => controller.abort()
  }, [])
  const [workspace, setWorkspace] = useState<Workspace>()
  const [view, setView] = useState<View>()
  const [editing, setEditing] = useState(false)
  const [activity, setActivity] = useState<string>()
  const [preview, setPreview] = useState(currentPreview)
  const [photo, setPhoto] = useState(location.hash === '#pilot-photo')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(false)
  const generation = useRef(0)

  const refresh = useCallback(async () => {
    const request = ++generation.current
    try {
      const data = await apiRequest<Workspace>('/api/pilot/workspace')
      if (request !== generation.current) return
      if (data.userId !== user.userId) { onExpired(); return }
      setWorkspace(data)
      setView(previous => {
        if (!previous) return
        if (previous.item.classwork) return data.learners.some(l => l.canRead) ? previous : undefined
        const list = previous.kind === 'summary' ? 'summaries' : 'attempts'
        return data.learners.some(l => l[list].some(i => i.attemptId === previous.item.attemptId)) ? previous : undefined
      })
      return data
    } catch (error) {
      if (request !== generation.current) return
      // Transient disconnects must not discard an unsynced profile or a pending conflict.
      if (error instanceof ReadingError && [401, 403, 404].includes(error.status)) {
        setWorkspace(undefined)
        setView(undefined)
      }
      setProblem(true)
      if (error instanceof ReadingError && [401, 404].includes(error.status)) onExpired()
    }
  }, [user.userId, onExpired])

  useEffect(() => {
    const change = () => { setPreview(currentPreview()); setPhoto(location.hash === '#pilot-photo'); setView(undefined); void refresh() }
    const verify = () => { if (!document.hidden) void refresh() }
    void refresh()
    const timer = window.setInterval(verify, 15000)
    window.addEventListener('hashchange', change)
    document.addEventListener('visibilitychange', verify)
    return () => {
      generation.current++
      window.clearInterval(timer)
      window.removeEventListener('hashchange', change)
      document.removeEventListener('visibilitychange', verify)
    }
  }, [refresh])

  function home() {
    history.replaceState(null, '', '/')
    setView(undefined)
    setPhoto(false)
    setPreview('')
    setActivity(undefined)
    setProblem(false)
    void refresh()
  }
  async function perform(operation: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setProblem(false)
    try { await operation() }
    catch {
      setProblem(true)
      await refresh()
    } finally { setBusy(false) }
  }
  async function open(pack: string) {
    const item = await apiRequest<Item>('/api/pilot/attempts', { pack })
    const data = await refresh()
    if (data?.learners.some(l => l.attempts.some(a => a.attemptId === item.attemptId))) setView({ kind: 'reading', item })
  }
  const issue = problem && <div className="lesson-wrap" role="alert">
    {t('Unable to update. Check your access and connection.', '未能更新。請檢查權限及網絡連線。')}
    <button onClick={home}>{t('Try again','重試')}</button></div>
  if (!workspace) return issue || <p className="lesson-wrap" role="status">{t('Opening workspace…','正在開啟…')}</p>
  const back = <div className="pilot-return"><button onClick={home}>{t('Back to workspace','返回工作區')}</button></div>
  const allowPhoto = student && workspace.photoMode !== 'off' && workspace.learners.some(l => l.canPhoto)
  const extensions = workspace.extensions?.filter(feature => feature !== 'wall' || !student)
  if (preview && extensions?.includes(preview) && !editing)
    return <>{back}<PreviewPage key={preview} feature={preview} role={role} lang={lang} userId={user.userId} /></>
  if (photo && allowPhoto) return <>{back}<PhotoReview mode={workspace.photoMode} lang={lang} /></>
  if (view) {
    const lesson = lessonFor(view.item)
    if (view.kind === 'reading' && lesson) return <>{back}<StudentReading lang={lang} lesson={lesson}
      assignment={{ attempt: view.item.attemptId, back: '#', pilot: true, words: !view.item.classwork && workspace.extensions?.includes('words'), timeOwner: workspace.learners[0]?.canMeasure ? user.userId : undefined }} /></>
    if (view.kind === 'report' && role !== 'teacher') return <>{back}<TeacherReport lang={lang} pilot={role} token={view.item.attemptId} /></>
    if (view.kind === 'summary') return <>{back}<main className="pilot-desk"><h1>{lesson?.title}</h1>
      {(['practice', 'check'] as const).map(key => {
        const score = view.data[key]
        return <section key={key} className="pilot-paper"><h2>{key === 'practice' ? t('Practice','練習') : t('Independent check','獨立練習')}</h2>
          <p>{t('Correct independent first choices','首次獨立選對')} · {score.denominator ? score.numerator + ' / ' + score.denominator : t('No attempts','尚未作答')}</p>
          <p>{t('Automatic previews','自動預覽')} · {score.offers}　{t('Hints','提示')} · {score.hints}　{t('Clarifications','提問')} · {score.clarifications}</p>
        </section>
      })}</main></>
  }
  const labels = {
    reading: t('reading','閱讀'), evaluation: t('evaluation','評估'), photos: t('photo','相片'),
  }
  // Keep the selected classroom, visit clock and window while drilling into an attempt.
  const drill = view?.kind === 'report' && role === 'teacher'
  return <>
    {drill && <>{back}<TeacherReport lang={lang} pilot={role} token={view.item.attemptId} /></>}
    <main className="pilot-desk" hidden={drill} style={drill ? { display: 'none' } : undefined}>
    <p className="lesson-kicker">{student ? t('Student','學生') : guardian ? t('Guardian','家長') : t('Teacher','教師')} · {user.userId}</p>
    <h1>{student ? t('My reading','我的閱讀') : guardian ? t('Shared with me','與我分享的報告') : t('Class reading','班級閱讀')}</h1>
    {issue}
    {extensions && <PreviewLinks allowed={extensions} disabled={editing || busy} lang={lang} />}
    {student && workspace.learners[0]?.canRead && <TodayPlan lang={lang} learner={user.userId} onOpen={item => {
      if (editing) {
        document.querySelector<HTMLTextAreaElement>('.daily-exercise textarea')?.focus()
        return
      }
      if (item.assignmentId) {
        void perform(async () => {
          const work = await apiRequest<Item>('/api/pilot/assignments/' + encodeURIComponent(item.assignmentId!) + '/start', {})
          setView({ kind: 'reading', item: { ...work, classwork: true } })
        })
      } else if (item.pack) {
        const prior = workspace.learners[0].attempts.find(a => a.attemptId === item.activityId && a.pack === item.pack)
        if (prior) setView({ kind: 'reading', item: prior })
        else void perform(() => open(item.pack!))
      } else setActivity(item.kind)
    }} />}
    {student && workspace.learners[0]?.canMeasure && <DailyProgress lang={lang} learner={user.userId} active={activity} choose={setActivity} onEditing={setEditing} />}
    {role === 'teacher' && <TeacherToday lang={lang}
      onReport={attemptId => setView({ kind: 'report', item: { attemptId, pack: '', classwork: true } })} />}
    {student && workspace.learners[0]?.canRead && <TeacherReminders lang={lang} />}
    <SchoolClassroom learners={workspace.learners} role={role} lang={lang} userId={user.userId}
      onRead={item => !editing && setView({ kind: 'reading', item: { ...item, classwork: true } })} />
    {!workspace.learners.length && <p>{t('No linked learners.','未有連結的學生。')}</p>}
    {workspace.learners.map(learner => <section className="pilot-learner" key={learner.id}>
      {!student && <h2>{learner.id}</h2>}
      {learner.canRead && <FamilyWeek lang={lang} role={role} learner={learner.id} />}
      {role === "teacher" && learner.canRead && <SkillSupport lang={lang} learner={learner.id} />}
      {learner.canMeasure && <Assessments learner={learner.id} teacher={!student} lang={lang} />}
      {role === 'teacher' && learner.canRead && <ExplanationReviews learner={learner.id} lang={lang} />}
      {!learner.canRead && <p>{t('Reading needs school and guardian approval.','閱讀須由學校及家長同意。')}</p>}
      {student && learner.canRead && <div className="pilot-shelf">{catalogue.filter(lesson => learner.availablePacks.includes(lesson.pack)).map((lesson, i) => {
        const prior = learner.attempts.find(a => a.pack === lesson.pack)
        return <article key={lesson.pack} className="pilot-paper">
          <p className="lesson-kicker">{t('Story','故事')} 0{i + 1}</p><h2 lang="en">{lesson.title}</h2>
          <p>{t(lesson.description, lesson.descriptionZh)}</p>
          <details><summary>{t('Preview story','預覽故事')}</summary>
            {lesson.content.split('\n').map((line, index) => <p key={index} lang="en">{line}</p>)}
          </details>
          <button className="pilot-primary" disabled={busy || editing} onClick={() => perform(() => open(lesson.pack))}>
            {prior ? t('Continue reading','繼續閱讀') : t('Start reading','開始閱讀')}</button>
        </article>
      })}</div>}
      {student && learner.canRead && <LearnerProfile lang={lang} learnerId={learner.id} />}
      {allowPhoto && !editing && <a className="pilot-photo" href="#pilot-photo">{t('Review a photo','核對相片')}</a>}
      {!student && learner.canRead && !learner.attempts.length && <p>{guardian ? t('No reports shared yet.','尚未有分享的報告。') : t('No readings yet.','尚未開始閱讀。')}</p>}
      {learner.attempts.map(item => <div className="pilot-row" key={item.attemptId}>
        <strong lang="en">{lessonFor(item)?.title ?? item.pack}</strong>
        <button disabled={editing} onClick={() => setView({ kind: 'report', item })}>{guardian ? t('View shared report','查看分享報告') : t('View report','查看報告')}</button>
        {student && learner.availablePacks.includes(item.pack) && item.version > 0 && (item.version === item.sharedVersion
          ? <span role="status">{t('Shared version ','已分享版本 ')}{item.version}</span>
          : <button key={item.shareAudience} disabled={busy} onClick={() => perform(async () => {
            await apiRequest(path(item) + '/share', { version: item.version, shareAudience: item.shareAudience })
            await refresh()
          })}>{t('Share with guardian','與家長分享')}</button>)}
      </div>)}
      {learner.summaries.map(item => <div className="pilot-row" key={item.attemptId}>
        <strong lang="en">{lessonFor(item)?.title ?? item.pack}</strong>
        <button disabled={busy || editing} onClick={() => perform(async () => {
          const data = await apiRequest<Summary>(path(item) + '/summary')
          setView({ kind: 'summary', item, data })
        })}>{t('View summary','查看統計')}</button></div>)}
      {learner.approvals.map(a => <div className="pilot-row" key={a.id}>
        <span>{t('Approval','同意書')} · {a.version}</span>
        <button disabled={busy} onClick={() => {
          if (window.confirm(t('Withdraw this approval? Access for this purpose will stop.', '確定撤回同意？該用途的存取權會即時停止。'))) {
            void perform(async () => { await apiRequest('/api/consents/' + a.id + '/revoke', {}); await refresh() })
          }
        }}>{t('Withdraw ' + labels[a.purpose] + ' approval', '撤回' + labels[a.purpose] + '同意')}</button>
      </div>)}
      {(guardian || student) && <DataRights canRead={learner.canRead} lang={lang} guardian={guardian} learnerId={learner.id} onErased={guardian ? home : onErased} />}
    </section>)}
    </main>
  </>
}
