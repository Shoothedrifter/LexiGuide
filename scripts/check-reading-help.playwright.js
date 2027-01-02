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
      Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class { constructor(text) { this.text = text } }, configurable: true })
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
        getVoices: () => [{ name: 'Samantha', lang: 'en-US', localService: true }],
        speak: utterance => { window.testSpeech.playing = true; window.testSpeech.text = utterance.text; utterance.onstart?.() },
        cancel: () => { window.testSpeech.cancelled = true; window.testSpeech.playing = false },
      } })
    })
    const extra = await browser.newContext({ viewport: { width: 375, height: 812 } })
    try {
      const help = await extra.newPage()
      const snapshots = []
      help.on('response', async response => {
        if (/\/api\/evidence-reading\/(open|[^/]+\/actions)$/.test(response.url()) && response.ok()) {
          const view = await response.json().catch(() => null)
          if (view) snapshots.push(view)
        }
      })
      await help.goto(origin + '/#read-city')
      const ask = button(help, 'I don’t understand')
      const card = help.locator('.question-card')
      const chosen = help.locator('input[value="p3s2"]')
      await chosen.check()
      const tools = help.getByRole('group', { name: 'Passage tools' })
      const paragraphs = tools.getByLabel('Focus on a paragraph')
      await paragraphs.selectOption('3')
      await button(tools, 'Enlarge passage').click()
      await button(tools, 'Word parts').click()
      await help.locator('mark[data-annotation="morphemes"]').first().waitFor()
      const px = await chosen.evaluate(node => Math.round(parseFloat(getComputedStyle(node.parentElement).fontSize)))
      await tools.getByText(px + ' px', { exact: true }).waitFor()
      if (await help.locator('.story-paragraph[data-focused=true] input:checked').count() !== 1) throw Error('Wrong paragraph highlighted')
      await button(tools, 'Clear tools').click()
      if (await paragraphs.inputValue() !== '0' || await help.locator('[data-annotation]').count() ||
        await button(tools, 'Enlarge passage').getAttribute('aria-pressed') !== 'false') throw Error('Passage tools not cleared')
      await ask.press('Enter')
      await button(help, 'Rephrase the question').press('Enter')
      await card.getByText('What problem does Leo describe himself?').waitFor()
      await help.reload()
      await card.getByText('What problem does Leo describe himself?').waitFor()
      await button(help, 'Word meanings').click()
      await card.getByText('A long seat for several people.').waitFor()
      await button(help, 'What do I do next?').click()
      await card.getByText(/Select one sentence in the story/).waitFor()
      await button(help, 'Go to my evidence').press('Enter')
      if (!await chosen.evaluate(el => document.activeElement === el)) throw Error('Help did not return to selected evidence')
      await ask.click()
      await button(help, 'Back to the question').press('Enter')
      if (!await ask.evaluate(el => el === document.activeElement) || !await chosen.isChecked()) throw Error('Lost focus or choice')
      await button(help, 'Get a hint').click()
      await help.locator('.lesson-hints li').waitFor()
      await card.getByText('Hints used · 1 / 4', { exact: true }).waitFor()
      await help.getByText('Adjust support', { exact: true }).click()
      await button(help, 'One level more').click()
      await card.getByText(/Reading support · Full/).waitFor()
      await ask.click()
      await button(help, 'Word meanings').click()
      await card.getByText('A long seat for several people.').waitFor()
      for (const level of ['Guided', 'Light', 'Exam-ready']) {
        await button(help, 'One level less').click()
        await card.getByText('Reading support · ' + level, { exact: true }).waitFor()
        if (level === 'Light') {
          await ask.click()
          if (await button(help, 'Word meanings').count()) throw Error('Gloss in Light')
        }
      }
      const tree = await help.locator('main').ariaSnapshot()
      await tools.getByText('Word markings are off at this support level.', { exact: true }).waitFor()
      if (await button(tools, 'Word parts').count()) throw Error('Restricted marking control exposed')
      if (/I don’t understand|word meaning|Show Chinese question|Get a hint|Next hint|Look for a difficulty|Listen to the story|長椅/.test(tree)) throw Error('Hidden aid in accessibility tree')
      for (const view of snapshots) {
        if (view.help.policyVersion !== 'reading-v1' || /"evidence":|"reasons":|Leo has trouble making friends|Read paragraph 3/i.test(JSON.stringify(view))) throw Error('Private rubric or future hint')
        if (view.help.level < 3 && view.clarification?.kind === 'word') throw Error('Unauthorized words')
        if (view.help.level === 1 && (view.clarification || view.offeredHint || view.hints.length || view.question.zh || view.frame)) throw Error('Independent aid')
      }
      if (new Set(snapshots.map(v => v.help.level)).size !== 4) throw Error('Missing support level')
      await button(help, 'One level more').click()
      await ask.waitFor()
      await button(help, 'Submit selected sentence').click()
      await help.getByRole('textbox').fill('My own draft')
      await ask.click()
      await button(help, 'What do I do next?').click()
      await card.getByText(/Explain in your own words/).waitFor()
      if (await help.getByRole('textbox').inputValue() !== 'My own draft') throw Error('Lost draft')
      const log = await extra.newPage()
      await log.goto(origin + '/' + await help.getByRole('link', { name: /Open live teacher report/ }).getAttribute('href'))
      await log.getByText('Asked to rephrase the question').waitFor()
      if (await log.getByText('Asked for word meanings').count() !== 2 || await log.getByText('Asked about the next step').count() !== 2 ||
        await log.getByText('Requested hint 1', { exact: true }).count() !== 1) throw Error('Help totals')
      await log.close()
      await help.close()
    } finally { await extra.close() }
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
    const spoken = await student.evaluate(() => window.testSpeech.text)
    const story = await student.locator('.story-sentence span').allTextContents()
    if (spoken !== story.join(' ')) throw Error('Read-aloud contains text outside the story')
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
    await button(teacher, '繁中').click()
    if (!(await teacher.locator('.report-question h3').last().innerText()).includes('Which sentence shows Mina')) {
      throw Error('Teacher translated the independent measurement question')
    }
    await button(teacher, 'English').click()

    const other = await browser.newContext()
    try {
      const second = await other.newPage()
      await second.goto(origin + '/#read-city')
      const firstChoice = second.locator('input[value="p3s2"]')
      await firstChoice.check()
      await button(second, 'Try an independent question').click()
      await button(second, 'Switch to guided practice').waitFor()
      if (await button(second, 'Submit selected sentence').isEnabled()) throw Error('Practice choice leaked into independent question')
      await second.locator('input[value="f4"]').check()
      await button(second, 'Switch to guided practice').click()
      await button(second, 'Get a hint').click()
      await second.locator('.lesson-hints li').waitFor()
      await button(second, 'Leave this check').click()
      await second.getByText('Question 1 / 3', { exact: true }).waitFor()
      if (!await firstChoice.isChecked()) throw Error('Independent choice replaced a practice selection')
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
    return { fourLevels: true, clarifyAndHintSeparated: true, focusAndDraft: true, fadingAndUndo: true, twoHintLimit: true, retainedSelection: true, speechCancelled: true,
      bilingualIndependentCheck: true, independentScore: '1/1', transferredBeforeFirstPick: '0/1', practiceResumed: true }
  } catch (error) {
    const screens = await Promise.all(context.pages().map(page => page.locator('main').innerText({ timeout: 2000 }).catch(() => 'No reading page')))
    throw Error(error.message + '\n' + screens.join('\n---\n'))
  } finally { await context.close() }
}
