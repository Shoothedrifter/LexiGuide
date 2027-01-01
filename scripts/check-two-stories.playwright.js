// Run against the local application with playwright-cli run-code --filename.
async initial => {
  const origin = await initial.evaluate(() => location.origin)
  const context = await initial.context().browser().newContext({ viewport: { width: 375, height: 812 } })
  const page = await context.newPage()
  const link = name => page.getByRole('link', { name, exact: true })
  const button = name => page.getByRole('button', { name, exact: true })
  const card = title => page.getByRole('region', { name: title, exact: true })
  const radio = id => page.locator('input[value="' + id + '"]')
  const draft = page.getByRole('textbox', { name: 'Why does this sentence support your answer?' })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + new URL(r.url()).pathname) })
  const city = 'A New City'
  const seed = 'The Seed Shelf'
  async function open(title, name) {
    await link('Read').click()
    await card(title).getByRole('link', { name, exact: true }).click()
    await page.getByRole('heading', { name: title, exact: true }).waitFor()
  }
  async function lookup(term, pack) {
    await button(term + ' · word meaning').click()
    await page.getByRole('dialog').getByText('Saved to ' + pack + '.', { exact: true }).waitFor()
    if (term === 'bench') {
      for (const width of [1440, 320, 375]) {
        await page.setViewportSize({ width, height: 812 })
        const box = await page.getByRole('dialog').boundingBox()
        if (!box || box.x < 0 || box.x + box.width > width || box.y < 0 || box.y + box.height > 812) {
          throw Error('Word meaning moved off screen at ' + width)
        }
      }
    }
    await button('Back to sentence').click()
    // Native dialog close events are queued. Wait for focus to return to the actual word.
    await button(term + ' · word meaning').and(page.locator(':focus')).waitFor({ timeout: 2000 })
  }
  async function submitReason(text) {
    await draft.fill(text)
    await button('Submit explanation').click()
  }
  async function reviewOne(pack, word) {
    await link('Words').click()
    await link(pack).click()
    await button('Review up to five').click()
    await page.getByRole('heading', { name: word, exact: true }).waitFor()
    await button('Show meaning').click()
    await button('I knew it').click()
    await link('Back to this pack').click()
  }
  async function inspectReport(hash, title, expected, otherText) {
    const report = await context.newPage()
    try {
      await report.goto(origin + '/' + hash)
      await report.getByRole('heading', { name: title, exact: true }).waitFor()
      await report.getByText(expected, { exact: true }).waitFor()
      if (await report.getByText(otherText, { exact: true }).count()) throw Error('Reports mixed between stories')
    } finally { await report.close() }
  }
  try {
    await page.clock.setFixedTime(new Date('2027-02-01T12:00:00'))
    await page.goto(origin)
    await button('Start reading').waitFor()
    if (!await page.getByText('This is a sample story for your first reading.', { exact: true }).isVisible()) throw Error('Home did not explain the first story')
    await link('Read').click()
    const school = button('School and nature')
    if (!await school.count()) throw Error('Missing topic filter on the practice shelf')
    await school.press('Enter')
    if (await card(city).count() || !await card(seed).count() || await school.getAttribute('aria-pressed') !== 'true') {
      throw Error('Topic filter did not narrow the shelf')
    }
    await card(seed).getByRole('link', { name: 'Read first' }).press('Enter')
    const ready = await link('I am ready').boundingBox()
    const nav = await page.getByRole('navigation', { name: 'Student navigation' }).boundingBox()
    if (!ready || ready.y < 0 || ready.y + ready.height > nav.y) throw Error('Preview action is behind the navigation')
    await button('What if').click()
    if (!await page.getByRole('textbox').inputValue()) throw Error('Prediction starter missing')
    await button('Back to Read').click()
    await school.waitFor()
    if (await card(city).count() || !await card(seed).locator('a:focus').count()) throw Error('Shelf filter or focus lost')
    await button('Clear filters').click()
    await card(city).waitFor()
    await button('繁中').press('Enter')
    await link('閱讀').click()
    await page.reload()
    await card(seed).getByRole('link', { name: '先讀故事' }).click()
    await page.getByRole('textbox').fill('A sign')
    await button('English').press('Enter')
    if (await page.getByRole('textbox').inputValue() !== 'A sign') throw Error('Preview draft lost switching languages')
    await button('Back to Read').click()
    await card(seed).getByRole('link', { name: 'Read first' }).click()
    await page.getByRole('textbox').fill('I would look for a label.')
    await link('I am ready').click()
    const seedReport = await link('Open live teacher report ↗').getAttribute('href')
    await radio('seed1').check()
    await open(city, 'Start reading')
    await radio('p3s2').check()
    await lookup('bench', 'Words from my reading')
    const cityReport = await link('Open live teacher report ↗').getAttribute('href')
    if (cityReport === seedReport) throw Error('The books share a report link')
    await open(seed, 'Continue reading')
    if (!await radio('seed1').isChecked()) throw Error('Seed Shelf selection lost')
    await lookup('shelf', 'The Seed Shelf words')
    await button('Get a hint').click()
    await button('Check my evidence').click()
    const seedReason = 'The shelf is outside their classroom.'
    const cityReason = 'He finds it hard to make friends.'
    await draft.fill(seedReason)
    await open(city, 'Continue reading')
    if (!await radio('p3s2').isChecked()) throw Error('City selection lost')
    await button('Check my evidence').click()
    await draft.fill(cityReason)
    await open(seed, 'Continue reading')
    await button('Settings').click()
    await page.reload()
    await button('← Back').click()
    if (await draft.inputValue() !== seedReason) throw Error('Wrong Seed Shelf explanation after Settings')
    await link('Home').click()
    await page.getByRole('heading', { name: seed, exact: true }).waitFor()
    await page.getByText('Continue the story you last opened.', { exact: true }).waitFor()
    await button('Continue question 1').click()
    if (await draft.inputValue() !== seedReason) throw Error('Home resumed the wrong draft')
    await button('Submit explanation').click()
    await button('Next question').click()
    await open(city, 'Continue reading')
    if (await draft.inputValue() !== cityReason) throw Error('Wrong City explanation')
    await button('Submit explanation').click()
    await button('Next question').click()
    await inspectReport(cityReport, city, cityReason, seedReason)
    await inspectReport(seedReport, seed, seedReason, cityReason)
    await reviewOne('The Seed Shelf words', 'shelf')
    await page.getByText('Next review · 2027-02-02').waitFor()
    await page.clock.setFixedTime(new Date('2027-02-02T12:00:00'))
    await reviewOne('Words from my reading', 'bench')
    await page.getByText('Next review · 2027-02-03').waitFor()
    await open(seed, 'Continue reading')
    await lookup('shelf', 'The Seed Shelf words')
    for (const [id, explanation, next] of [
      ['seed4', 'The labels show different plants.', 'Next question'],
      ['seed6', 'They can write their names in the notebook.', 'Finish reading'],
    ]) {
      await radio(id).check()
      await button('Check my evidence').click()
      await submitReason(explanation)
      await button(next).click()
    }
    await link('Story words').click()
    await page.reload()
    await page.getByText('Next review · 2027-02-02').waitFor()
    await page.getByText(/The Seed Shelf · “Bea and Tom/).waitFor()
    if (await page.getByText(/Next review · 2027-02-03/).count()) throw Error('Review schedule leaked from City')
    await link('The Seed Shelf · Open reading').click()
    await page.getByText('Reading complete', { exact: true }).waitFor()
    await link('Back to Read').click()
    await card(city).getByText('Question 2 of 3').waitFor()
    await card(seed).getByText('Reading complete').waitFor()
    await link('Home').click()
    await page.getByText('You finished this story. Review your answers.', { exact: true }).waitFor()
    // Legacy records may still have a completion date but no cached progress card.
    await page.evaluate(() => {
      const attempt = localStorage.getItem('lexiguide.reading.seed-shelf.v1.demo')
      localStorage.removeItem('lexiguide.city.progress.' + attempt)
    })
    await page.reload()
    await page.getByRole('heading', { name: seed, exact: true }).waitFor()
    if (!await button('View completed reading').isVisible()) throw Error('Legacy completion lost without cached progress')
    await button('View completed reading').click()
    await page.getByText('Reading complete', { exact: true }).waitFor()
    await link('Me').click()
    await link('Trophies').click()
    await page.getByText('Earned for completing The Seed Shelf.', { exact: true }).waitFor()
    await link('How I learn').click()
    await page.getByRole('heading', { name: seed, exact: true }).waitFor()
    const history = page.getByRole('table')
    const checkHint = async (question, hints) => {
      await history.getByRole('columnheader', { name: hints, exact: true }).waitFor()
      const row = history.getByRole('row').filter({ has: page.getByRole('rowheader', { name: question }) })
      await row.getByRole('cell', { name: '1', exact: true }).waitFor()
      if (await history.getByRole('rowheader').count() !== 3) throw Error('Incomplete reading history')
    }
    await checkHint(/^Question 1\b/, 'Hints used')
    await button('繁中').press('Enter')
    await checkHint(/^問題 1\b/, '提示次數')
    await link('獎章').press('Enter')
    await page.getByText('已完成 The Seed Shelf，獲得此獎章。', { exact: true }).waitFor()
    if (errors.length) throw Error(errors.join(', '))
    return { stories: [city, seed], retainedChoices: 2, retainedDrafts: 2, separateReports: 2,
      shelfNextReview: '2027-02-02', benchNextReview: '2027-02-03', completedStory: seed }
  } catch (cause) {
    throw Error([cause.message, ...errors, await page.locator('main').innerText({ timeout: 1000 }).catch(() => '')].join('\n'))
  } finally { await context.close() }
}
