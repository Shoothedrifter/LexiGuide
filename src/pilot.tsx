import { createRoot } from 'react-dom/client'
import { useCallback, useEffect, useRef, useState } from 'react'
import './styles/dyslexia.css'
import './components/GoalSetter/student-home.css'
import './components/EvidenceReading/evidence.css'
import { LocaleContext } from './lib/locale'
import { BrandLogo } from './components/Brand/BrandLogo'
import { SignIn, type Principal } from './components/Student/SignIn'
import { DeviceSettings } from './components/Settings/DeviceSettings'
import { PilotWorkspace } from './components/Student/PilotWorkspace'
import { apiRequest, ReadingError, type Lang } from './components/EvidenceReading/reading-api'
import './components/Student/pilot.css'

const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('pilot-session') : null

function Portal() {
  const [lang, setLang] = useState<Lang>('en')
  const [user, setUser] = useState<Principal | null>()
  const [offline, setOffline] = useState(false)
  const [logoutFailed, setLogoutFailed] = useState(false)
  const generation = useRef(0)
  const logoutOwner = useRef<string>()
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const refresh = useCallback(async () => {
    const id = ++generation.current
    try {
      // A session refresh discovers the new account, even while the previous workspace is unmounting.
      const current = await apiRequest<Principal>('/api/me', undefined, undefined, { owner: null })
      if (id !== generation.current) return
      setUser(current)
      setOffline(false)
    } catch (error) {
      if (id !== generation.current) return
      setOffline(!(error instanceof ReadingError && error.status === 401))
      setUser(null)
    }
  }, [])

  useEffect(() => { document.documentElement.lang = lang === 'en' ? 'en' : 'zh-Hant' }, [lang])
  useEffect(() => {
    const invalidate = () => { setUser(undefined); void refresh() }
    const restore = (event: PageTransitionEvent) => { if (event.persisted) invalidate() }
    channel?.addEventListener('message', invalidate)
    window.addEventListener('pageshow', restore)
    void refresh()
    return () => {
      channel?.removeEventListener('message', invalidate)
      window.removeEventListener('pageshow', restore)
    }
  }, [refresh])
  async function logout() {
    generation.current++
    if (!logoutFailed) logoutOwner.current = user?.userId
    setUser(undefined)
    setLogoutFailed(false)
    try {
      await apiRequest('/api/auth/logout', {}, undefined, { owner: logoutOwner.current })
      history.replaceState(null, '', '/')
      channel?.postMessage('changed')
      setUser(null)
      setOffline(false)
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

  return <LocaleContext.Provider value={{ lang, setLang }}>
    <div className="student-home lesson-shell pilot-site">
      <header className="pilot-bar">
        <BrandLogo compactOnMobile />
        <DeviceSettings />
        <button onClick={() => setLang(lang === 'en' ? 'zh' : 'en')} lang={lang === 'en' ? 'zh-Hant' : 'en'}>
          {t('繁體中文', 'English')}</button>
        {user && <button onClick={logout}>{t('Sign out', '登出')}</button>}
      </header>
      {logoutFailed ? <main className="lesson-wrap" role="alert">
        {t('Sign-out failed. Reconnect and try again before leaving this device.', '登出失敗。離開前請重新連線並再次登出。')}
        <button onClick={logout}>{t('Retry sign out','重試登出')}</button></main>
        : offline ? <main className="lesson-wrap" role="alert">{t('Connection lost.','連線中斷。')}
          <button onClick={refresh}>{t('Reconnect','重新連線')}</button><button onClick={logout}>{t('Sign out','登出')}</button></main>
        : user === undefined ? <main className="lesson-wrap" role="status">{t('Checking access…','正在核對權限…')}</main>
        : user ? <PilotWorkspace key={user.userId} user={user} lang={lang} onExpired={refresh} onErased={logout} />
        : <SignIn lang={lang} onSignIn={who => {
          generation.current++
          setUser(who)
          channel?.postMessage('changed')
        }} />}
    </div>
  </LocaleContext.Provider>
}

createRoot(document.getElementById('root')!).render(<Portal />)
