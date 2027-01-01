// Run via playwright-cli run-code --filename against a running LexiGuide.
async currentPage => {
  const origin = await currentPage.evaluate(() => location.origin)
  const context = await currentPage.context().browser().newContext({ viewport: { width: 375, height: 812 } })
  const page = await context.newPage()
  const failedRequests = []
  page.on('response', res => {
    if (res.status() >= 400) failedRequests.push([res.status(), new URL(res.url()).pathname])
  })
  try {
    const button = name => page.getByRole('button', { name, exact: true })
    const link = name => page.getByRole('link', { name, exact: true })
    const tab = name => page.getByRole('navigation', { name: 'Student navigation' }).getByRole('link', { name, exact: true })
    const heading = name => page.getByRole('heading', { name, exact: true }).waitFor()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    let actions = 0
    let sessionsCreated = 0
    page.on('request', req => {
      if (req.url().endsWith('/actions')) actions++
      if (req.method() === 'POST' && req.url().endsWith('/api/sessions')) sessionsCreated++
    })
    await page.goto(origin)
    const nav = page.getByRole('navigation', { name: 'Student navigation' })
    for (const width of [320, 375, 760, 761, 1020, 1021, 1280, 1440]) {
      await page.setViewportSize({ width, height: 812 })
      const geometry = await nav.evaluate(el => {
        const r = el.getBoundingClientRect()
        return { x: r.left, width: r.width, bottom: r.bottom, overflow: document.documentElement.scrollWidth - innerWidth }
      })
      const shortcut = await button('Larger text').evaluate(el => ({
        width: el.offsetWidth, height: el.offsetHeight, font: parseFloat(getComputedStyle(el).fontSize),
      }))
      if (shortcut.width < 46 || shortcut.height < 44 || shortcut.font < 20)
        throw Error('Text size shortcut at ' + width + ': ' + JSON.stringify(shortcut))
      if (width === 375) {
        const start = await page.locator('.home-open').first().boundingBox()
        if (!start || start.y + start.height > geometry.bottom - 66) throw Error('Start reading below navigation')
      }
      const railWidth = width <= 760 ? width : width <= 1020 ? 184 : 216
      if (geometry.overflow > 1 || Math.abs(geometry.x) > 1 || Math.abs(geometry.width - railWidth) > 1 ||
          (width <= 760 && Math.abs(geometry.bottom - 812) > 1)) {
        throw Error('Primary navigation does not fit at ' + width + ': ' + JSON.stringify(geometry))
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    if (!await page.locator('.home-plan button').evaluateAll(controls => controls.every(el => {
      const b = el.getBoundingClientRect()
      if (b.bottom <= 0 || b.top >= innerHeight) return true
      return el.contains(document.elementFromPoint(b.right - 10, Math.min(b.bottom - 10, innerHeight - 10)))
    }))) throw Error('Home guide covers a task button')
    await page.setViewportSize({ width: 375, height: 812 })
    const help = button('Ask Pip')
    if (!await help.isVisible()) throw Error('Missing home guide')
    await help.press('Enter')
    await page.getByRole('dialog', { name: 'Ask Pip' }).waitFor()
    await page.keyboard.press('Escape')
    if (!await help.evaluate(el => el === document.activeElement) || sessionsCreated || actions) throw Error('Home guide changed the session or lost focus')
    const larger = button('Larger text')
    await larger.press('Enter')
    if (await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize) <= 18)) {
      throw Error('Text size shortcut did not update the page')
    }
    await button('Smaller text').press('Enter')
    await button('Start reading').click()
    const evidence = page.locator('input[value="p3s2"]')
    await evidence.check()
    if (await help.count()) throw Error('Home guide must not bypass reading support permissions')
    await tab('Write').click()
    await link('Open writing task').click()
    await page.getByLabel('Your first name or nickname').fill('Navigation demo')
    await page.getByRole('checkbox', { name: /Keep this tab/ }).check()
    await button('Continue').click()
    const goal = page.getByRole('textbox', { name: 'Your goal for this session' })
    const original = 'Explain the best part of my day in order.'
    await goal.fill(original)
    await button('Set my goal').click()
    await page.reload()
    await button('Back to goal').click()
    if (await goal.inputValue() !== original) throw Error('Writing goal lost on Back')
    await goal.fill(original + ' More detail.')
    await tab('Words').click()
    await link('Open word practice').click()
    await goal.fill('Use two feeling words.')
    await tab('Write').click()
    await link('Open writing task').click()
    if (await goal.inputValue() !== original + ' More detail.') throw Error('Write and Words mixed drafts')
    await tab('Read').click()
    await link('Continue reading').click()
    await evidence.waitFor()
    if (!await evidence.isChecked()) throw Error('Guest selection lost when creating profile')
    await button('Settings').click()
    await larger.click()
    await button('Light green').click()
    if (await page.locator('main #font').inputValue({ timeout: 3000 }) !== '21') throw Error('Settings reset the quick text size')
    await button('Smaller text').click()
    await page.reload()
    await button('← Back').click()
    await evidence.waitFor()
    if (!await evidence.isChecked()) throw Error('Evidence selection lost')
    if (await page.locator('.passage').evaluate(el => getComputedStyle(el).backgroundColor) !== 'rgb(232, 245, 233)') throw Error('Reading colour did not reach passage')
    if (actions !== 0) throw Error('Settings recorded a learning action')
    await button('Submit selected sentence').click()
    const why = page.getByRole('textbox')
    await why.fill('He finds it hard to make friends.')
    await button('Settings').click()
    await page.goBack()
    await why.waitFor()
    if (await why.inputValue() !== 'He finds it hard to make friends.' || actions !== 1) throw Error('Settings changed draft or submissions')
    await page.goForward()
    await button('← Back').click()
    await button('Submit explanation').click()
    await button('Next question').click()
    for (const [id, reason, next] of [
      ['p4s1', 'He goes to the park every day.', 'Next question'],
      ['p4s2', 'Leo is no longer afraid.', 'Finish reading'],
    ]) {
      await page.locator('input[value="' + id + '"]').check()
      await button('Submit selected sentence').click()
      await why.fill(reason)
      if (id === 'p4s1') {
        const beforeReview = actions
        await page.getByText('Review previous answers', { exact: true }).click()
        await page.locator('.reading-review').getByText('He finds it hard to make friends.', { exact: true }).waitFor()
        await page.getByText('Review previous answers', { exact: true }).click()
        if (actions !== beforeReview) throw Error('Reading the previous answer submitted an event')
        await tab('Home').click()
        await button('Continue question 2').click()
        await button('Settings').click()
        await page.getByRole('slider', { name: 'Text size in pixels' }).press('End')
        await button('← Back').click()
        await page.getByText('Question 2 / 3', { exact: true }).waitFor()
        if (await why.inputValue() !== reason || !await page.locator('input[value="p4s1"]').isChecked()) throw Error('Question 2 lost its draft or submitted evidence')
        if (await page.evaluate(() => document.activeElement?.textContent) !== 'Settings') throw Error('Keyboard focus did not return to Settings')
        if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Reading overflows at the largest text size')
      }
      await button('Submit explanation').click()
      await button(next).click()
    }
    await link('My Progress').click()
    await page.getByText('Reading complete', { exact: true }).waitFor()
    await button('← Back').click()
    await link('Back to Read').click()
    await link('View completed reading').click()
    await link('Done for today').click()
    await heading('Your plan for today')
    await button('View completed reading').waitFor()
    await tab('Me').click()
    const shelf = page.locator('.me-shelf a[href="#read-city"]')
    await shelf.waitFor()
    await button('A New City').click()
    await page.reload()
    await heading('Me')
    if (await shelf.count()) throw Error('A hidden work reappeared after reload')
    await button('A New City').click()
    await shelf.waitFor()
    await link('How I learn').click()
    await page.getByText('Current reading support', { exact: false }).waitFor()
    if (await page.locator('.me-record tbody tr').count() !== 3) throw Error('Learning habits did not use all three reviewed questions')
    await link('Effort and mood').click()
    if (await page.locator('.effort-week li').count() !== 7 || await page.locator('.effort-week li:last-child strong').innerText() !== '1') throw Error('No evidence for the finished reading today')
    await link('My page').click()
    await link('Settings').click()
    await button('← Back').click()
    await heading('Me')
    await link('My Progress').click()
    await page.reload()
    await page.getByText('Reading complete', { exact: true }).waitFor()
    if (actions !== 9) throw Error('Navigation replayed reading events: ' + actions)
    await tab('Write').click()
    await link('Open writing task').click()
    await button('Set my goal').click()
    await page.getByRole('button', { name: /Confidence 3 of 5/ }).click()
    const answer = page.getByRole('textbox', { name: 'Type your answer' })
    await answer.waitFor({ timeout: 60000 })
    await answer.fill('My best day started before sunrise.')
    await link('Pause session').click()
    await link('Continue My Best Day').click()
    await tab('Write').click()
    await link('Continue My Best Day').click()
    await page.reload()
    await answer.waitFor()
    if (await answer.inputValue() !== 'My best day started before sunrise.' || sessionsCreated !== 1) throw Error('Writing session or draft lost on resume')
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Mobile overflow')
    if (errors.length) throw Error(errors.join('; '))
    return { tabs: 5, writingAndWordDrafts: true, guestReadingRestored: true, selectionAndReasonRestored: true, readingActions: actions, completionDestinations: 3, sessionsCreated }
  } catch (error) {
    throw Error(error.message + ' at ' + page.url() + ' — ' + JSON.stringify(failedRequests))
  } finally { await context.close() }
}
