// PILOT_CHECK=family-release with scripts/check-pilot.py. Synthetic accounts on disposable local TLS only.
import { randomUUID } from 'node:crypto'

export default async function familyRelease({ signIn, button, assert, api }) {
  const week = '/api/pilot/children/student-a/week'
  const root = '/api/pilot/assignments'
  const title = 'Leo’s walk to the park'
  const teacher = await signIn('teacher-a')
  const student = await signIn('student-a')
  const family = await signIn('guardian-a')
  const other = await signIn('guardian-b')
  for (const page of [teacher, student, family, other]) {
    await page.setViewportSize({ width: 375, height: 812 })
  }
  const send = async (page, path, body) => {
    const response = await api(page, path, body)
    assert(response.status === 200, 'Could not prepare ' + path)
    return response.body
  }
  const panel = family.locator('.family-week')
  const preview = student.locator('.family-week')
  await panel.getByText('No work shared for this week.', { exact: true }).waitFor()
  const created = await send(teacher, root, { classId: 'class-a', target: 'student', targetId: 'student-a',
    pack: 'reading-01.v1', title, rubric: 'Find a clue.', material: 'Unreleased reference text',
    due: '2030-03-02', supportLimit: 2 })
  const path = root + '/' + created.id
  const { attemptId } = await send(student, path + '/start', {})
  let version = 0
  for (const [action, value] of [['hint', ''], ['pick', 'p3s2'], ['reason', 'He finds it hard to make friends'],
    ['next', ''], ['pick', 'p4s1'], ['reason', 'He goes to the park every day'], ['next', ''],
    ['pick', 'p4s2'], ['reason', 'He was afraid before but now he feels safe'], ['next', '']]) {
    await send(student, '/api/pilot/attempts/' + attemptId + '/actions',
      { action, value, version: version++, requestId: randomUUID() })
  }
  await send(student, path + '/submissions', { expectedVersion: 0, requestId: randomUUID(), reflection: 'Submitted v1' })
  await button(teacher, 'Refresh classwork').press('Enter')
  const review = teacher.locator('.school-version').first()
  await review.locator('summary').press('Enter')
  const example = review.getByLabel('Question example')
  assert(await example.inputValue() === '0', 'Question shared by default')
  await example.selectOption('2')
  await review.getByLabel('Include the story word list').press('Space')
  await review.getByLabel('Home activity').selectOption('journey')
  const pending = teacher.waitForRequest(request => request.url().endsWith(path + '/share'))
  await button(review, 'Share version 1 with family').press('Enter')
  const original = (await pending).postDataJSON()
  await panel.getByText('bench', { exact: true }).waitFor()
  await panel.getByText(/Which sentence shows something Leo now does regularly/).waitFor()
  await panel.getByText(/On the way home/).waitFor()
  await panel.locator('[lang=yue-Hant]').waitFor()
  await button(preview, 'Preview family week').press('Enter')
  await preview.getByText('bench', { exact: true }).waitFor()
  await send(student, path + '/submissions', { expectedVersion: 1, requestId: randomUUID(), reflection: 'Private v2' })
  await send(teacher, path + '/return', { learnerId: 'student-a', version: 1, feedback: 'Private late feedback' })
  const response = await send(family, week)
  assert(response.releasedItems.length === 1 && response.releasedItems[0].version === 1, 'Wrong release')
  assert(JSON.stringify(response) === JSON.stringify(await send(student, week)), 'Preview and family differ')
  const familyWork = family.locator('.school-work')
  await familyWork.locator('summary').press('Enter')
  await familyWork.getByText('Submitted v1', { exact: true }).waitFor()
  for (const hidden of ['Private v2', 'Private late feedback', 'Unreleased reference text', 'He finds it hard to make friends', attemptId]) {
    assert(!(await family.locator('body').textContent()).includes(hidden), 'Family page includes hidden content')
    assert(!JSON.stringify(response).includes(hidden), 'Week includes hidden content')
  }
  assert(!JSON.stringify(response).match(/"events"|"report"|"reason"|"reflection"|"requestId"|He goes to the park every day/),
    'Raw reading details in week')
  assert((await api(other, week)).status === 404 && !(await other.locator('body').textContent()).includes(title),
    'Another family saw a release')
  await button(family, '繁體中文').press('Enter')
  await panel.getByText('長椅', { exact: true }).waitFor()
  await panel.getByText(/哪一句顯示 Leo 現在經常做的事/).waitFor()
  for (const page of [teacher, student, family, other]) {
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Mobile overflow')
  }
  if (process.env.PILOT_CAPTURE) {
    await panel.screenshot({ path: 'output/playwright/outcomes/family-week.png' })
  }
  // Keep both family surfaces open. No explicit refresh or page navigation after withdrawal.
  await button(teacher, 'Withdraw version 1 from family').press('Enter')
  await panel.getByText('本週暫無已分享的作業。', { exact: true }).waitFor()
  await preview.getByText('No work shared for this week.', { exact: true }).waitFor()
  await familyWork.waitFor({ state: 'detached' })
  assert(!(await send(family, week)).releasedItems.length && !(await send(family, root)).assignments.length,
    'Revoked release remained readable')
  assert(!(await family.locator('body').textContent()).includes(title), 'Stale release remained on screen')
  assert((await api(teacher, path + '/share', original)).status === 409, 'Late retry restored the release')
  assert(!(await send(family, week)).releasedItems.length && !(await send(family, root)).assignments.length,
    'Old command reopened access')
  await button(teacher, 'Share version 1 with family').press('Enter')
  await familyWork.waitFor()
  const selected = (await send(family, root)).assignments[0].recipients[0].versions
  assert(selected.length === 1 && selected[0].version === 1 && !selected[0].evidence.length,
    'New confirmation inherited previous answers')
  await button(teacher, 'Withdraw version 1 from family').press('Enter')
  await familyWork.waitFor({ state: 'detached' })
  assert(await family.evaluate(() => !localStorage.length && !sessionStorage.length), 'Family data persisted on device')
}
