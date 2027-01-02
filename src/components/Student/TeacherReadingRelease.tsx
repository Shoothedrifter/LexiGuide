import { useState } from 'react'
import { apiRequest, ReadingError, type Lang } from '../EvidenceReading/reading-api'
import './teacher-reading-release.css'

type Answer = { number: number; question: string; sentence: string; reason: string }
export type SharedReport = { title: string; version: number; support: string; approvedAnswers: Answer[] }
export type ReleaseState = {
  eligible: boolean
  guardians: string[]
  recipient: string | null
  sharedVersion: number | null
  reviewToken: string
  answers?: Answer[]
}

export function ReleasedAnswers({ answers, lang }: { answers: Answer[]; lang: Lang }) {
  return <div className="released-answers">
    {answers.map(answer => <section key={answer.number}>
      <h3 lang="en">{answer.number}. {answer.question}</h3>
      {answer.sentence && <blockquote lang="en">{answer.sentence}</blockquote>}
      <p dir="auto">{answer.reason || (lang === 'en' ? 'No explanation submitted.' : '未提交解釋。')}</p>
    </section>)}
  </div>
}

type Props = { attempt: string; version: number; release: ReleaseState; lang: Lang }
export function TeacherReadingRelease({ attempt, version, release, lang }: Props) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const [guardian, setGuardian] = useState('')
  const [reviewed, setReviewed] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const { recipient, sharedVersion, eligible, answers, guardians, reviewToken } = release

  async function changeAccess() {
    setError('')
    setPending(true)
    try {
      await apiRequest('/api/pilot/attempts/' + encodeURIComponent(attempt) + '/release', {
        action: recipient ? 'withdraw' : 'share', guardianId: recipient ?? guardian, version, reviewed, reviewToken,
      })
      // The report watcher replaces this panel with the server's new state and
      // a fresh token. Keep the previous action disabled in the meantime.
    } catch (failure) {
      setReviewed(false)
      setPending(false)
      setError(failure instanceof ReadingError && [401, 404, 409].includes(failure.status)
        ? t('The report or access has changed. Reopen the report to check again.', '報告或權限已變更，請重新開啟報告核對。')
        : t('Could not confirm the change. Check the connection and try again.', '未能確認更改，請檢查網絡後重試。'))
    }
  }

  return <section className="report-log reading-release" aria-labelledby="personal-release-title">
    <h2 id="personal-release-title">{t('Share with a guardian', '與家長分享')}</h2>
    {recipient ? <>
      <p role="status">{t('Shared with ', '已分享給 ')}<strong>{recipient}</strong> · {t('Version ', '版本 ')}{sharedVersion}</p>
      <p>{t('Withdrawing access stops further viewing here. Previously saved copies remain.', '撤回後家長無法再在此查看，已儲存的副本仍會保留。')}</p>
      <button type="button" disabled={pending} onClick={changeAccess}>{t('Withdraw access', '撤回分享')}</button>
    </> : !eligible || !answers ? <p>{t('Sharing is available once the learner finishes an approved reading.', '學生完成可用的閱讀練習後，才可核對和分享。')}</p>
      : guardians.length === 0 ? <p>{t('There is no verified guardian for this learner.', '這位學生尚未有已核實的家長。')}</p>
        : <>
          <p>{t('The selected guardian will see only the questions and final answers below.', '指定家長只會看到以下題目及最後作答。')}</p>
          <ReleasedAnswers answers={answers} lang={lang} />
          <label>{t('Verified guardian', '已核實的家長')}
            <select value={guardian} disabled={pending} onChange={event => { setGuardian(event.target.value); setReviewed(false) }}>
              <option value="">{t('Choose a guardian', '請選擇家長')}</option>
              {guardians.map(id => <option value={id} key={id}>{id}</option>)}
            </select>
          </label>
          <label className="confirm-release">
            <input type="checkbox" disabled={pending || !guardian} checked={reviewed} onChange={event => setReviewed(event.target.checked)} />
            {t('I have reviewed version ', '我已核對版本 ')}{version}{t(' and confirmed the recipient.', ' 及收件家長。')}
          </label>
          <button className="confirm-share" type="button" onClick={changeAccess} disabled={pending || !guardian || !reviewed}>
            {t('Share with guardian', '分享給指定家長')}
          </button>
        </>}
    {pending && <p role="status">{t('Updating access…', '正在更新權限…')}</p>}
    {error && <p role="alert">{error}</p>}
  </section>
}
