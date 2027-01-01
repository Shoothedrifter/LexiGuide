// PILOT_CHECK=rubric-writing with scripts/check-pilot.py. Local synthetic school only.
import { randomUUID } from 'node:crypto'

export default async function rubricWriting({ signIn, button, api, assert }) {
  const root = '/api/pilot/writing'
  async function open(actor) {
    const page = await signIn(actor)
    await page.setViewportSize({ width: 375, height: 812 })
    await button(page, 'Writing workshop').press('Enter')
    await page.locator('.rubric-workshop').waitFor()
    return page
  }
  const teacher = await open('teacher-a')
  const field = (page, label) => page.getByRole(/^(Maximum|Score) /.test(label) ? 'spinbutton' : 'textbox',
    { name: label, exact: true })
  const press = (page, label) => button(page, label).press('Enter')
  const show = (page, title) => page.locator('summary').filter({ hasText: title }).first().press('Enter')
  await show(teacher, 'Set a writing task')
  const genre = teacher.getByRole('combobox', { name: 'Genre', exact: true })
  await genre.waitFor()
  assert(await genre.locator('option').count() === 11, 'Incomplete writing catalogue')
  await press(teacher, 'Publish to class')
  await teacher.getByText('Waiting for a submission.', { exact: true }).waitFor()
  const student = await open('student-a')
  const family = await open('guardian-a')
  await family.getByText('No writing shared yet.', { exact: true }).waitFor()
  await press(student, 'Start planning')
  for (const [i, note] of ['Invite Kit', 'Friday at four', 'Bring a ticket', 'Ask for a reply'].entries()) {
    await field(student, 'Plan ' + (i + 1)).fill(note)
  }
  await press(student, 'Write a first draft')
  const first = field(student, 'First draft')
  await first.fill('Private first attempt')
  await field(student, 'Email subject').fill('Come to the concert')
  assert(await first.evaluate(el => !el.spellcheck && el.getAttribute('autocorrect') === 'off'), 'Writing assistance enabled')
  await press(student, 'Improve my draft')
  await field(student, 'Revised draft').fill('Hi Kit, meet at four in the hall on Friday. Bring your ticket. Can you come? Jo')
  for (const check of await student.locator('.rubric-checks input').all()) await check.press('Space')
  await press(student, 'Review my work')
  await press(student, 'Submit to teacher')
  await teacher.getByText('Come to the concert', { exact: true }).waitFor()
  assert(!(await teacher.locator('body').innerText()).includes('Private first attempt'), 'Teacher saw rough work')
  await show(teacher, 'Revise rubric')
  const revised = teacher.locator('.rubric-revise')
  await field(revised, 'Maximum 1').fill('3')
  await press(revised, 'Publish revised rubric')
  await student.getByText('The rubric changed. Read the new criteria before continuing.', { exact: true }).waitFor()
  await press(student, 'Accept revised rubric')
  await field(student, 'Email subject').fill('Friday concert')
  await press(student, 'Submit to teacher')
  const card = teacher.locator('.rubric-version').filter({ hasText: 'Friday concert' })
  await card.waitFor()
  await show(card, 'Give feedback')
  for (let i = 1; i <= 3; i++) {
    await field(card, 'Score ' + i).fill('2')
    await field(card, 'Comment ' + i).fill('Clear detail ' + i)
  }
  await field(card, 'One strength').fill('You included a time.')
  await field(card, 'One next step').fill('Tell Kit where to get a ticket.')
  await press(card, 'Return feedback')
  await student.getByText('Tell Kit where to get a ticket.', { exact: true }).waitFor()
  await card.getByText('Includes the final text and returned feedback.', { exact: true }).waitFor()
  await press(card, 'Share version 2 with family')
  await family.getByText('Friday concert', { exact: true }).waitFor()
  await family.getByText('Tell Kit where to get a ticket.', { exact: true }).waitFor()
  const released = JSON.stringify((await api(family, root)).body)
  assert(!/Come to the concert|Private first attempt|Invite Kit|requestId/.test(released), 'Family saw an earlier version or private material')
  const work = (await api(teacher, root)).body.works[0]
  assert(work.versions[1].task.dimensions[0].max === 4 && work.versions[0].task.dimensions[0].max === 3, 'Rubric was not frozen')
  const stale = await api(teacher, '/api/pilot/submissions/' + work.id + '/feedback',
    { ...work.versions[0].feedback, requestId: randomUUID(), submissionVersion: 1, rubricVersion: 1 })
  assert(stale.status === 409, 'An earlier submission was marked')
  await press(student, 'Start personal writing')
  await student.getByText('Only you can see this writing.', { exact: true }).waitFor()
  await press(student, 'Start planning')
  assert(await field(student, 'Plan 1').inputValue() === '', 'Class notes appeared in the private draft')
  await field(student, 'Plan 1').fill('My private idea')
  await press(student, 'Save draft')
  await student.getByText('Draft saved.', { exact: true }).waitFor()
  await press(student, 'Back to workspace')
  await press(student, 'Writing workshop')
  assert(await field(student, 'Plan 1').inputValue() === 'My private idea', 'Saved writing did not resume')
  assert(!JSON.stringify((await api(teacher, root)).body).includes('My private idea'), 'Private plan leaked')
  for (const page of [teacher, student, family]) {
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Mobile writing overflow')
    assert(await page.evaluate(() => !localStorage.length && !sessionStorage.length), 'Pilot writing persisted on device')
  }
  await press(family, '繁體中文')
  await family.getByText('一項優點', { exact: true }).waitFor()
  await press(card, 'Withdraw version 2 from family')
  await family.getByText('暫無已分享的寫作。', { exact: true }).waitFor()
  assert(!(await family.locator('body').innerText()).includes('Friday concert'), 'Withdrawn writing still visible')
}
