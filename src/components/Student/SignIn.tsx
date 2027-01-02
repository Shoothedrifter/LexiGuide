import { useRef, useState, type FormEvent } from 'react'
import { apiRequest, type Lang } from '../EvidenceReading/reading-api'
import { SchoolSignIn, type AuthOptions } from './SchoolSignIn'

export type { AuthOptions }
export type Principal = { userId: string; roles: ('student' | 'guardian' | 'teacher')[] } & (
  { personal: true; username: string; schoolId: null } | { personal?: false; schoolId: string }
)

type Props = { lang: Lang; onSignIn: (user: Principal) => void }

export function SignIn({ lang, options, onSignIn, pairing }: Props & { options: AuthOptions; pairing?: string }) {
  return options.mode === 'legacy'
    ? <InvitationSignIn lang={lang} onSignIn={onSignIn} />
    : <SchoolSignIn pairing={pairing} lang={lang} options={options} onSignIn={onSignIn} />
}

function InvitationSignIn({ lang, onSignIn }: Props) {
  const code = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  async function redeem(event: FormEvent) {
    event.preventDefault()
    if (!code.current || busy) return
    const invitation = code.current.value.trim()
    code.current.value = ''
    setBusy(true)
    setError(false)
    try {
      onSignIn(await apiRequest<Principal>('/api/auth/redeem', { code: invitation }))
    } catch {
      setError(true)
      setBusy(false)
    }
  }
  return <main className="pilot-signin">
    <div className="pilot-intro">
      <p className="lesson-kicker">{t('School reading programme', '學校閱讀計劃')}</p>
      <h1>{t('Welcome to LexiGuide', '歡迎使用 LexiGuide')}</h1>
      <p>{t('Use the one-time code your school gave you. Each reader, teacher and guardian has a separate code.',
        '請使用學校發出的一次性邀請碼。每位學生、教師和家長都有各自的邀請碼。')}</p>
    </div>
    <form onSubmit={redeem} aria-busy={busy} className="pilot-paper">
      <label>{t('Invitation code', '邀請碼')}
        <input type="password" autoComplete="one-time-code" autoCapitalize="none" maxLength={128}
          ref={code} required readOnly={busy} />
      </label>
      <button className="pilot-primary" disabled={busy}>{busy ? t('Checking…','正在核對…') : t('Sign in','登入')}</button>
      {error && <p role="alert">{t('Could not sign in. Check your connection or ask your school for a new code.',
        '未能登入。請檢查連線或向學校索取新邀請碼。')}</p>}
      <p>{t('On a shared device, sign out when you finish.', '如與他人共用裝置，用完後請登出。')}</p>
    </form>
  </main>
}
