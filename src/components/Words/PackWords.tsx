import { useState } from 'react'
import { useLocale } from '../../lib/locale'
import { dayAfter, type WordPack } from '../../lib/word-packs'
import { uiText } from '../../lib/ui-copy'
import { PageLink } from '../Student/StudentNav'
import { WordAudio } from './WordAudio'

function checkedRows(raw: string, pack: WordPack) {
  const words = new Set(pack.cards.map(card => card.term.toLowerCase()))
  const errors: number[] = []
  const entries: { term: string; meaning: string }[] = []
  raw.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return
    const [term, meaning, extra] = line.split(/[=\t]/).map(field => field.trim())
    if (!term || term.length > 60 || !/[a-z]/i.test(term) || !meaning || meaning.length > 240 || extra !== undefined
      || words.has(term.toLowerCase())) errors.push(i + 1)
    else { words.add(term.toLowerCase()); entries.push({ term, meaning }) }
  })
  return { errors, entries }
}

export function PackWords({ pack, busy, save }: {
  pack: WordPack; busy: boolean; save: (change: (list: WordPack[]) => void, target?: string) => Promise<boolean>
}) {
  const { t, lang } = useLocale()
  const copy = uiText(lang)
  const [showZh, setShowZh] = useState(false)
  const [starred, showStarred] = useState(false)
  const [remove, setRemove] = useState('')
  const [raw, setRaw] = useState('')
  const [checked, check] = useState(false)
  const { errors, entries } = checkedRows(raw, pack)
  const base = '#words/' + pack.id
  const find = (list: WordPack[]) => list.find(p => p.id === pack.id)!
  async function add() {
    if (!checked || busy || errors.length || !entries.length) return
    const ok = await save(list => {
      const target = find(list)
      if (checkedRows(raw, target).errors.length) throw Error('Word list changed')
      target.cards.push(...entries.map(row => ({ ...row, id: crypto.randomUUID(), chinese: '', due: dayAfter(), step: 0 })))
    })
    if (ok) { setRaw(''); check(false); showStarred(false) }
  }
  return <section className="pack-words">
    {!pack.cards.length ? <p>{copy('emptyPack')}</p> : <>
      <div className="study-actions">
        <button className="study-link" onClick={() => document.getElementById('pack-batch')?.focus()}>{t('Add a list', '加入詞表')}</button>
        <label><input type="checkbox" checked={showZh} onChange={e => setShowZh(e.target.checked)} /> {t('Show Chinese meanings', '顯示中文詞義')}</label>
        <label><input type="checkbox" checked={starred} onChange={e => showStarred(e.target.checked)} /> {t('Starred only', '只顯示收藏')}</label>
      </div>
      {starred && !pack.cards.some(c => c.starred) && <p>{t('Star a word to see it here.', '收藏詞語後可在這裏查看。')}</p>}
      <ul>{pack.cards.filter(c => !starred || c.starred).map(c => <li key={c.id}>
        <button className="word-star" aria-label={(c.starred ? copy('unstar') : copy('star')) + ' ' + c.term}
          aria-pressed={!!c.starred} disabled={busy} onClick={() => void save(list => {
            const target = find(list).cards.find(item => item.id === c.id)!
            target.starred = !target.starred
          })}>{c.starred ? '★' : '☆'}</button>
        <div><strong lang="en">{c.term}</strong>{showZh && c.chinese && ' · ' + c.chinese}
          <p lang="en">{c.meaning}</p>
          {c.source && <small>{c.source.title} · “{c.source.sentence}”</small>}</div>
        <div className="pack-tools">
          <small>{c.due ? t('Next review · ', '下次溫習 · ') + c.due : copy('firstReview')}</small>
          <div className="study-actions">
            <WordAudio uiLang={lang} sentenceId={c.source?.sentenceId} text={c.term} label={t('Hear ', '聆聽') + c.term} />
            <PageLink href={base + '/edit/' + c.id} aria-label={t('Edit ', '編輯 ') + c.term}>{t('Edit', '編輯')}</PageLink>
            <button className="study-link" disabled={busy} aria-label={t('Delete ', '刪除 ') + c.term} onClick={() => setRemove(c.id)}>{t('Delete', '刪除')}</button>
          </div>
        </div>
        {remove === c.id && <div className="study-actions">
          <p>{t('Remove “' + c.term + '” and its review history?', '刪除「' + c.term + '」及其溫習紀錄？')}</p>
          <button disabled={busy} onClick={() => void save(list => {
            const target = find(list)
            target.cards = target.cards.filter(item => item.id !== c.id)
          })}>{t('Confirm removal', '確認刪除')}</button>
          <button onClick={() => setRemove('')}>{copy('cancel')}</button></div>}
      </li>)}</ul>
    </>}
    <div className="study-actions"><h2>{t('Add words', '加入詞語')}</h2><PageLink href={base + '/add'}>{copy('addWord')}</PageLink></div>
    <div><label htmlFor="pack-batch">{t('Word list', '詞表')}</label>
      <textarea id="pack-batch" aria-describedby="word-list-help" rows={4} maxLength={24000} value={raw} placeholder="rain = Falling water"
        onChange={e => { setRaw(e.target.value); check(false) }} /></div>
    <p id="word-list-help">{t('One word per line. Separate each word and meaning with = or a tab.', '每行一詞。用 = 或定位字元隔開英文詞語和詞義。')}</p>
    {checked && (errors.length ? <p role="alert">{t('Duplicate or invalid rows · ', '重複或無效的行數 · ') + errors.join(', ')}</p>
      : <ol>{entries.map(e => <li key={e.term}>{e.term} · {e.meaning}</li>)}</ol>)}
    <div className="study-actions">
      <button disabled={busy || !raw.trim()} onClick={() => check(true)}>{t('Check words', '校對詞表')}</button>
      {checked && !errors.length && !!entries.length && <button className="study-primary" disabled={busy}
        onClick={() => void add()}>{t('Add checked words', '加入已校對的詞語')}</button>}
    </div>
  </section>
}
