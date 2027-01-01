import { useEffect, useState } from 'react'
import type { Translate } from './GameWall'
import { Gull } from './GameIllustrations'

export function GameCatch({ t, letters, take, disabled }: {
  t: Translate; letters: string[]; take: (text: string) => void; disabled: boolean
}) {
  const [lane, steer] = useState(0)
  const [wave, drop] = useState(0)
  const [moving, play] = useState(false)
  const [reduced, reduce] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [message, announce] = useState('')
  useEffect(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => { reduce(preference.matches); play(false) }
    preference.addEventListener('change', update)
    return () => preference.removeEventListener('change', update)
  }, [])
  const here = Math.min(lane, letters.length - 1)
  const falling = wave % letters.length
  const active = moving && !disabled && !reduced
  const move = (direction: number) => steer((here + direction + letters.length) % letters.length)
  const collect = (target: number) => {
    if (disabled) return
    if (!active || target === falling) {
      take(letters[target])
      announce(t('Caught ', '接到了 ') + letters[target])
    } else announce(t('Missed it. Try the next one.', '錯過了，再接下一個。'))
    drop(wave + 1)
  }
  return <div role="group" aria-label={t('Letter catcher', '接字母')} className="game-flow" tabIndex={0} onKeyDown={event => {
    if (event.target !== event.currentTarget || disabled) return
    if (event.key === 'ArrowLeft') move(-1)
    else if (event.key === 'ArrowRight') move(1)
    else if (event.key === 'Enter' || event.key === ' ') collect(here)
    else return
    event.preventDefault()
  }}>
    <p>{active ? t('Move under the falling piece. It lands on its own.', '移到掉下來的方塊下方，等它落下。')
      : t('Tap a piece, or use ← → and Enter on the board. No clock.', '點選方塊，或在遊戲區按 ← → 和 Enter。不限時。')}</p>
    <div className="game-catch" style={{ gridTemplateColumns: 'repeat(' + letters.length + ',minmax(0,1fr))' }}>
      <svg aria-hidden="true" className="game-quay" viewBox="0 0 800 120" preserveAspectRatio="none">
        <path d="M0 26h75v94H0zm100 40h55v54h-55zm75-25h62v79h-62zm86 37h84v42h-84zm106-41h57v83h-57zm79 35h74v48h-74zm101-15h57v63h-57zm81-30h74v93h-74zm100 9h72v84h-72z" fill="#15352f"/>
        <path d="M0 109h800v11H0Z" fill="#39796a"/>
      </svg>
      {letters.map((piece,i) => <div key={piece} className="game-lane">
        {active && i === falling && <b key={wave} aria-hidden="true" onAnimationEnd={() => collect(here)}>{piece}</b>}
        <button disabled={disabled} aria-pressed={i===here} onClick={() => { steer(i); if (!active) collect(i) }}>{piece}</button>
        {i === here && <Gull />}
      </div>)}
    </div>
    <div className="game-row">
      <button disabled={disabled} onClick={() => move(-1)} aria-label={t('Move left', '向左移')}>←</button>
      {!active && <button disabled={disabled} onClick={() => collect(here)}>{t('Catch', '接住')}</button>}
      <button disabled={disabled} onClick={() => move(1)} aria-label={t('Move right', '向右移')}>→</button>
      {!reduced && <label className="game-motion"><input type="checkbox" checked={moving} disabled={disabled}
        onChange={event => {
          play(event.target.checked)
          if (event.target.checked) { drop(0); steer(0); announce('') }
        }} />{t('Falling pieces', '方塊自動落下')}</label>}
      <span role="status">{message}</span>
    </div>
  </div>
}
