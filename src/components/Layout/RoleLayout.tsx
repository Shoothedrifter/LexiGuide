import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useLocale } from '../../lib/locale'
import { signOutOfTeam, teamSessionEnabled } from '../../lib/team-session'
import { BrandLogo } from '../Brand/BrandLogo'
import { DeviceSettings } from '../Settings/DeviceSettings'
import './role-layout.css'

const paths = {
  Home: 'M3 10 12 3l9 7v10h-6v-7H9v7H3z',
  Read: 'M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1zm0 0v14',
  Write: 'm4 16-1 5 5-1L21 7l-4-4zm10-10 4 4',
  Words: 'M5 3h14v18l-7-5-7 5z',
  Me: 'M20 21v-1a8 5 0 0 0-16 0v1 M12 3a4.5 4.5 0 1 1 0 9 4.5 4.5 0 1 1 0-9',
  Today: 'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18M8 15l3 3 5-5',
  Reports: 'M3 3v18h18M8 16v-4m5 4V5m5 11V9',
  Work: 'M5 5h14v16H5zM9 3h6v4H9zM9 12h6m-6 4h4',
  School: 'M2 9 12 3l10 6M4 10v10h16V10M9 20v-6h6v6',
  Help: 'M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM9 9a3 2.5 0 1 1 4 2l-1 1m0 3h.01',
  More: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  Settings: 'M3 6h6m4 0h8M3 18h11m4 0h3M9 3h4v6H9zm5 12h4v6h-4z',
  Refresh: 'M20 11a8 8 0 1 0-2 7M20 4v7h-7',
  Exit: 'M13 3h8v18h-8M9 7l5 5-5 5M3 12h11',
}
export type IconName = keyof typeof paths
export function NavIcon({ name }: { name: IconName }) {
  return <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" stroke="currentColor" fill="none"><path d={paths[name]} /></svg>
}

export function TeamSignOut() {
  const { t } = useLocale()
  const [state, setState] = useState<'ready' | 'busy' | 'error'>('ready')
  if (!teamSessionEnabled()) return null
  return <>
    <button id="team-sign-out" type="button" disabled={state === 'busy'} onClick={() => {
      setState('busy')
      void signOutOfTeam().catch(() => setState('error'))
    }}>
      <NavIcon name="Exit" />{state === 'busy' ? t('Signing out…', '正在登出…') : t('Sign out', '登出')}
    </button>
    {state === 'error' && <span role="alert">{t('Could not sign out. Please try again.', '未能登出，請重試。')}</span>}
  </>
}

type Props = {
  identity: ReactNode
  tools: ReactNode
  navigation: ReactNode
  label: string
  children: ReactNode
  subject?: ReactNode
  help?: ReactNode
}

// The caller supplies authorized destinations. The frame has no account or routing state.
export function RoleLayout({ identity, tools, navigation, label, subject, children, help }: Props) {
  const { lang, t } = useLocale()
  const frame = useRef<HTMLDivElement>(null)
  const rail = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const layout = frame.current
    const nav = rail.current
    if (!layout || !nav) return
    const measure = () => {
      const height = getComputedStyle(nav).position === 'fixed' ? nav.getBoundingClientRect().height : 0
      layout.style.setProperty('--role-bottom-clearance', height + 'px')
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(nav, { box: 'border-box' })
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])
  return <div className="role-layout" ref={frame}>
    <header className="role-header">
      <div className="role-top">
        <div className="role-identity">{identity}</div>
        <div className="role-tools">
          <span className="role-language" lang={lang === 'en' ? 'en' : 'zh-Hant'}>{t('EN', '繁中')}</span>{tools}
          <TeamSignOut />
        </div>
      </div>
      <div className="role-type">
        <span className="role-type-caption"><b aria-hidden="true">T<sub>T</sub></b>
          <strong>{t('Text size', '字號')}</strong> {t('for every page', '適用於所有頁面')}</span>
        <DeviceSettings shortcuts />
      </div>
    </header>
    <div className="role-body">
      <div className="role-panel">
        <BrandLogo />
        {subject}
        <nav ref={rail} className="role-rail" aria-label={label}>{navigation}</nav>
      </div>
      <div className="role-content">{children}</div>
    </div>
    {help}
  </div>
}

export function SubjectSwitch({ chinese, onChange, disabled }: {
  chinese: boolean; onChange: (chinese: boolean) => void; disabled?: boolean
}) {
  const { t } = useLocale()
  return <label className="role-subject">
    <span aria-hidden="true">{chinese ? '中' : 'En'}</span>
    <span>{t('Subject', '科目')}<strong>{chinese ? '中文科' : 'English'}</strong></span>
    <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 8 4-4 4 4M6 12l4 4 4-4"/></svg>
    <select aria-label={t('Change subject', '切換科目')} value={chinese ? 'zh' : 'en'} disabled={disabled}
      onChange={e => onChange(e.target.value === 'zh')}>
      <option value="en">English</option><option value="zh">中文科</option>
    </select>
  </label>
}
