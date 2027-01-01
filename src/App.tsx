/**
 * LexiGuide 根组件：屏幕路由 + 全局设置注入
 * 会话流：welcome → goal-type → goal-detail → confidence → chat → reflection → done → welcome
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { LocaleContext, useLocale, useStoredLocale } from './lib/locale'
import { useApp, type ChatMessage } from './hooks/useApp'
import { useTTS } from './hooks/useTTS'
import { useSTT } from './hooks/useSTT'
import { applyTextStyle } from './lib/text-style'
import { loadSettings, saveSettings, type Settings } from './lib/store'
import type { VoiceName } from './lib/tts'
import { CHARACTER_PREVIEW_TEXT, VOICE_CHARACTERS } from './lib/voice-characters'
import { REFLECTION_QUESTIONS } from '../shared/reflection.ts'
import { StudentLayout, PageLink, useStudentReturnFocus, type StudentTab } from './components/Student/StudentNav'
import { CustomWriting } from './components/Writing/WritingCatalogue'
import { personalTasks } from './lib/writing-tasks'
import { WritingStudio, personalWritingKey } from './components/Writing/WritingStudio'
import { LearningDetails, type Detail } from './components/Student/LearningDetails'
import { StartingCheck, StartingCheckProgress } from './components/Practice/StartingCheck'
import { PracticeHub } from './components/Practice/PracticeHub'
import { DemoClassroom } from './components/Classroom/DemoClassroom'
import { WordPacks } from './components/Words/WordPacks'
import { MePage, MeTabs } from './components/Student/MePages'
import { ProfileForm } from './components/Student/ProfileForm'
import { fetchPracticePacks, readingLessons } from './lib/reading-lessons'
import { ReadingShelf, StudentPages } from './components/Student/StudentPages'
import { ActivitySetup, goalDraftKey, type ActivityTab } from './components/Student/ActivitySetup'
import { activityRoute, backTo, navigate, subscribeRoute } from './lib/student-navigation'
import { EvidenceWorkspace } from './components/EvidenceReading/EvidenceWorkspace'
import { WelcomeScreen } from './components/GoalSetter/WelcomeScreen'
import { GoalTypeScreen, GoalDetailScreen } from './components/GoalSetter/GoalScreens'
import { ConfidenceScreen } from './components/Reflection/ConfidenceScreen'
import { ChatScreen } from './components/Chat/ChatScreen'
import { ReflectionScreen } from './components/Reflection/ReflectionScreen'
import { DashboardScreen } from './components/Dashboard/DashboardScreen'
import { PersonalDisplay } from './components/Settings/DeviceSettings'
import { freeReadings } from './lib/free-readings'
import { FreeReader } from './components/Student/FreeReading'
import { LayoutTrial } from './components/Settings/LayoutTrial'
import { SettingsScreen } from './components/Settings/SettingsScreen'
import { MaterialReader } from './components/MaterialReader/MaterialReader'
import type { ReaderPosition } from './lib/material-reader'

const wadeDemo = import.meta.env.VITE_WADE_DEMO === '1'
const readerHash = '#materials'
const readerPath = '/materials'
const materialGoals = ['Find the main idea', 'Find a detail that supports my answer']

function isReaderPath(pathname: string) {
  return pathname === readerPath || pathname === `${readerPath}/`
}

function isReaderLocation() {
  return window.location.hash === readerHash || (!window.location.hash && isReaderPath(window.location.pathname))
}

export default function App() {
  const hash = useSyncExternalStore(subscribeRoute, () => window.location.hash)
  const locale = useStoredLocale()
  const [, setCatalogue] = useState(readingLessons)
  useEffect(() => {
    const controller = new AbortController()
    void fetchPracticePacks(controller.signal).then(lessons => {
      if (!controller.signal.aborted) setCatalogue(lessons)
    }).catch(() => { /* Original public passages remain readable offline. */ })
    return () => controller.abort()
  }, [])
  const [settings, setSettings] = useState<Settings>(() => loadSettings())
  useEffect(() => {
    document.body.dataset.bg = settings.bgColor
    applyTextStyle(settings)
  }, [settings])
  const changeSettings = useCallback((next: Settings) => { setSettings(next); saveSettings(next) }, [])
  return <LocaleContext.Provider value={locale}>
    <PersonalDisplay.Provider value={{ style: settings, onChange: patch => changeSettings({ ...settings, ...patch }) }}>
    {hash === '#demo' || hash.startsWith('#demo/') ? <DemoClassroom route={hash} />
      : /^#city-report(?:\/[^/]*)?$/.test(hash) ? <EvidenceWorkspace route={hash} />
      : <LearningApp route={hash} settings={settings} handleSettingsChange={changeSettings} />}
    </PersonalDisplay.Provider>
  </LocaleContext.Provider>
}

