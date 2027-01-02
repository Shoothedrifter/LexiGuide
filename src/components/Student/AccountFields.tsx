import { useId, useState } from 'react'
import type { Lang } from '../EvidenceReading/reading-api'
import type { Principal } from './SignIn'

type Props = {
  register: boolean
  role: Principal['roles'][number]
  lang: Lang
  switchMode: () => void
  notice: string | null
}

function FieldLabel({ id, text, optional }: { id: string; text: string; optional?: string }) {
  return <div className="access-label">
    <label htmlFor={id}>{text}</label>
    {optional ? <small id={id + '-optional'}>{optional}</small>
      : <sup className="access-required" aria-hidden="true">*</sup>}
  </div>
}

function PasswordField({ lang, register, confirm = false }: Pick<Props, 'lang' | 'register'> & { confirm?: boolean }) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const id = useId()
  const [visible, setVisible] = useState(false)
  const show = confirm ? t('Show confirmation password', '顯示確認密碼') : t('Show password', '顯示密碼')
  const hide = confirm ? t('Hide confirmation password', '隱藏確認密碼') : t('Hide password', '隱藏密碼')
  const placeholder = confirm ? t('Enter your password again', '請再次輸入相同的密碼')
    : register ? t('At least 8 characters', '最少 8 個字元') : t('Enter your password', '輸入密碼')
  return <div className="access-field">
    <FieldLabel id={id} text={confirm ? t('Confirm password', '再次輸入密碼') : t('Password', '密碼')} />
    <div className="access-password">
      <input id={id} name={confirm ? 'confirmPassword' : 'password'} type={visible ? 'text' : 'password'}
        required maxLength={128} autoComplete={register ? 'new-password' : 'current-password'}
        autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder={placeholder} />
      <button type="button" aria-controls={id} aria-label={visible ? hide : show}
        onClick={() => setVisible(value => !value)}>
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>
          {visible && <path d="M3 3L21 21"/>}
        </svg>
      </button>
    </div>
  </div>
}

// The form, including its password inputs, unmounts on every role or mode change.
export function AccountFields({ register, role, lang, switchMode, notice }: Props) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const id = useId()
  const student = role === 'student'
  const codeLabel = student ? t('Invitation code', '邀請碼')
    : role === 'teacher' ? t('Teacher invitation code', '教師邀請碼') : t('Parent invitation code', '家長邀請碼')
  return <>
    <div className="access-field">
      <FieldLabel id={id + '-user'} text={t('Username', '使用者名稱')} />
      <input id={id + '-user'} name="username" type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false}
        required maxLength={32} autoComplete="username" aria-describedby={register ? id + '-format' : undefined}
        placeholder={t('Enter your username', '輸入使用者名稱')} />
      {register && <small id={id + '-format'}>{t(
        'Use 3–32 letters, numbers or special characters (dots, hyphens or underscores). Start with a letter or number.',
        '請用 3 至 32 個英文字母、數字或特殊符號（點、連字號或底線），並以英文字母或數字開頭。')}</small>}
    </div>
    <PasswordField lang={lang} register={register} />
    {register && <>
      <PasswordField lang={lang} register confirm />
      <div className="access-field">
        <FieldLabel id={id + '-code'} text={codeLabel} optional={student ? t('(optional)', '（選填）') : undefined} />
        <input id={id + '-code'} name="code" type="text" autoComplete="one-time-code" autoCapitalize="none"
          autoCorrect="off" spellCheck={false} required={!student} maxLength={128}
          aria-describedby={student ? id + '-code-optional' : undefined}
          placeholder={t('Enter your invitation code', '輸入邀請碼')} />
      </div>
    </>}
    {notice && <p role="alert">{notice}</p>}
    {!register && <div className="access-switch">
      <span>{t('First time here?', '首次使用？')}</span>
      <button type="button" className="access-text" data-auth-action="sign-in" onClick={switchMode}>
        {t('Sign in', '註冊')}
      </button>
    </div>}
    <button type="submit" className="access-primary" data-auth-action={register ? 'register' : 'log-in'}>
      {register ? t('Create account', '建立帳戶') : t('Log in', '登入')}
    </button>
    {register && <div className="access-switch">
      <span>{t('Already registered?', '已有帳戶？')}</span>
      <button type="button" className="access-text" data-auth-action="back-login" onClick={switchMode}>
        {t('Log in', '登入')}
      </button>
    </div>}
  </>
}
