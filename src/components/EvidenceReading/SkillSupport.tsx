import { useState } from 'react'
import { apiRequest, levelName, type Lang, type Level } from './reading-api'

type Skill = 'explicit-evidence' | 'context-meaning' | 'inference'
interface Setting { decision: 'default' | 'accept' | 'keep' | 'undo' | 'less' | 'more'; skill: Skill; level: Level; lockedLevel: Level | null; streak: number; version: number }

export function SkillSupport({ learner, lang }: { learner: string; lang: Lang }) {
  const [items, setItems] = useState<Setting[]>([])
  const [busy, setBusy] = useState(false)
  const [conflict, setConflict] = useState(false)
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const url = '/api/pilot/learners/' + encodeURIComponent(learner) + '/support'
  const names = {
    'explicit-evidence': t('Finding evidence','尋找證據'),
    'context-meaning': t('Words in context','語境詞義'),
    inference: t('Inference','推斷'),
  }
  const decisions = {
    default: t('Starting level','起始級別'), accept: t('Accepted a suggestion','接受建議'),
    keep: t('Kept the level','保留原級別'), undo: t('Undid a change','撤銷更改'),
    less: t('Chose less support','選擇減少支援'), more: t('Chose more support','選擇增加支援'),
  }
  async function update(row?: Setting, level?: number | null) {
    setBusy(true)
    setConflict(false)
    try {
      if (row) await apiRequest(url + '/' + row.skill, { expectedVersion: row.version, level }, undefined, { method: 'PUT' })
      setItems(await apiRequest<Setting[]>(url))
    } catch {
      setConflict(true)
      setItems(await apiRequest<Setting[]>(url).catch(() => []))
    } finally { setBusy(false) }
  }
  return <details className="skill-panel" onToggle={event => { if (event.currentTarget.open) void update() }}>
    <summary>{t('Support by skill', '各項技能支援')}</summary>
    <p>{t('The assignment limit and independent check rules still apply.', '作業上限及獨立練習規則仍然生效。')}</p>
    {conflict && <p role="alert">{t('Settings changed or access expired. Check the latest level.', '設定已更改或權限已失效，請核對最新級別。')}</p>}
    {items.map(row => <div className="pilot-row" key={row.skill}>
      <div><strong>{names[row.skill]}</strong>
        <p>{t('Learner level', '學生級別')} · {levelName[row.level][lang]}　{t('Consecutive successes','連續達標')} · {row.streak}</p><p>{decisions[row.decision]}</p></div>
      <label>{t('Teacher setting', '教師設定')} · {names[row.skill]}
        <select disabled={busy} value={row.lockedLevel ?? ''} onChange={event => void update(row, Number(event.target.value) || null)}>
          <option value="">{t('Let learner choose','由學生選擇')}</option>
          {([1, 2, 3, 4] as Level[]).map(n => <option key={n} value={n}>{levelName[n][lang]}</option>)}
        </select>
      </label>
    </div>)}
  </details>
}
