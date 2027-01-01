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
  const unapproved = []
  family.on('request', r => {
    if (/\/api\/pilot\/(writing|words|attempts)\b/.test(r.url())) unapproved.push(r.url())
  })
  const preview = student.locator('.family-week')
  await panel.getByText('No work shared for this week.', { exact: true }).waitFor()
  const sharedWork = family.locator('.school-classroom')
  await sharedWork.waitFor()
  assert((await panel.boundingBox()).y < (await sharedWork.boundingBox()).y, 'Family week should lead shared classwork')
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
  assert(await panel.count() === 1, 'More than one weekly view for the same learner')
  await panel.getByText(/Shared version 1/).waitFor()
  const prompt = panel.locator('.family-prompt')
  const released = panel.locator('.family-item').first()
  assert((await prompt.boundingBox()).y < (await released.boundingBox()).y, 'Family action should precede evidence')
  await button(panel, 'Try at home').click()
  assert(await prompt.evaluate(el => document.activeElement === el), 'Home action did not receive focus')
  await button(panel, 'Shared work').click()
  assert(await panel.locator('.family-evidence').evaluate(el => document.activeElement === el), 'Wrong release section')
  await panel.getByText(/Which sentence shows something Leo now does regularly/).waitFor()
  await panel.getByText(/On the way home/).waitFor()
  await panel.locator('[lang=yue-Hant]').waitFor()
  await button(panel, 'Progress').click()
  const progress = panel.locator('.family-progress')
  assert(await progress.evaluate(el => document.activeElement === el), 'Progress did not receive focus')
  const skills = progress.getByRole('listitem')
  assert(await skills.count() === 5, 'Family progress must distinguish five skills')
  assert((await skills.first().innerText()).includes('1 / 3'), 'Missing live hint and question counts')
  assert(await skills.filter({ hasText: 'No shared records' }).count() === 4, 'Missing data became scores')
  assert(!await skills.getByText(/Previous/).count(), 'Comparison without prior evidence')
  const needs = panel.locator('.family-focus details')
  assert(await needs.count() === 3, 'Expected the three reading guides')
  await needs.nth(1).locator('summary').press('Enter')
  assert(await needs.nth(1).getByText('Try this together').isVisible(), 'Reading guide did not expand')
  await button(panel, 'See all work').click()
  const catalogue = panel.locator('.family-evidence')
  for (const locator of [catalogue.getByText('Child · student-a'), catalogue.getByRole('heading', {name: 'Work and words'}), button(catalogue, 'Reading'), button(catalogue, 'Open')]) {
    await locator.waitFor()
    const box = await locator.boundingBox()
    assert(box.y >= 0 && box.y + box.height <= 812, 'Catalogue controls or first result outside phone viewport')
  }
  assert(!await panel.locator('.family-progress').isVisible(), 'Weekly report still visible inside catalogue')
  await button(catalogue, 'Reading').click()
  await button(catalogue, 'Open').press('Enter')
  await catalogue.getByText(/Which sentence shows something Leo now does regularly/).waitFor()
  await button(catalogue, 'Back to all work').press('Enter')
  assert(await button(catalogue, 'Reading').getAttribute('aria-pressed') === 'true' &&
    await button(catalogue, 'Open').evaluate(el => el === document.activeElement), 'Lost filter or focus returning from reading')
  await button(catalogue, 'Word list').click()
  const search = catalogue.getByRole('searchbox')
  await search.fill('BENCH')
  await catalogue.getByText('bench', { exact: true }).waitFor()
  assert(!await catalogue.getByText('city', { exact: true }).count(), 'Word search ignored')
  await search.fill('missing term')
  await catalogue.getByText('No matching words.').waitFor()
  await search.fill('')
  await button(catalogue, 'Listen to bench').waitFor()
  await button(family, 'Go to Classwork').click()
  await sharedWork.waitFor()
  await button(panel, 'See all work').click()
  await button(family, 'Go to This week').click()
  await button(panel, 'See all work').click()
  await button(panel, 'Back to this week').click()
  await button(panel, 'How to help').click()
  const tips = panel.getByRole('group', { name: 'Choose a situation' })
  const choices = tips.getByRole('button')
  assert(await choices.count() === 6, 'Incomplete home guide')
  const steps = new Set()
  for (const choice of await choices.all()) {
    await choice.press('Enter')
    assert(await choice.getAttribute('aria-pressed') === 'true', 'Guide selection not shown')
    assert(await panel.locator('.family-advice li').count() === 3, 'Guide missing steps')
    steps.add(await panel.locator('.family-advice ol').innerText())
  }
  assert(steps.size === 6, 'Guide reused advice across situations')
  assert(!unapproved.length, 'Read an unapproved module or a private attempt')
  const child = family.getByRole('combobox', { name: 'Child', exact: true })
  await button(panel, 'See all work').click()
  await button(catalogue, 'Open').click()
  await child.selectOption('student-b')
  await family.getByText('No classwork shared yet.', { exact: true }).waitFor()
  assert(await panel.count() === 1 && !(await family.locator('body').textContent()).includes(title) &&
    !await panel.getByText('bench', { exact: true }).count(), 'Siblings shared a weekly report or assignment')
  await button(panel, 'See all work').click()
  await catalogue.getByText('Child · student-b').waitFor()
  await catalogue.getByText('No reading shared this week.').waitFor()
  await child.selectOption('student-a')
  await panel.getByText('bench', { exact: true }).waitFor()
  await panel.locator('.family-privacy summary').press('Enter')
  await button(panel, 'Go to data controls').press('Enter')
  assert(await family.locator('.data-rights').evaluate(el => el.open && document.activeElement === el.querySelector('summary')),
    'Report did not reach the selected child’s data rights')
  await family.evaluate(() => window.dispatchEvent(new Event('offline')))
  await panel.getByText('Check your connection to reload the report.', { exact: true }).waitFor()
  assert(!(await panel.innerText()).includes(title), 'Going offline kept a shared release')
  await family.evaluate(() => window.dispatchEvent(new Event('online')))
  await panel.getByText('bench', { exact: true }).waitFor()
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
  await button(panel, '查看全部作品').click()
  await button(catalogue, '開啟').click()
  await catalogue.getByText('長椅', { exact: true }).waitFor()
  // Keep both family surfaces open. No explicit refresh or page navigation after withdrawal.
  await button(teacher, 'Withdraw version 1 from family').press('Enter')
  await catalogue.getByText('本週沒有分享閱讀作業。', { exact: true }).waitFor()
  await preview.getByText('No work shared for this week.', { exact: true }).waitFor()
  await familyWork.waitFor({ state: 'detached' })
  assert(!(await send(family, week)).releasedItems.length && !(await send(family, root)).assignments.length,
    'Revoked release remained readable')
  assert(!(await family.locator('body').textContent()).includes(title), 'Stale release remained on screen')
  assert((await api(teacher, path + '/share', original)).status === 409, 'Late retry restored the release')
  assert(!(await send(family, week)).releasedItems.length && !(await send(family, root)).assignments.length,
    'Old command reopened access')
  await button(panel, '返回本週').click()
  await button(teacher, 'Share version 1 with family').press('Enter')
  await familyWork.waitFor()
  await button(panel, '查看全部作品').waitFor()
  assert(!await button(panel, '詞單').count() && !await panel.getByText('長椅', { exact: true }).count(),
    'A narrower grant kept the old word list')
  const selected = (await send(family, root)).assignments[0].recipients[0].versions
  assert(selected.length === 1 && selected[0].version === 1 && !selected[0].evidence.length,
    'New confirmation inherited previous answers')
  await button(teacher, 'Withdraw version 1 from family').press('Enter')
  await familyWork.waitFor({ state: 'detached' })
  assert(await family.evaluate(() => !localStorage.length && !sessionStorage.length), 'Family data persisted on device')
}
