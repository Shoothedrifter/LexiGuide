// Local, synthetic TLS rehearsal. The measured browser run is not a teacher interview.
import { randomUUID } from 'node:crypto'

export default async function teacherIntervention({ signIn, button, assert, api }) {
  const teacher = await signIn('teacher-a')
  const student = await signIn('student-a')
  const second = await signIn('student-b')
  const path = '/api/pilot/classes/class-a'
  const assignments = '/api/pilot/assignments'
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
  const panel = teacher.locator('.teacher-today')
  async function openClass() {
    const opening = teacher.waitForResponse(r => r.url().endsWith(path + '/visits') && r.request().method() === 'POST')
    await button(panel, 'Open class report').press('Enter')
    return (await (await opening).json()).visitId
  }
  const visitId = await openClass()
  await panel.getByLabel('Report period').selectOption('term')
  const card = panel.locator('.teacher-observation').filter({ hasText: 'student-a' })
  await button(card, 'Inspect question').press('Enter')
  await card.getByText('I am still unsure', { exact: true }).waitFor()
  await card.getByText('Hints requested · 1', { exact: true }).waitFor()
  await card.getByLabel('Set support').selectOption('2')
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
  const decision = teacher.waitForRequest(r => r.url().endsWith(path + '/interventions') && r.method() === 'POST')
  await button(card, 'Confirm support').press('Enter')
  assert((await decision).postDataJSON().visitId === visitId, 'Drilldown restarted the decision timer')
  await panel.getByText('Support updated.', { exact: true }).waitFor()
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
  await teacher.setViewportSize({ width: 1200, height: 950 })
  await panel.locator('.teacher-observation').first().waitFor()
  await panel.screenshot({ path: 'output/playwright/outcomes/teacher/observation.png' })
  await teacher.setViewportSize({ width: 375, height: 812 })
  await button(panel, 'Close report').press('Enter')
  const nextVisitId = await openClass()
  assert(nextVisitId && nextVisitId !== visitId, 'Reopening a report reused an old timer')
  const nextAction = teacher.waitForRequest(r => r.url().endsWith(path + '/interventions') && r.method() === 'POST')
  const row = panel.locator('.teacher-work article').filter({ hasText: 'student-b' }).filter({ hasText: 'Look for a clue' })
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
}
