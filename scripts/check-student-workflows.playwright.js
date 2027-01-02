// Run with playwright-cli run-code --filename against the local application.
async initial => {
  const origin = await initial.evaluate(() => location.origin)
  const context = await initial.context().browser().newContext({ viewport: { width: 375, height: 812 } })
  const page = await context.newPage()
  const httpErrors = []
  page.on('response', r => { if (r.status() >= 400) httpErrors.push(r.status()) })
  try {
    const link = name => page.getByRole('link', { name, exact: true })
    const previewLink = page.getByRole('region', { name: 'A New City' }).getByRole('link', { name: 'Read first' })
    const button = name => page.getByRole('button', { name, exact: true })
    const errors = []
    let actions = 0
    let opened = 0
    page.on('pageerror', e => errors.push(e.message))
    page.on('request', req => {
      if (req.url().endsWith('/actions')) actions++
      if (req.url().endsWith('/evidence-reading/open')) opened++
    })
    await page.goto(origin + '/#read')
    await previewLink.click()
    await page.getByRole('textbox').fill('He might meet a neighbour.')
    await page.reload()
    if (await page.getByRole('textbox').inputValue() !== 'He might meet a neighbour.') throw Error('Prediction lost')
    await button('Back to Read').click()
    if (await previewLink.evaluate(el => document.activeElement !== el)) throw Error('Shelf focus lost')
    if (opened || actions) throw Error('Preview created an attempt or recorded an action')
    await previewLink.click()
    await link('I am ready').click()
    const pick = page.locator('input[value="p3s2"]')
    await pick.check()
    await link('Me').click()
    await link('Set up').click()
    await link('Create learner profile').click()
    await page.getByLabel('Your first name or nickname').fill('River')
    await button('Choose what to keep').click()
    await button('Save profile').click()
    await link('Edit learner profile').click()
    const profile = () => page.evaluate(() => JSON.parse(localStorage.getItem('lexiguide.student')))
    const before = await profile()
    await page.getByLabel('Your first name or nickname').fill('New name')
    await button('Cancel').click()
    if ((await profile()).name !== 'River') throw Error('Cancel saved changes')
    await link('Edit learner profile').click()
    await page.getByLabel('Your form').selectOption('Form 2')
    await button('Save profile').click()
    const after = await profile()
    if (before.studentId !== after.studentId || before.createdAt !== after.createdAt || after.grade !== 'Form 2') throw Error('Edit changed learner identity')
    await link('My page').click()
    await page.getByLabel('My page background').selectOption('Lavender')
    await link('Read').click()
    await link('Continue reading').click()
    await pick.waitFor()
    if (!await pick.isChecked() || actions) throw Error('Reading changed on profile save')
    await button('bench · word meaning').click()
    await page.getByRole('status').filter({ hasText: 'Saved to Words' }).waitFor()
    await button('Back to sentence').click()
    if (!await pick.isChecked() || actions !== 1) throw Error('Lookup should record one support action and retain the selection')
    await link('Words').click()
    await link('Words from my reading').waitFor()
    await page.getByText('8 ready to review', { exact: true }).waitFor()
    const nextRound = page.getByRole('region', { name: 'Next review round' })
    await nextRound.getByText('Words from my reading', { exact: true }).waitFor()
    await nextRound.getByText('1 word this round', { exact: true }).waitFor()
    await nextRound.getByRole('button', { name: 'Review 1 now' }).click()
    await page.getByRole('heading', { name: 'Words from my reading' }).waitFor()
    if (await page.getByRole('progressbar', { name: 'Round progress' }).getAttribute('max') !== '1') throw Error('Advertised round did not match the actual cards')
    await link('All packs').click()
    if (!await button('New pack').count()) throw Error('Missing personal pack creation entry')
    await link('The Seed Shelf words').click()
    const modes = page.getByRole('group', { name: 'Practice activities' }).getByRole('button')
    if (await modes.count() !== 6) throw Error('Expected six direct practice modes')
    for (const [index, mode] of ['learn', 'flip', 'match', 'syllables', 'listen', 'spell'].entries()) {
      await modes.nth(index).click()
      if (await page.getByLabel('Practice mode').inputValue() !== mode) throw Error('Wrong practice activity ' + mode)
      if (mode === 'flip') await button('Show meaning').click()
      if (mode === 'spell') {
        await button('Study the word').click()
        await page.locator('.word-question h3').filter({ hasText: 'shelf' }).waitFor()
        if (await button('Check spelling').count()) throw Error('Answerable while spelling was visible')
        await button('Hide and spell').click()
        if (await page.locator('.word-question h3').count() || !await page.getByLabel('Spelling', { exact: true }).evaluate(el => el === document.activeElement)) throw Error('Spelling preview not cleared')
      }
      await link('Back to this pack').click()
      await page.getByText('7 due for review', { exact: true }).waitFor()
      await page.getByText('5 words this round', { exact: true }).waitFor()
    }
    await button('Make a copy').click()
    await page.getByRole('heading', { name: 'Copy of The Seed Shelf words', exact: true }).waitFor()
    await page.getByLabel('Word list', { exact: true }).fill('shelf = already here\nno separator')
    await button('Check words').click()
    await page.getByRole('alert').filter({ hasText: '1, 2' }).waitFor()
    if (await button('Add checked words').count()) throw Error('Invalid rows accepted')
    await page.getByLabel('Word list', { exact: true }).fill('rain = Falling water\nsun = Our star')
    await button('Check words').click()
    await button('Add checked words').click()
    await link('Edit rain').waitFor()
    await button('Review up to five').click()
    await button('Show meaning').click()
    await page.getByLabel('Practice mode').selectOption('spell')
    await page.reload()
    await page.getByLabel('Spelling', { exact: true }).fill('shelf')
    await button('Check spelling').click()
    await link('Back to this pack').click()
    await page.getByText('8 due for review', { exact: true }).waitFor()
    await link('All packs').click()
    await link('The Seed Shelf words').click()
    await page.getByText('7 due for review', { exact: true }).waitFor()
    if (await link('Edit rain').count()) throw Error('Copy changed source pack')
    // Drill all seven missed words after two scheduled rounds. An extra round must
    // reach the sixth card without changing the next review or the missed list.
    const roundProgress = page.getByRole('progressbar', { name: 'Round progress' })
    for (const size of [5, 2]) {
      await button('Review up to five').click()
      if (await roundProgress.getAttribute('max') !== String(size)) throw Error('Scheduled round size changed')
      for (let i = 0; i < size; i++) {
        await button('Show meaning').click()
        await button('Not yet').click()
      }
      await page.getByRole('heading', { name: 'Set finished' }).waitFor()
      await link('Back to this pack').click()
    }
    const dates = () => page.getByText(/^Next review · /).allTextContents()
    const beforeExtra = await dates()
    for (const start of ['Practise missed words', 'Flashcards']) {
      await button(start).click()
      if (await roundProgress.getAttribute('max') !== '7') throw Error('Extra practice hides later words · ' + start)
      await page.getByLabel('Practice mode').selectOption('flip')
      for (let i = 0; i < 5; i++) {
        await button('Show meaning').click()
        await button('I knew it').click()
      }
      await page.getByRole('heading', { name: 'notebook', exact: true }).filter({ hasText: /note·?book/ }).waitFor()
      await button('Show meaning').waitFor()
      await link('Back to this pack').click()
      if (JSON.stringify(await dates()) !== JSON.stringify(beforeExtra)) throw Error('Extra practice changed review dates')
    }
    await link('All packs').click()
    await link('Words from my reading').click()
    await link('Edit bench').click()
    await page.getByLabel('Meaning', { exact: true }).fill('A long seat in a park.')
    await button('Save word').click()
    await page.clock.setFixedTime(new Date('2027-01-05T12:00:00'))
    await button('Review up to five').click()
    await button('Show meaning').click()
    await button('I knew it').click()
    await page.getByRole('heading', { name: 'Set finished' }).waitFor()
    await page.reload()
    await link('Back to this pack').click()
    await page.getByText('0 due for review').waitFor()
    await page.getByText('Next review · 2027-01-06').waitFor()
    for (const [today, expected, reply] of [
      ['2027-01-06', '2027-01-09', 'I knew it'], ['2027-01-09', '2027-01-16', 'I knew it'],
      ['2027-01-16', '2027-02-06', 'I knew it'], ['2027-02-06', '2027-02-07', 'Not yet'],
    ]) {
      await page.clock.setFixedTime(new Date(today + 'T12:00:00'))
      await page.reload()
      if (today === '2027-01-09') {
        await button('Listen and choose').click()
        await button('A long seat in a park.').click()
      } else {
        await button('Review up to five').click()
        await button('Show meaning').click()
        await button(reply).click()
      }
      await link('Back to this pack').click()
      await page.getByText('Next review · ' + expected).waitFor()
    }
    await link('Write').click()
    await link('Compose · My Best Day').click()
    await button('I understand').click()
    await page.getByLabel('Plan note 1').fill('A walk by the sea')
    await button('Start writing').click()
    const first = 'We walked along the water and watched a small boat come home.'
    await page.getByLabel('Story draft').fill(first)
    await button('Save and leave').click()
    await page.reload()
    await link('Continue composing · My Best Day').click()
    if (await page.getByLabel('Story draft').inputValue() !== first) throw Error('Composition lost')
    await button('I have a draft').click()
    await page.getByLabel('Story draft').fill(first + ' I felt calm.')
    await button('Back one step').click()
    if (await page.getByLabel('Story draft').inputValue() !== first) throw Error('Revision replaced first draft')
    await button('Return to my revision').click()
    await button('Get feedback').click()
    await page.getByText(first, { exact: true }).waitFor()
    await page.getByText(first + ' I felt calm.', { exact: true }).waitFor()
    for (const [category, answers] of Object.entries({ school: [0, 1], dse: [2, 0], game: [1, 0], chinese: [2, 1] })) {
      const zh = category === 'chinese'
      await page.goto(origin + '/#practice/' + category)
      await link(zh ? '開始練習' : 'Start exercise').click()
      for (const [index, selected] of answers.entries()) {
        if (category === 'game' && index === 0) { await button('re').click(); await button('read').click() }
        else await page.getByRole('radio').nth(selected).check()
        await button(zh ? '核對答案' : 'Check answer').click()
        if (index === 0) await page.reload()
        await button(index === 0 ? zh ? '下一題' : 'Next question' : zh ? '完成' : 'Finish').click()
      }
      await page.getByText('2 / 2', { exact: true }).waitFor()
    }
    await page.goto(origin + '/#check')
    await link('reading · Start').click()
    await page.getByRole('radio').nth(1).check()
    await link('Stop for now').click()
    await link('reading · Continue').click()
    await page.reload()
    if (!await page.getByRole('radio').nth(1).isChecked()) throw Error('Starting check lost partial progress')
    await button('Finish this skill').click()
    await page.getByText('Your response · Rosa decided to walk home.').waitFor()
    if (errors.length) throw Error(errors.join('\n'))
    return { previewWithoutAttempt: true, shelfFocus: true, preservedLearnerAndSelection: true, reviewIntervals: [1, 3, 7, 21], missedCardDays: 1, writingRevision: true, originalExercises: 4, resumedStartingCheck: true }
  } catch (error) {
    throw Error(error.message + ' on ' + (await page.evaluate(() => location.hash)) + ' HTTP ' + httpErrors.join(','))
  } finally { await context.close() }
}
