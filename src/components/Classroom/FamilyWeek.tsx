import { useRef, useState } from 'react'
import type { Lang, Copy } from '../EvidenceReading/reading-api'
import { ReadingCompanion } from '../Student/HomeFeature'
import { HelpAudio } from '../Settings/HelpAudio'
import { FamilyFocus, FamilyProgress, type Skills } from './FamilyProgress'
import { FamilyWork, type ReadingItem, type FamilyWorkView, type WorkInquiry } from './FamilyWork'
import { FamilyTips } from './FamilyTips'
import { useFamilyRelease } from './FamilyRelease'
import './family-week.css'

export { useFamilyRelease } from './FamilyRelease'

type Week = {
  summary: { change: Copy | null; difficulty: Copy | null } | null
  coverage: { from: string; to: string; assignments: number; previousAssignments: number; questions: number }
  skills?: Skills
  homePrompt: Copy | null
  releasedItems: ReadingItem[]
}
type Props = {
  lang: Lang; learner: string; role: 'student' | 'guardian' | 'teacher'
  workView?: FamilyWorkView; onWorkView?: (view: FamilyWorkView) => void
  userId?: string; extensions?: string[]; onAsk?: (inquiry: WorkInquiry) => void
}

function Report({ lang, learner, role, userId, extensions, data, onAsk, releaseTag, workView, onWorkView }: Props & { data: Week; releaseTag?: string }) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const { coverage, summary, homePrompt, releasedItems } = data
  const guardian = role === 'guardian'
  const Heading = guardian ? 'h1' : 'h3'
  const messages = guardian && !!extensions?.includes('messages')
  const writingUser = guardian && extensions?.includes('writing') ? userId : undefined
  const [localView, setLocalView] = useState<FamilyWorkView>('latest')
  const view = workView ?? localView
  const setView = onWorkView ?? setLocalView
  const [tips, setTips] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const suggestion = releasedItems.find(item => item.suggestion)?.suggestion
  function focusSection(selector: string) {
    const target = panel.current?.querySelector<HTMLElement>(selector)
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'start' })
  }
  function manage() {
    const rights = panel.current?.closest('.pilot-desk')?.querySelector<HTMLDetailsElement>('.data-rights')
    if (!rights) return
    rights.open = true
    rights.querySelector('summary')?.focus()
    rights.scrollIntoView({ block: 'start' })
  }
  return <div ref={panel} className="family-overview">
    {view === 'latest' && <>
    <header className="family-intro">
      <p className="family-period">{t('Family week', '家庭週報')} · <time>{coverage.from}</time> – <time>{coverage.to}</time> · {t('Hong Kong', '香港')}</p>
      <Heading>{summary ? summary.difficulty?.[lang] ?? t('Read one sentence together this week.', '這週一起讀一句。')
        : t('No work shared for this week.', '本週暫無已分享的作業。')}</Heading>
      <ReadingCompanion compact />
      <p>{summary ? suggestion?.[lang] ?? t('Read a short passage and ask which words helped.', '一起讀一小段，問問哪些字眼有幫助。')
        : t('Work will appear here when the school shares it with you.', '學校分享作業後，你就可以在這裡查看。')}</p>
      {summary && <div className="family-jumps">
        <button onClick={() => focusSection('.family-focus')}>{t('What to work on', '練習重點')}</button>
        <button onClick={() => focusSection('.family-progress')}>{t('Progress', '進度')}</button>
        {releasedItems.length > 0 && <button onClick={() => focusSection('.family-evidence')}>{t('Shared work', '分享作品')}</button>}
        {homePrompt && <button onClick={() => focusSection('.family-prompt')}>{t('Try at home', '在家試試')}</button>}
      </div>}
    </header>
    {summary && <>
      <FamilyFocus lang={lang} skills={data.skills} />
      <FamilyProgress lang={lang} skills={data.skills} coverage={coverage} change={summary.change} versions={releasedItems.length} />
    </>}
    <section className="family-prompt" tabIndex={-1}>
      <div>
        <h3>{t('One thing to try at home', '在家試一件事')}</h3>
        <p>{t('Take turns reading a line. Give your child time to point to a clue or explain it in Cantonese.',
          '輪流讀一句。讓孩子慢慢指出線索，或用廣東話說出想法。')}</p>
        <button aria-expanded={tips} onClick={() => {
          setTips(!tips)
          if (!tips) requestAnimationFrame(() => focusSection('.family-tips'))
        }}>{tips ? t('Close home guide', '收起家庭建議') : t('How to help', '怎樣幫忙')}</button>
      </div>
      {homePrompt && <div>
        <strong>{t('Try asking in Cantonese', '一起傾一傾')}</strong>
        <p lang="yue-Hant">「{homePrompt.zh}」</p>
        {lang === 'en' && <p>{homePrompt.en}</p>}
        <HelpAudio lang={lang} id="week" text={homePrompt.zh} label={t('Hear the question', '聽問題')} />
      </div>}
    </section>
    {tips && <FamilyTips lang={lang} messages={messages} />}
    </>}
    <FamilyWork view={view} setView={setView} lang={lang} learner={learner} items={releasedItems} writingUser={writingUser} releaseTag={releaseTag} onAsk={messages ? onAsk : undefined} />
    {view === 'latest' && <details className="family-privacy">
      <summary>{t('What goes into this report?', '週報用了哪些記錄？')}</summary>
      <p>{t('This report covers the last seven days in Hong Kong. It uses shared school reading only. When several versions are shared, only the latest counts towards progress.',
        '週報以香港時間計算最近七天，只採用已分享的學校閱讀作業。同一份作業若分享了多個版本，進度只計最新的分享版本。')}</p>
      <p>{t('The teacher chooses which examples, word lists and home activities to share. A new submission stays private until it is shared. Withdrawn versions disappear.',
        '老師選擇分享哪些例題、詞單和家庭活動。新版本要獲分享才可查看，已撤回的版本會移除。')}</p>
      {guardian && <button onClick={manage}>{t('Go to data controls', '前往資料管理')}</button>}
    </details>}
  </div>
}

export function FamilyWeek(props: Props) {
  const { lang, learner, role } = props
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const [preview, setPreview] = useState(false)
  const open = role === 'guardian' || preview
  const { data, error, retry, etag } = useFamilyRelease<Week>(open ?
    '/api/pilot/children/' + encodeURIComponent(learner) + '/week' : undefined)
  return <section className="family-week">
    {role !== 'guardian' && <div className="pilot-row">
      <button aria-expanded={open} onClick={() => setPreview(!open)}>
        {open ? t('Close family preview', '關閉家長預覽') : t('Preview family week', '預覽家長週報')}
      </button>
    </div>}
    {open && (error ? <div className="pilot-row">
      <p role="status">{error === 404 ? t('Family reports need current reading and evaluation approval.',
        '家庭週報需要有效的閱讀和評估同意。') : error === 1
        ? t('Check your connection to reload the report.', '請檢查連線，再重新載入週報。')
        : t('Cannot verify access to the report.', '暫時未能確認週報權限。')}</p>
      <button onClick={retry}>{t('Reload family week', '重新載入週報')}</button>
    </div> : !data ? <p role="status">{t('Checking access…', '正在確認權限…')}</p>
      : <Report {...props} data={data} releaseTag={etag} />)}
  </section>
}
