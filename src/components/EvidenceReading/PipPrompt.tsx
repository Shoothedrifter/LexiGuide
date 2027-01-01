import type { PauseChoice, PipAction } from '../../lib/pip-policy'
import type { Lang } from './reading-api'
import './pip-prompt.css'

interface Props {
  lang: Lang
  action: PipAction | null
  onChoice: (choice: PauseChoice) => void
}

export function PipPrompt({ lang, action, onChoice }: Props) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const offer = action === 'hint' ? t('Show me a hint', '給我提示')
    : action === 'frame' ? t('Show me a sentence frame', '顯示句式支架')
    : t('Show me the steps', '顯示步驟說明')
  const thinking = t("I'm just thinking", '我在想')
  const question = t('Would you like help?', '需要幫忙嗎？')
  return <>
    <span role="status" aria-atomic="true" className="visually-hidden">
      {action && ['Pip', question, offer, thinking].join(' · ')}
    </span>
    {action && <section className="pip-prompt" aria-label="Pip">
      <p>
        <svg aria-hidden="true" viewBox="0 0 52 46" width="44" height="40">
          <circle cx="22" cy="23" r="22" fill="#dce9df" />
          <path d="M8 38Q15 35 14 23C12 6 35 4 36 20Q37 26 29 28L30 43Q18 47 8 38Z"
            fill="#fffdf7" stroke="currentColor" strokeWidth="1.6" />
          <path d="M24 21C24 15 34 14 36 20L44 23C54 20 54 32 44 28L34 24C30 28 24 26 24 21Z" fill="#1f302e" />
          <circle cx="29" cy="20" r="2" fill="#ffce65" />
        </svg>
        <strong>Pip</strong> {question}
      </p>
      <div>
        <button type="button" onClick={() => onChoice('help')}>{offer}</button>
        <button type="button" onClick={() => onChoice('thinking')}>{thinking}</button>
      </div>
    </section>}
  </>
}
