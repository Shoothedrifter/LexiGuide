import { levelName, type Action, type Lang, type Reading } from './reading-api'

interface Props {
  reading: Reading
  lang: Lang
  disabled: boolean
  onAction: (action: Action) => void
}
export function ReadingHelp({ reading, lang, disabled, onAction }: Props) {
  const { help } = reading
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const change = (action: Action, label: string) =>
    <button type="button" disabled={disabled} onClick={() => onAction(action)}>{label}</button>
  const name = levelName[help.level][lang]
  if (help.independent) return <aside className="reading-help">
    <strong>{t('Independent check','獨立練習')}</strong>
    <p>{t('Read in English and choose evidence on your own. Switch to guided practice for hints, Chinese or read-aloud. Your report records that choice.',
      '先獨立閱讀英文短文並選句。想取提示、查看中文或聆聽故事時可轉用引導練習，報告會記下這次選擇。')}</p>
    {reading.stage !== 'resolved' && <div className="help-controls">
      {(help.ceiling ?? 4) > 1 && change('use-help', t('Switch to guided practice','轉用引導練習'))}
      {change('skip-check', t('Leave this check','離開獨立練習'))}
    </div>}
  </aside>
  return <aside className="reading-help" aria-label={t('Reading support','閱讀支援')}>
    <div><strong>{t('Reading support','閱讀支援')} · {name}</strong>
      {help.carriedChoice && <p>{t('You chose this level in an earlier practice.',
        '這是你之前練習這項技能時選擇的支援級別。')}</p>}
      {reading.checking && <p>{t('Continuing this check with help.','本題已轉用支援。')}</p>}</div>
    {help.suggestion && <div className="help-offer" role="status">
      <p>{help.suggestion.reason === 'two-successes'
        ? t('You found the evidence first time and explained it twice. Try one step less help?', '你連續兩題首次選對證據並解釋成功。想試少一級支援嗎？')
        : t('Would another level of support help with this question?', '需要多一級支援來試這題嗎？')}</p>
      <div className="help-controls">
        {change('accept', t('Try ', '試用') + levelName[help.suggestion.target][lang])}
        {change('keep', t('Keep my level','保持目前級別'))}
      </div>
    </div>}
    {help.locked ? <p>{t('Your teacher set this level.', '老師已固定這個支援級別。')}</p> :
    <details><summary>{t('Adjust support','調整支援')}</summary>
      <div className="help-controls">
        {help.level > 1 && change('less', t('One level less','減少一級'))}
        {help.level < (help.ceiling ?? 4) && change('more', t('One level more','增加一級'))}
      </div>
    </details>}
    {help.undo && change('undo', t('Return to ', '恢復至') + levelName[help.undo][lang])}
    {reading.checking && reading.stage !== 'resolved' && change('skip-check', t('Leave this check','離開獨立練習'))}
  </aside>
}
