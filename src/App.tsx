/**
 * LexiGuide 根组件：屏幕路由 + 全局设置注入
 * 会话流：welcome → goal-type → goal-detail → confidence → chat → reflection → done → welcome
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { useApp, type ChatMessage } from './hooks/useApp'
import { useTTS } from './hooks/useTTS'
import { useSTT } from './hooks/useSTT'
import { loadSettings, loadSessions, saveSettings, type Settings } from './lib/store'
import type { VoiceName } from './lib/tts'
import { CHARACTER_PREVIEW_TEXT, VOICE_CHARACTERS } from './lib/voice-characters'
import { REFLECTION_QUESTIONS } from '../shared/reflection.ts'
import { WelcomeScreen } from './components/GoalSetter/WelcomeScreen'
import { GoalTypeScreen, GoalDetailScreen } from './components/GoalSetter/GoalScreens'
import { ConfidenceScreen } from './components/Reflection/ConfidenceScreen'
import { ChatScreen } from './components/Chat/ChatScreen'
import { ReflectionScreen } from './components/Reflection/ReflectionScreen'
import { DashboardScreen } from './components/Dashboard/DashboardScreen'
import { SettingsScreen } from './components/Settings/SettingsScreen'
import { MaterialReader } from './components/MaterialReader/MaterialReader'

type Overlay = null | 'progress' | 'settings'
const readerHash = '#materials'

export default function App() {
  const app = useApp()
  const [settings, setSettings] = useState<Settings>(() => loadSettings())
  const [overlay, setOverlay] = useState<Overlay>(null)
  const [readerOpen, setReaderOpen] = useState(() => window.location.hash === readerHash)
  const [materialsEnabled, setMaterialsEnabled] = useState(false)
  /** 历史会话存在与否（控制 My Progress 可用） */
  const [hasHistory, setHasHistory] = useState(false)

  // 学生档案加载后检查历史（含首帧）
  useEffect(() => {
    if (app.student) {
      setHasHistory(loadSessions(app.student.studentId).length > 0)
    }
  }, [app.student, app.screen, app.busy])

  const { playback, speak, speakAuto, stop: stopSpeech } = useTTS({
    rate: settings.ttsSpeed,
    enabled: settings.ttsEnabled,
    engine: settings.ttsEngine,
    voice: settings.ttsVoice,
  })
  const stt = useSTT((text) => void app.sendStudent(text), settings.voiceInputEnabled, settings.asrLanguage)
  const lastAnnouncedTurn = useRef<string | null>(null)

  useEffect(() => {
    const updateReader = () => setReaderOpen(window.location.hash === readerHash)
    window.addEventListener('hashchange', updateReader)
    return () => window.removeEventListener('hashchange', updateReader)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void fetch('/api/health', { signal: controller.signal, cache: 'no-store' })
      .then(response => response.ok ? response.json() : null)
      .then(health => { if (!controller.signal.aborted) setMaterialsEnabled(health?.materials === true) })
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
    speakAuto({ target: { kind: 'message', id: turn.id }, text: turn.content })
  }, [app.autoReadTurn, app.screen, overlay, readerOpen, speakAuto, stt.listening, stt.processing])

  const replayMessage = (message: ChatMessage) => {
    speak({ target: { kind: 'message', id: message.id }, text: message.content })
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
  const openReader = useCallback(() => { window.location.hash = readerHash }, [])
  const closeReader = useCallback(() => {
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
    setReaderOpen(false)
  }, [])

  if (readerOpen) {
    return <MaterialReader
      onBack={closeReader}
      playback={playback}
      audioEnabled={settings.ttsEnabled}
      pauseReading={stopSpeech}
      playSentence={({ id, text }, onFinish) => speak({
        target: { kind: 'material', id }, text, localSpeechOnly: true, onFinish,
      })}
    />
  }

  /* 叠加屏：仪表盘 / 设置 */
  if (overlay === 'progress' && app.student) {
    return (
      <DashboardScreen
        studentId={app.student.studentId}
        onBack={() => setOverlay(null)}
      />
    )
  }
  if (overlay === 'settings') {
    return (
      <SettingsScreen
        settings={settings}
        onChange={handleSettingsChange}
        onBack={() => setOverlay(null)}
        onPreview={previewVoice}
        playback={playback}
      />
    )
  }

  const content = (() => {
  switch (app.screen) {
    case 'welcome':
      return (
        <WelcomeScreen
          studentName={app.student?.name ?? null}
          busy={app.busy}
          hasData={hasHistory}
          onStart={app.startSession}
          onMaterials={materialsEnabled ? openReader : undefined}
          onProgress={goDashboard}
          onSettings={goSettings}
          onEnsureStudent={app.ensureStudent}
        />
      )

    case 'goal-type':
      return <GoalTypeScreen onChoose={app.chooseGoalType} onBack={() => app.setScreen('welcome')} />

    case 'goal-detail':
      return app.task ? (
        <GoalDetailScreen
          taskType={app.task.type}
          taskTitle={app.task.title}
          onConfirm={app.confirmGoal}
          onBack={() => app.setScreen('goal-type')}
        />
      ) : null

    case 'confidence':
      return (
        <ConfidenceScreen
          busy={app.busy}
          title="How do you feel about this goal?"
          subtitle="Pick the face that shows how sure you feel right now."
          onSubmit={(v) => void app.beginChat(v)}
        />
      )

    case 'chat':
      return app.task ? (
        <ChatScreen
          taskTitle={app.task.title}
          taskContent={app.task.content}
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
          onStopPlayback={stopSpeech}
          onDontUnderstand={app.dontUnderstand}
          onEnd={() => { stopSpeech(); app.endSession() }}
          playback={playback}
          voice={settings.ttsEngine === 'cosyvoice' ? settings.ttsVoice : null}
          characterMotionEnabled={settings.characterMotionEnabled}
          ttsEnabled={settings.ttsEnabled}
          sttSupported={settings.voiceInputEnabled && stt.supported}
          sttListening={stt.listening}
          sttProcessing={stt.processing}
          onMicDown={() => { stopSpeech(); stt.toggle() }}
          onMicUp={() => void stt.onFinish()}
        />
      ) : null

    case 'reflection':
      return (
        <ReflectionScreen
          key={`${app.sessionId}:${app.reflectionIndex}`}
          busy={app.busy}
          question={REFLECTION_QUESTIONS[app.reflectionIndex]}
          index={app.reflectionIndex}
          total={REFLECTION_QUESTIONS.length}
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
        />
      )

    default:
      return null
  }
  })()
  const showPageStatus = app.screen !== 'chat' || !app.task
  return <>
    {showPageStatus && app.error && <div className="screen" role="alert" style={{ paddingBottom: 0 }}>
      <p>{app.error}</p>
      <button type="button" className="btn-secondary" disabled={app.working} onClick={() => void app.retry()}>Try again</button>
    </div>}
    {showPageStatus && app.working && <p role="status" style={{ textAlign: 'center' }}>Loading session…</p>}
    {content}
  </>
}
