// Real app, database, HTTP redirects and cookies. Simulate only WeChat's two external endpoints.
export default async function exercise({ assert, api, button, codes, origin, browser }) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const errors = []
  const destinations = []
  page.on('pageerror', error => errors.push(error.name))
  page.on('response', response => { if (response.status() >= 500) errors.push(new URL(response.url()).pathname) })
  await context.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin === origin) return route.continue()
    if (url.origin !== 'https://open.weixin.qq.com' || url.pathname !== '/connect/qrconnect') {
      errors.push('unapproved destination')
      return route.abort()
    }
    // Use a real cross-site top-level navigation so browser SameSite rules apply.
    const args = url.searchParams
    assert(args.get('appid') === 'wx0123456789abcdef' && args.get('response_type') === 'code'
      && args.get('scope') === 'snsapi_login' && !args.has('secret'), 'Incorrect public authorize parameters')
    assert(args.get('redirect_uri') === origin + '/api/auth/wechat/callback', 'Unexpected callback')
    const state = args.get('state')
    assert(/^[a-f0-9]{48}$/.test(state) && !destinations.includes(state), 'Invalid or reused state')
    destinations.push(state)
    const callback = args.get('redirect_uri') + '?state=' + state
    await route.fulfill({ contentType: 'text/html', body:
      '<a href="' + callback + '">Cancel</a><a href="' + callback + '&amp;code=test-consent">Confirm</a>' })
  })
  const teacher = page.locator('[data-auth-role="teacher"]')
  const scan = button(page, 'Sign in with WeChat')
  const link = page.getByLabel('Teacher invitation code')
  const desk = page.getByRole('heading', { name: 'Class reading', exact: true })
  async function consent(action) {
    await scan.click()
    await page.getByRole('link', { name: action }).click()
    await page.waitForURL(url => url.origin === origin && url.pathname === '/')
  }
  async function checkTeacher() {
    await desk.waitFor()
    const { body } = await api(page, '/api/me')
    assert(body.roles.join(',') === 'teacher' && body.userId === 'teacher-a', 'Unexpected teacher')
    assert(page.url() === origin + '/', 'Callback query not cleared')
    assert(await page.evaluate(() => !document.cookie.includes('lexiguide')), 'Session is script readable')
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Teacher screen overflows')
  }
  try {
    await page.goto(origin)
    await page.locator('[data-auth-role="guardian"]').click()
    assert(await scan.count() === 0, 'Teacher sign-in exposed for guardians')
    await teacher.click()
    assert(await page.locator('select, [data-auth-action="fill-code"]').count() === 0, 'Fake school provider')
    await consent('Cancel')
    await page.getByRole('alert').filter({ hasText: 'cancelled' }).waitFor()
    await consent('Confirm')
    await link.fill('invalid')
    await button(page, 'Link and sign in').click()
    await page.getByRole('alert').filter({ hasText: 'Scan again' }).waitFor()
    assert((await api(page, '/api/me')).status === 401, 'Invalid invitation opened a session')
    await consent('Confirm')
    // Two tabs share cookies. Only the tab responsible for the latest scan can link it.
    const other = await context.newPage()
    other.setDefaultTimeout(10000)
    await other.goto(origin)
    await other.locator('[data-auth-role="teacher"]').click()
    await button(other, 'Sign in with WeChat').click()
    await other.getByRole('link', { name: 'Confirm' }).click()
    const invitation = codes['teacher-a'].pop()
    const otherCode = other.getByLabel('Teacher invitation code')
    await otherCode.waitFor()
    await link.fill(invitation)
    await button(page, 'Link and sign in').click()
    await page.getByRole('alert').filter({ hasText: 'Scan again' }).waitFor()
    assert((await api(page, '/api/me')).status === 401, 'Old tab consumed the other scan')
    await otherCode.fill(invitation)
    await button(other, 'Link and sign in').click()
    await other.getByRole('heading', { name: 'Class reading', exact: true }).waitFor()
    await checkTeacher()
    await page.reload()
    await checkTeacher()
    await button(page, 'Sign out').click()
    await teacher.click()
    assert((await api(page, '/api/me')).status === 401, 'Logout failed')
    await consent('Confirm')
    await checkTeacher()
    await other.getByRole('heading', { name: 'Class reading', exact: true }).waitFor()
    assert(await page.evaluate(() => !sessionStorage.getItem('pilot.wechat.pairing')), 'Tab nonce not cleared')
    assert(destinations.length === 5 && !errors.length, 'Unexpected navigation or server error: ' + errors.join(','))
    console.log('PASS Teacher → official authorization URL → cancel, reject, two-tab isolation, link → workspace → reload → logout → returning sign-in')
  } finally {
    await context.close()
  }
}
