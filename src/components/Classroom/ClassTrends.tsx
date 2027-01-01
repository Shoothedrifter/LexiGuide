import type { ReactNode } from 'react'
import type { Lang } from '../EvidenceReading/reading-api'

export type Period = 'week' | 'term' | 'year'
export type Translate = (en: string, zh: string) => string
export type Skills = Record<string, { num: number; den: number; hints: number; offers: number; clarifications: number }>
export type Trends = {
  coverage: { start: string; end: string; from: string | null; to: string | null; previousStart: string; previousEnd: string }
  counts: { learners: number; sample: number; started: number; completed: number; completedEarlierStarts: number }
  skills: Skills; previousSkills: Skills
}
export const skillNames = {
  'explicit-evidence': { en: 'Finding evidence', zh: '尋找證據' },
  'context-meaning': { en: 'Words in context', zh: '語境詞義' },
  inference: { en: 'Inference', zh: '推斷' },
}
export type Skill = keyof typeof skillNames

export function ReadingScores({ lang, skills, previousSkills }: Pick<Trends, 'skills' | 'previousSkills'> & { lang: Lang }) {
  const t: Translate = (en, zh) => lang === 'en' ? en : zh
  const ratio = (score?: Skills[string]) => score?.den ? score.num + ' / ' + score.den : t('No valid sample', '無有效樣本')
  const visible = (Object.keys(skillNames) as Skill[]).filter(skill => skills[skill] || previousSkills[skill])
  if (!visible.length) return <p>{t('No valid sample', '無有效樣本')}</p>
  return <div className="teacher-scores">
    {visible.map(skill => <div key={skill}>
      <strong>{skillNames[skill][lang]}</strong>
      <p>{t('This period', '本期')} · <b>{ratio(skills[skill])}</b></p>
      <p>{t('Previous', '上期')} · {ratio(previousSkills[skill])}</p>
      {skills[skill] && <small>{t('Hints', '主動提示')} {skills[skill].hints} · {t('Previews', '自動預覽')} {skills[skill].offers}
        {' · '}{t('Clarifications', '提問')} {skills[skill].clarifications}</small>}
    </div>)}
  </div>
}

export function ClassTrends({ lang, data, compact, children }: { lang: Lang; data: Trends; compact?: boolean; children?: ReactNode }) {
  const t: Translate = (en, zh) => lang === 'en' ? en : zh
  const { counts, coverage } = data
  return <section className="teacher-trends">
    <p>{coverage.start} – {coverage.end} · {t('Hong Kong', '香港時間')}</p>
    {compact ? <ul className="teacher-period-metrics">
      <li><strong>{counts.sample} / {counts.learners}</strong>{t('Learners with a first choice', '有首次選句的學生')}</li>
      <li><strong>{counts.started}</strong>{t('Tasks started', '已開始任務')}</li>
      <li><strong>{counts.completed}</strong>{t('Of these, completed', '其中已完成')}</li>
    </ul> : <>
    <p>{t('Records available', '實際記錄日期')} · {coverage.from ? coverage.from + ' – ' + coverage.to
      : t('No records in this period', '本期未有記錄')}</p>
    <p>{t('Learners with a first choice', '有首次選句的學生')} · {counts.sample} / {counts.learners}
      {'　'}{t('Tasks completed / started', '已完成／已開始任務')} · {counts.started
        ? counts.completed + ' / ' + counts.started : t('No valid sample', '無有效樣本')}</p>
    </>}
    {counts.completedEarlierStarts > 0 && <p>{t('Earlier tasks completed this period', '本期完成的早前任務')}
      {' · '}{counts.completedEarlierStarts}</p>}
    {children}
    <details>
      <summary>{t('Practice by skill', '各項技能練習')}</summary>
      {compact && <p>{t('Records available', '實際記錄日期')} · {coverage.from ? coverage.from + ' – ' + coverage.to
        : t('No records in this period', '本期未有記錄')}</p>}
      <p>{t('Correct first choices without help / questions attempted. Counts combine all learners.',
        '未用提示並首次選對的題數／已作答題數。合併全班題數計算。')}</p>
      <p>{t('Previous period', '上期')} · {coverage.previousStart} – {coverage.previousEnd}</p>
      <ReadingScores lang={lang} skills={data.skills} previousSkills={data.previousSkills} />
    </details>
  </section>
}
