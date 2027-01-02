import { useEffect, useRef, useState, type FormEvent } from 'react'
import { apiRequest, ReadingError, type Lang } from '../EvidenceReading/reading-api'
import { AccountFields } from './AccountFields'
import { AhaFox } from './AhaFox'
import { rememberScan } from './wechat-return'
import type { Principal } from './SignIn'
import './school-sign-in.css'

type Role = Principal['roles'][number]
type Provider = 'email' | 'google' | 'wechat' | 'phone'
export type AuthOptions = { mode: 'legacy' | 'rehearsal' | 'school'; providers: Provider[] }
type Props = { pairing?: string; lang: Lang; options: AuthOptions; onSignIn: (user: Principal) => void }
type Challenge = { challenge: string; verificationCode: string }
type Ticket = { ticket: string; linked: boolean; secondCode?: string }
type SchoolCode = { code: string; target: string }
type Step = { screen: 'choose' } | ({ screen: 'verify'; provider: Provider } & Challenge)
  | ({ screen: 'link'; school?: SchoolCode } & Ticket)

const roles = ['student', 'teacher', 'guardian'] as const
const icons = {
  student: <><path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1Zm0 0v14"/></>,
  teacher: <><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v4m-4 0h8M7 9h10m-10 4h5"/></>,
  guardian: <><path d="M2 11 12 3l10 8M5 9v12h14V9"/><path d="M12 17c-6-3-2.5-6.5 0-4 2.5-2.5 6 1 0 4Z"/></>,
  email: <><rect x="2" y="5" width="20" height="14" rx="3"/><path d="m3 7 9 6 9-6"/></>,
  google: <path d="M20 8a9 9 0 1 0 1 4h-8" strokeWidth="3.5"/>,
  wechat: <><path d="M16 8c-1-6-14-6-14 1a6 6 0 0 0 2 4l-1 3 4-1M21 21l-3-1c-11 2-12-11-2-11 5 0 8 5 4 9Z"/><path d="M7 8h.2m3.8 0h.2m2.5 6h.2m3.8 0h.2"/></>,
  phone: <><rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/></>,
}
function Icon({ name }: { name: keyof typeof icons }) {
  return <svg width="23" height="23" viewBox="0 0 24 24" aria-hidden="true" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>
}

