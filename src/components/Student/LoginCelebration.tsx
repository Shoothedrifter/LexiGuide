import type { CSSProperties } from 'react'
import { useLocale } from '../../lib/locale'
import './login-celebration.css'

const colours = ['#f8bf32', '#f47736', '#43bda7', '#e86185', '#8695f6', '#f5a926']

// Stagger the pieces across the viewport without changing their paths on re-render.
const ribbons = Array.from({ length: 56 }, (_, i) => ({
  left: ((i * 37) % 56 + .5) * 100 / 56 + '%',
  backgroundColor: colours[i % colours.length],
  '--delay': (i * 137) % 580 + 'ms',
  '--fall': 1850 + (i * 229) % 840 + 'ms',
  '--drift': (i * 73) % 143 - 71 + 'px',
  '--spin': (i % 2 ? 1 : -1) * (370 + i * 53 % 485) + 'deg',
} as CSSProperties))

export function LoginCelebration() {
  const { t } = useLocale()
  return <div className="login-celebration">
    <div className="login-confetti" aria-hidden="true">
      {ribbons.map((style, i) => <i key={i} style={style} />)}
    </div>
    <div className="login-success" role="status">
      <span aria-hidden="true">🎉</span>
      {t('Logged in successfully!', '登入成功！')}
      <span aria-hidden="true">🎉</span>
    </div>
  </div>
}
