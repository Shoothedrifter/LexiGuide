import { useState, type ReactNode } from 'react'
import { useLocale } from '../../lib/locale'
import { HomeHelp } from '../Layout/HomeHelp'
import { RoleLayout, SubjectSwitch, NavIcon, type IconName } from '../Layout/RoleLayout'
import type { Principal } from './SignIn'

type Props = {
  role: Principal['roles'][number]
  account: string
  onLogout: () => void
  allowed: string[]
  disabled: boolean
  canRead: boolean
  hasLearner: boolean
  view: string
  returnHome: () => void
  children: ReactNode
}
type Destination = { icon: IconName; label: string; section?: string; feature?: string }

export function WorkspaceLayout({ role, account, onLogout, allowed, disabled, canRead, hasLearner, view, returnHome, children }: Props) {
  const { t, lang, setLang } = useLocale()
  const [current, setCurrent] = useState('')
  const student = role === 'student'
  const guardian = role === 'guardian'
  const name = student ? t('Student', '學生') : guardian ? t('Parent', '家長') : t('Teacher', '教師')
  const items: Destination[] = student ? [
    { icon: 'Home', label: t('Home', '首頁') },
    ...(canRead ? [{ icon: 'Read' as const, label: t('Read', '閱讀'), section: '.pilot-shelf' }] : []),
    { icon: 'Write', label: t('Write', '寫作'), feature: 'writing' },
    { icon: 'Words', label: t('Words', '詞彙'), feature: 'words' },
    ...(hasLearner ? [{ icon: 'Me' as const, label: t('Me', '我的'), section: canRead ? '.learner-profile' : '.pilot-learner' }] : []),
  ] : guardian ? [
    { icon: 'Home', label: t('This week', '本週') },
    { icon: 'Work', label: t('Classwork', '課堂作業'), section: '.school-classroom' },
    { icon: 'Write', label: t('Writing', '寫作'), feature: 'writing' },
    { icon: 'School', label: t('School', '學校'), feature: 'messages' },
  ] : [
    { icon: 'Today', label: t('Today', '今天') },
    { icon: 'Reports', label: t('Reports', '報告'), section: '.teacher-today' },
    { icon: 'Read', label: t('Materials', '教材'), feature: 'pdf' },
    { icon: 'Write', label: t('Rubrics', '量規'), feature: 'writing' },
    { icon: 'Work', label: t('Set work', '布置'), section: '.school-classroom' },
    { icon: 'Help', label: t('Inbox', '信箱'), feature: 'messages' },
  ]

  function jump(section = '') {
    setCurrent(section)
    if (view) returnHome()
    // Allow the existing workspace to remount before moving keyboard focus.
    requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>(section || '.pilot-desk')
      if (!target) return
      if (!section) {
        target.tabIndex = -1
        target.focus({ preventScroll: true })
        window.scrollTo(0, 0)
        return
      }
      const sections = target.closest<HTMLDetailsElement>('details.teacher-workspace-sections')
      if (sections) sections.open = true
      const publish = role === 'teacher' && target.querySelector<HTMLDetailsElement>('.school-publish')
      if (publish) publish.open = true
      const focus = (publish ? publish.querySelector('summary') : null) ??
        target.querySelector<HTMLElement>('.teacher-open, .teacher-toolbar select, .lp-toggle') ??
        target.querySelector<HTMLElement>('h2, summary') ?? target
      if (!focus.matches('button,summary,select')) focus.tabIndex = -1
      focus.focus({ preventScroll: true })
      target.scrollIntoView({ block: 'start' })
    })
  }

  return <RoleLayout label={t('Workspace navigation', '工作區導覽')}
    help={!view && !disabled && (!student || canRead) && <HomeHelp role={role} />}
    identity={<><strong className="role-caption">LexiGuide</strong><span className="role-badge">{name}</span><span className="role-account">{account}</span></>}
    tools={<>
      <button lang={t('zh-Hant', 'en')} onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}>{t('繁體中文', 'English')}</button>
      <button className="role-action" onClick={onLogout} aria-label={t('Sign out', '登出')}><NavIcon name="Exit" /><span>{t('Sign out', '登出')}</span></button>
    </>}
    subject={student && allowed.includes('chinese') && <SubjectSwitch disabled={disabled}
      chinese={view === 'chinese'} onChange={zh => { if (zh) location.hash = 'preview-chinese'; else jump() }} />}
    navigation={items.filter(item => !item.feature || allowed.includes(item.feature)).map(({ icon, label, section, feature }) => {
      const active = view ? (view === 'reader' ? icon === 'Read' : view === feature) : (section ?? '') === current && !feature
      const body = <><NavIcon name={icon} /><span>{label}</span></>
      return feature && !disabled ? <a key={icon} href={'#preview-' + feature} aria-current={active ? 'page' : undefined}>{body}</a>
        : <button key={icon} type="button" disabled={disabled} aria-current={active ? 'page' : undefined}
          aria-label={t('Go to ', '前往') + label} onClick={() => jump(section)}>{body}</button>
    })}>
    {children}
  </RoleLayout>
}
