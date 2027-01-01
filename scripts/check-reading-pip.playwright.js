// Run with playwright-cli run-code --filename on an isolated local demo instance.
async currentPage => {
  const origin = await currentPage.evaluate(() => location.origin)
  const context = await currentPage.context().browser().newContext({ viewport: { width: 375, height: 812 } })
  const errors = []
  context.on('weberror', event => errors.push(event.error().message))
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(5_000)
    const button = name => page.getByRole('button', { name, exact: true })
    const pip = page.getByRole('region', { name: 'Pip' })
    const advance = ms => page.clock.fastForward(ms)
    const quiet = async message => {
      if (await page.locator('.pip-prompt').count()) throw Error(message)
    }
    const time = Date.UTC(2027, 0, 1)
    await page.clock.install({ time })
    await page.clock.pauseAt(time + 10_000)
    // Only this disposable context has synthetic history. A different guest has no samples.
    await page.addInitScript(() => {
      Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class {}, configurable: true })
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
        getVoices: () => [{ name: 'Samantha', lang: 'en-US', localService: true }],
        speak: utterance => utterance.onstart?.(),
        cancel: () => {},
      } })
    })
    const commands = []
    const drop = new Set()
    await page.route('**/api/evidence-reading/*/actions', async route => {
      const command = route.request().postDataJSON()
      commands.push(command)
      if (!drop.delete(command.action)) return route.continue()
      // Let the real server commit first. A transport error then hides its response.
      const response = await route.fetch()
      if (!response.ok()) throw Error('Expected a committed ' + command.action + ' before disconnect')
      await route.abort('failed')
    })
    await page.goto(origin)
    await page.getByRole('button', { name: 'Start reading', exact: true }).waitFor()
    await page.evaluate(() => {
      sessionStorage.setItem('lexiguide.work.guest', 'guest-pip')
      sessionStorage.setItem('lexiguide.pip.v1.personal.guest-pip.evidence', '[27000,34000,30000]')
      sessionStorage.setItem('lexiguide.pip.v1.personal.guest-pip.reason', '[19000,20000,21000]')
    })
    await page.goto(origin + '/#read-city')
    const question = page.locator('#reading-question')
    await question.waitFor()
    await question.focus()
    await advance(60_000)
    await quiet('Prompted at the exact double-median threshold')
    await advance(1)
    await pip.waitFor()
    if (!await question.evaluate(node => document.activeElement === node)) throw Error('Pip stole focus')
    if (commands.length) throw Error('Opening Pip wrote an event')
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Mobile overflow')
    const thinking = button("I'm just thinking")
    for (let i = 0; i < 8 && !await thinking.evaluate(node => document.activeElement === node); i++) {
      await page.keyboard.press('Shift+Tab')
    }
    if (!await thinking.evaluate(node => document.activeElement === node)) throw Error('Pip is unreachable by keyboard')
    await page.keyboard.press('Enter')
    const ready = page.locator('.passage input:enabled').first()
    await ready.waitFor()
    if (commands.length !== 1 || commands[0].action !== 'pause-choice' || commands[0].value !== 'thinking'
      || await page.locator('.lesson-hints li').count()) throw Error('Thinking used a hint or wrote unexpected events')
    await advance(89_999)
    await quiet('Pip ignored the 90-second snooze')
    await advance(1)
    await pip.waitFor()

    drop.add('pause-choice')
    drop.add('hint')
    const lost = action => page.waitForEvent('requestfailed', {
      predicate: request => request.url().endsWith('/actions') && request.postDataJSON()?.action === action,
    })
    await Promise.all([lost('pause-choice'), button('Show me a hint').click()])
    await Promise.all([lost('hint'), button('Try again').click()])
    await button('Try again').click()
    await page.locator('.lesson-hints li').waitFor()
    const [, help, helpRetry, hint, hintRetry] = commands
    if (commands.length !== 5 || help.action !== 'pause-choice' || help.value !== 'help' || hint.action !== 'hint'
      || help.requestId !== helpRetry.requestId || hint.requestId !== hintRetry.requestId
      || hint.version !== help.version + 1 || hint.requestId === help.requestId) throw Error('Retry chain lost request identity or version')
    const events = await page.evaluate(async () => {
      const report = document.querySelector('a[href^="#city-report/"]').hash.split('/')[1]
      const response = await fetch('/api/evidence-reading/reports/' + report, { headers: { 'X-LexiGuide-Client': 'web' } })
      return (await response.json()).events.map(({ action, value }) => [action, value])
    })
    if (JSON.stringify(events) !== JSON.stringify([['pause-choice', 'thinking'], ['pause-choice', 'help'], ['hint', '']])) {
      throw Error('Committed events were duplicated or out of order')
    }

    await button('Listen to the story').click()
    await button('Stop reading aloud').waitFor()
    await advance(120_000)
    await quiet('Prompt during playback')
    await button('Stop reading aloud').click()
    await advance(60_000)
    await quiet('Counted playback as idle time')
    await advance(1)
    await pip.waitFor()
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await pip.waitFor({ state: 'hidden' })
    await advance(120_000)
    await quiet('Prompt while unfocused')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await advance(59_999)
    await quiet('Counted unfocused time')
    await advance(2)
    await pip.waitFor()
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await pip.waitFor({ state: 'hidden' })
    await advance(120_000)
    await quiet('Prompt in a hidden tab')
    await page.evaluate(() => {
      delete document.visibilityState
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await advance(59_999)
    await quiet('Counted hidden time')
    await button('city · word meaning').click()
    await page.getByRole('dialog').waitFor()
    await advance(120_000)
    await quiet('Prompt behind the word dialog')
    await button('Back to sentence').click()
    await advance(59_999)
    await quiet('Counted time spent in a dialog')
    await page.locator('input[value="p3s2"]').check()
    await advance(2)
    await quiet('Selecting an answer did not reset idle time')
    await button('Submit selected sentence').click()
    const draft = page.locator('#reading-reason')
    await draft.waitFor()
    await advance(44_999)
    await draft.fill('He finds it hard to make friends.')
    await advance(45_000)
    await quiet('Input did not reset the reason timer')
    await advance(1)
    await pip.waitFor()
    await button('Show me a sentence frame').click()
    await page.locator('form .lesson-note').filter({ hasText: 'The words' }).waitFor()
    if (await draft.inputValue() !== 'He finds it hard to make friends.') throw Error('Pip changed the draft')
    await advance(45_001)
    await button('Show me the steps').click()
    await page.locator('#question-help-options').getByText(/Explain in your own words/).waitFor()
    const step = commands.at(-1)
    if (step.action !== 'clarify' || step.value !== 'step') throw Error('Pip requested help outside the reason policy')
    await page.reload()
    await draft.waitFor()
    await advance(10_000)
    await button('Submit explanation').click()
    await button('Next question').waitFor()
    const [evidence, reason] = await page.evaluate(() => ['evidence', 'reason'].map(stage =>
      JSON.parse(sessionStorage.getItem('lexiguide.pip.v1.personal.guest-pip.' + stage))))
    if (evidence.length !== 4 || reason.length !== 3) throw Error('Missing completion or fabricated a duration after refresh')
    if (evidence.at(-1) !== 390_003) throw Error('Incorrect active duration: ' + evidence.at(-1))
    await button('Next question').click()
    await button('Try an independent question').click()
    await page.getByRole('heading', { name: 'On the Ferry' }).waitFor()
    await advance(180_000)
    await quiet('Prompt in an independent check')
    await button('Switch to guided practice').click()
    await button('Get a hint').waitFor()
    await advance(180_000)
    await quiet('Prompt after transfer to supported check')
    await button('Leave this check').click()
    await page.getByText('Question 2 / 3', { exact: true }).waitFor()
    await page.evaluate(() => sessionStorage.setItem('lexiguide.work.guest', 'guest-other'))
    await page.reload()
    await question.waitFor()
    await advance(180_000)
    await quiet('Another learner inherited this learner’s samples')
    const geometry = []
    const auditSizes = [[375, 812], [390, 812], [320, 812], [430, 812], [760, 812], [761, 900],
      [1020, 900], [1021, 900], [1024, 900], [1280, 900], [1440, 900], [740, 360]]
    for (const [width, height] of auditSizes) {
      await page.setViewportSize({ width, height })
      await page.evaluate(key => {
        for (const storage of [sessionStorage, localStorage]) {
          for (const key of Object.keys(storage)) if (key !== 'lexiguide.wadeDemo') storage.removeItem(key)
        }
        sessionStorage.setItem('lexiguide.work.guest', key)
        sessionStorage.setItem('lexiguide.pip.v1.personal.' + key + '.evidence', '[30000,30000,30000]')
      }, 'guest-pip-' + width)
      await page.goto(origin + '/')
      await page.goto(origin + '/#read-city')
      await question.waitFor()
      if (height === 360) {
        const larger = page.locator('.role-header').getByRole('button', { name: 'Larger text' })
        while (await larger.isEnabled()) await larger.click()
      }
      const count = commands.length
      await advance(60_001)
      await pip.waitFor()
      for (const action of [button('Show me a hint'), thinking]) {
        await action.scrollIntoViewIfNeeded()
        const target = await action.evaluate(node => {
          const box = node.getBoundingClientRect()
          const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
          return { button: node.textContent, rect: box.toJSON(), hit: hit?.tagName,
            font: getComputedStyle(document.documentElement).fontSize, reachable: node.contains(hit) }
        })
        geometry.push({ width, height, ...target })
        if (!target.reachable) throw Error('Pip action covered at ' + width + ': ' + await action.textContent())
      }
      await thinking.click()
      await ready.waitFor()
      if (commands.length !== count + 1 || commands[count].value !== 'thinking'
        || await page.locator('.lesson-hints li').count()) throw Error('Unexpected thinking event at ' + width)
      await advance(90_000)
      await pip.waitFor()
      await button('Show me a hint').click()
      await page.locator('.lesson-hints li').waitFor()
      if (commands.length !== count + 3 || commands[count + 1].value !== 'help'
        || commands[count + 2].action !== 'hint' || !page.url().endsWith('#read-city')) throw Error('Unexpected hint at ' + width)
      await advance(90_001)
      await pip.waitFor()
      await page.locator('.role-rail').getByRole('link', { name: 'Home' }).click()
      if (!page.url().endsWith('#student-home')) throw Error('Home navigation failed at ' + width)
    }
    if (errors.length) throw Error(errors.join(' | '))
    return { thresholdMs: 60_001, snoozeMs: 90_000, lostResponses: 2, committedHints: 1,
      keyboard: true, playbackAndFocus: true, visibilityAndDialog: true, independentAndTransferredChecks: true,
      frameAndStep: true, isolatedHistory: true, geometry }
  } finally { await context.close() }
}