function LearningApp({ route, settings, handleSettingsChange }: {
  route: string; settings: Settings; handleSettingsChange: (settings: Settings) => void
}) {
  const { t } = useLocale()
  useStudentReturnFocus(route)
  const app = useApp()
  const readerOpen = !wadeDemo && isReaderLocation()
  const sessionVisible = route === '#session' || (!route && app.screen !== 'welcome')
  const [readerTarget, setReaderTarget] = useState<ReaderPosition>()
  const [materialFeatures, setMaterialFeatures] = useState<{ available: boolean; externalLayout: boolean } | null>(null)
  const needsMaterialFeatures = !wadeDemo && (readerOpen || !route || route === '#student-home' || route === '#read')
  const [materialAnswerDraft, setMaterialAnswerDraft] = useState('')
  const { playback, speak, speakAuto, stop: stopSpeech } = useTTS({
    rate: settings.ttsSpeed,
    enabled: settings.ttsEnabled,
    engine: settings.ttsEngine,
    voice: settings.ttsVoice,
  })
  const materialMode = Boolean(app.learningSource)
  const stt = useSTT((text) => { if (!materialMode) void app.sendStudent(text) }, settings.voiceInputEnabled && sessionVisible && !materialMode, settings.asrLanguage)
  const lastAnnouncedTurn = useRef<string | null>(null)
  const activeChat = app.screen === 'chat'

  useEffect(() => { setMaterialAnswerDraft('') }, [app.sessionId, app.screen, app.reflectionIndex])

  useEffect(() => {
    if (app.sessionId && app.student && app.goalType && !app.learningSource) {
      sessionStorage.removeItem(goalDraftKey(app.student.studentId, app.goalType))
    }
  }, [app.sessionId, app.student, app.goalType, app.learningSource])
  useEffect(() => {
    if (!app.busy && !app.error && app.screen === 'welcome' && route === '#session') {
      navigate('#student-home', true)
    }
  }, [app.busy, app.screen, app.error, route])

  useEffect(() => {
    if (!needsMaterialFeatures || materialFeatures) return
    const controller = new AbortController()
    void fetch('/api/health', { signal: controller.signal, cache: 'no-store' })
      .then(response => response.ok ? response.json() : null)
      .then(health => {
        if (!controller.signal.aborted && health) {
          setMaterialFeatures({
            available: health?.materials === true,
            externalLayout: health?.materialLayoutModel === true,
          })
        }
      })
      .catch(() => {})
    return () => controller.abort()
  }, [needsMaterialFeatures, materialFeatures])

  useEffect(() => {
    stopSpeech()
  }, [app.screen, route, readerOpen, stopSpeech])

  useEffect(() => {
    const turn = app.autoReadTurn
    if (!turn || lastAnnouncedTurn.current === turn.id) return
    lastAnnouncedTurn.current = turn.id
    if (app.screen !== 'chat' || !sessionVisible || readerOpen || stt.listening || stt.processing) return
    speakAuto({ target: { kind: 'message', id: turn.id }, text: turn.content, localSpeechOnly: materialMode })
  }, [app.autoReadTurn, app.screen, materialMode, sessionVisible, readerOpen, speakAuto, stt.listening, stt.processing])

  const replayMessage = (message: ChatMessage) => {
    speak({ target: { kind: 'message', id: message.id }, text: message.content, localSpeechOnly: materialMode })
  }

  const replayTask = () => {
    if (!app.task) return
    const { id, title, content } = app.task
    speak({ target: { kind: 'task', id }, text: `${title}. ${content}` })
  }

  const previewVoice = (voice: VoiceName) => {
    if (playback?.target.kind === 'preview' && playback.target.id === voice && playback.phase !== 'unavailable') {
      stopSpeech()
      return
    }
    speak({
      target: { kind: 'preview', id: voice },
      text: CHARACTER_PREVIEW_TEXT,
      voice,
      sampleUrl: VOICE_CHARACTERS[voice].preview,
    })
  }

  const focusMaterialStep = useCallback((element: HTMLElement | null) => element?.focus(), [])
  const openReader = useCallback(() => {
    setReaderTarget(undefined)
    navigate(readerHash)
  }, [])
  const openReaderAt = useCallback((position: ReaderPosition) => {
    setReaderTarget(position)
    navigate(readerHash)
  }, [])
  const closeReader = () => backTo(app.sessionId || app.materialDraft ? '#session' : '#student-home')
  const practiceTab: StudentTab = app.goalType === 'writing' ? 'Write' : app.goalType === 'vocabulary' ? 'Words' : 'Read'
  const status = <>
    {app.error && <div className="card" role="alert">
      <p>{app.error}</p>
      <button type="button" className="btn-secondary" disabled={app.working} onClick={() => void app.retry()}>{t('Try again', '重試')}</button>
    </div>}
    {app.working && <p role="status">{t('Loading session…', '正在載入練習…')}</p>}
  </>
  const resumeLink = app.sessionId || app.materialDraft || app.hasPending
    ? <PageLink href="#session">{t('Continue ', '繼續')}{app.task?.title ?? t('learning session', '練習')}</PageLink> : null
  if (readerOpen) {
    return (
      <StudentLayout active="Read"><div className="material-reader-shell">
        <MaterialReader
          layoutModelEnabled={materialFeatures?.externalLayout ?? false}
          onBack={closeReader}
          playback={playback}
          audioEnabled={settings.ttsEnabled}
          pauseReading={stopSpeech}
          initialPosition={readerTarget}
          readOnly={Boolean(readerTarget) || materialMode}
          returnToChat={activeChat && materialMode}
          onStartGuide={!app.busy && !app.sessionId ? (selection) => {
            if (app.startMaterialSession(selection)) navigate('#session')
          } : undefined}
          playSentence={({ id, text, lang }, onFinish) => speak({
            target: { kind: 'material', id }, text, lang, localSpeechOnly: true, onFinish,
          })}
        />
      </div></StudentLayout>
    )
  }

  const free = freeReadings.find(item => route === item.reader || route === item.preview)
  if (free) return <StudentLayout active="Read">
    <FreeReader key={route} book={free} preview={route === free.preview} />
  </StudentLayout>
  const lesson = readingLessons.find(item => route === item.reader || route === item.preview)
  if (lesson) return <EvidenceWorkspace route={route} lesson={lesson} />
  if (route === '#me' || route === '#me/setup') return <StudentLayout active="Me">
    <MePage key={app.student?.studentId ?? 'guest'} student={app.student} setup={route === '#me/setup'} />
  </StudentLayout>
  if (['#me/habits', '#me/trophies', '#me/mood'].includes(route)) return <StudentLayout active="Me">
    <LearningDetails key={route} page={route.slice(4) as Detail} student={app.student} /></StudentLayout>
  if (route === '#me/profile') return <StudentLayout active="Me">
    <ProfileForm student={app.student} busy={app.busy} onSave={app.ensureStudent}
      onBack={() => backTo('#me/setup')} onSaved={() => backTo('#me/setup')} />
  </StudentLayout>
  if (route === '#me/fit' || route === '#fit') return <StudentLayout active="Me">
    <LayoutTrial style={settings} apply={patch => handleSettingsChange({ ...settings, ...patch })} />
  </StudentLayout>
  if (route === '#me/settings') return <StudentLayout active="Me">
    <SettingsScreen settings={settings} onChange={handleSettingsChange} onPreview={previewVoice}
      playback={playback} onBack={() => backTo('#me')}/>
  </StudentLayout>
  if (route === '#me/progress') return <StudentLayout active="Me">
    <DashboardScreen sections={<MeTabs active="learning" />} studentId={app.student?.studentId ?? 'demo'} onBack={() => backTo('#me')} readingProgress={<><ReadingShelf progress /><StartingCheckProgress /></>} />
  </StudentLayout>
  const pages = { '#read': 'Read', '#write': 'Write', '#words': 'Words' } as const
  if (Object.hasOwn(pages, route)) {
    const page = pages[route as keyof typeof pages]
    return <StudentLayout active={page}><StudentPages page={page} materials={materialFeatures?.available} activeType={app.sessionId ? app.goalType : null} /></StudentLayout>
  }
  const writing = /^#write\/task\/([^/]+)\/(understand|plan|write|improve|feedback)$/.exec(route)
  if (writing && /^custom-[0-9a-f-]{36}$/.test(writing[1])) return <StudentLayout active="Write">
    <CustomWriting key={writing[1]} id={writing[1]} step={writing[2]} />
  </StudentLayout>
  if (writing && Object.hasOwn(personalTasks, writing[1])) {
    const taskId = writing[1] as keyof typeof personalTasks
    return <StudentLayout active="Write"><WritingStudio key={taskId} {...personalTasks[taskId]} recordKey={personalWritingKey(taskId)}
      base={'#write/task/' + taskId} back="#write" step={writing[2]} /></StudentLayout>
  }
  if (route.startsWith('#words/') && !['#words/goal', '#words/confidence'].includes(route)) {
    return <StudentLayout active="Words"><WordPacks key={route} route={route} /></StudentLayout>
  }
  if (route === '#check' || route.startsWith('#check/')) return <StudentLayout active={history.state?.practiceFromMe ? 'Me' : 'Home'}>
    <StartingCheck key={route} skill={route.split('/')[1]} /></StudentLayout>
  if (route === '#practice' || route.startsWith('#practice/')) return <StudentLayout active={history.state?.practiceFromMe ? 'Me' : 'Home'}>
    <PracticeHub key={route.split('/')[1] ?? ''} route={route} /></StudentLayout>
  if (route === '#activities') return <StudentLayout active="Home">
    <GoalTypeScreen onChoose={type => navigate(activityRoute[type])}
      onBack={() => backTo('#student-home')} /></StudentLayout>
  const setup = /^#(write|words|speak)\/(goal|confidence)$/.exec(route)
  if (setup) {
    const tab = setup[1] as ActivityTab
    return <StudentLayout active={tab === 'write' ? 'Write' : tab === 'words' ? 'Words' : 'Home'}>
      {status}
      {app.sessionId || app.materialDraft || app.hasPending ? <main className="screen"><p>A learning session is in progress.</p>{resumeLink}</main> :
        <ActivitySetup key={tab} tab={tab} confidence={setup[2] === 'confidence'} student={app.student} busy={app.busy}
          ensureStudent={app.ensureStudent} onBegin={(type, goal, rating) => {
            void app.beginChat(rating, { type, goal })
            navigate('#session')
          }} />}
    </StudentLayout>
  }
  if (route === '#session' && app.screen === 'welcome' && (app.busy || app.error)) {
    return <StudentLayout active={practiceTab}><main className="screen">{status}<button className="btn-secondary" onClick={() => backTo('#student-home')}>← Back</button></main></StudentLayout>
  }
  if (!sessionVisible || app.screen === 'welcome') {
    return <StudentLayout active="Home"><WelcomeScreen student={app.student} busy={app.busy}
      onMaterials={materialFeatures?.available ? openReader : undefined} status={<>{status}{resumeLink}</>} /></StudentLayout>
  }

  function renderSession() {
    switch (app.screen) {
      case 'goal-detail':
        return app.task || app.materialDraft ? (
          <GoalDetailScreen
            taskType={app.task?.type ?? 'reading'}
            taskTitle={app.task?.title ?? 'your selected passage'}
            suggestedGoals={app.materialDraft ? materialGoals : undefined}
            initialText={app.goalText}
            onDraftChange={app.setGoalText}
            onHeadingMount={app.materialDraft ? focusMaterialStep : undefined}
            onConfirm={app.confirmGoal}
            onBack={() => {
              if (!app.materialDraft) backTo('#activities')
              else if (app.cancelMaterialSession()) { setReaderTarget(undefined); backTo(readerHash) }
            }}
          />
        ) : null

      case 'confidence':
        return (
          <ConfidenceScreen
            busy={app.busy}
            title="How do you feel about this goal?"
            subtitle="Pick the face that shows how sure you feel right now."
            onSubmit={(v) => void app.beginChat(v)}
            onHeadingMount={app.materialDraft ? focusMaterialStep : undefined}
            onBack={() => app.setScreen('goal-detail')}
          />
        )

      case 'chat': {
        const source = app.learningSource
        return app.task || source ? (
          <ChatScreen
            taskTitle={app.task?.title ?? 'Guided reading'}
            onHeadingMount={source ? focusMaterialStep : undefined}
            taskContent={app.task?.content ?? ''}
            goalText={app.goalText}
            difficulty={app.difficulty}
            messages={app.messages}
            busy={app.busy}
            error={app.error}
            retrying={app.working}
            onRetry={() => void app.retry()}
            timeCapReached={app.timeCapReached}
            onSend={(t) => void app.sendStudent(t)}
            onReplay={replayMessage}
            onPlayTask={replayTask}
            onOpenMaterial={!wadeDemo && source ? () => openReaderAt({
              materialId: source.materialId, revision: source.revision, pageNumber: source.pageNumber, segmentId: source.segmentIds[0],
            }) : undefined}
            onOpenCitation={!wadeDemo && source ? (citation) => openReaderAt(citation) : undefined}
            onStopPlayback={stopSpeech}
            onDontUnderstand={app.dontUnderstand}
            onEnd={() => { stopSpeech(); app.endSession() }}
            playback={playback}
            voice={!materialMode && settings.ttsEngine === 'cosyvoice' ? settings.ttsVoice : null}
            characterMotionEnabled={settings.characterMotionEnabled}
            ttsEnabled={settings.ttsEnabled}
            sttSupported={!materialMode && settings.voiceInputEnabled && stt.supported}
            sttListening={stt.listening}
            sttProcessing={stt.processing}
            onMicDown={() => { stopSpeech(); stt.toggle() }}
            onMicUp={() => void stt.onFinish()}
            key={app.sessionId}
            draftKey={!source && app.sessionId ? 'lexiguide.chat.draft.' + app.sessionId : undefined}
            answerDraft={source ? materialAnswerDraft : undefined}
            onAnswerDraftChange={source ? setMaterialAnswerDraft : undefined}
          />
        ) : null
      }

      case 'reflection':
        return (
          <ReflectionScreen
            key={`${app.sessionId}:${app.reflectionIndex}`}
            draftKey={!materialMode ? `lexiguide.reflection.draft.${app.sessionId}.${app.reflectionIndex}` : undefined}
            draft={materialMode ? materialAnswerDraft : undefined}
            onDraftChange={materialMode ? setMaterialAnswerDraft : undefined}
            busy={app.busy}
            question={REFLECTION_QUESTIONS[app.reflectionIndex]}
            index={app.reflectionIndex}
            total={REFLECTION_QUESTIONS.length}
            onQuestionMount={materialMode ? focusMaterialStep : undefined}
            onSubmit={app.submitReflection}
            onSkip={() => app.submitReflection('')}
          />
        )

      case 'done':
        return (
          <ConfidenceScreen
            busy={app.busy}
            title="Great work today! 🎉"
            subtitle="How do you feel about your goal now? Pick the face."
            onSubmit={app.finishWithConfidence}
            onHeadingMount={materialMode ? focusMaterialStep : undefined}
          />
        )

      default:
        return null
    }
  }
  return <StudentLayout active={practiceTab}>{app.screen !== 'chat' && status}{renderSession()}</StudentLayout>
}
