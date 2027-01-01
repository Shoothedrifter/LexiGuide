import { HelpAudio } from '../Settings/HelpAudio'

interface Props { uiLang?: 'en' | 'zh'; text: string; lang?: 'en' | 'zh-HK'; label: string; sentenceId?: string }
export function WordAudio({ text, lang = 'en', label, uiLang = 'en', sentenceId }: Props) {
  return <HelpAudio lang={uiLang} speechLang={lang} label={label} text={text} id={sentenceId ?? 'word-' + text} />
}
