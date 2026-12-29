/**
 * LexiGuide 根组件：屏幕路由 + 全局设置注入
 * 会话流：welcome → goal-type → goal-detail → confidence → chat → reflection → done → welcome
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useApp, type ChatMessage } from './hooks/useApp'
import { useTTS } from './hooks/useTTS'
import { useSTT } from './hooks/useSTT'
import { loadSettings, saveSettings, type Settings } from './lib/store'
import type { VoiceName } from './lib/tts'
import { CHARACTER_PREVIEW_TEXT, VOICE_CHARACTERS } from './lib/voice-characters'
import { REFLECTION_QUESTIONS } from '../shared/reflection.ts'
import { BrandedPage } from './components/Brand/BrandLogo'
import { EvidenceWorkspace } from './components/EvidenceReading/EvidenceWorkspace'
import { WelcomeScreen } from './components/GoalSetter/WelcomeScreen'
import { GoalTypeScreen, GoalDetailScreen } from './components/GoalSetter/GoalScreens'
import { ConfidenceScreen } from './components/Reflection/ConfidenceScreen'
import { ChatScreen } from './components/Chat/ChatScreen'
import { ReflectionScreen } from './components/Reflection/ReflectionScreen'
import { DashboardScreen } from './components/Dashboard/DashboardScreen'
import { SettingsScreen } from './components/Settings/SettingsScreen'
import { MaterialReader } from './components/MaterialReader/MaterialReader'
import type { ReaderPosition } from './lib/material-reader'

type Overlay = null | 'progress' | 'settings'
const readerHash = '#materials'
const readerPath = '/materials'
const materialGoals = ['Find the main idea', 'Find a detail that supports my answer']

function isReaderPath(pathname: string) {
  return pathname === readerPath || pathname === `${readerPath}/`
}

function isReaderLocation() {
  return isReaderPath(window.location.pathname) || window.location.hash === readerHash
}

function subscribeToRoute(update: () => void) {
  window.addEventListener('hashchange', update)
  return () => window.removeEventListener('hashchange', update)
}
export default function App() {
  const hash = useSyncExternalStore(subscribeToRoute, () => window.location.hash)
  if (hash === '#read-city' || /^#city-report(?:\/[^/]*)?$/.test(hash)) return <EvidenceWorkspace route={hash} />
  return <LearningApp />
}

function LearningApp() {
  const app = useApp()
  const [settings, setSettings] = useState<Settings>(() => loadSettings())
  const goalEntry = useRef<'welcome' | 'goal-type'>('goal-type')
  const [overlay, setOverlay] = useState<Overlay>(null)
  const [readerOpen, setReaderOpen] = useState(isReaderLocation)
  const [readerTarget, setReaderTarget] = useState<ReaderPosition>()
  const [materialFeatures, setMaterialFeatures] = useState({ available: false, externalLayout: false })
  const [materialAnswerDraft, setMaterialAnswerDraft] = useState('')
  const { playback, speak, speakAuto, stop: stopSpeech } = useTTS({
    rate: settings.ttsSpeed,
    enabled: settings.ttsEnabled,
    engine: settings.ttsEngine,
    voice: settings.ttsVoice,
  })
  const materialMode = Boolean(app.learningSource)
  const stt = useSTT((text) => { if (!materialMode) void app.sendStudent(text) }, settings.voiceInputEnabled && !materialMode, settings.asrLanguage)
  const lastAnnouncedTurn = useRef<string | null>(null)
  const activeChat = app.screen === 'chat'

  useEffect(() => { setMaterialAnswerDraft('') }, [app.sessionId, activeChat])

  useEffect(() => {
    const updateReader = () => setReaderOpen(isReaderLocation())
    window.addEventListener('hashchange', updateReader)
    return () => window.removeEventListener('hashchange', updateReader)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void fetch('/api/health', { signal: controller.signal, cache: 'no-store' })
      .then(response => response.ok ? response.json() : null)
      .then(health => {
        if (!controller.signal.aborted) {
          setMaterialFeatures({
            available: health?.materials === true,
            externalLayout: health?.materialLayoutModel === true,
          })
        }
      })
      .catch(() => {})
    return () => controller.abort()
  }, [])

  useEffect(() => {
    stopSpeech()
  }, [app.screen, overlay, readerOpen, stopSpeech])

  useEffect(() => {
    const turn = app.autoReadTurn
    if (!turn || lastAnnouncedTurn.current === turn.id) return
    lastAnnouncedTurn.current = turn.id
    if (app.screen !== 'chat' || overlay || readerOpen || stt.listening || stt.processing) return
    speakAuto({ target: { kind: 'message', id: turn.id }, text: turn.content, localSpeechOnly: materialMode })
  }, [app.autoReadTurn, app.screen, materialMode, overlay, readerOpen, speakAuto, stt.listening, stt.processing])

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

  /* 设置 → body 属性（背景色/字号即时生效） */
  useEffect(() => {
    document.body.dataset.bg = settings.bgColor
    document.documentElement.style.setProperty(
      '--font-scale',
      String(settings.fontSize / 18)
    )
    saveSettings(settings)
  }, [settings])

  const handleSettingsChange = useCallback((s: Settings) => setSettings(s), [])

  const goDashboard = useCallback(() => setOverlay('progress'), [])
  const goSettings = useCallback(() => setOverlay('settings'), [])
  const focusMaterialStep = useCallback((element: HTMLElement | null) => element?.focus(), [])
  const openReader = useCallback(() => {
    setReaderTarget(undefined)
    window.location.hash = readerHash
  }, [])
  const openReaderAt = useCallback((position: ReaderPosition) => {
    setReaderTarget(position)
    window.location.hash = readerHash
  }, [])
  const closeReader = useCallback(() => {
    const { pathname, search } = window.location
    window.history.replaceState(window.history.state, '', (isReaderPath(pathname) ? '/' : pathname) + search)
    setReaderOpen(false)
    setReaderTarget(undefined)
  }, [])

  if (readerOpen) {
    return (
      <div className="material-reader-shell">
        <MaterialReader
          layoutModelEnabled={materialFeatures.externalLayout}
          onBack={closeReader}
          playback={playback}
          audioEnabled={settings.ttsEnabled}
          pauseReading={stopSpeech}
          initialPosition={readerTarget}
          readOnly={Boolean(readerTarget) || materialMode}
          returnToChat={activeChat && materialMode}
          onStartGuide={!app.busy && !app.sessionId ? (selection) => {
            if (app.startMaterialSession(selection)) closeReader()
          } : undefined}
          playSentence={({ id, text, lang }, onFinish) => speak({
            target: { kind: 'material', id }, text, lang, localSpeechOnly: true, onFinish,
          })}
        />
      </div>
    )
  }

  /* 叠加屏：仪表盘 / 设置 */
  if (overlay === 'progress' && app.student) {
    return (
      <BrandedPage>
        <DashboardScreen
          studentId={app.student.studentId}
          onBack={() => setOverlay(null)}
        />
      </BrandedPage>
    )
  }
  if (overlay === 'settings') {
    return (
      <BrandedPage>
        <SettingsScreen
          settings={settings}
          onChange={handleSettingsChange}
          onBack={() => setOverlay(null)}
          onPreview={previewVoice}
          playback={playback}
        />
      </BrandedPage>
    )
  }

  const status = (
    <>
      {app.error && <div className="card" role="alert">
        <p>{app.error}</p>
        <button type="button" className="btn-secondary" disabled={app.working} onClick={() => void app.retry()}>Try again</button>
      </div>}
      {app.working && <p role="status">Loading session…</p>}
    </>
  )
  if (app.screen === 'welcome') {
    return (
      <WelcomeScreen
        student={app.student}
        busy={app.busy}
        onStart={type => {
          goalEntry.current = type ? 'welcome' : 'goal-type'
          app.startSession(type)
        }}
        onMaterials={materialFeatures.available ? openReader : undefined}
        onProgress={goDashboard}
        onSettings={goSettings}
        onEnsureStudent={app.ensureStudent}
        status={status}
      />
    )
  }

  const content = (() => {
  switch (app.screen) {
    case 'goal-type':
      return <GoalTypeScreen onChoose={type => { if (type === 'reading') window.location.hash = 'read-city'; else app.chooseGoalType(type) }} onBack={() => app.setScreen('welcome')} />

    case 'goal-detail':
      return app.task || app.materialDraft ? (
        <GoalDetailScreen
          taskType={app.task?.type ?? 'reading'}
          taskTitle={app.task?.title ?? 'your selected passage'}
          suggestedGoals={app.materialDraft ? materialGoals : undefined}
          initialText={app.materialDraft ? app.goalText : undefined}
          onHeadingMount={app.materialDraft ? focusMaterialStep : undefined}
          onConfirm={app.confirmGoal}
          onBack={() => {
            if (!app.materialDraft) app.setScreen(goalEntry.current)
            else if (app.cancelMaterialSession()) openReader()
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
          onBack={app.materialDraft ? () => app.setScreen('goal-detail') : undefined}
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
          onOpenMaterial={source ? () => openReaderAt({
            materialId: source.materialId, revision: source.revision, pageNumber: source.pageNumber, segmentId: source.segmentIds[0],
          }) : undefined}
          onOpenCitation={source ? (citation) => openReaderAt(citation) : undefined}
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
          answerDraft={source ? materialAnswerDraft : undefined}
          onAnswerDraftChange={source ? setMaterialAnswerDraft : undefined}
        />
      ) : null
    }

    case 'reflection':
      return (
        <ReflectionScreen
          key={`${app.sessionId}:${app.reflectionIndex}`}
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
  })()
  if (app.screen === 'chat' && content) return content

  return (
    <BrandedPage>
      {status}
      {content}
    </BrandedPage>
  )
}
