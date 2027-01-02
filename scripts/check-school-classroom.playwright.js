// Run with PILOT_CHECK=school-classroom via scripts/check-pilot.py on a disposable TLS school.
export default async function schoolClassroom({ signIn, api, button, assert }) {
  const root = '/api/pilot/assignments'
  const teacher = await signIn('teacher-a')
  const compact = async page => {
    await page.setViewportSize({ width: 375, height: 812 })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Classwork overflow')
  }
  const title = 'Find the clue in Leo’s story'
  await compact(teacher)
  const open = teacher.getByText('Set reading work', { exact: true })
  await open.focus()
  await open.press('Enter')
  await teacher.getByText('Manage groups', { exact: true }).click()
  await teacher.getByLabel('Group name').fill('Blue')
  await teacher.getByRole('checkbox', { name: 'student-a' }).check()
  await button(teacher, 'Save group').click()
  await teacher.getByLabel('Assign to').selectOption({ label: 'Group · Blue' })
  await teacher.getByLabel('Assignment title').fill(title)
  await teacher.getByRole('combobox', { name: 'Reading pack' }).selectOption('reading-01.v1')
  await teacher.getByLabel('Maximum help').selectOption('2')
  await teacher.getByLabel('Due date (Hong Kong)').fill('2030-03-02')
  await teacher.getByLabel('Success criteria').fill('Explain why the line matters.')
  await teacher.getByLabel('Reference text (optional)').fill('School note for this class only.')
  await compact(teacher)
  const review = teacher.getByRole('region', { name: 'Check before publishing' })
  assert(await review.isVisible(), 'Missing assignment review')
  await teacher.setViewportSize({ width: 1440, height: 900 })
  const [taskCard, reviewCard] = await Promise.all(['Reading task', 'Recipients and help'].map(name =>
    teacher.getByRole('heading', { name, exact: true }).evaluate(el => el.parentElement.getBoundingClientRect().width)))
  assert(Math.abs(taskCard - 642) < 2 && Math.abs(reviewCard - 402) < 2, 'Wrong assignment column widths')
  await compact(teacher)
  const summary = await review.innerText()
  assert([title, 'reading-01.v1', 'class-a', 'Blue', '2030-03-02', '2 ·'].every(value => summary.includes(value)), 'Stale publication preview')
  assert(!(await api(teacher, root)).body.assignments.length, 'Review published the work')
  await button(teacher, 'Publish assignment').press('Enter')
  await teacher.getByRole('dialog').getByText(/Blue/).waitFor()
  await teacher.keyboard.press('Escape')
  assert(!(await api(teacher, root)).body.assignments.length, 'Cancelling confirmation published the work')
  await button(teacher, 'Publish assignment').press('Enter')
  await button(teacher, 'Confirm publication').press('Enter')
  await teacher.getByRole('heading', { name: title }).waitFor()
  const student = await signIn('student-a')
  await compact(student)
  const card = student.locator('.school-work').filter({ hasText: title })
  await card.getByText('School note for this class only.').waitFor()
  assert(!(await api(student, root)).body.assignments[0].recipients[0].attemptId, 'Preview started an attempt')
  await button(student, 'Open assigned reading').press('Enter')
  await student.locator('#reading-question').waitFor()
  const row = (await api(student, root)).body.assignments[0].recipients[0]
  const base = '/api/pilot/attempts/' + row.attemptId
  const initial = (await api(student, base)).body
  assert(initial.help.level <= 2 && initial.version === 0, 'Assignment policy missing')
  let version = 0
  for (const [pick, reason] of [['p3s2', 'He finds it hard to make friends'],
    ['p4s1', 'He goes to the park every day'], ['p4s2', 'He feels less afraid now']]) {
    for (const [action, value] of [['pick', pick], ['reason', reason], ['next', '']]) {
      const response = await api(student, base + '/actions', { action, value, version, requestId: crypto.randomUUID() })
      assert(response.status === 200 && response.body.version === ++version, 'Reading action failed')
    }
  }
  await button(student, 'Back to workspace').click()
  await student.getByLabel('Reflection (optional)').fill('The first clue was clear.')
  await button(student, 'Review reading').click()
  await button(student, 'Back to workspace').click()
  assert(await student.getByLabel('Reflection (optional)').inputValue() === 'The first clue was clear.',
    'Reviewing the reading discarded the unsubmitted reflection')
  await button(student, 'Submit classwork').click()
  await card.getByText('Submitted', { exact: true }).waitFor()
  const guardian = await signIn('guardian-a')
  assert(!(await api(guardian, root)).body.assignments.length, 'Unshared classwork leaked')
  await button(teacher, 'Refresh classwork').click()
  await teacher.getByText('Version 1', { exact: true }).click()
  await teacher.getByText('He finds it hard to make friends', { exact: true }).waitFor()
  await teacher.getByLabel('Teacher feedback').fill('You quoted Leo directly.')
  await button(teacher, 'Return version 1').click()
  await teacher.getByText('You quoted Leo directly.', { exact: true }).waitFor()
  const sharing = teacher.waitForRequest(r => r.url().endsWith('/share'))
  await button(teacher, 'Share version 1 with family').click()
  assert((await sharing).postDataJSON().shareAudience, 'Sharing did not confirm the reviewed audience')
  await teacher.getByText('Shared with family', { exact: true }).waitFor()
  await button(student, 'Refresh classwork').click()
  await card.getByText('Returned', { exact: true }).waitFor()
  await student.getByLabel('Reflection (optional)').fill('My second draft stays private.')
  await button(student, 'Submit revision').click()
  await card.getByText('Version 2', { exact: true }).waitFor()
  await button(guardian, 'Refresh classwork').click()
  await guardian.getByText('Version 1', { exact: true }).click()
  await guardian.getByText('You quoted Leo directly.', { exact: true }).waitFor()
  const family = await guardian.locator('.school-work').innerText()
  assert(family.includes('The first clue was clear.') && !family.includes('private') && !family.includes('Version 2'),
    'The selected revision changed')
  await compact(guardian)
  await button(guardian, '繁體中文').click()
  await guardian.getByText('版本 1', { exact: true }).waitFor()
  await compact(guardian)
  assert(await student.evaluate(() => !localStorage.length && !sessionStorage.length), 'Class draft persisted on device')
}
