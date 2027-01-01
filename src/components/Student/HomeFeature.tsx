import { useId, type ReactNode, type Ref } from 'react'
import './home-feature.css'

/** A harbour gull with an open book, framed by the city across the water. */
export function ReadingCompanion({ compact = false }: { compact?: boolean }) {
  return <svg className="home-companion" aria-hidden="true" viewBox={compact ? '20 20 185 180' : '0 0 230 206'} fill="none">
    {!compact && <g>
      <circle cx="152" cy="93" r="66" fill="#ffdc77" opacity=".15" />
      <path fill="#8dc5af" opacity=".34" d="M0 183v-30h11v-37h8v-13h6v13h8v20h9V84h5v-8h4v8h6v31h11v28h35v-31h22V80h13v43h27v-17h9V73l10-16 10 16v48h6V96h14v51h9v36z"/>
      <g stroke="#bce0ce" strokeWidth="2.3" strokeLinecap="round" opacity=".65">
        <path d="M11 189h32m132 0h42m-31 8h16M49 73V58m135-3V39m4 39v9m0 9v12M24 126v5m0 7v4"/>
        <path d="M14 60q6-1 10 5 3-7 10-8m103-36q7 0 10 6 4-7 11-7"/>
      </g>
      <path stroke="#ffda73" strokeWidth="3.5" strokeLinecap="round" d="M66 33l-5-9m17 6V17m-23 26-10-4"/>
    </g>}
    <g stroke="#1d302f" strokeWidth="4.2" strokeLinejoin="round" strokeLinecap="round">
      <path fill="#ecad44" d="M95 168v14l-14 7h23v-17m20-4v14l-12 7h23v-17"/>
      <path fill="#b1cdca" d="M139 148q29 2 55-16l-11 19 13-3q-17 24-52 20z"/>
      <path fill="#fffdf0" d="M70 88c-12-21-4-48 20-54 29-7 45 12 46 36 1 20 5 26 19 36 19 13 27 31 23 44-14 27-56 35-84 21-27-13-34-47-24-83Z"/>
      <path fill="#e8713e" d="M132 88q18-7 28 2t25 2l-7 13 6 9q-19 4-27-6t-23-4Z"/>
      <path fill="#ea7847" d="M69 84q38 14 70-4l6 14q-39 22-79 6Z"/>
      <path fill="#ffbe45" d="m75 67-29 9 23 6q9 0 12-6Z"/>
      <circle cx="93" cy="64" r="4.8" fill="#1d302f" stroke="none"/>
      <path stroke="#f2a67b" strokeWidth="6" d="m101 76 7-2"/>
      <path fill="#f6c445" d="M28 101q25-4 51 12 15-15 48-15l10 48q-25 0-49 15-20-10-48-9z"/>
      <path fill="#fff7d5" d="m33 101 1-8q30-1 44 16 15-18 44-19l2 9q-25 1-45 16-20-15-46-14Z"/>
      <path d="m79 115 9 45"/>
      <path fill="#b1cdca" d="M155 119c-8 8-19 9-31 8-11-1-15 7-10 16 8 17 35 20 51-1"/>
      <path strokeWidth="3" d="M148 146q6-1 10-6m-18 1 8-5"/>
      <path stroke="#a45d2e" strokeWidth="3.5" d="m48 117 14 4m-12 5 16 5"/>
    </g>
  </svg>
}

type Props = {
  headingRef?: Ref<HTMLHeadingElement>
  eyebrow: string
  title: ReactNode
  meta: ReactNode
  description: ReactNode
  label: string
  disabled: boolean
  onOpen: () => void
  actions?: ReactNode
}

export function HomeFeature({ headingRef, eyebrow, title, meta, description, label, disabled, onOpen, actions }: Props) {
  const id = useId()
  return <section className="home-feature" aria-labelledby={id}>
    <div className="home-intro">
      <p id={id + '-intro'}>{eyebrow}</p>
      <h2 ref={headingRef} tabIndex={headingRef ? -1 : undefined} id={id}>{title}</h2>
      {meta && <span className="home-meta">{meta}</span>}
    </div>
    <ReadingCompanion />
    <div className="home-guidance">{description}</div>
    <button type="button" className="home-open" aria-describedby={id + '-intro ' + id} disabled={disabled} onClick={onOpen}>{label}</button>
    {actions && <div className="home-options">{actions}</div>}
  </section>
}

export function PlanCheck() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none"
    stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2"><path d="m4 12 6 6L21 5"/></svg>
}
