// Open "http://127.0.0.1:5491/?commit=$(git rev-parse --short HEAD)" with playwright-cli first.
// Run with playwright-cli run-code --filename scripts/check-reading-rehearsal.playwright.js.
async initial => {
  const { origin, hostname, searchParams } = new URL(initial.url())
  if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname)) throw Error('Use a local demo server')
  const commit = searchParams.get('commit')
  if (!/^[0-9a-f]{7,40}$/.test(commit)) throw Error('Label the local URL with ?commit=$(git rev-parse --short HEAD)')
  const browser = initial.context().browser()
  const viewport = { width: 1280, height: 900 }
  const button = (page, name) => page.getByRole('button', { name, exact: true })
  const link = (page, name) => page.getByRole('link', { name, exact: true })
  const log = (teacher, text) => teacher.locator('.report-log').getByText(text, { exact: true })
  const submit = page => button(page, 'Check my evidence').click()
  const choose = (page, id) => page.locator('input[value="' + id + '"]').check()

  async function assertEvents(teacher, count) {
    const ids = await teacher.locator('.report-log li').evaluateAll(rows => rows.map(row => row.id))
    const unique = new Set(ids)
    const duplicateEvents = ids.length - unique.size
    if (duplicateEvents || ids.length !== count || ids.some((id, i) => id !== 'event-' + (i + 1))) {
      throw Error('Expected ' + count + ' consecutive events, got ' + ids.length + ' with ' + duplicateEvents + ' duplicates')
    }
    return duplicateEvents
  }

  async function run(disconnect) {
    const context = await browser.newContext({ viewport })
    const errors = []
    context.on('weberror', e => errors.push(e.error().name))
    context.on('response', r => { if (r.status() >= 400) errors.push('HTTP ' + r.status()) })
    if (!disconnect) context.on('requestfailed', request => {
      const failure = request.failure()?.errorText
      if (failure && !failure.includes('ABORTED')) errors.push(failure)
    })
    try {
      const student = await context.newPage()
      // Start with an empty browser profile. Count loading, first profile setup and opening the lesson.
      const start = Date.now()
      await student.goto(origin)
      await link(student, 'Me').click()
      await link(student, 'Create learner profile').click()
      await student.getByLabel('Your first name or nickname').fill('River')
      await button(student, 'Save profile').click()
      await link(student, 'Edit learner profile').waitFor()
      await link(student, 'Home').click()
      const opened = student.waitForResponse(r => r.url().endsWith('/api/evidence-reading/open'))
      await button(student, 'Start reading').click()
      await student.getByRole('heading', { name: /Which sentence gives Leo/ }).waitFor()
      await student.locator('.passage input:enabled').first().check({ trial: true })
      const firstQuestionMs = Date.now() - start
      const { pack, help, version } = await (await opened).json()
      if (pack !== 'reading-01.v1' || help.policyVersion !== 'reading-v1' || version !== 0) throw Error('Unexpected pack, policy or existing attempt')
      const result = { commit, pack, policyVersion: help.policyVersion, viewport, firstQuestionMs,
        hintMs: [], duplicateEvents: 0, errors }
      // Block only the teacher's report polling, leaving the student and the real server online.
      let offline = disconnect
      if (disconnect) await context.route('**/api/evidence-reading/reports/**', route => {
        const after = new URL(route.request().url()).searchParams.get('after')
        return offline && after !== '-1' ? route.abort('internetdisconnected') : route.continue()
      })
      const popup = student.waitForEvent('popup')
      await student.getByRole('link', { name: /Open live teacher report/ }).click()
      const teacher = await popup
      await teacher.getByText('Waiting for the first sentence choice or hint.').waitFor()
      if (disconnect) await teacher.getByText('Updates paused', { exact: true }).waitFor()
      await choose(student, 'p1s2')
      await submit(student)
      await student.getByText(/Try another sentence/).waitFor()

      if (disconnect) {
        // Lose the reply *after* the server commits. Retrying must reuse the same request and version.
        let saved, retried
        await student.route('**/api/evidence-reading/*/actions', async route => {
          const command = route.request().postDataJSON()
          if (saved) {
            retried = command
            return route.continue()
          }
          const reply = await route.fetch()
          if (reply.ok()) saved = command
          return route.abort('connectionreset')
        })
        await button(student, 'Get a hint').click()
        await button(student, 'Try again').click()
        await student.locator('.lesson-hints li').waitFor()
        if (!saved?.requestId || saved.action !== 'hint' || saved.version !== 1 ||
            saved.requestId !== retried?.requestId || saved.version !== retried.version ||
            saved.action !== retried.action || saved.value !== retried.value) {
          throw Error('Retry changed the committed hint command')
        }
        if (await teacher.locator('.report-log li').count()) throw Error('Teacher received an event while offline')
        offline = false
        await button(teacher, 'Reconnect').click()
        await log(teacher, 'Tried a sentence').waitFor()
        await log(teacher, 'Requested hint 1').waitFor()
        await assertEvents(teacher, 2)
        await button(student, 'Next hint').click()
        await log(teacher, 'Requested hint 2').waitFor()
        result.duplicateEvents = await assertEvents(teacher, 3)
        await teacher.reload()
        await log(teacher, 'Requested hint 2').waitFor()
        await assertEvents(teacher, 3)
        Object.assign(result, { recovered: true, retriedSameRequest: true, events: 3 })
      } else {
        await log(teacher, 'Tried a sentence').waitFor()
        for (let i = 1; i <= 4; i++) {
          const hint = button(student, i === 1 ? 'Get a hint' : 'Next hint')
          await hint.focus()
          const stamp = Date.now()
          await student.keyboard.press('Enter')
          await log(teacher, 'Requested hint ' + i).waitFor()
          result.hintMs.push(Date.now() - stamp)
        }
        result.duplicateEvents = await assertEvents(teacher, 5)
        const returnStart = Date.now()
        await student.goto(origin)
        await button(student, 'Continue question 1').click()
        await student.locator('.passage input:enabled').first().check({ trial: true })
        result.returningQuestionMs = Date.now() - returnStart
        if (await student.locator('.lesson-hints li').count() !== 4) throw Error('Student did not receive all four hints')
        if (firstQuestionMs >= 60000 || result.hintMs.some(ms => ms > 1000)) {
          throw Error('Timing threshold missed: ' + JSON.stringify(result))
        }
      }
      if (errors.length) throw Error('Browser errors: ' + JSON.stringify(result))
      return result
    } catch (error) {
      if (errors.length) throw Error('Rehearsal failed: ' + errors.join(', '))
      throw error
    } finally { await context.close() }
  }
  // A single round can be replayed in a fresh, default-limited instance.
  // Keep the same assertions and timing boundaries as the combined rehearsal.
  const round = searchParams.get('round')
  if (round === 'reconnect') return run(true)
  if (round === 'normal') return run(false)
  if (round !== null) throw Error('Unknown rehearsal round')
  const reconnect = await run(true)
  const normal = []
  for (let i = 0; i < 3; i++) normal.push(await run(false))
  return { reconnect, normal }
}
