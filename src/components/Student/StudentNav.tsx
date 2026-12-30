import type { ComponentProps, ReactNode } from 'react'
import { BrandLogo } from '../Brand/BrandLogo'
import { navigate } from '../../lib/student-navigation'
import '../GoalSetter/student-home.css'

const tabs = [
  ['Home', '首頁', '#student-home'], ['Read', '閱讀', '#read'], ['Write', '寫作', '#write'],
  ['Words', '詞彙', '#words'], ['Me', '我的', '#me'],
] as const
export type StudentTab = typeof tabs[number][0]

export function PageLink({ href, children, onClick, returnTo, ...props }: ComponentProps<'a'> & { href: string; returnTo?: boolean }) {
  return <a {...props} href={href} onClick={event => {
    onClick?.(event)
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || props.target === '_blank') return
    event.preventDefault()
    if (returnTo && history.state?.studentFrom === href) history.back()
    else navigate(href)
  }}>{children}</a>
}

export function StudentHeader({ active, children, zh = false }: { active: StudentTab; children?: ReactNode; zh?: boolean }) {
  return <header className="student-home student-bar portal-header">
    <PageLink href="#student-home" aria-label={zh ? '學生首頁' : 'Student home'}><BrandLogo /></PageLink>
    <nav aria-label={zh ? '學生導覽' : 'Student navigation'}>
      {tabs.map(([tab, chinese, hash]) => <PageLink key={tab} href={hash} aria-current={active === tab ? 'page' : undefined}>{zh ? chinese : tab}</PageLink>)}
    </nav>
    {children && <div className="home-tools">{children}</div>}
  </header>
}
