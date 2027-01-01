import { useEffect, useState, type ReactNode } from 'react'
import type { Translate } from './GameWall'
import { games } from '../../lib/game-catalog'
import { Skyline } from './GameIllustrations'

const chapters = [
  ['One dark window', '一扇黑窗', 'Every night the pier clock shone across the water. Tonight it was dark. Lin found a tiny paper boat at the gate.', '碼頭的鐘每晚都照亮海面，今晚卻一片漆黑。阿蓮在閘口發現一隻小紙船。'],
  ['The paper fish', '紙魚', 'Inside the boat lay a silver paper fish. A line on its tail read, “Look where the boats sleep.”', '船裡躺着一條銀色紙魚。魚尾寫着：「去找小船睡覺的地方。」'],
  ['Under the jetty', '在棧橋下', 'Lin heard a tap under the jetty. A rope was knocking a little tin cup against a post.', '阿蓮聽到棧橋下有敲打聲。繩子繫着一隻小鐵杯，輕輕碰着柱子。'],
  ['A scrap of blue', '藍紙碎片', 'The cup held a blue ticket. Lin knew the drawing on it. It was the old cinema by the market.', '杯裡有張藍票，票上的圖案很眼熟。那是街市旁的舊戲院。'],
  ['A quiet show', '無聲的電影', 'The screen showed a row of houses. One by one their windows lit up. Then a hand covered the moon.', '銀幕上出現一排房子，窗戶逐一亮起。接着一隻手遮住了月亮。'],
  ['The shadow', '影子', 'Lin looked up. The hand was a shadow cast by a boy holding a lantern. It was her little brother!', '阿蓮抬頭一看，手影來自一個提燈籠的男孩。原來是她弟弟！'],
  ['A light to share', '一盞燈', 'He gave Lin the lantern. “The clock is being fixed,” he said. “Will you help me guide the boats?”', '他把燈籠交給阿蓮，說：「大鐘在維修。你能幫我為小船引路嗎？」'],
  ['Home again', '回家了', 'They set their lanterns by the pier. A ferry sounded its horn. The dark window was full of warm faces.', '他們把燈籠放在碼頭邊。渡輪鳴笛，黑窗裡映出一張張親切的臉。'],
] as const

export function Listen({ text, t }: { text: string; t: Translate }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
    return () => window.speechSynthesis?.cancel()
  }, [text])
  const speak = () => {
    const engine = window.speechSynthesis
    const voice = engine?.getVoices().find(v => v.localService && /^en(-|$)/i.test(v.lang))
    if (!voice || typeof SpeechSynthesisUtterance !== 'function') return setFailed(true)
    engine.cancel()
    const line = new SpeechSynthesisUtterance(text)
    line.voice = voice
    line.lang = voice.lang
    line.rate = .88
    line.onerror = event => { if (!['interrupted', 'canceled'].includes(event.error)) setFailed(true) }
    try { engine.speak(line) } catch { setFailed(true) }
  }
  return <>
    <button onClick={speak}><span aria-hidden="true">▷ </span>{t('Listen', '聽讀')}</button>
    {failed && <span role="status">{t('Local voice unavailable. Read the text instead.', '未能使用裝置語音，請閱讀文字。')}</span>}
  </>
}

export function GameHarbour({ t, completed, children }: { t: Translate; completed: number; children: ReactNode }) {
  const [chapter, read] = useState(0)
  const [roof, place] = useState('none')
  const [title, titleZh, line, lineZh] = chapters[chapter]
  return <section className="game-harbour game-flow" aria-label={t('My harbour', '我的港灣')}>
    <h2>{t('Your lights bring back the harbour', '點亮你的港灣')}</h2>
    <p>{t('Each different game you finish lights one building.', '每完成一款不同的遊戲就會點亮一座大樓。')} {completed} / {games.length}</p>
    <Skyline lights={completed} roof={roof} />
    <progress max={games.length} value={completed} aria-label={t('Games finished', '完成的遊戲')} />
    <div className="game-split">
      <div className="game-flow">
        <h3>{t('Why did the clock go dark?', '大鐘為何熄了燈？')}</h3>
        <div className="game-row game-chapters">
          {chapters.map(([name], i) => <button key={name} aria-label={t('Chapter ', '第 ') + (i + 1) + t('', ' 章')}
            aria-pressed={i === chapter} onClick={() => read(i)}>{i+1}</button>)}
        </div>
        <article className="game-paper game-flow" aria-live="polite">
          <h3>{t(title, titleZh)}</h3>
          <p lang="en">{line}</p>
          <p lang="zh-Hant">{lineZh}</p>
          <Listen key={chapter} text={line} t={t}/>
        </article>
      </div>
      <div className="game-flow">
        <h3>{t('Make it yours', '裝飾你的港灣')}</h3>
        {children}
        <p>{t('Pier roof · for this visit', '碼頭屋頂・只在本頁顯示')}</p>
        <div className="game-row">
          {[['none','Nothing','不裝飾'],['flag','Flag','旗幟'],['lantern','Lantern','燈籠']].map(([id, en, zh]) =>
            <button key={id} aria-pressed={roof === id} onClick={() => place(id)}>{t(en,zh)}</button>)}
        </div>
      </div>
    </div>
  </section>
}
