import { useLocale } from '../../lib/locale'

export function LanguageSwitch() {
  const { lang, setLang } = useLocale()
  const next = lang === 'zh' ? 'en' : 'zh'
  return <button type="button" className="language-switch" lang={next === 'zh' ? 'zh-Hant' : 'en'}
    onClick={() => setLang(next)}>{next === 'zh' ? '繁中' : 'English'}</button>
}
