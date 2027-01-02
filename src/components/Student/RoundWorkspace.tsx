import { Children, useState, type ReactNode } from 'react'
import { useLocale } from '../../lib/locale'
import type { ReadingLesson } from '../../lib/reading-lessons'
import { BookCover } from '../EvidenceReading/BookCover'
import { NavIcon, RoleLayout } from '../Layout/RoleLayout'
import { AhaFox } from './AhaFox'
import { DataRights } from './DataRights'
import type { Attempt, Workspace } from './PilotWorkspace'
import type { Principal } from './SignIn'

type Props = {
  user: Principal
  rehearsal: boolean
  workspace?: Workspace
  catalogue: ReadingLesson[]
  busy: boolean
  issue: ReactNode
  children: ReactNode
  home: () => void
  onLogout: () => void
  onErased: () => void
  start: (pack: string) => void
  select: (attempt: Attempt, view: 'reading' | 'report') => void
  withdraw: (id: string) => void
}

// Only destinations used in both rounds belong here. All access decisions come from the API.
export function RoundWorkspace({ user, rehearsal, workspace, catalogue, busy, issue, children,
  home, onLogout, onErased, start, select, withdraw }: Props) {
  const { t, lang, setLang } = useLocale()
  const [account, setAccount] = useState(false)
  const student = user.roles[0] === 'student'
  const teacher = user.roles[0] === 'teacher'
  const inActivity = Children.toArray(children).length > 0
  const role = student ? t('Student','學生') : teacher ? t('Teacher','教師') : t('Parent','家長')
  const badge = user.personal ? t('Personal learner', '個人學習者')
    : rehearsal ? role + ' ' + user.userId.slice(-1).toUpperCase() : role
  const title = student ? t('Today’s reading','今天的閱讀') : teacher ? t('Class reading','班級閱讀') : t('Shared reports','已分享的報告')
  function go(showAccount: boolean) {
    setAccount(showAccount)
    home()
    window.scrollTo(0, 0)
  }

  return <RoleLayout label={t('Workspace navigation','工作區導覽')}
    brand={<strong className="aha-brand"><AhaFox variant="mark" size={34} />Ahafox</strong>}
    identity={<><strong className="role-caption">LexiGuide Pilot</strong>
      <span className="role-badge">{badge}</span>{!rehearsal && !user.personal && <span className="role-account">{user.userId}</span>}
      {rehearsal && <span className="aha-synthetic">{t('Synthetic data','合成資料')}</span>}</>}
    tools={<>
      <button lang={t('zh-Hant','en')} onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}>{t('繁體中文','English')}</button>
      <button onClick={onLogout}><NavIcon name="Exit"/>{t('Sign out','登出')}</button>
    </>}
    navigation={<>
      <button aria-current={!account ? 'page' : undefined} onClick={() => go(false)}>
        <NavIcon name={student ? 'Read' : teacher ? 'School' : 'Reports'}/><span>{title}</span></button>
      <button aria-current={account ? 'page' : undefined} onClick={() => go(true)}>
        <NavIcon name="Me"/><span>{t('My account','我的帳戶')}</span></button>
    </>}>
    {issue}
    {!workspace ? !issue && <p role="status">{t('Opening workspace…','正在開啟工作區…')}</p>
      : inActivity ? <>
        <div className="pilot-return"><button onClick={() => go(false)}>{t('Back to workspace','返回工作區')}</button></div>
        {children}
      </> : <main className="aha-desk">
        <div className="aha-heading">
          <h1>{account ? t('My account','我的帳戶') : title}</h1>
          <button onClick={home} disabled={busy} aria-label={t('Refresh','重新整理')}>
            <NavIcon name="Refresh"/><span>{t('Refresh','重新整理')}</span>
          </button>
        </div>
        {account ? <section className="pilot-paper">
          <h2>{user.personal ? user.username : role + ' · ' + user.userId}</h2>
          {user.personal ? <p>{t('No school linked.', '未連結學校。')}</p>
            : <p>{t('School','學校')} · {user.schoolId}</p>}
          <p>{t('Sign out before handing this device to someone else.','把裝置交給他人之前，請先登出。')}</p>
          <button className="pilot-primary" onClick={onLogout}>{t('Sign out of this device','登出此裝置')}</button>
        </section> : <p className="aha-subhead">{student
          ? t('Your answers are saved as you go. Log in again to continue where you left off.',
              '每次提交的答案都會儲存。下次登入即可繼續上次的閱讀。')
          : teacher ? t('Review completed answers before sharing them with a linked parent.',
              '先覆核已完成的作答，再選擇已關聯的家長分享。')
            : t('Only reports your child’s teacher has shared with you appear here.',
                '這裡只會顯示老師已向你分享的孩子報告。')}</p>}
        {!workspace.learners.length && <p role="status">{t('No linked learners.','暫未關聯任何學生。')}</p>}
        {workspace.learners.map(learner => {
          if (account) return <section className="pilot-paper" key={learner.id}>
            <h2>{t('Reading access','閱讀權限')}{!user.personal && ' · ' + learner.id}</h2>
            <p>{user.personal ? t('Only you can view your reading progress and answers.', '只有你能查看自己的閱讀進度和作答。')
              : learner.canRead ? t('School and parent approvals are active.','學校和家長已同意閱讀。')
                : t('Reading needs school and parent approval.','閱讀前需要學校及家長同意。')}</p>
            {learner.approvals.filter(a => a.purpose === 'reading').map(a => <div key={a.id} className="pilot-row">
              <span>{t('Your approval','你的同意書')} · {a.version}</span>
              <button disabled={busy} onClick={() => {
                if (window.confirm(t('Withdraw approval? Reading and reports will become unavailable.',
                  '確定撤回同意？閱讀和報告將即時停用。'))) withdraw(a.id)
              }}>{t('Withdraw reading approval','撤回閱讀同意')}</button>
            </div>)}
            {!teacher && <DataRights rehearsal={rehearsal} lang={lang} learnerId={learner.id} guardian={!student}
              canRead={learner.canRead} onErased={student ? onErased : home} />}
          </section>
          const item = learner.attempts.find(a => !a.classwork)
          const lesson = catalogue.find(l => l.pack === (item?.pack ?? learner.availablePacks[0]))
          if (student && learner.canRead && lesson) return <article key={learner.id} className="aha-book">
            <BookCover lesson={lesson}/>
            <div>
              <strong className="aha-state">{item?.completed ? t('Completed','已完成')
                : item ? t('In progress','閱讀中') : t('Ready to read','準備閱讀')}</strong>
              <h2 lang="en">{lesson.title}</h2>
              <p>{lang === 'zh' ? lesson.descriptionZh : lesson.description}</p>
              <p className="aha-facts">{[lesson.grade, lesson.wordCount && lesson.wordCount + t(' words',' 字'),
                lesson.minutes && lesson.minutes + t(' min',' 分鐘')].filter(Boolean).join(' · ')}</p>
              <button className="pilot-primary" disabled={busy} onClick={() => item
                ? select(item, item.completed ? 'report' : 'reading') : start(lesson.pack)}>
                <NavIcon name={item?.completed ? 'Reports' : 'Read'}/>
                {item?.completed ? t('View report','查看報告') : item ? t('Continue reading','繼續閱讀') : t('Start reading','開始閱讀')}
              </button>
            </div>
          </article>
          return <article key={learner.id} className="aha-record">
            <div>
              <h2>{user.personal ? user.username : learner.id}</h2>
              {!learner.canRead ? <p>{t('Reading needs school and parent approval.','閱讀前需要學校及家長同意。')}</p>
                : student ? <p role="status">{learner.availablePacks.length ? t('Opening your reading…','正在開啟閱讀…')
                  : user.personal ? t('No self-study reading is available yet.', '暫無可用的自學閱讀材料。')
                  : t('No approved reading yet.','暫無已審批的閱讀材料。')}</p>
                : item?.completed ? <p><span lang="en">{lesson?.title ?? item.pack}</span> · {teacher
                  ? item.sharedVersion != null ? t('Shared','已分享') : t('Ready for review','待覆核')
                  : t('Shared by the teacher','老師已分享')}</p>
                : <p>{teacher ? item ? t('Reading in progress.','學生正在閱讀。') : t('Waiting for the student to start.','等待學生開始閱讀。')
                  : t('No reports shared yet.','老師尚未分享報告。')}</p>}
            </div>
            {!student && learner.canRead && item?.completed && <button className="pilot-primary"
              onClick={() => select(item, 'report')}><NavIcon name="Reports"/>
              {teacher ? t('Review answers','覆核作答') : t('View report','查看報告')}</button>}
          </article>
        })}
      </main>}
  </RoleLayout>
}
