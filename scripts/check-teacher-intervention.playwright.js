// Local, synthetic TLS rehearsal. The measured browser run is not a teacher interview.
import { randomUUID } from 'node:crypto'

export default async function teacherIntervention({ signIn, button, assert, api }) {
  const teacher = await signIn('teacher-a')
  let visits = 0, interventions = 0
  teacher.on('request', request => {
    if (request.method() !== 'POST') return
    if (request.url().endsWith('/visits')) visits++
    if (request.url().endsWith('/interventions')) interventions++
  })
  const student = await signIn('student-a')
  const second = await signIn('student-b')
  const path = '/api/pilot/classes/class-a'
  const assignments = '/api/pilot/assignments'
  const panel = teacher.locator('.teacher-today')
  // Both classwork and the teacher dashboard recheck the roster on visibility changes.
  // Simulate a single failed refresh cycle and restore the real server before retrying.
  async function recheckClasses(response, ready) {
    const pattern = '**' + assignments
    const handler = route => route.request().method() === 'GET' ? route.fulfill(response) : route.fallback()
    await teacher.route(pattern, handler)
    try {
      await teacher.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await ready.waitFor()
    } finally {
      await teacher.unroute(pattern, handler)
    }
  }
  await panel.getByRole('heading', { name: 'No reading tasks need your attention today.' }).waitFor()
  assert(!visits && !interventions, 'An empty class overview triggered a write')
  const emptyTeacher = await signIn('teacher-a')
  await button(emptyTeacher, 'Open class report').click()
  for (const period of ['week', 'term', 'year']) {
    const empty = emptyTeacher.locator('.teacher-activity')
    await emptyTeacher.getByLabel('Report period').selectOption(period)
    await empty.getByText('0 / 2', { exact: true }).waitFor()
    const scores = empty.locator('details')
    if (!await scores.evaluate(el => el.open)) await scores.locator('summary').click()
    await scores.getByText('No valid sample', { exact: true }).waitFor()
  }
  await emptyTeacher.close()
  for (const [actor, pack] of [[student, 'seed-shelf.v1'], [second, 'seed-shelf.v1'], [second, 'reading-01.v1']]) {
    const { body: reading } = await api(actor, '/api/pilot/attempts', { pack })
    const firstHint = await api(actor, '/api/pilot/attempts/' + reading.attemptId + '/actions',
      { action: 'hint', value: '', version: 0, requestId: randomUUID() })
    assert(firstHint.status === 200, 'Unable to prepare group observations')
  }
  const compact = async page => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    'Mobile overflow')
  const task = await api(teacher, '/api/pilot/assignments', { classId: 'class-a', target: 'class', pack: 'reading-01.v1',
    title: 'Look for a clue', due: '2030-03-02', supportLimit: 3, rubric: 'Explain your choice.' })
  assert(task.status === 200, 'Assignment not available')
  const opened = await api(student, '/api/pilot/assignments/' + task.body.id + '/start', {})
  const attempt = '/api/pilot/attempts/' + opened.body.attemptId
  let version = 0
  for (const [action, value] of [['hint', ''], ['pick', 'p3s2'], ['reason', 'I am not sure'],
    ['reason', 'I am still unsure'], ['next', '']]) {
    const reply = await api(student, attempt + '/actions', { action, value, version: version++, requestId: randomUUID() })
    assert(reply.status === 200, 'Unable to create synthetic reading observations')
  }
  await teacher.setViewportSize({ width: 375, height: 812 })
  await teacher.reload()
  const openButton = button(panel, 'Open class report')
  await openButton.waitFor()
  assert(await openButton.evaluate(el => {
    const rect = el.getBoundingClientRect()
    const tools = document.querySelector('.preview-links')
    return rect.top >= 0 && rect.bottom <= innerHeight && (!tools || rect.bottom <= tools.getBoundingClientRect().top)
      && el.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.bottom - 2))
  }), 'Opening a class report must be visible before extension links on mobile')
  await panel.getByRole('heading', { name: /student-a.*student-b/ }).waitFor()
  const summary = panel.getByRole('list', { name: 'Class overview' })
  assert(await summary.getByRole('listitem').count() === 4 &&
    await summary.getByText(/2\s+awaiting submission/).count() === 1 &&
    await summary.getByText(/2\s+learners to check in with/).count() === 1,
    'Home must distinguish outstanding work from learners needing a check-in')
  assert(!visits && !interventions, 'Home preview started the visit timer or committed an action')
  await compact(teacher)
  const capture = async name => {
    if (process.env.PILOT_CAPTURE) await teacher.screenshot({ path: 'output/playwright/ui-candidate/teacher-check/' + name + '.png' })
  }
  await capture('today-mobile')
  await teacher.setViewportSize({ width: 1440, height: 900 })
  await capture('today-desktop')
  await teacher.setViewportSize({ width: 375, height: 812 })
  async function openClass(trigger = openButton) {
    const opening = teacher.waitForResponse(r => r.url().endsWith(path + '/visits') && r.request().method() === 'POST')
    await trigger.press('Enter')
    return (await (await opening).json()).visitId
  }
  const visitId = await openClass()
  await panel.getByRole('heading', {name: 'Class activity'}).waitFor()
  await teacher.evaluate(() => window.scrollTo(0, 0))
  for (const control of [panel.getByLabel('Report period'), panel.getByRole('heading', {name:'Class activity'}), panel.getByRole('button', {name:/^Follow up/})]) {
    assert(await control.count() && await control.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight), 'Period, class activity and follow-up must fit the mobile first screen')
  }
  const { counts } = (await api(teacher, path + '/summary?window=week')).body
  const metrics = await panel.locator('.teacher-period-metrics strong').allTextContents()
  assert(JSON.stringify(metrics) === JSON.stringify([counts.sample + ' / ' + counts.learners, String(counts.started), String(counts.completed)]),
    'Overview disagrees with the authorized period totals')
  assert(visits === 1, 'Opening one report must start exactly one visit')
  await panel.getByLabel('Report period').selectOption('term')
  await panel.locator('.teacher-observation').first().waitFor()
  await recheckClasses({ status: 503, json: {} }, button(panel, 'Try again'))
  assert(!await panel.getByText(/student-a|student-b/).count(), 'A failed roster check exposed the previous class')
  await button(panel, 'Try again').press('Enter')
  await button(panel, 'Try again').waitFor({ state: 'hidden' })
  await panel.getByRole('heading', { level: 1 }).waitFor()
  assert(await panel.getByLabel('Report period').count() && await panel.getByLabel('Report period').inputValue() === 'term',
    'Retrying a temporary roster failure lost the open report or its period')
  assert(visits === 1 && !interventions, 'Recovering the report restarted the clock or confirmed an action')
  await button(panel, 'Awaiting submission · 2').press('Enter')
  assert(await panel.locator('.teacher-work section').first().evaluate(el => el.contains(document.activeElement)),
    'The pending count must jump to the assignment queue')
  const card = panel.locator('.teacher-observation').filter({ hasText: 'student-a' })
  await button(card, 'Inspect question').press('Enter')
  await card.getByText('I am still unsure', { exact: true }).waitFor()
  await card.getByText('Hints requested · 1', { exact: true }).waitFor()
  await card.getByLabel('Set support').selectOption('2')
  await button(card, 'Cancel change').press('Enter')
  assert(!await card.getByLabel('Set support').inputValue() && !interventions, 'Cancelling a support change applied it')
  assert(await card.getByLabel('Set support').evaluate(el => el === document.activeElement),
    'Cancelling a change lost keyboard focus')
  await card.getByLabel('Set support').selectOption('2')
  const refreshed = teacher.waitForResponse(r => r.url().endsWith(path + '/summary?window=term'))
  await button(panel, 'Refresh report').press('Enter')
  await refreshed
  await button(teacher, '繁體中文').press('Enter')
  assert(await card.getByLabel('設定支援').inputValue() === '2', 'Language switch lost selection')
  await compact(teacher)
  await button(teacher, 'English').press('Enter')
  assert(!(await api(student, attempt)).body.help.locked, 'Support applied before confirmation')
  await card.screenshot({ path: 'output/playwright/outcomes/teacher/evidence.png' })
  await button(card, 'Full reading report').press('Enter')
  await teacher.locator('.report-question').getByText('I am still unsure', { exact: true }).waitFor()
  assert(!await panel.isVisible(), 'Class report remained visible over individual reading')
  await button(teacher, 'Back to workspace').press('Enter')
  await panel.waitFor()
  assert(await panel.getByLabel('Report period').count() && await panel.getByLabel('Report period').inputValue() === 'term',
    'Returning from a reading lost the active class report or period')
  assert(await card.getByLabel('Set support').inputValue() === '2', 'Drilldown lost pending support')
  assert(await button(card, 'Full reading report').evaluate(el => document.activeElement === el),
    'Returning from a reading lost keyboard focus')
  assert(visits === 1 && !interventions, 'Inspecting evidence or refreshing restarted the visit or applied support')
  const decision = teacher.waitForRequest(r => r.url().endsWith(path + '/interventions') && r.method() === 'POST')
  await button(card, 'Confirm support').press('Enter')
  assert((await decision).postDataJSON().visitId === visitId, 'Drilldown restarted the decision timer')
  await panel.getByText('Support updated.', { exact: true }).waitFor()
  assert(interventions === 1, 'One confirmation should create one intervention')
  assert((await api(student, attempt)).body.help.level === 2, 'Confirmed support did not apply')
  const first = (await api(teacher, path + '/summary?window=week')).body
  assert(first.timing.teachers === 1 && first.timing.decisions === 1 && first.timing.elapsedMs[0] > 0,
    'No actual timing sample')
  console.log('Synthetic browser only · 1 teacher account · first decision (ms)', first.timing.elapsedMs[0])
  const remind = panel.locator('.teacher-work article').filter({ hasText: 'student-a' }).filter({ hasText: 'Look for a clue' })
  await button(remind, 'Remind in workspace').press('Enter')
  await panel.getByText('Reminder added.', { exact: true }).waitFor()
  await student.reload()
  await student.locator('.teacher-reminders').getByText('Look for a clue', { exact: true }).waitFor()
  const report = (await api(teacher, path + '/summary?window=week')).body
  assert(report.timing.decisions === 1 && report.timing.elapsedMs[0] === first.timing.elapsedMs[0],
    'Second action changed decision time')
  assert((await api(student, '/api/pilot/me/reminders')).body.items.length === 1, 'Reminder duplicate')
  await compact(teacher)
  const group = panel.locator('.teacher-group')
  await group.locator('summary').press('Enter')
  await group.getByLabel('Group task').fill('Explain a clue together')
  await group.getByLabel('Due in Hong Kong').fill(report.coverage.end)
  await group.getByLabel('What to look for').fill('Name the detail that supports your choice.')
  await compact(teacher)
  await group.screenshot({ path: 'output/playwright/outcomes/teacher/group.png' })
  const before = (await api(teacher, assignments)).body
  assert(!before.classes[0].groups.length && before.assignments.length === 1, 'Suggestion created classwork')
  const observed = teacher.waitForResponse(r => r.url().endsWith(path + '/interventions') && r.request().method() === 'POST')
  await button(group, 'Confirm and assign').press('Enter')
  const publication = await observed
  const receipt = await publication.json()
  await panel.getByText('Group assignment published.', { exact: true }).waitFor()
  const replay = await api(teacher, path + '/interventions', publication.request().postDataJSON())
  assert(replay.status === 200 && replay.body.assignmentId === receipt.assignmentId, 'Retry changed the assignment')
  const after = (await api(teacher, assignments)).body
  assert(after.classes[0].groups.length === 1 && after.assignments.length === 2 &&
    after.assignments.find(item => item.id === receipt.assignmentId)?.recipients.length === 2, 'Group roster or retry failed')
  assert((await api(second, assignments)).body.assignments.some(item => item.id === receipt.assignmentId),
    'Second recipient missing')
  for (const window of ['week', 'year']) {
    const updated = teacher.waitForResponse(r => r.url().endsWith(path + '/summary?window=' + window))
    await panel.getByLabel('Report period').selectOption(window)
    assert((await (await updated).json()).window === window, 'Report period did not change')
  }
  await teacher.setViewportSize({ width: 1440, height: 900 })
  await panel.locator('.teacher-observation').first().waitFor()
  await teacher.evaluate(() => window.scrollTo(0, 0))
  await capture('report-desktop')
  await panel.screenshot({ path: 'output/playwright/outcomes/teacher/observation.png' })
  await teacher.setViewportSize({ width: 375, height: 812 })
  await teacher.evaluate(() => window.scrollTo(0, 0))
  await capture('report-mobile')
  await button(panel, 'Close report').press('Enter')
  const nextVisitId = await openClass(panel.getByRole('button', { name: /^Open report · student-a ·/ }))
  await card.getByText('I am still unsure', { exact: true }).waitFor()
  assert(await button(card, 'Hide question').evaluate(el => document.activeElement === el),
    'The learner shortcut did not locate the original question')
  await button(card, 'Hide question').press('Enter')
  await panel.getByLabel('Report period').focus()
  await panel.getByLabel('Report period').selectOption('term')
  await button(card, 'Inspect question').waitFor()
  assert(await panel.getByLabel('Report period').evaluate(el => document.activeElement === el),
    'Changing the period unexpectedly reopened an earlier question')
  assert(visits === 2, 'Reopening must start exactly one more visit')
  assert(nextVisitId && nextVisitId !== visitId, 'Reopening a report reused an old timer')
  const nextAction = teacher.waitForRequest(r => r.url().endsWith(path + '/interventions') && r.method() === 'POST')
  const row = panel.locator('.teacher-work article').filter({ hasText: 'student-b' }).filter({ hasText: 'Look for a clue' })
  await panel.locator('.teacher-work section').first().locator('summary').click()
  await button(row, 'Remind in workspace').press('Enter')
  await panel.getByText('Reminder added.', { exact: true }).waitFor()
  assert((await nextAction).postDataJSON().visitId === nextVisitId, 'Reopened report sent a stale visit')
  const timing = (await api(teacher, path + '/summary?window=week')).body.timing
  assert(timing.teachers === 1 && timing.decisions === 2 && timing.elapsedMs[0] === first.timing.elapsedMs[0],
    'Reopening lost the earlier observation or counted the same teacher twice')
  await button(card, 'Full reading report').press('Enter')
  await teacher.locator('.report-question').getByText('I am still unsure', { exact: true }).waitFor()
  await compact(teacher)
  const other = await signIn('teacher-b')
  await other.setViewportSize({ width: 320, height: 812 })
  await button(other, 'Reading layout').press('Enter')
  await other.getByRole('dialog').locator('#font').press('End')
  await other.keyboard.press('Escape')
  await button(other, '繁體中文').press('Enter')
  await button(other, '開啟班級報告').waitFor()
  await compact(other)
  await button(other, '開啟班級報告').press('Enter')
  await other.locator('.teacher-observation').first().waitFor()
  await compact(other)
  assert((await api(other, path + '/summary')).status === 404 && (await api(other, attempt + '/report')).status === 404,
    'Unrelated teacher got reading evidence')
  const guardian = await signIn('guardian-a')
  assert((await api(guardian, path + '/summary')).status === 404, 'Family received a teacher report')
  const approvals = (await api(guardian, '/api/pilot/workspace')).body.learners[0].approvals
  const reading = approvals.find(item => item.purpose === 'reading')
  await api(guardian, '/api/consents/' + reading.id + '/revoke', {})
  await teacher.locator('.report-question').waitFor({ state: 'detached' })
  assert(!(await api(teacher, path + '/summary')).body.learners.some(p => p.learnerId === 'student-a'), 'Revoked learner remains visible')
  assert(!(await api(student, '/api/pilot/me/reminders')).body.items.length, 'Revoked reminder visible')
  await button(teacher, 'Back to workspace').press('Enter')
  await panel.getByLabel('Report period').waitFor()
  await recheckClasses({ status: 403, json: {} }, button(panel, 'Try again'))
  await button(panel, 'Try again').press('Enter')
  await openButton.waitFor()
  assert(visits === 2 && !await panel.getByLabel('Report period').count(), 'A denied visit was restored after retry')
  await openClass()
  await panel.getByLabel('Report period').waitFor()
  await recheckClasses({ json: { userId: 'teacher-a', classes: [], assignments: [] } },
    panel.getByText('No classes assigned.', { exact: true }))
  await button(teacher, 'Go to Reports').press('Enter')
  await teacher.waitForFunction(() => document.activeElement?.closest('.teacher-today') != null)
  assert(!await panel.getByRole('button').count() && !await panel.getByLabel('Report period').count(),
    'A teacher with no classes can still act on a report')
  await teacher.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await openButton.waitFor()
  assert(visits === 3 && !await panel.getByLabel('Report period').count(), 'A removed classroom resurrected its visit')
}
