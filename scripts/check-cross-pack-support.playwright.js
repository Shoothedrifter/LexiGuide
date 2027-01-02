// PILOT_CHECK=cross-pack-support via scripts/check-pilot.py on a disposable synthetic school.
export default async function crossPackSupport({ signIn, api, button, assert }) {
  const student = await signIn('student-a')
  await student.setViewportSize({ width: 375, height: 812 })
  const filter = student.getByRole('searchbox', { name: 'Search school readings' })
  await student.locator('.pilot-shelf article').first().waitFor()
  assert(await filter.count() === 1, 'Missing approved catalogue search')
  await filter.fill('lantern')
  assert(!await student.locator('.pilot-shelf article').count(), 'Personal reading surfaced in the school catalogue')
  await filter.fill('seed')
  assert(await student.locator('.pilot-shelf article').count() === 1, 'School filter did not match the correct version')
  await filter.clear()
  const card = student.locator('.question-card')
  const level = name => card.getByText('Reading support · ' + name, { exact: true }).waitFor()
  const open = async (title, resume = false) => {
    const story = student.getByRole('article').filter({ has: student.getByRole('heading', { name: title, exact: true }) })
    await button(story, resume ? 'Continue reading' : 'Start reading').click()
    await student.locator('#reading-question').waitFor()
  }
  const answer = async (id, reason) => {
    await student.locator('input[name="evidence"][value="' + id + '"]').check()
    await button(student, 'Submit selected sentence').click()
    await student.getByLabel('Why does this sentence support your answer?').fill(reason)
    await button(student, 'Submit explanation').press('Enter')
    await card.getByText('You connected the evidence to your answer.', { exact: true }).waitFor()
  }
  const next = async () => {
    await button(student, 'Next question').click()
    await card.getByText('Question 2 / 3', { exact: true }).waitFor()
  }

  await open('A New City')
  await level('Guided')
  await answer('p3s2', 'He finds it hard to make friends.')
  assert(!await button(student, 'Try Light').count(), 'Offered a reduction after just one success')
  await next()
  await answer('p4s1', 'He goes to the park every day.')
  await button(student, 'Try Light').press('Enter')
  await level('Light')
  await button(student, 'Back to workspace').click()
  const coach = student.locator('.reading-coach')
  // With the heading halfway down the phone, the expanded card would run under the navigation.
  await coach.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await coach.locator('summary').click()
  await coach.getByText('Finding evidence', { exact: true }).waitFor()
  await coach.getByText('Your choice · Light', { exact: true }).waitFor()
  await coach.getByText('Correct on the first try without hints · 2 / 2', { exact: true }).waitFor()
  assert(!await coach.getByText('Inference', { exact: true }).count(), 'Displayed a skill without evidence')
  await student.waitForFunction(() => {
    const box = document.querySelector('.reading-coach[open]')?.getBoundingClientRect()
    const navTop = document.querySelector('.role-rail').getBoundingClientRect().top
    return box && box.top >= 0 && box.right <= innerWidth && box.bottom <= navTop && navTop - box.bottom < 1
  })
  await student.waitForFunction(() => {
    const advice = document.querySelector('.coach-question').getBoundingClientRect()
    const pip = document.querySelector('.home-help')
    const button = pip.getBoundingClientRect()
    return getComputedStyle(pip).opacity === '0' || button.top >= advice.bottom || button.left >= advice.right
  })
  if (process.env.PILOT_CAPTURE) {
    await student.evaluate(() => document.fonts.ready)
    await student.screenshot({ path: 'output/playwright/pilot/reading-coach.png' })
  }

  const toggleCoach = () => coach.evaluate(el => new Promise(resolve => {
    el.addEventListener('toggle', () => requestAnimationFrame(() => resolve(scrollY)), { once: true })
    el.querySelector('summary').click()
  }))
  // Move down by one text line, then check that reopening restores exactly that distance.
  const line = await coach.locator('.coach-question').evaluate(el => Math.ceil(parseFloat(getComputedStyle(el).lineHeight)))
  const beforeCollapse = await student.evaluate(() => scrollY)
  assert(await toggleCoach() === beforeCollapse, 'Closing reading advice moved the page')
  const beforePartial = await student.evaluate(line => {
    window.scrollBy({ top: -line, behavior: 'instant' })
    return scrollY
  }, line)
  assert(beforeCollapse - beforePartial === line, 'Could not position one line behind navigation')
  assert(await toggleCoach() === beforeCollapse, 'Revealing one covered line scrolled the wrong distance')
  await toggleCoach()

  // Reopen with room for the whole card, away from the usual top-aligned position.
  const beforeReopen = await coach.evaluate(el => {
    window.scrollBy({ top: el.getBoundingClientRect().top - 100, behavior: 'instant' })
    return scrollY
  })
  assert(await toggleCoach() === beforeReopen, 'Fully visible reading advice moved the page')

  await open('The Seed Shelf')
  await level('Light')
  await card.getByText('You chose this level in an earlier practice.').waitFor()
  const workspace = (await api(student, '/api/pilot/workspace')).body
  const seed = workspace.learners[0].attempts.find(item => item.pack === 'seed-shelf.v1')
  const path = '/api/pilot/attempts/' + seed.attemptId
  const initial = (await api(student, path)).body
  assert(initial.help.skill === 'explicit-evidence' && initial.help.level === 2 && initial.version === 0,
    'Starting the new story did not inherit the confirmed evidence level')
  await answer('seed1', 'The shelf is outside their classroom.')
  await next()
  await level('Guided')
  await button(student, 'Get a hint').click()
  await card.locator('.lesson-hints li').waitFor()
  await button(student, 'Show Chinese question').click()
  await card.locator('p[lang="zh-Hant"]').waitFor()
  const before = (await api(student, path)).body
  assert(before.help.skill === 'inference' && before.help.level === 3 && before.hints.length === 1 && before.question.zh,
    'The unseen skill did not start at Guided with its own aids')

  const teacher = await signIn('teacher-a')
  await teacher.setViewportSize({ width: 375, height: 812 })
  await teacher.getByText('Support by skill', { exact: true }).press('Enter')
  const settings = teacher.locator('.skill-panel')
  await settings.getByText(/Learner level · Light/).waitFor()
  const adjust = async value => {
    const saved = teacher.waitForResponse(response => response.request().method() === 'PUT' &&
      response.url().endsWith('/api/pilot/learners/student-a/support/inference'))
    await settings.getByRole('combobox', { name: 'Teacher setting · Inference' }).selectOption(value)
    assert((await saved).ok(), 'Could not update the inference setting')
    await student.bringToFront()
  }
  const checkRestricted = async () => {
    await level('Exam-ready')
    await card.getByText('Your teacher set this level.', { exact: true }).waitFor()
    const text = await card.textContent()
    assert(!text.includes(before.hints[0].en) && !text.includes(before.question.zh),
      'Previously displayed help remained in the page after the teacher lock')
    const accessible = await card.ariaSnapshot()
    assert(!/Adjust support|Get a hint|Next hint|Show Chinese question|I don’t understand/.test(accessible),
      'A restricted control remained available to keyboard or screen reader users')
    const locked = (await api(student, path)).body
    assert(locked.help.locked && locked.help.level === 1 && locked.version === before.version &&
      !locked.hints.length && !locked.question.zh && !locked.frame && !locked.offeredHint && !locked.clarification,
    'The server returned restricted aids or changed reading history when locking')
  }
  await adjust('1')
  await checkRestricted()
  const stale = await api(student, path + '/actions', { action: 'hint', value: '', requestId: crypto.randomUUID(),
    version: before.version, supportVersion: before.help.supportVersion })
  assert(stale.status === 409, 'A request using the previous support policy succeeded')
  await student.reload()
  await open('The Seed Shelf', true)
  await checkRestricted()
  await adjust('')
  await level('Guided')
  await card.getByText('Adjust support', { exact: true }).waitFor()
  const unlocked = (await api(student, path)).body
  assert(!unlocked.help.locked && unlocked.version === before.version, 'Unlock changed recorded reading actions')
  await answer('seed4', 'The labels show different plants.')
  const report = (await api(teacher, path + '/report')).body
  assert(report.events.filter(event => event.action === 'hint').length === 1 &&
    report.events.filter(event => event.action === 'reason' && event.outcome === 'accepted').length === 2,
  'Rechecking support lost or duplicated an event')
  for (const page of [student, teacher]) {
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      'Reading or support settings overflowed at 375px')
  }
}
