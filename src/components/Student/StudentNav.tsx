import { useLayoutEffect, type ComponentProps, type ReactNode } from 'react'
import { useLocale } from '../../lib/locale'
import { HomeHelp } from '../Layout/HomeHelp'
import { LanguageSwitch } from './LanguageSwitch'
import { NavIcon, RoleLayout, SubjectSwitch } from '../Layout/RoleLayout'
import { isMePage, isPracticePage, navigate, studentRoute } from '../../lib/student-navigation'
import '../GoalSetter/student-home.css'

const tabs = [
  ['Home', '首頁', '#student-home'], ['Read', '閱讀', '#read'], ['Write', '寫作', '#write'],
  ['Words', '詞彙', '#words'], ['Me', '我的', '#me'],
] as const
export type StudentTab = typeof tabs[number][0]

export function useStudentReturnFocus(route: string) {
  useLayoutEffect(() => {
    const position = history.state?.returnLink
    if (position) {
      const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]')).filter(el => el.hash === position.href)
      const link = links.find(el => el.textContent === position.text) ?? links[0]
      if (link) {
        link.focus({ preventScroll: true })
        window.scrollTo(0, position.scroll)
        return
      }
    }
    if (isMePage(route) || isPracticePage(route)) {
      const heading = document.querySelector<HTMLElement>('main h1, .screen h1, .screen h2')
      if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }) }
    }
  }, [route])
}

export function PageLink({ href, children, onClick, returnTo, ...props }: ComponentProps<'a'> & { href: string; returnTo?: boolean }) {
  return <a {...props} href={href} onClick={event => {
    onClick?.(event)
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || props.target === '_blank') return
    event.preventDefault()
    if (returnTo && history.state?.studentFrom === href) { history.back(); return }
    if (href === studentRoute()) return
    if (isMePage(studentRoute()) || isPracticePage(studentRoute()) || isPracticePage(href)) {
      history.replaceState({ ...history.state, returnLink: { href, text: event.currentTarget.textContent, scroll: window.scrollY } }, '')
    }
    navigate(href, returnTo && !history.state?.studentFrom)
  }}>{children}</a>
}

export function StudentLayout({ active, children }: { active: StudentTab; children: ReactNode }) {
  const { t } = useLocale()
  const chinese = studentRoute().startsWith('#practice/chinese')
  return <RoleLayout label={t('Student navigation', '學生導覽')}
    help={active === 'Home' && studentRoute() === '#student-home' && <HomeHelp role="student" />}
    identity={<>
      <span className="role-caption">LexiGuide</span>
      <PageLink className="role-badge" href="#student-home" aria-label={t('Student home', '學生首頁')}>{t('Student', '學生')}</PageLink>
      <PageLink href="#demo">{t('Demo classroom', '示範課室')}</PageLink>
      <a href="#city-report">{t('Teacher report', '教師報告')}</a>
    </>}
    tools={<><LanguageSwitch />{active === 'Home' && <PageLink className="role-action" href="#me/settings"
      aria-label={t('Settings', '設定')}><NavIcon name="Settings" /><span>{t('Settings', '設定')}</span></PageLink>}</>}
    subject={<SubjectSwitch chinese={chinese} onChange={zh => navigate(zh ? '#practice/chinese' : '#student-home')} />}
    navigation={tabs.map(([tab, zh, hash]) => <PageLink key={tab} href={hash} aria-current={active === tab ? 'page' : undefined}>
      <NavIcon name={tab} /><span>{t(tab, zh)}</span>
    </PageLink>)}>
    {children}
  </RoleLayout>
}
