import { useState } from 'react'
import type { Lang } from '../EvidenceReading/reading-api'
import { HelpAudio } from '../Settings/HelpAudio'

const icons = [
  'M12 21 3.5 12A5.7 5.7 0 0 1 12 4.5 5.7 5.7 0 0 1 20.5 12Z',
  'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  'm4 16-1 5 5-1L21 7l-4-4Zm10-10 4 4',
  'M3 4h18v13H9l-5 4v-4H3Z',
  'M6 3v18l14-9Z',
  'M5 3h14v18l-7-5-7 5Z',
]

export function FamilyTips({ lang, messages }: { lang: Lang; messages: boolean }) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const [index, select] = useState(0)
  const guides = [
    {
      title: t('Homework ends in tears', '做功課做到喊'),
      why: t('A whole page can feel like too much after a long day. A clear stopping point can make it easier to try.',
        '放學後已經很累，一整頁功課看起來可能太多。先約好做到哪裏便休息。'),
      steps: [
        t('Put the pencil down and take a short break together.', '先放下筆，一起休息一會。'),
        t('Let your child choose one small part to try when ready.', '等孩子準備好，讓孩子選一小部分試做。'),
        t('Mark where you stopped and tell the teacher what was manageable.', '在停下的地方做個記號，告訴老師這次能完成多少。'),
      ],
      say: '做到呢度已經好好，我哋休息一陣先。', en: 'You’ve worked hard to get here. Let’s take a break.',
      avoid: t('Keeping a tired child at the desk to finish every question.', '孩子已經很累，仍要求一次做完所有題目。'),
      ask: t('Which part should we do first on a tiring evening?', '如果晚上很累，可以先完成哪一部分？'),
    },
    {
      title: t('Reading is slow or avoided', '閱讀很慢或不願讀'),
      why: t('Working out each word can make it hard to follow the story. Sharing the reading leaves room to talk.',
        '逐個字讀出來很費力，容易忘記故事的內容。輪流讀，就能留點心思談談故事。'),
      steps: [
        t('Choose a short paragraph from a favourite story.', '從喜歡的故事中挑一小段。'),
        t('Read the first line aloud. Offer to take turns on the next lines.', '你先朗讀第一句，再邀請孩子輪流讀。'),
        t('Pause to ask what happened. Accept an answer in Cantonese.', '停下來問問發生了甚麼事，用廣東話回答也可以。'),
      ],
      say: '我讀頭一句，你揀一句同我一齊讀，好唔好？', en: 'I’ll read the first line. Shall we read one together?',
      avoid: t('Timing each line or interrupting to correct every word.', '逐句計時，或每次讀錯都打斷孩子。'),
      ask: t('Is there a shorter passage we could read together?', '有沒有短一點的文章可以一起讀？'),
    },
    {
      title: t('Spelling and dictation', '串字與默書'),
      why: t('A long list can make similar spellings run together. Listening for one tricky part gives practice a focus.',
        '詞單太長，相似的串法容易混淆。先聽清楚一個容易出錯的部分。'),
      steps: [
        t('Choose two words. Say each one slowly and clap its parts.', '挑兩個詞，慢慢讀出來，按音節拍手。'),
        t('Circle one tricky group of letters and say it together.', '圈出一組較難記的字母，一起讀出來。'),
        t('Cover the word, write it once and check it against the list.', '蓋上詞語，試寫一次，再對照詞單。'),
      ],
      say: '邊一截最難記？我哋一齊圈住佢。', en: 'Which part is tricky? Let’s circle it together.',
      avoid: t('Making your child copy the entire list after one mistake.', '因為錯了一個字就重抄整張詞單。'),
      ask: t('Which two words would be useful to practise first?', '可以先練習哪兩個詞語？'),
    },
    {
      title: t('“I’m no good at this”', '「我做唔到」'),
      why: t('A difficult moment can sound like a judgment about everything. Naming one thing that worked can help.',
        '遇到困難時，孩子可能覺得甚麼都做不好。可以具體說出一件剛才做得到的事。'),
      steps: [
        t('Listen first and acknowledge how frustrating the task feels.', '先聽孩子說，讓孩子知道你明白那份挫折。'),
        t('Point to one choice your child made, such as rereading a line.', '說出孩子剛才做的一個選擇，例如重讀一句。'),
        t('Offer a choice between a break and one small step together.', '讓孩子選擇先休息，或一起試一小步。'),
      ],
      say: '我見到你頭先再睇多次，嗰一步好有用。', en: 'I saw you look again. That was a useful step.',
      avoid: t('Comparing your child with a friend or sibling.', '把孩子跟同學或兄弟姊妹比較。'),
      ask: t('What small success could we look out for together?', '有哪一點小進步值得我們一起留意？'),
    },
    {
      title: t('Getting started is hard', '不知怎樣開始'),
      why: t('The first step may be unclear when several instructions arrive at once.', '一次看到幾個指示，可能不知道先做哪一步。'),
      steps: [
        t('Put just one book and a pencil on the table.', '桌上只放一本書和一枝筆。'),
        t('Read the first instruction and circle the action word.', '一起讀第一個指示，圈出要做的動作。'),
        t('Let your child choose the first question. Pause after it to check in.', '讓孩子選第一題，做完便停下來看看感受如何。'),
      ],
      say: '你想由邊一題開始？我陪你睇第一步。', en: 'Which question shall we start with? I’ll look at the first step with you.',
      avoid: t('Reading out the whole list of unfinished tasks.', '一口氣列出所有還沒做的功課。'),
      ask: t('Could you mark one place to start on the worksheet?', '可否在工作紙上標示第一步？'),
    },
    {
      title: t('Forgetting what was learnt', '學完又忘記'),
      why: t('Recognising a word on the page and recalling it later are different tasks. A small clue offers a way back in.',
        '看着詞語認得，跟過一會再想起來，是兩種不同練習。一點提示可以幫助回想。'),
      steps: [
        t('Pick one idea from yesterday and give a short clue.', '挑一個昨天學過的重點，給一個小提示。'),
        t('Wait a moment, then look back at the page together if needed.', '等一等，需要時再一起翻看課本。'),
        t('Use the idea in a new sentence and revisit it tomorrow.', '用這個重點造一句新句子，明天再談一次。'),
      ],
      say: '我畀個提示你，諗唔起就一齊睇返。', en: 'Here’s a clue. We can look back together if we need to.',
      avoid: t('Repeatedly asking the same question louder or faster.', '愈問愈快、愈大聲地重複同一問題。'),
      ask: t('Which clue do you use in class that we could also try?', '課堂常用哪個提示，我們在家也可以試試？'),
    },
  ]
  const guide = guides[index]
  return <section className="family-tips" tabIndex={-1}>
    <h3>{t('What is happening at home?', '在家遇到甚麼情況？')}</h3>
    <p>{t('Choose a situation for ideas to try tonight. Your choice stays off the learning record.',
      '選一種情況，看看今晚可以怎樣做。選擇不會加入學習記錄。')}</p>
    <div className="family-choices" role="group" aria-label={t('Choose a situation', '選擇情況')}>
      {guides.map((item, i) => <button key={i} aria-pressed={i === index} onClick={() => select(i)}>
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinejoin="round">
          <path d={icons[i]} />
        </svg>
        {item.title}
      </button>)}
    </div>
    <article className="family-advice">
      <header><h4 aria-live="polite">{guide.title}</h4><p>{guide.why}</p></header>
      <div>
        <strong>{t('Three small steps', '三個小步驟')}</strong>
        <ol>{guide.steps.map((step, i) => <li key={i}>{step}</li>)}</ol>
        <div className="family-pair">
          <div>
            <strong>{t('One sentence to say', '可以這樣說')}</strong>
            <p lang="yue-Hant">「{guide.say}」</p>
            {lang === 'en' && <p>{guide.en}</p>}
            <HelpAudio lang={lang} id={'tip-' + index} text={guide.say} label={t('Hear it', '聽一聽')} />
          </div>
          <div><strong>{t('Better to avoid', '盡量避免')}</strong><p>{guide.avoid}</p></div>
        </div>
        <footer>
          <div><strong>{t('A question for school', '可以這樣問老師')}</strong><p>{guide.ask}</p></div>
          {messages && <a href="#preview-messages">{t('Open school inbox', '開啟校內信箱')}</a>}
        </footer>
      </div>
    </article>
    <div className="family-pair">
      <div><strong>{t('Your part', '家長可以做的事')}</strong>
        <p>{t('Make space for a short practice, listen and tell the teacher what you notice.',
          '留一小段安靜時間練習，聽孩子說，把觀察告訴老師。')}</p></div>
      <div><strong>{t('What school can help with', '可以請老師幫忙的事')}</strong>
        <p>{t('Ask the teacher which task matters most and what kind of help is allowed.',
          '請老師指出練習重點，說明可以提供哪些幫助。')}</p></div>
    </div>
  </section>
}
