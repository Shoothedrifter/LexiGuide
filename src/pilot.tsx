import { createRoot } from 'react-dom/client'
import { useCallback, useEffect, useRef, useState } from 'react'
import './styles/dyslexia.css'
import './components/GoalSetter/student-home.css'
import './components/EvidenceReading/evidence.css'
import { LocaleContext } from './lib/locale'
import { BrandLogo } from './components/Brand/BrandLogo'
import { AhaFox } from './components/Student/AhaFox'
import { SignIn, type AuthOptions, type Principal } from './components/Student/SignIn'
import { takeScan } from './components/Student/wechat-return'
import { DeviceSettings } from './components/Settings/DeviceSettings'
import { PilotWorkspace } from './components/Student/PilotWorkspace'
import { SessionReminder } from './components/Student/SessionReminder'
import { LoginCelebration } from './components/Student/LoginCelebration'
import { apiRequest, ReadingError, type Lang } from './components/EvidenceReading/reading-api'
import './components/Student/pilot.css'
import './components/Student/round.css'

const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('pilot-session') : null

// Consume the tab nonce once, including on a direct return to an already-linked account.
const scan = takeScan()

function Portal() {
  const [lang, setLang] = useState<Lang>(scan?.lang ?? 'en')
  const [user, setUser] = useState<Principal | null>()
  const [options, setOptions] = useState<AuthOptions>()
  const [offline, setOffline] = useState(false)
  const [logoutFailed, setLogoutFailed] = useState(false)
  const [sessionEnded, setSessionEnded] = useState(false)
  const [celebrating, setCelebrating] = useState(false)
  const generation = useRef(0)
  const returning = useRef(Boolean(scan))
  const logoutOwner = useRef<string>()
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const refresh = useCallback(async () => {
    const id = ++generation.current
    setCelebrating(false)
    let accessReady = false
    try {
      const access = await apiRequest<AuthOptions>('/api/auth/options', undefined, undefined, { owner: null })
      if (id !== generation.current) return
      setOptions(access)
      accessReady = true
      // A session refresh discovers the new account, even while the previous workspace is unmounting.
      const current = await apiRequest<Principal>('/api/me', undefined, undefined, { owner: null })
      if (id !== generation.current) return
      setUser(current)
      setSessionEnded(false)
      if (returning.current && access.mode === 'school' && current.roles.includes('teacher')) {
        returning.current = false
        setCelebrating(true)
        channel?.postMessage('changed')
      }
      setOffline(false)
    } catch (error) {
      if (id !== generation.current) return
      if (error instanceof ReadingError && error.status === 401) returning.current = false
      setOffline(!accessReady || !(error instanceof ReadingError && error.status === 401))
      setUser(null)
    }
  }, [])

  const invalidate = useCallback(() => { setUser(undefined); void refresh() }, [refresh])
  const expire = useCallback(() => {
    generation.current++
    setCelebrating(false)
    history.replaceState(null, '', '/')
    setUser(null)
    setSessionEnded(true)
  }, [])
  useEffect(() => {
    if (!celebrating) return
    const timer = window.setTimeout(() => setCelebrating(false), 3300)
    return () => window.clearTimeout(timer)
  }, [celebrating])
  useEffect(() => { document.documentElement.lang = lang === 'en' ? 'en' : 'zh-Hant' }, [lang])
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => { if (event.persisted) invalidate() }
    channel?.addEventListener('message', invalidate)
    window.addEventListener('pageshow', restore)
    void refresh()
    return () => {
      channel?.removeEventListener('message', invalidate)
      window.removeEventListener('pageshow', restore)
    }
  }, [invalidate, refresh])
  async function logout() {
    generation.current++
    setCelebrating(false)
    if (!logoutFailed) logoutOwner.current = user?.userId
    setUser(undefined)
    setLogoutFailed(false)
    try {
      await apiRequest('/api/auth/logout', {}, undefined, { owner: logoutOwner.current })
      history.replaceState(null, '', '/')
      channel?.postMessage('changed')
      setUser(null)
      setOffline(false)
      if (!options) void refresh()
    } catch (error) {
      if (error instanceof ReadingError && error.status === 404) {
        // This tab's account is gone. Do not retry logout against a different cookie.
        setUser(null)
        setOffline(false)
        return
      }
      setLogoutFailed(true)
    }
  }

  const round = options && options.mode !== 'legacy'
  return <LocaleContext.Provider value={{ lang, setLang }}>
    <div className={'student-home lesson-shell pilot-site' + (round ? ' aha-site' : '')}>
      {!user && options && <header className="pilot-bar">
        {round ? <strong className="aha-brand"><AhaFox variant="mark" size={34} />Ahafox</strong> : <BrandLogo compactOnMobile />}
        <DeviceSettings />
        <button onClick={() => setLang(lang === 'en' ? 'zh' : 'en')} lang={lang === 'en' ? 'zh-Hant' : 'en'}>
          {t('繁體中文', 'English')}</button>
      </header>}
      {logoutFailed ? <main className="lesson-wrap" role="alert">
        {t('Sign-out failed. Reconnect and try again before leaving this device.', '登出失敗。離開前請重新連線並再次登出。')}
        <button onClick={logout}>{t('Retry sign out','重試登出')}</button></main>
        : offline ? <main className="lesson-wrap" role="alert">{t('Connection lost.','連線中斷。')}
          <button onClick={refresh}>{t('Reconnect','重新連線')}</button><button onClick={logout}>{t('Sign out','登出')}</button></main>
        : user === undefined || !options ? <main className="lesson-wrap" role="status">{t('Checking access…','正在核對權限…')}</main>
        : user ? <>
          {celebrating && <LoginCelebration />}
          {round && <SessionReminder key={'session-' + user.userId} owner={user.userId}
            onExpired={expire} onChanged={invalidate} onLogout={logout} />}
          <PilotWorkspace mode={options.mode} key={user.userId} user={user} lang={lang} onExpired={refresh} onErased={logout} onLogout={logout} />
        </> : <>
          {sessionEnded && <p className="session-ended" role="status">{t(
            'Your session expired. Log in again to continue.', '登入已到期，請重新登入以繼續。')}</p>}
          <SignIn pairing={scan?.pairing} options={options} lang={lang} onSignIn={who => {
            generation.current++
            setSessionEnded(false)
            setCelebrating(true)
            setUser(who)
            channel?.postMessage('changed')
          }} />
        </>}
    </div>
  </LocaleContext.Provider>
}

createRoot(document.getElementById('root')!).render(<Portal />)
