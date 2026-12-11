/**
 * LexiGuide 根组件：屏幕路由 + 全局设置注入
 * 会话流：welcome → goal-type → goal-detail → confidence → chat → reflection → done → welcome
 */

import { useCallback, useEffect, useState } from 'react'
import { useApp } from './hooks/useApp'
import { useTTS } from './hooks/useTTS'
import { useSTT } from './hooks/useSTT'
import { loadSettings, loadSessions, saveSettings, type Settings } from './lib/store'
import { REFLECTION_QUESTIONS } from '../shared/reflection.ts'
import { WelcomeScreen } from './components/GoalSetter/WelcomeScreen'
import { GoalTypeScreen, GoalDetailScreen } from './components/GoalSetter/GoalScreens'
import { ConfidenceScreen } from './components/Reflection/ConfidenceScreen'
import { ChatScreen } from './components/Chat/ChatScreen'
import { ReflectionScreen } from './components/Reflection/ReflectionScreen'
import { DashboardScreen } from './components/Dashboard/DashboardScreen'
import { SettingsScreen } from './components/Settings/SettingsScreen'

type Overlay = null | 'progress' | 'settings'

export default function App() {
  const app = useApp()
  const [settings, setSettings] = useState<Settings>(() => loadSettings())
  const [overlay, setOverlay] = useState<Overlay>(null)
  /** 历史会话存在与否（控制 My Progress 可用） */
  const [hasHistory, setHasHistory] = useState(false)

  // 学生档案加载后检查历史（含首帧）
  useEffect(() => {
    if (app.student) {
      setHasHistory(loadSessions(app.student.studentId).length > 0)
    }
  }, [app.student, app.screen, app.busy])

  const tts = useTTS({
    rate: settings.ttsSpeed,
    enabled: settings.ttsEnabled,
    engine: settings.ttsEngine,
    voice: settings.ttsVoice,
  })
  const stt = useSTT((text) => void app.sendStudent(text), settings.voiceInputEnabled, settings.asrLanguage)

  /* 设置 → body 属性（背景色/字号即时生效） */
  useEffect(() => {
    document.body.dataset.bg =
      settings.bgColor === 'offwhite' ? '' : settings.bgColor
    document.documentElement.style.setProperty(
      '--font-scale',
      String(settings.fontSize / 18)
    )
    saveSettings(settings)
  }, [settings])

  const handleSettingsChange = useCallback((s: Settings) => setSettings(s), [])

  const goDashboard = useCallback(() => setOverlay('progress'), [])
  const goSettings = useCallback(() => setOverlay('settings'), [])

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
      />
    )
  }

  const lastAi =
    [...app.messages].reverse().find((m) => m.role === 'ai')?.content ?? null

  const content = (() => {
  switch (app.screen) {
    case 'welcome':
      return (
        <WelcomeScreen
          studentName={app.student?.name ?? null}
          busy={app.busy}
          hasData={hasHistory}
          onStart={app.startSession}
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
          timeCapReached={app.timeCapReached}
          onSend={(t) => void app.sendStudent(t)}
          onReplay={tts.speak}
          onDontUnderstand={app.dontUnderstand}
          onEnd={app.endSession}
          speaking={tts.speaking}
          sttSupported={settings.voiceInputEnabled && stt.supported}
          sttListening={stt.listening}
          sttProcessing={stt.processing}
          onMicDown={stt.toggle}
          onMicUp={() => void stt.onFinish()}
          lastAiContent={lastAi}
          onAutoPlay={tts.speakAuto}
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
  return <>
    {app.error && <div className="screen" role="alert" style={{ paddingBottom: 0 }}>
      <p>{app.error}</p>
      <button type="button" className="btn-secondary" disabled={app.working} onClick={() => void app.retry()}>Try again</button>
    </div>}
    {app.working && <p role="status" style={{ textAlign: 'center' }}>Loading session…</p>}
    {content}
  </>
}
