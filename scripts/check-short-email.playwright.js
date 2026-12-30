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
    await link(teacher, 'Robin').click()
    const work = teacher.getByRole('article').filter({ has: teacher.getByRole('heading', { name: title, exact: true }) })
    await work.getByText('Assigned', { exact: true }).waitFor()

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
