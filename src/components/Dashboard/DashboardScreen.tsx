/**
 * 进度仪表盘（specs §3 F4）
 * MVP：纯 CSS/SVG 静态图表（无动画依赖，Recharts 留待正式版）
 * 展示：会话数、streak、信心趋势、目标日志、近期反思、技能分布
 */

import type { ReactNode } from 'react'
import { computeDashboard } from '../../lib/store'
import { GOAL_OPTIONS } from '../../lib/tasks'

interface Props {
  studentId: string
  sections: ReactNode
  readingProgress: ReactNode
  onBack: () => void
}

export function DashboardScreen({ studentId, onBack, sections, readingProgress }: Props) {
  const stats = computeDashboard(studentId)

  // 信心趋势：简单 SVG 折线（静态）
  const trend = stats.confidenceTrend
  const hasTrend = trend.length >= 2
  const W = 320
  const H = 120
  const PAD = 12
  const points = hasTrend
    ? trend.map((d, i) => {
        const x = PAD + (i / (trend.length - 1)) * (W - 2 * PAD)
        const y = H - PAD - ((d.value - 1) / 4) * (H - 2 * PAD)
        return `${x},${y}`
      })
    : []

  return (
    <div className="screen">
      <div className="topbar">
        <h2 style={{ margin: 0 }}>📊 My Progress</h2>
        <button type="button" className="btn-secondary" onClick={onBack}>
          ← Back
        </button>
      </div>

      {sections}
      {readingProgress}

      {/* 概览 */}
      <div className="card">
        <p style={{ margin: 0, fontSize: '1.15rem' }}>
          <strong>Guided sessions completed: {stats.sessionsCompleted}</strong>
        </p>
        <p style={{ margin: '0.4rem 0 0' }}>
          Learning streak: <strong>{stats.streakDays} day{stats.streakDays === 1 ? '' : 's'}</strong>
        </p>
      </div>

      {/* 信心趋势 */}
      <div className="card">
        <h3 style={{ marginTop: 0 }}>My confidence over time</h3>
        {hasTrend ? (
          <svg
            width="100%"
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label={`Confidence trend over ${trend.length} sessions, from ${trend[0].value} to ${trend[trend.length - 1].value}`}
          >
            {[1, 2, 3, 4, 5].map((v) => {
              const y = H - PAD - ((v - 1) / 4) * (H - 2 * PAD)
              return (
                <line key={v} x1={PAD} x2={W - PAD} y1={y} y2={y} stroke="var(--muted)" strokeWidth="1" />
              )
            })}
            <polyline
              points={points.join(' ')}
              fill="none"
              stroke="var(--primary)"
              strokeWidth="3"
            />
            {points.map((p, i) => {
              const [x, y] = p.split(',')
              return <circle key={i} cx={x} cy={y} r="5" fill="var(--primary)" />
            })}
          </svg>
        ) : (
          <p style={{ margin: 0, opacity: 0.75 }}>
            Finish 2 sessions to see your confidence trend.
          </p>
        )}
      </div>

      {/* 技能分布 */}
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Skills in guided sessions</h3>
        <div className="form-stack" style={{ gap: '0.7rem' }}>
          {GOAL_OPTIONS.map((g) => {
            const n = stats.skillCounts[g.type]
            const max = Math.max(1, ...Object.values(stats.skillCounts))
            return (
              <div key={g.type}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{g.emoji} {g.label}</span>
                  <strong>{n}</strong>
                </div>
                <div className="progress-static" style={{ marginTop: '0.25rem' }}>
                  <div style={{ width: `${(n / max) * 100}%` }} />
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* 近期反思 */}
      <div className="card">
        <h3 style={{ marginTop: 0 }}>My recent reflections</h3>
        {stats.recentReflections.length === 0 ? (
          <p style={{ margin: 0, opacity: 0.75 }}>Your reflections will appear here.</p>
        ) : (
          <ul style={{ margin: 0, paddingLeft: '1.2rem' }}>
            {stats.recentReflections.map((r, i) => (
              <li key={i} style={{ marginBottom: '0.5rem' }}>
                <span style={{ opacity: 0.75 }}>{r.question}</span>
                <br />
                “{r.response}”
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
