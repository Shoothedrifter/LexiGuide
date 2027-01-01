// One disposable HTTPS school, with all previews alongside normal reading and classwork.
import { randomUUID } from 'node:crypto'

export default async function journey({ signIn, assert, api, button }) {
  const student = await signIn('student-a')
  const teacher = await signIn('teacher-a')
  const family = await signIn('guardian-a')
  const other = await signIn('student-b')
  const errors = []
  const root = '/api/pilot/attempts'
  const workspace = '/api/pilot/workspace'
  const use = async (page, name) => {
    const control = button(page, name)
    await control.click({ trial: true })
    await control.press('Enter')
  }
  const fits = async page => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    'Content overflows at 375px')
  for (const page of [student, teacher, family, other]) {
    page.on('pageerror', e => errors.push(e.message))
    await page.setViewportSize({ width: 375, height: 812 })
    await page.locator('main.pilot-desk').waitFor()
    await fits(page)
  }

  const firstStep = button(student, 'Open step').first()
  await firstStep.waitFor()
  const visible = await firstStep.evaluate(el => {
    const b = el.getBoundingClientRect()
    const hit = document.elementFromPoint(b.left + b.width / 2, b.bottom - 2)
    return b.top >= 0 && b.bottom <= innerHeight && !!hit && el.contains(hit)
  })
  assert(visible, 'First task is below the fold or covered')

  // The active cookie changes without a BroadcastChannel notification.
  const old = await signIn('student-a')
  await button(old, 'Start reading').first().waitFor()
  await old.context().addCookies(await other.context().cookies())
  const changed = old.waitForResponse(r => r.url().endsWith(root) && r.request().method() === 'POST')
  await button(old, 'Start reading').first().press('Enter')
  assert((await changed).status() === 404, 'Old tab created an attempt for the new student')
  assert(!(await api(other, workspace)).body.learners[0].attempts.length, 'Wrong learner in the roster')
  await old.close()

  const task = await api(teacher, '/api/pilot/assignments', {
    classId: 'class-a', target: 'class', pack: 'reading-01.v1', title: 'Two ways to read',
    due: '2030-03-02', supportLimit: 2, rubric: 'Explain the sentence in your own words.',
  })
  assert(task.status === 200, 'Could not issue reading')
  await student.reload()
  const shelf = student.locator('.pilot-shelf article').filter({ hasText: 'A New City' })
  await use(shelf, 'Start reading')
  const choice = student.locator('input[value="p3s2"]')
  await choice.press('Space')
  const view = async page => (await api(page, workspace)).body.learners[0].attempts
  const [personal] = await view(student)
  const path = root + '/' + personal.attemptId
  const current = async () => (await api(student, path)).body
  const initial = await current()
  await use(student, '繁體中文')
  assert(await choice.isChecked(), 'Switching language lost the selected sentence')
  await use(student, '提交所選句子')
  const reason = student.locator('#reading-reason')
  await reason.fill('He finds it hard to make friends')
  await use(student, 'English')
  assert(await reason.inputValue() === 'He finds it hard to make friends', 'Switching language lost the draft')
  const after = await current()
  assert(after.version === 1 && after.index === initial.index && after.help.level === initial.help.level,
    'Language change mutated the reading')
  await use(student, 'Submit explanation')
  await button(student, 'Next question').waitFor()
  await fits(student)
  await use(student, 'Back to workspace')
  assert(!(await view(family)).length, 'Unshared reading visible to family')
  const confirming = student.waitForRequest(r => r.url().endsWith(path + '/share'))
  await use(student, 'Share with guardian')
  const body = (await confirming).postDataJSON()
  assert(body.version === 2 && body.shareAudience, 'Confirmation omitted the visible version or audience')
  await student.getByText('Shared version 2').waitFor()
  await family.reload()
  await use(family, 'View shared report')
  await family.locator('.report-question').getByText('He finds it hard to make friends', { exact: true }).waitFor()
  await use(family, '繁體中文')
  await fits(family)
  await use(family, '返回工作區')
  await use(family, 'English')

  const assigned = student.locator('.school-work').filter({ hasText: 'Two ways to read' })
  await use(assigned, 'Open assigned reading')
  await student.locator('#reading-question').waitFor()
  const [entry] = (await api(student, '/api/pilot/assignments')).body.assignments
  const classId = entry.recipients[0].attemptId
  assert(classId && classId !== personal.attemptId, 'Personal and class attempt collided')
  await use(student, 'Get a hint')
  await student.locator('.lesson-hints li').waitFor()
  await choice.press('Space')
  await use(student, '繁體中文')
  assert(await choice.isChecked(), 'Language switch lost the assigned selection')
  await use(student, '提交所選句子')
  await reason.fill('A separate classroom draft')
  await use(student, 'English')
  assert(await reason.inputValue() === 'A separate classroom draft', 'Language switch lost the class draft')
  const work = (await api(student, root + '/' + classId)).body
  assert(work.version === 2 && work.index === 0 && work.help.level === 2,
    'Class language switch changed the event sequence or maximum help')
  assert((await current()).version === 2, 'Class action polluted the personal reading')
  assert((await api(family, root + '/' + classId + '/report')).status === 404, 'Unreleased work visible')
  const second = await signIn('student-a')
  const next = { action: 'next', version: 2, requestId: randomUUID(), value: '' }
  for (let retry = 0; retry < 2; retry++)
    assert((await api(second, path + '/actions', next)).body.version === 3, 'Cross-device replay drifted')
  assert((await api(family, path + '/report')).body.version === 2, 'Shared version followed a later draft')
  assert((await api(other, path)).status === 404, 'Cross-class reading leaked')

  await use(teacher, 'Open class report')
  const panel = teacher.locator('.teacher-today')
  await panel.locator('summary').filter({ hasText: 'Individual records' }).press('Enter')
  const detail = panel.locator('.teacher-pupil').filter({ hasText: 'student-a' })
  await detail.locator('summary').press('Enter')
  await detail.getByText(/Personal reading · reading-01.v1/).waitFor()
  await detail.getByText(/Classwork · reading-01.v1/).waitFor()
  await use(teacher, '繁體中文')
  await detail.getByText(/課堂作業 · reading-01.v1/).waitFor()
  await detail.getByText(/個人閱讀 · reading-01.v1/).waitFor()
  await fits(teacher)
  await use(student, 'Back to workspace')
  await use(student, 'Chinese subject')
  await student.locator('.chinese-subject nav').waitFor()
  await use(student, 'Back to workspace')
  await use(shelf, 'Continue reading')
  await student.locator('#reading-question').waitFor()
  const resumed = await current()
  assert(resumed.index === 1 && resumed.version === 3, 'Profile or subject change lost the original reading')
  assert(!errors.length, errors.join(', '))
  console.log('P0 journey · personal v3, family v2, separate class v2, four accounts, two devices')
}
