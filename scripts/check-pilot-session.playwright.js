// Invoke only from the disposable pilot-access harness. Real account + cookie, simulated clock endpoints.
export default async function pilotSession({ browser, origin, api, button, assert }) {
  assert(new URL(origin).origin === origin && origin.startsWith('http://127.0.0.1:'), 'Expected isolated loopback')
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } })
  context.setDefaultTimeout(9000)
  const owners = []
  let stage = 'initial'
  let releases
  const verifyExpiry = new Promise(resolve => { releases = resolve })
  let renewals = 0
  let unexpected = false
  await context.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== origin) { unexpected = true; return route.abort() }
    const renewal = url.pathname === '/api/auth/session/renew'
    if (!renewal && url.pathname !== '/api/auth/session') return route.continue()
    owners.push(request.headers()['x-lexiguide-owner'])
    if (request.method() !== (renewal ? 'POST' : 'GET')) unexpected = true
    if (renewal) {
      if (request.postData() !== '{}' || stage !== 'warning') unexpected = true
      renewals++
      stage = 'renewed'
    }
    if (stage === 'expired') {
      await verifyExpiry
      return route.fulfill({ status: 401, json: { error: { code: 'UNAUTHORIZED' } } })
    }
    const nowMs = Date.now()
    const expiresMs = nowMs + ({ initial: 360, warning: 285, renewed: 3600, capped: 230 })[stage] * 1000
    return route.fulfill({ json: { nowMs, expiresMs, absoluteExpiresMs: stage === 'capped' ? expiresMs : null } })
  })

  try {
    const page = await context.newPage()
    await page.clock.install()
    await page.goto(origin)
    await button(page, 'Sign in').click()
    const field = name => page.getByLabel(name, { exact: true })
    await field('Username').fill('timer.personal')
    await field('Password').fill('Session-test-2027')
    await field('Confirm password').fill('Session-test-2027')
    const initial = page.waitForResponse(origin + '/api/auth/session')
    await button(page, 'Create account').click()
    await initial
    await button(page, 'Start reading').waitFor()
    const actor = (await api(page, '/api/me')).body
    assert(actor.personal && actor.userId, 'Expected a separate personal account')
    const modal = tab => tab.getByRole('dialog', { name: 'Your session ends soon', exact: true })
    assert(!await modal(page).count(), 'Warned more than five minutes before expiry')
    stage = 'warning'
    await page.clock.fastForward(61_000)
    await modal(page).waitFor()
    assert(await modal(page).evaluate(el => el.matches(':modal') && el.scrollWidth <= el.clientWidth + 1),
      'Session warning did not fit or protect the workspace')
    await button(modal(page), 'Sign out now').waitFor()

    const peer = await context.newPage()
    await peer.goto(origin)
    await modal(peer).waitFor()
    await page.bringToFront()
    assert(!renewals, 'Background refresh or tab change renewed a session')
    await button(modal(page), 'Stay signed in').click()
    await modal(page).waitFor({ state: 'detached' })
    await modal(peer).waitFor({ state: 'detached' })
    await button(page, 'Start reading').waitFor()
    assert(renewals === 1, 'Explicit renewal did not sync to the other tab exactly once')
    await peer.close()

    // The server determines the absolute cap. A read-only wake-up check must honour it.
    stage = 'capped'
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    const limit = page.getByRole('dialog', { name: 'Sign in again soon', exact: true })
    await limit.waitFor()
    assert(!await button(limit, 'Stay signed in').count(), 'Absolute limit offered a renewal')
    await button(limit, 'Keep working').click()
    await limit.waitFor({ state: 'detached' })
    stage = 'expired'
    await page.clock.fastForward(231_000)
    const shield = page.locator('dialog.session-reminder[open]')
    await shield.getByText('Checking your session…').waitFor()
    assert(await shield.evaluate(node => node.matches(':modal')), 'Expired workspace remained interactive')
    releases()
    await button(page, 'Log in').waitFor()
    assert(!await page.locator('.role-layout, .session-reminder').count(), 'Expired workspace still mounted')
    assert(renewals === 1 && !unexpected, 'Unexpected session request, renewal or off-origin navigation')
    assert(owners.length >= 5 && owners.every(id => id === actor.userId), 'Missing owner on session request')
    console.log('PASS five-minute warning, explicit renewal, tab sync, absolute limit, expiry shield and login')
  } finally {
    releases()
    await context.close()
  }
}
