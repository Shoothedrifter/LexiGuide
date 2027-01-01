// PILOT_CHECK=mock-practice with scripts/check-pilot.py. Disposable synthetic school only.
import { randomUUID } from 'node:crypto'

export default async function mockPractice({ signIn, button, assert, api }) {
  const teacher = await signIn('teacher-a')
  const student = await signIn('student-a')
  const other = await signIn('student-b')
  const root = '/api/me/exams'
  for (const page of [teacher, student]) {
    await page.setViewportSize({ width: 375, height: 812 })
    await button(page, 'Exam practice').press('Enter')
    await page.locator('.mock-practice').waitFor()
  }
  const enter = async (scope, name) => {
    const control = button(scope, name)
    await control.click({ trial: true })
    await control.press('Enter')
  }
  const checkWidth = async page => {
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Exam page overflows at 375px')
  }
  const panel = student.locator('.mock-practice')
  const title = 'Club English review'
  await enter(teacher, 'Add a class test')
  await teacher.getByLabel('Test name').fill(title)
  await teacher.getByRole('combobox', { name: 'Class', exact: true }).selectOption('class-a')
  await teacher.getByLabel('Story grammar', { exact: true }).check()
  await checkWidth(teacher)
  // The publish succeeds, then the follow-up calendar read fails.
  let publications = 0
  let dropRefresh = true
  const failAfterPublish = route => {
    if (route.request().method() === 'POST') publications++
    else if (publications && dropRefresh) {
      dropRefresh = false
      return route.fulfill({ status: 503, json: {} })
    }
    return route.continue()
  }
  await teacher.route('**' + root, failAfterPublish)
  await enter(teacher, 'Publish test')
  await teacher.getByText('Changes saved. Refresh the schedule to see them.', { exact: true }).waitFor()
  assert(!await button(teacher, 'Publish test').count(), 'A committed form could be submitted again')
  await enter(teacher, 'Refresh schedule')
  await teacher.getByText(title, { exact: true }).waitFor()
  await teacher.unroute('**' + root, failAfterPublish)
  assert(publications === 1 && (await api(teacher, root)).body.managed.length === 1, 'Refreshing duplicated a test')
  assert(!JSON.stringify((await api(other, root)).body).includes(title), 'Another class saw the schedule')
  await enter(panel, 'Refresh schedule')
  await panel.getByText(title, { exact: true }).waitFor()
  await enter(panel, 'Add my own test')
  await panel.getByLabel('Test name').fill('My second test')
  await panel.getByLabel('Inference', { exact: true }).check()
  await enter(panel, 'Save test')
  await panel.getByText('My second test', { exact: true }).waitFor()
  await panel.getByText('Another test on this day', { exact: true }).first().waitFor()
  await checkWidth(student)
  for (const name of ['My road', 'Paper practice', 'Topics', 'Tips', 'The papers', 'Exam help', 'Mini mock']) {
    await enter(panel, name)
    await panel.getByRole('heading', { name, exact: true }).waitFor()
    await checkWidth(student)
  }
  assert(await panel.getByLabel('No timer').isChecked(), 'Timer was opt-out')
  await panel.getByLabel('25 minutes').press('Space')
  const starting = student.waitForResponse(r => r.url().endsWith(root + '/attempts') && r.request().method() === 'POST')
  await enter(panel, 'Start mini mock')
  const attempt = await (await starting).json()
  assert(attempt.minutes === 25 && !attempt.allowedTools.length, 'Wrong clock or tools')
  const path = root + '/attempts/' + attempt.id
  await panel.getByRole('timer').waitFor()
  await panel.getByLabel('To find people who could share a skill').press('Space')
  await panel.getByRole('textbox').fill('Please join the skill swap.')
  await enter(panel, 'Save progress')
  await panel.getByText('Progress saved.', { exact: true }).waitFor()
  await student.reload()
  await panel.getByRole('timer').waitFor()
  assert(await panel.getByRole('textbox').inputValue() === 'Please join the skill swap.', 'Lost writing on reload')
  const resumed = (await api(student, path)).body
  assert(resumed.startedMs === attempt.startedMs && resumed.deadlineMs === attempt.deadlineMs, 'Reload reset the clock')
  for (const action of ['listen', 'chinese']) {
    const result = await api(student, path, { requestId: randomUUID(), action, expectedVersion: resumed.version })
    assert(result.status === 404, 'Restricted action was accepted')
  }
  const secondDevice = await signIn('student-a')
  // The server commits this save but device one loses the reply and keeps its request ID.
  let lost
  await student.route('**' + path, async route => {
    const reply = await route.fetch()
    if (reply.ok()) lost = route.request().postDataJSON()
    await route.abort('connectionreset')
  }, { times: 1 })
  await panel.getByRole('textbox').fill('Conflicting local draft')
  await enter(panel, 'Save progress')
  await panel.getByRole('alert').waitFor()
  const committed = (await api(secondDevice, path)).body
  assert(lost && committed.version === resumed.version + 1 && committed.answers[2] === 'Conflicting local draft',
    'First save did not commit before disconnect')
  const next = resumed.answers.map(value => value === 'Please join the skill swap.' ? 'Second device saved this.' : value)
  assert((await api(secondDevice, path, { requestId: randomUUID(), action: 'save', expectedVersion: committed.version, answers: next })).status === 200,
    'Could not make a second-device revision')
  const retried = student.waitForResponse(r => r.url().endsWith(path) && r.request().method() === 'POST')
  await enter(panel, 'Save progress')
  const response = await retried
  assert(response.status() === 409 && response.request().postDataJSON().requestId === lost.requestId,
    'Old receipt silently advanced the local draft')
  await panel.getByText('Time or progress changed. Load the latest saved version to continue.', { exact: true }).waitFor()
  assert(await button(panel, 'Save progress').isDisabled() && await button(panel, 'Save and leave').isDisabled(),
    'Outdated answers were still writable')
  assert(await panel.getByRole('textbox').inputValue() === 'Conflicting local draft', 'Conflict discarded the local text')
  await enter(panel, 'Load saved version')
  await panel.getByRole('alert').waitFor({ state: 'detached' })
  await panel.getByRole('textbox').waitFor()
  await button(panel, 'Save progress').click({ trial: true })
  assert(await panel.getByRole('textbox').inputValue() === 'Second device saved this.', 'Local input survived explicit reload')
  await enter(student, '繁體中文')
  assert(!await panel.locator('textarea').evaluate(e => e.spellcheck), 'Spellcheck enabled')
  assert(!await panel.getByRole('button', { name: '中文提示' }).count(), 'Hint enabled in mock')
  await checkWidth(student)
  await enter(student, 'English')
  await panel.getByLabel('A boy showed adults how to fix a zip').press('Space')
  await enter(panel, 'Submit practice')
  await panel.getByText('This attempt only', { exact: true }).waitFor()
  await panel.getByText('Self-review', { exact: true }).waitFor()
  await enter(panel, 'Back to practice')
  await enter(panel, 'School tests')
  await enter(panel, 'Start inference')
  await enter(panel, 'Chinese hint')
  await panel.locator('[lang="zh-Hant"]').waitFor()
  await panel.getByLabel('Visit the library again').press('Space')
  await enter(panel, 'Submit practice')
  await panel.getByText('This attempt only', { exact: true }).waitFor()
  await enter(panel, 'Back to practice')
  await enter(teacher, 'Withdraw test')
  await enter(teacher, 'Confirm withdrawal')
  await teacher.getByText(title, { exact: true }).waitFor({ state: 'detached' })
  await enter(panel, 'Refresh schedule')
  await panel.getByText(title, { exact: true }).waitFor({ state: 'detached' })
  await checkWidth(student)
  await enter(student, 'Back to workspace')
  await button(student, 'Exam practice').waitFor()
  assert(await student.evaluate(() => !localStorage.length && !sessionStorage.length), 'Exam work persisted on device')
}
