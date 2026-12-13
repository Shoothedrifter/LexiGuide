/**
 * 欢迎屏：specs §5 线框 —— 3 按钮（Start / My Progress / Settings）
 * 首次使用先建学生档案（测试账号）
 */

import { useState } from 'react'

interface Props {
  busy?: boolean
  studentName: string | null
  hasData: boolean
  onStart: () => void
  onMaterials?: () => void
  onProgress: () => void
  onSettings: () => void
  onEnsureStudent: (name: string, grade: string) => void
}

const GRADES = ['Form 1', 'Form 2', 'Form 3', 'Form 4', 'Form 5', 'Form 6']

export function WelcomeScreen({
  studentName, hasData, onStart, onMaterials, onProgress, onSettings, onEnsureStudent, busy = false,
}: Props) {
  const [name, setName] = useState('')
  const [grade, setGrade] = useState('Form 3')

  // 首次：建档案（测试账号，原型阶段不收集真实未成年数据）
  if (!studentName) {
    return (
      <div className="screen" style={{ justifyContent: 'center' }}>
        <div className="card form-stack screen-panel">
          <h1>Hi! 👋</h1>
          <p>Let&apos;s set up your profile first.</p>
          <div>
            <label htmlFor="name" style={{ display: 'block', marginBottom: '0.3rem', fontWeight: 'bold' }}>
              Your first name
            </label>
            <input
              id="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Alex"
              maxLength={30}
            />
          </div>
          <div>
            <label htmlFor="grade" style={{ display: 'block', marginBottom: '0.3rem', fontWeight: 'bold' }}>
              Your form
            </label>
            <select id="grade" value={grade} onChange={(e) => setGrade(e.target.value)}>
              {GRADES.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className="btn-primary"
            disabled={busy || !name.trim()}
            onClick={() => onEnsureStudent(name.trim(), grade)}
          >
            Continue
          </button>
          {onMaterials && (
            <button type="button" className="btn-secondary" disabled={busy} onClick={onMaterials}>
              Use my schoolwork
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="screen" style={{ justifyContent: 'center' }}>
      <div className="card form-stack screen-panel">
        <h1>Hi {studentName}! 👋</h1>
        <p>Ready to learn?</p>
        <button type="button" className="btn-primary" disabled={busy} onClick={onStart} style={{ minHeight: 56 }}>
          Start Session
        </button>
        {onMaterials && (
          <button type="button" className="btn-secondary" disabled={busy} onClick={onMaterials}>
            Use my schoolwork
          </button>
        )}
        <button type="button" className="btn-secondary" onClick={onProgress} disabled={busy || !hasData}>
          My Progress 📊
        </button>
        <button type="button" className="btn-secondary" disabled={busy} onClick={onSettings}>
          Settings ⚙️
        </button>
      </div>
    </div>
  )
}
