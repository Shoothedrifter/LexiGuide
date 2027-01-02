// Run via playwright-cli run-code --filename on the local LexiGuide application.
async initial => {
  const origin = await initial.evaluate(() => location.origin)
  const browser = initial.context().browser()
  const studentContext = await browser.newContext({ viewport: { width: 375, height: 812 } })
  const teacherContext = await browser.newContext()
  const pupil = await studentContext.newPage()
  const teacher = await teacherContext.newPage()
  const title = 'A seed swap invitation'
  const link = (page, name) => page.getByRole('link', { name, exact: true })
  const button = (page, name) => page.getByRole('button', { name, exact: true })
  const click = name => button(pupil, name).click()
  const values = async (label, expected) => {
    if (await pupil.getByLabel(label, { exact: true }).inputValue() !== expected) throw Error('Value lost in ' + label)
  }
  const errors = []
  const submissions = []
  for (const page of [pupil, teacher]) {
    page.on('pageerror', e => errors.push(e.message))
    page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + new URL(r.url()).pathname) })
  }
  pupil.on('request', req => {
    if (req.method() === 'POST' && req.url().endsWith('/demo-classrooms/view')) {
      const data = req.postDataJSON()
      if (data.action === 'submit') submissions.push(data)
    }
  })
  try {
    await pupil.goto(origin + '/#demo')
    await click('Create demo classroom')
    const teacherHash = await link(pupil, 'teacher · Ms Lee').getAttribute('href')
    const pupilHash = await link(pupil, 'student · Robin').getAttribute('href')
    await teacher.goto(origin + '/' + teacherHash)
    await link(teacher, 'Set work').click()
    await teacher.getByRole('combobox', { name: /^Writing task/ }).selectOption({ label: 'Short email · ' + title })
    const prompt = await teacher.getByLabel('Instructions').inputValue()
    await teacher.getByLabel('Assign to').selectOption('robin')
    await teacher.getByLabel('Due date').fill('2027-02-10')
    await button(teacher, 'Publish assignment').click()
    await button(teacher, 'Confirm publication').click()
    await link(teacher, 'Robin').click()
    const work = teacher.getByRole('article').filter({ has: teacher.getByRole('heading', { name: title, exact: true }) })
    await work.getByText('Assigned', { exact: true }).waitFor()

    await pupil.goto(origin + '/#write')
    await pupil.getByRole('link', { name: /Compose · A seed swap invitation/ }).waitFor()
    if (!await button(pupil, 'Short email').count()) throw Error('Missing writing genre filter')
    await pupil.getByLabel('Demo classwork').selectOption({ label: 'Include demo work · Robin' })
    await link(pupil, 'Open classwork · ' + title).waitFor()
    await click('Short email')
    await pupil.getByRole('region', { name: 'Class assignments' }).getByRole('link', { name: 'Open classwork · ' + title }).waitFor()
    await pupil.getByRole('region', { name: 'Personal practice' }).getByRole('link', { name: /Compose · A seed swap/ }).waitFor()
    if (await link(pupil, 'Compose · My Best Day').count()) throw Error('Story still listed in email results')
    await click('All')
    await click('My teacher’s task')
    await pupil.getByLabel('Task instructions').fill('Share an idea for our garden.')
    if (!await pupil.getByLabel('Type of text').count()) throw Error('Custom task has no text type')
    await pupil.getByLabel('Type of text').selectOption('journal')
    await pupil.getByLabel('Word target').fill('4')
    if (await pupil.getByLabel('Word target').evaluate(input => input.validity.valid)) throw Error('Target shorter than feedback minimum')
    await pupil.getByLabel('Word target').fill('70')
    await click('Start personal writing')
    await pupil.getByText('Share an idea for our garden.', { exact: true }).waitFor()
    if (!/^#write\/task\/custom-[0-9a-f-]+\/understand$/.test(new URL(pupil.url()).hash)) throw Error('Custom prompt in URL')
    await click('I understand')
    await pupil.getByLabel('Plan note 1').fill('Grow mint')
    await click('Save and leave')
    await pupil.locator('.writing-tile[data-returned=true]:focus').filter({ hasText: 'Share an idea for our garden.' }).waitFor()
    await link(pupil, 'Open writing task').click()
    await pupil.getByLabel('Your first name or nickname').fill('River')
    await pupil.getByRole('checkbox', { name: /Keep drafts/ }).check()
    await click('Continue')
    await link(pupil, 'Write').click()
    await pupil.reload()
    await click('Journal')
    await link(pupil, 'Continue composing · Share an idea for our garden.').click()
    await values('Plan note 1', 'Grow mint')
    await click('Save and leave')
    if (await button(pupil, 'Journal').getAttribute('aria-pressed') !== 'true' || await link(pupil, 'Compose · My Best Day').count()) throw Error('Writing category lost on return')
    await link(pupil, 'Continue composing · Share an idea for our garden.').click()
    await click('Start writing')
    await pupil.getByLabel('Story draft').fill('Let us plant some mint in our garden together.')
    await click('I have a draft')
    await click('Get feedback')
    if (await button(pupil, 'Submit to demo teacher').count()) throw Error('Personal prompt became an assignment')
    await click('Save and leave')
    await link(pupil, 'Me').click()
    await pupil.locator('.me-shelf').waitFor()
    const savedPrompt = pupil.locator('.me-shelf a[href^="#write/task/custom-"]')
    if (await savedPrompt.count() !== 1 || !(await savedPrompt.innerText()).includes('Share an idea for our garden.')) {
      throw Error('Completed personal prompt missing from this learner’s shelf')
    }
    await savedPrompt.click()
    await pupil.getByText('Let us plant some mint in our garden together.', { exact: true }).first().waitFor()
    const other = await teacherContext.newPage()
    await other.goto(pupil.url())
    await other.getByRole('heading', { name: 'Task unavailable' }).waitFor()
    if ((await other.locator('main').innerText()).includes('garden')) throw Error('A custom prompt crossed learner profiles')
    await other.close()

    async function open(personal) {
      if (personal) {
        await pupil.goto(origin + '/#write')
        await pupil.getByRole('link', { name: /^(Compose|Continue composing) · A seed swap invitation/ }).click()
      } else {
        await pupil.goto(origin + '/' + pupilHash)
        await link(pupil, title).click()
        await link(pupil, 'Open assignment draft').click()
      }
    }
    const noteLabels = ['Why are you inviting Sam?', 'When and where will you meet?', 'What should Sam bring?', 'How will you ask for a reply?']
    const practice = {
      personal: true, notes: ['Sam likes growing herbs', 'Monday at the library', 'Mint seeds', 'Ask about Monday'],
      subject: 'Mint at the library', body: 'Hi Sam,\nCome to the library with mint seeds.\nRobin',
      revisedSubject: 'Mint swap on Monday', revised: 'Hi Sam,\n\nMeet me at the library on Monday at two. Bring mint seeds. Can you come?\n\nRobin',
    }
    const assigned = {
      personal: false, notes: ['Welcome Sam to the garden', 'Friday by the gate', 'Bean seeds', 'Ask for a reply by Thursday'],
      subject: 'Beans for Friday', body: 'Dear Sam,\nBring beans to the garden on Friday.\nRobin',
      revisedSubject: 'Friday seed swap at the gate', revised: 'Dear Sam,\n\nMeet us at the garden gate on Friday at three. Bring bean seeds. Can you reply by Thursday?\n\nRobin\n',
    }
    for (const task of [practice, assigned]) {
      await open(task.personal)
      await pupil.getByText(prompt, { exact: true }).waitFor()
      const steps = pupil.locator('.writing-studio ol').first().getByRole('listitem')
      if (await steps.count() !== 5 || await steps.first().getAttribute('aria-current') !== 'step') throw Error('Writing progress missing')
      await pupil.getByText('Reader · Sam, a new classmate').waitFor()
      await click('I understand')
      for (const [i, label] of noteLabels.entries()) await pupil.getByLabel(label).fill(task.notes[i])
      await click('Save and leave')
    }
    for (const task of [practice, assigned]) {
      await open(task.personal)
      await pupil.reload()
      for (const [i, label] of noteLabels.entries()) await values(label, task.notes[i])
      await click('Start writing')
      await pupil.getByLabel('Email subject').fill(task.subject)
      await pupil.getByLabel('First email draft').fill(task.body)
      await click('Save and leave')
    }
    for (const task of [practice, assigned]) {
      await open(task.personal)
      await pupil.reload()
      await values('Email subject', task.subject)
      const plan = pupil.locator('.writing-studio aside details').first()
      const starters = pupil.locator('.writing-studio aside details').nth(1)
      if (await starters.evaluate(el => el.open)) throw Error('Mobile sentence starters should open on request')
      await starters.locator('summary').click()
      await button(pupil, 'Hi Sam,').waitFor()
      if (await plan.evaluate(el => el.open)) throw Error('Sentence starters also opened plan')
      await starters.locator('summary').click()
      if (await plan.evaluate(el => el.open || document.documentElement.scrollWidth > innerWidth)) throw Error('Mobile draft sidebar expanded past viewport')
      await pupil.setViewportSize({ width: 1440, height: 900 })
      const editor = await pupil.locator('.writing-studio textarea').boundingBox()
      const side = await plan.boundingBox()
      if (editor.width !== 642 || side.width !== 402 || side.x < editor.x + editor.width) throw Error('Writing editor is not beside the plan')
      await pupil.setViewportSize({ width: 375, height: 812 })
      await values('First email draft', task.body)
      await click('I have a draft')
      await values('Email subject', task.subject)
      await values('Revised email', task.body)
      await pupil.getByLabel('Email subject').fill(task.revisedSubject)
      await pupil.getByLabel('Revised email').fill(task.revised)
      await click('Save and leave')
    }
    for (const task of [practice, assigned]) {
      await open(task.personal)
      await pupil.reload()
      await values('Email subject', task.revisedSubject)
      await values('Revised email', task.revised)
      await click('Back one step')
      await values('First email draft', task.body)
      await values('Email subject', task.subject)
      const updatedFirst = task.body + '\nPS. See you soon.'
      await pupil.getByLabel('First email draft').fill(updatedFirst)
      await click('Return to my revision')
      await values('Revised email', task.revised)
      await click('Get feedback')
      const bodies = await pupil.locator('.writing-studio .draft-text').allTextContents()
      if (bodies[0] !== updatedFirst || bodies[1] !== task.revised) throw Error('First draft and revision mixed')
      if (task.personal && await button(pupil, 'Submit to demo teacher').count()) throw Error('Personal email offered submission')
    }
    await teacher.reload()
    await work.getByText('Assigned', { exact: true }).waitFor()
    if (submissions.length) throw Error('Autosave submitted a draft')
    async function expectVersion(n, subject, body) {
      await teacher.reload()
      await work.getByText('Version ' + n, { exact: true }).waitFor()
      await work.getByText('Subject · ' + subject, { exact: true }).waitFor()
      if (await work.locator(':scope > .draft-text').textContent() !== body) throw Error('Submitted body changed in version ' + n)
    }
    await click('Submit to demo teacher')
    await button(pupil, 'Version submitted').waitFor()
    await pupil.reload()
    if (!await button(pupil, 'Version submitted').isDisabled()) throw Error('Submission receipt lost on reload')
    await expectVersion(1, assigned.revisedSubject, assigned.revised)
    await click('Change my draft')
    const newSubject = 'Updated time for Friday'
    const newBody = assigned.revised.replace('at three', 'at four')
    await pupil.getByLabel('Email subject').fill(newSubject)
    await pupil.getByLabel('Revised email').fill(newBody)
    await click('Get feedback')
    await expectVersion(1, assigned.revisedSubject, assigned.revised)
    await click('Submit to demo teacher')
    await button(pupil, 'Version submitted').waitFor()
    await expectVersion(2, newSubject, newBody)
    await work.getByText('Previous submissions', { exact: true }).click()
    await work.locator('details').getByText('Subject · ' + assigned.revisedSubject, { exact: true }).waitFor()
    if (await work.locator('details .draft-text').textContent() !== assigned.revised) throw Error('History lost the original submission')
    await open(true)
    await pupil.reload()
    await click('Change my draft')
    await values('Email subject', practice.revisedSubject)
    await values('Revised email', practice.revised)
    if (submissions.length !== 2 || submissions.some(v => 'notes' in v || 'initial' in v)) throw Error('Unexpected submission payload')
    if (errors.length) throw Error(errors.join(', '))
    return { samePrompt: true, independentPlans: 2, independentFirstDrafts: 2, independentRevisions: 2, teacherVersions: 2 }
  } catch (cause) {
    throw Error([cause.message, ...errors, await pupil.locator('body').innerText(), await teacher.locator('body').innerText()].join('\n'))
  } finally {
    await Promise.all([studentContext.close(), teacherContext.close()])
  }
}
