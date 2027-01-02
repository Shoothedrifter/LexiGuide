import { levelName, type Lang, type Level } from '../EvidenceReading/reading-api'

export type CoachCard = {
  skill: 'explicit-evidence' | 'inference' | 'context-meaning'
  source: 'choice' | 'default' | 'teacher'
  level: Level
  readings: number
  firstTries: number
  withoutHints: number
  hints: number
  nextStep: 'explain' | 'short-step' | 'find-clue' | 'read-around' | 'connect-clues' | null
}

export function ReadingCoach({ cards, lang }: { cards: CoachCard[]; lang: Lang }) {
  if (!cards.length) return null
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const skills = {
    'explicit-evidence': t('Finding evidence', '尋找證據'),
    'context-meaning': t('Words in context', '語境詞義'),
    inference: t('Inference', '推斷'),
  }
  const sources = {
    choice: t('Your choice', '你的選擇'),
    default: t('Starting level', '起始級別'),
    teacher: t('Teacher setting', '老師設定'),
  }
  const steps = {
    explain: t('How would you explain your clue in your own words?', '你會怎樣用自己的話解釋這個線索？'),
    'short-step': t('Start small. Which one word in the question would you look for?', '先試一小步。你會先找題目中的哪一個詞？'),
    'find-clue': t('Which words in the story match the question?', '文中哪些詞語與題目有關？'),
    'read-around': t('What clue can you find just before or after the word?', '這個詞語的前後有甚麼線索？'),
    'connect-clues': t('Which two clues could you put together?', '哪兩個線索可以連起來想？'),
  }

  return <details className="reading-coach" onToggle={event => {
    const section = event.currentTarget
    if (!section.open) return
    // RoleLayout measures the fixed bottom navigation and reports zero for a side rail.
    const navHeight = parseFloat(getComputedStyle(section).getPropertyValue('--role-bottom-clearance'))
    if (!navHeight) return
    const { top, bottom } = section.getBoundingClientRect()
    const hidden = bottom - (window.innerHeight - navHeight)
    // Reveal only the covered portion. Keep the heading on screen for advice taller than the viewport.
    const distance = Math.min(Math.ceil(hidden), Math.floor(top))
    if (distance > 0) window.scrollBy({ top: distance, behavior: 'instant' })
  }}>
    <summary>{t('How I’m reading', '我的閱讀方法')}</summary>
    <p>{t('Each skill shows up to three recent texts. New practice uses the level below. Classwork and independent checks have their own limits.',
      '每項技能最多顯示最近三篇的記錄。新練習會沿用以下支援級別，課業和獨立練習另有限制。')}</p>
    {cards.map(card => <section key={card.skill} className="coach-skill">
      <h3>{skills[card.skill]}</h3>
      <span>{sources[card.source]} · {levelName[card.level][lang]}</span>
      <p>{t('Correct on the first try without hints', '未見提示而首次選對')} · {card.withoutHints} / {card.firstTries}</p>
      <p>{t('Texts', '文章')} · {card.readings}　{t('Hints requested', '主動取用提示')} · {card.hints}</p>
      {card.nextStep && <p className="coach-question">{steps[card.nextStep]}</p>}
    </section>)}
  </details>
}
