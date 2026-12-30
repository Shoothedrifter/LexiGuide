// Run with playwright-cli run-code --filename on the local LexiGuide site.
async currentPage => {
  const origin = await currentPage.evaluate(() => location.origin)
  const browser = currentPage.context().browser()
  const button = (page, name) => page.getByRole('button', { name, exact: true })
  const answer = async (page, id, explanation) => {
    await page.locator('input[value="' + id + '"]').check()
    await button(page, 'Submit selected sentence').click()
    await page.getByRole('textbox').fill(explanation)
    await button(page, 'Submit explanation').click()
  }
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } })
  const exceptions = []
  context.on('weberror', event => exceptions.push(event.error().message))
  try {
    // Hold a local utterance open so cancellation can be observed without a system voice.
    await context.addInitScript(() => {
      window.testSpeech = { playing: false, cancelled: false }
      Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class {}, configurable: true })
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
        getVoices: () => [{ name: 'Samantha', lang: 'en-US', localService: true }],
        speak: utterance => { window.testSpeech.playing = true; utterance.onstart?.() },
        cancel: () => { window.testSpeech.cancelled = true; window.testSpeech.playing = false },
      } })
    })
    const student = await context.newPage()
    await student.goto(origin)
    await button(student, 'Start reading').click()
    const popup = student.waitForEvent('popup')
    await student.getByRole('link', { name: /Open live teacher report/ }).click()
    const teacher = await popup
    await answer(student, 'p3s2', 'He finds it hard to make friends.')
    await button(student, 'Next question').click()
    await answer(student, 'p4s1', 'He goes to the park every day.')
    await button(student, 'Try Light').click()
    await teacher.getByText('Accepted suggestion · Guided → Light').waitFor()
    await student.reload()
    await button(student, 'Return to Guided').click()
    await teacher.getByText('Restored previous level · Light → Guided').waitFor()
    await button(student, 'Next question').click()
    await student.getByText('Adjust support', { exact: true }).click()
    await button(student, 'One level less').click()
    const selected = student.locator('input[value="p4s2"]')
    await selected.check()
    await button(student, 'Get a hint').click()
    await button(student, 'Next hint').click()
    await button(student, 'Switch to Guided for more hints').click()
    await button(student, 'Show Chinese question').click()
    if (!await selected.isChecked()) throw Error('Support change lost the evidence selection')
    await button(student, 'Listen to the story').click()
    await student.waitForFunction(() => window.testSpeech.playing)
    await button(student, 'Try an independent question').click()
    await student.getByRole('heading', { name: 'On the Ferry' }).waitFor()
    if (!await student.evaluate(() => window.testSpeech.cancelled && !window.testSpeech.playing)) throw Error('Speech did not stop')
    await button(student, '繁中').click()
    await student.reload()
    await student.getByRole('heading', { name: /Which sentence shows Mina/ }).waitFor()
    if (await student.locator('.question-card [lang="zh-Hant"], .lesson-hints, .passage .help-controls').count()) {
      throw Error('Restricted content appeared in the independent question')
    }
    await button(student, 'English').click()
    await answer(student, 'f4', 'She moves her bag to free the seat.')
    await button(student, 'Finish check').click()
    await student.getByText('Question 3 / 3', { exact: true }).waitFor()
    if (!await selected.isChecked()) throw Error('Did not restore the previous practice selection')
    await teacher.locator('.check-summary').getByText('1 / 1', { exact: true }).waitFor()
    await teacher.locator('.report-stats').getByText('2 / 2', { exact: true }).waitFor()
    await teacher.getByText('Finished the check', { exact: true }).waitFor()

    const other = await browser.newContext()
    try {
      const second = await other.newPage()
      await second.goto(origin + '/#read-city')
      await button(second, 'Try an independent question').click()
      await button(second, 'Switch to guided practice').click()
      await button(second, 'Get a hint').click()
      await second.locator('.lesson-hints li').waitFor()
      await button(second, 'Leave this check').click()
      await second.getByText('Question 1 / 3', { exact: true }).waitFor()
      const otherReport = await other.newPage()
      const href = await second.getByRole('link', { name: /Open live teacher report/ }).getAttribute('href')
      await otherReport.goto(origin + '/' + href)
      await otherReport.getByText('Switched to guided practice before the first choice.').waitFor()
      await otherReport.locator('.check-summary').getByText('0 / 1', { exact: true }).waitFor()
      await otherReport.locator('.report-stats').getByText('0 / 0', { exact: true }).waitFor()
    } finally { await other.close() }
    for (const page of [student, teacher]) {
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Mobile overflow')
    }
    if (exceptions.length) throw Error(exceptions.join(' | '))
    return { fadingAndUndo: true, twoHintLimit: true, retainedSelection: true, speechCancelled: true,
      bilingualIndependentCheck: true, independentScore: '1/1', transferredBeforeFirstPick: '0/1', practiceResumed: true }
  } catch (error) {
    const screens = await Promise.all(context.pages().map(page => page.locator('main').innerText({ timeout: 2000 }).catch(() => 'No reading page')))
    throw Error(error.message + '\n' + screens.join('\n---\n'))
  } finally { await context.close() }
}
