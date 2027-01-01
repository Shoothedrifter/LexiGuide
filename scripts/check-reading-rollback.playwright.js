// Run on the same server code with the VITE_WADE_MANUAL_ONLY=1 fallback bundle.
async initial => {
  const { origin, hostname } = new URL(initial.url())
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(hostname)) throw Error('Use an isolated local server')
  const context = await initial.context().browser().newContext()
  try {
    const page = await context.newPage()
    await page.clock.install()
    await page.goto(origin + '/#read-city')
    await page.locator('#reading-question').waitFor()
    await page.evaluate(async () => {
      const attempt = localStorage.getItem('lexiguide.city.v1.demo')
      for (const [version, action, value] of [[0, 'clarify', 'question'], [1, 'pause-choice', 'thinking']]) {
        const reply = await fetch('/api/evidence-reading/' + attempt + '/actions', {
          method: 'POST', headers: { 'X-LexiGuide-Client': 'web', 'Content-Type': 'application/json' },
          body: JSON.stringify({ version, action, value, requestId: crypto.randomUUID() }),
        })
        if (!reply.ok) throw Error('Cannot prepare previous events')
      }
      sessionStorage.setItem('lexiguide.pip.v1.personal.' + sessionStorage.getItem('lexiguide.work.guest') + '.evidence', '[10000,10000,10000]')
    })
    await page.reload()
    await page.locator('#reading-question').waitFor()
    await page.clock.fastForward(90000)
    if (await page.locator('.question-help, .pip-prompt').count()) throw Error('New entry still visible in fallback')
    await page.getByRole('button', { name: 'Get a hint', exact: true }).click()
    await page.locator('.lesson-hints li').waitFor()
    const teacher = await context.newPage()
    await teacher.goto(origin + '/' + await page.locator('a[href^="#city-report/"]').getAttribute('href'))
    await teacher.getByText('Asked to rephrase the question', { exact: true }).waitFor()
    await teacher.getByText('Choosing evidence · Kept thinking', { exact: true }).waitFor()
    await teacher.getByText('Requested hint 1', { exact: true }).waitFor()
    if (await teacher.locator('.report-log li').count() !== 3) throw Error('Replay drift')
    return { previousEvents: 2, newManualHints: 1, pipAndClarifyHidden: true }
  } finally { await context.close() }
}