export function SchoolSignIn({ lang, options, onSignIn, pairing }: Props) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const wechatEnabled = options.mode === 'school' && options.providers.includes('wechat')
  const [result] = useState(() => wechatEnabled ? new URLSearchParams(location.search).get('wechat') : null)
  const [linkWechat, setLinkWechat] = useState(result === 'link' && Boolean(pairing))
  const [role, setRole] = useState<Role>(result ? 'teacher' : 'student')
  const [register, setRegister] = useState(false)
  const [step, setStep] = useState<Step>({ screen: 'choose' })
  const [code, setCode] = useState('')
  const [factor, setFactor] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'network' | 'code' | 'limit' | 'start' | 'cancelled' | 'wechat' | 'binding' | 'storage'
    | 'username' | 'password' | 'mismatch' | 'taken' | 'invalid' | 'invitation' | 'registeredSession' | 'loginSession' | null>(
    result === 'cancelled' ? 'cancelled' : result === 'error' || (result === 'link' && !pairing) ? 'wechat' : null,
  )
  const pending = useRef<AbortController>()
  const heading = useRef<HTMLHeadingElement>(null)
  const rehearsal = options.mode === 'rehearsal'
  const teacher = role === 'teacher'
  const credentials = step.screen === 'choose' && !linkWechat
  const labels = {
    student: t('Student', '學生'), teacher: t('Teacher', '教師'), guardian: t('Parent', '家長'),
    email: t('Email', '電郵'), phone: t('Phone', '手機'), wechat: t('WeChat', '微信'), google: 'Google',
  }

  useEffect(() => {
    if (result) history.replaceState(null, '', '/')
  }, [result])
  useEffect(() => () => pending.current?.abort(), [])
  useEffect(() => { if (step.screen !== 'choose' || register) heading.current?.focus() }, [step.screen, register])

  function restart(next: Role) {
    setRegister(false)
    setLinkWechat(false)
    setRole(next)
    setStep({ screen: 'choose' })
    setError(null)
    setCode('')
    setFactor('')
  }

  // Invitation codes and provider grants never enter the URL or browser storage.
  async function run(action: (signal: AbortSignal) => Promise<void>, accountForm = false) {
    if (pending.current) return
    const request = new AbortController()
    pending.current = request
    setError(null)
    setBusy(true)
    try {
      await action(request.signal)
    } catch (e) {
      if (request.signal.aborted) return
      if (linkWechat || accountForm) {
        if (!(e instanceof ReadingError) || e.status >= 500) {
          // The session cookie may have arrived even if the response body was lost.
          // Recheck session state once. Never retry a one-use invitation code.
          const user = await apiRequest<Principal>('/api/me', undefined, request.signal, { owner: null }).catch(() => null)
          if (request.signal.aborted) return
          if (user) {
            onSignIn(user)
            return
          }
        }
        if (linkWechat) {
          setCode('')
          setLinkWechat(false)
          setError(e instanceof ReadingError && e.status === 429 ? 'limit' : 'binding')
        } else if (!(e instanceof ReadingError) || e.status >= 500) setError('network')
        else if (e.status === 429) setError('limit')
        else if (e.code === 'INVALID_USERNAME') setError('username')
        else if (e.code === 'INVALID_PASSWORD') setError('password')
        else if (e.code === 'PASSWORD_MISMATCH') setError('mismatch')
        else if (e.code === 'USERNAME_TAKEN') setError('taken')
        else setError(register ? 'invitation' : 'invalid')
      } else if (!(e instanceof ReadingError) || e.status >= 500) setError('network')
      else if (e.status === 429) setError('limit')
      else setError(step.screen === 'choose' && role !== 'student' ? 'start' : 'code')
    } finally {
      pending.current = undefined
      if (!request.signal.aborted) setBusy(false)
    }
  }

  function switchMode() {
    restart(role)
    setRegister(!register)
    heading.current?.focus()
  }

  function submitCredentials(form: HTMLFormElement) {
    const data = new FormData(form)
    const username = String(data.get('username') ?? '').trim()
    const password = String(data.get('password') ?? '')
    const confirmPassword = String(data.get('confirmPassword') ?? '')
    const invitation = String(data.get('code') ?? '').trim()
    if (register) {
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,31}$/.test(username)) return setError('username')
      if ([...password].length < 8 || !password.trim()) return setError('password')
      if (password !== confirmPassword) return setError('mismatch')
      if (role !== 'student' && !invitation) return setError('invitation')
    }
    void run(async signal => {
      const path = register ? '/api/auth/register' : '/api/auth/login'
      const fields = { role, username, password, ...(register && { confirmPassword, code: invitation }) }
      const user = await apiRequest<Principal>(path, fields, signal)
      // A successful POST alone does not mean the browser accepted the cookie.
      // Once registered, never ask the user to redeem their one-time code again.
      const current = await apiRequest<Principal>('/api/me', undefined, signal, { owner: user.userId }).catch(() => null)
      if (signal.aborted) return
      if (current?.userId === user.userId) return onSignIn(current)
      setRegister(false)
      setError(register ? 'registeredSession' : 'loginSession')
    }, true)
  }

  function scanWechat() {
    if (!teacher || !wechatEnabled) return
    void run(async signal => {
      const { url, pairing } = await apiRequest<{ url: string; pairing: string }>('/api/auth/wechat/start', {}, signal)
      const target = new URL(url)
      if (target.origin !== 'https://open.weixin.qq.com' || target.pathname !== '/connect/qrconnect'
        || target.username || target.password || target.searchParams.get('scope') !== 'snsapi_login'
        || target.searchParams.get('redirect_uri') !== location.origin + '/api/auth/wechat/callback') {
        setError('start')
        return
      }
      if (signal.aborted) return
      try {
        rememberScan(pairing, lang)
      } catch {
        setError('storage')
        return
      }
      window.location.assign(target.href)
    })
  }

  function start(provider: Provider) {
    if (!rehearsal || role === 'student') return
    void run(async signal => {
      // Only the local provider simulator needs a fixture. Password login always uses the registered identity.
      const account = role + '-a'
      const challenge = await apiRequest<Challenge>('/api/auth/adult/start', { account, provider, role }, signal)
      setStep({ ...challenge, provider, screen: 'verify' })
    })
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (credentials) return submitCredentials(event.currentTarget)
    void run(async signal => {
      if (teacher && wechatEnabled && linkWechat) {
        setCode('')
        onSignIn(await apiRequest<Principal>('/api/auth/wechat/link', { code: code.trim(), pairing }, signal))
      } else if (rehearsal && step.screen === 'verify') {
        setCode('')
        const proof = await apiRequest<Ticket>('/api/auth/adult/verify', { challenge: step.challenge, code: code.trim() }, signal)
        if (proof.linked && !teacher) {
          onSignIn(await apiRequest<Principal>('/api/auth/adult/link', { ticket: proof.ticket }, signal))
        } else {
          setStep({ ...proof, screen: 'link' })
        }
      } else if (rehearsal && step.screen === 'link' && (step.linked || step.school)) {
        setFactor('')
        setCode('')
        onSignIn(await apiRequest<Principal>('/api/auth/adult/link', {
          ticket: step.ticket, ...(!step.linked && { linkCode: code.trim() }), ...(teacher && { secondCode: factor.trim() }),
        }, signal))
      }
    })
  }

  const invitationHint = rehearsal
    ? t('Use the matching username and code from the practice roster.', '請使用演練名冊上相互配對的使用者名稱和邀請碼。')
    : t('Use the matching username and code from your school roster.', '請使用學校名冊上相互配對的使用者名稱和邀請碼。')
  const subtitle = register
    ? role === 'student' ? t('Have an invitation? ', '有邀請碼嗎？') + invitationHint : invitationHint
    : role === 'student'
    ? t('Pick up where you left off or start a new story.', '繼續上次的閱讀，或開始一個新故事。')
    : teacher ? t('Link your school and class to review student work.', '連結學校和任教班別，查看及核對學生的作答。')
      : t('Link your child to see the work their teacher shares.', '連結孩子的帳戶，查看老師與你分享的學習成果。')
  const title = register
    ? t('Create a ' + labels[role].toLowerCase() + ' account', '建立' + labels[role] + '帳戶')
    : linkWechat ? t('Link your teacher account', '連結教師帳戶')
    : step.screen === 'verify' ? t('Verify your sign-in', '驗證登入身份')
    : step.screen === 'link' ? step.linked ? t('Two-step verification', '兩步驗證')
      : teacher ? t('Link your school', '連結學校') : t('Link your child', '連結孩子的帳戶')
      : role === 'student' ? t('Student login', '學生登入') : teacher ? t('Teacher login', '教師登入') : t('Parent login', '家長登入')
  const messages = {
    username: t('Use 3–32 characters starting with a letter or number. The only special characters allowed are . - _',
      '請使用 3 至 32 個字元，以英文字母或數字開頭。特殊符號只限點、連字號或底線。'),
    password: t('Use 8–128 characters. Your password cannot be all spaces.', '請使用 8 至 128 個字元，密碼不能全為空格。'),
    mismatch: t('The passwords do not match. Enter the same password twice.', '兩次輸入的密碼不一致，請重新確認。'),
    taken: t('This username is taken. Choose another one.', '這個使用者名稱已有人使用，請另選一個。'),
    invalid: t('Check your role, username and password, then try again.', '請核對身份、使用者名稱和密碼後再試。'),
    registeredSession: t('Account created, but we couldn’t confirm your session. Check your connection and cookies, then log in without an invitation code.',
      '帳戶已建立，但未能確認登入狀態。請檢查網絡及 Cookie 設定，再用帳戶密碼登入，無需再次輸入邀請碼。'),
    loginSession: t('We couldn’t confirm your session. Check your connection and allow cookies for this site, then log in again.',
      '未能確認登入狀態。請檢查網絡、允許此網站使用 Cookie，然後重新登入。'),
    invitation: t('Check your role, username and invitation code. The code may be invalid, expired or already used.',
      '請核對身份、使用者名稱和邀請碼。此碼可能無效、已過期或已使用。'),
    storage: t('Please allow site storage in this tab to continue with WeChat.', '請允許此分頁使用網站儲存空間，然後再用微信登入。'),
    cancelled: t('WeChat sign-in was cancelled. You can scan again.', '已取消微信登入，你可以重新掃碼。'),
    wechat: t('WeChat could not confirm this sign-in. Scan again or contact your school.', '微信登入未成功，請重新掃碼或聯絡學校。'),
    binding: t('We could not link your account. Scan again and use a valid teacher invitation from your school.',
      '未能連結帳戶，請重新掃碼，並使用學校發出的有效教師邀請碼。'),
    network: t('Could not connect. Check your connection and try again.', '無法連線，請檢查網絡後重試。'),
    code: t('Verification failed. Check the code or start again to get a new one.', '未能通過驗證。請核對驗證碼，或重新開始以取得新碼。'),
    limit: t('Too many attempts. Wait a moment before trying again.', '嘗試次數過多，請稍後再試。'),
    start: t('Could not start verification. Try again or contact your school.', '無法開始驗證，請重試或聯絡學校。'),
  }
  function sixDigits(label: string, value: string, change: (next: string) => void) {
    return <label className="access-field">{label}
      <input inputMode="numeric" autoComplete="off" value={value} required pattern="[0-9]{6}" maxLength={6}
        placeholder="000000" onChange={e => change(e.currentTarget.value.replace(/[^0-9]/g, ''))} />
    </label>
  }

  return <main className="school-access">
    <div className="access-welcome">
      <div aria-hidden="true" className="access-fox"><AhaFox variant="mascot" size={180} /></div>
      <div>
        <h1>{t('Welcome to Ahafox', '歡迎使用 Ahafox')}</h1>
        <p className="access-persona">{subtitle}</p>
      </div>
    </div>
    <section className="access-sheet" aria-labelledby="access-heading">
      <div role="group" aria-label={t('Choose your role', '選擇身份')} className="access-roles">
        {roles.map(item => <button type="button" key={item} data-auth-role={item} disabled={busy}
          aria-pressed={role === item} onClick={() => { if (role !== item) restart(item) }}>
          <Icon name={item}/>{labels[item]}
        </button>)}
      </div>
      <h2 id="access-heading" ref={heading} tabIndex={-1}>{title}</h2>
      <form onSubmit={submit} autoComplete={credentials ? 'on' : 'off'} aria-busy={busy}>
        <fieldset disabled={busy} aria-labelledby="access-heading">
          {credentials && <AccountFields key={role + (register ? '-register' : '-login')} register={register} role={role}
            lang={lang} switchMode={switchMode} notice={error ? messages[error] : null}/>}
          {teacher && options.mode === 'school' && !register && (linkWechat ? <>
            <p className="access-hint">{t('WeChat confirmed. Enter the one-time invitation from your school within five minutes.',
              '微信已確認。請在五分鐘內輸入學校發出的一次性教師邀請碼。')}</p>
            <label className="access-field">{t('Teacher invitation code', '教師邀請碼')}
              <input type="password" autoComplete="one-time-code" maxLength={128} autoCapitalize="none"
                required spellCheck={false} value={code} onChange={e => setCode(e.currentTarget.value)} />
            </label>
            <button type="submit" className="access-primary" data-auth-action="wechat-link">{t('Link and sign in', '連結並登入')}</button>
            <button type="button" className="access-back" onClick={() => restart('teacher')}>{t('Start again', '重新開始')}</button>
          </> : <>
            <button type="button" className="access-wechat" data-auth-provider="wechat" disabled={!wechatEnabled}
              onClick={scanWechat}><Icon name="wechat"/>{t('Sign in with WeChat', '微信掃碼登入')}</button>
            <p className="access-hint">{wechatEnabled
              ? t('Scan the QR code on WeChat’s website. The first time, have your teacher invitation ready.',
                '請在微信官方頁面掃碼。首次登入時，請備妥學校發出的教師邀請碼。')
              : t('WeChat sign-in is not configured for this school yet.', '學校尚未開通微信登入。')}</p>
          </>)}
          {role !== 'student' && rehearsal && !register && options.providers.length > 0 && (step.screen === 'choose'
            ? <details className="access-alternatives">
              <summary>{t('Other test login methods', '其他模擬登入方式')}</summary>
              <div className="access-providers">
                {options.providers.map(provider => <button key={provider} type="button" onClick={() => start(provider)} data-auth-provider={provider}>
                  <Icon name={provider}/>{labels[provider]}{provider === 'wechat' && t(' (test)', '（模擬）')}
                </button>)}
              </div>
            </details> : step.screen === 'verify' ? <>
              <p className="access-hint">{t('Simulated verification via ', '模擬驗證方式為 ')}{labels[step.provider]} · {labels[role]} A</p>
              {sixDigits(t('Verification code', '登入驗證碼'), code, setCode)}
              <button type="button" className="access-text" data-auth-action="fill-code" onClick={() => setCode(step.verificationCode)}>
                {t('Use test code','填入測試碼')}
              </button>
              <button className="access-primary" type="submit" data-auth-action="verify">{t('Verify','驗證')}</button>
            </> : <>
              {teacher && <>
                {sixDigits(t('Authenticator code','驗證器代碼'), factor, setFactor)}
                <button className="access-text" type="button" data-auth-action="fill-factor" onClick={() => setFactor(step.secondCode ?? '')}>
                  {t('Use test authenticator code','填入模擬驗證器代碼')}
                </button>
              </>}
              {!step.linked && <><p className="access-hint">{teacher
                ? t('Your school must confirm your teaching assignment before you can see class records.', '校方須先核實任教關係，才可查看班級資料。')
                : t('Your school must confirm your relationship before you can see shared work.', '校方須先核實監護關係，才可查看分享的作業。')}</p>
                {step.school && <>
                  <p className="access-target">{teacher ? t('Class', '班別') : t('Child', '孩子')} · {step.school.target}</p>
                  {sixDigits(t('School link code','學校關聯碼'), code, setCode)}
                </>}
                <button className="access-text" data-auth-action="school-code" type="button" onClick={() => void run(async signal => {
                  const school = await apiRequest<SchoolCode>('/api/auth/rehearsal/link-code', { ticket: step.ticket }, signal)
                  setStep({ ...step, school })
                  setCode(school.code)
                })}>{t('Get school code','領取學校關聯碼')}</button>
              </>}
              {(step.linked || step.school) && <button className="access-primary" data-auth-action="confirm" type="submit">
                {step.linked ? t('Log in','登入') : t('Confirm and log in','確認並登入')}
              </button>}
            </>)}
          {step.screen !== 'choose' && <button className="access-back" type="button" data-auth-action="restart"
            onClick={() => restart(role)}>{t('Start again', '重新開始')}</button>}
        </fieldset>
        {!credentials && error && <p role="alert">{messages[error]}</p>}
        {busy && <p role="status">{t('Checking…','正在核對…')}</p>}
      </form>
    </section>
  </main>
}
