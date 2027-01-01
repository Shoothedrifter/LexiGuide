import { useLayoutEffect, type ComponentProps, type ReactNode } from 'react'
import { useLocale } from '../../lib/locale'
import { LanguageSwitch } from './LanguageSwitch'
import { BrandLogo } from '../Brand/BrandLogo'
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

export function StudentHeader({ active, children }: { active: StudentTab; children?: ReactNode }) {
  const zh = useLocale().lang === 'zh'
  return <header className="student-home student-bar portal-header">
    <PageLink href="#student-home" aria-label={zh ? '學生首頁' : 'Student home'}><BrandLogo /></PageLink>
    <nav aria-label={zh ? '學生導覽' : 'Student navigation'}>
      {tabs.map(([tab, chinese, hash]) => <PageLink key={tab} href={hash} aria-current={active === tab ? 'page' : undefined}>{zh ? chinese : tab}</PageLink>)}
    </nav>
    <div className="home-tools">{children}<LanguageSwitch /></div>
  </header>
}
