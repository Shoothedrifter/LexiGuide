import { useState } from 'react'
import type { Copy, Lang } from '../EvidenceReading/reading-api'

type Count = { questions: number; withHelp: number }
type Period = Partial<Record<string, Count>>
export type Skills = { current: Period; previous: Period }
type Props = { lang: Lang; skills?: Skills }

const reading = ['explicit-evidence', 'context-meaning', 'inference'] as const
const names = {
  'explicit-evidence': ['Finding facts', '找出事實'],
  'context-meaning': ['Working out words', '推敲詞義'],
  inference: ['Reading between the lines', '理解言外之意'],
  long: ['Reading long words', '讀出長詞'],
  writing: ['Writing ideas down', '寫下想法'],
} as const

const fraction = (count: Count) => count.withHelp + ' / ' + count.questions

function Comparison({ now, prior }: { now: Count; prior?: Count }) {
  return <span className="family-track" aria-hidden="true">
    <span style={{ width: 100 * now.withHelp / now.questions + '%' }} />
    {!!prior?.questions && <i style={{ left: 100 * prior.withHelp / prior.questions + '%' }} />}
  </span>
}

export function FamilyFocus({ lang, skills }: Props) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const [expanded, setExpanded] = useState<string | null>()
  const guides = {
    'explicit-evidence': [
      t('A question asks where something happened. Which sentence names the place?', '問題問事情在哪裏發生。哪一句提到地點？'),
      t('Pick one word from the question. Find it in the story and read the whole line together.',
        '從問題選一個關鍵詞，在故事中找出來，再一起讀完整句子。'),
    ],
    'context-meaning': [
      t('“The bag was bulky. It barely fitted through the door.” What might bulky mean?',
        '「袋子很 bulky，差點過不了門口。」bulky 可能是甚麼意思？'),
      t('Cover the word. Read one sentence on each side and try a word that fits.',
        '蓋住生字，讀一讀它前後的句子，再試填一個說得通的詞。'),
    ],
    inference: [
      t('“Kit spotted the missing keys and let out a long breath.” How might Kit feel now?',
        '「Kit 找回失去的鑰匙，長長地呼了一口氣。」Kit 可能有甚麼感覺？'),
      t('Ask what changed and which words show it. Take turns explaining your guesses.',
        '問問有甚麼改變，哪些字眼顯示這個變化。輪流說說為甚麼這樣猜。'),
    ],
  }
  const ranked = [...reading].sort((a, b) => (skills?.current[b]?.withHelp ?? -1) - (skills?.current[a]?.withHelp ?? -1))
  return <section className="family-focus family-card" tabIndex={-1}>
    <div className="family-title">
      <h3>{t('What to work on now', '這週的練習重點')}</h3>
      <span>{t('Shared reading · last 7 days', '已分享閱讀 · 最近七天')}</span>
    </div>
    {ranked.map((id, i) => {
      const count = skills?.current[id]
      const open = expanded === undefined ? i === 0 : expanded === id
      return <details key={id} open={open}>
        <summary onClick={event => { event.preventDefault(); setExpanded(open ? null : id) }}>
          <b aria-hidden="true">{i + 1}</b>
          <span><strong>{names[id][lang === 'en' ? 0 : 1]}</strong><small>{count?.questions
            ? t('Hint, retry or skip', '曾用提示、重試或略過') + ' · ' + fraction(count)
            : t('Practice idea · no shared records', '練習建議 · 未有分享記錄')}</small></span>
        </summary>
        <div className="family-example">
          <div><strong>{t('For example', '舉個例子')}</strong><p>{guides[id][0]}</p></div>
          <div><strong>{t('Try this together', '一起試試')}</strong><p>{guides[id][1]}</p></div>
        </div>
      </details>
    })}
  </section>
}

export function FamilyProgress({ lang, skills, coverage, change, versions }: Props & {
  coverage: { assignments: number; previousAssignments: number; questions: number }
  change?: Copy | null; versions: number
}) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const comparable = reading.some(id => skills?.current[id]?.questions && skills.previous[id]?.questions)
  return <section className="family-progress family-card" tabIndex={-1}>
    <div className="family-title"><h3>{t('Progress this week', '本週進度')}</h3></div>
    <div className="family-figures">
      <div><strong>{coverage.assignments}</strong>{t('Shared assignments', '已分享作業')}</div>
      <div><strong>{versions}</strong>{t('Shared versions', '分享版本數')}</div>
      <div><strong>{coverage.questions || '—'}</strong>{t('Questions recorded', '有記錄的題目')}</div>
      <div><strong>{coverage.previousAssignments || '—'}</strong>{t('Assignments last week', '前七天的作業')}</div>
    </div>
    <div className="family-trends">
      <div>
        <h4>{t('Five skills', '五項技能')}</h4>
        <p>{t('Questions with a hint, retry or skip', '曾用提示、重試或略過的題數')}</p>
        <ul>{([...reading, 'long', 'writing'] as const).map(id => {
          const now = skills?.current[id]
          const prior = skills?.previous[id]
          return <li key={id}>
            <span>{names[id][lang === 'en' ? 0 : 1]}</span>
            {now?.questions ? <div>
              <Comparison now={now} prior={prior} />
              <strong>{fraction(now)}</strong>
              {!!prior?.questions && <small>{t('Previous 7 days', '前七天')} · {fraction(prior)}</small>}
            </div> : <span>{t('No shared records', '未有分享記錄')}</span>}
          </li>
        })}</ul>
      </div>
      <div className="family-summary">
        <h4>{t('How to read these numbers', '怎樣看這些數字')}</h4>
        <p>{change?.[lang] ?? t('No earlier shared work to compare.', '未有上週分享的作業可供比較。')}</p>
        {!coverage.questions && <p>{t('There are too few shared records to identify a difficulty.', '暫無足夠分享記錄指出具體困難。')}</p>}
        {comparable && <p>{t('The bar shows this week’s share of questions. The mark shows the previous seven days.',
          '色條顯示本週佔全部題目的比例，刻度是前七天的比例。')}</p>}
        <p>{t('Each reading counts once. Asking for help is part of practice. These counts do not measure accuracy.',
          '每份閱讀作業只計一次。求助是練習的一部分，這些數字並不代表答對率。')}</p>
        <p>{t('The reading report has no separate measures for reading long words or writing. A full term needs more evidence.',
          '閱讀週報未有長詞朗讀和寫作的獨立記錄。現有資料亦不足以反映整學期的變化。')}</p>
      </div>
    </div>
  </section>
}
