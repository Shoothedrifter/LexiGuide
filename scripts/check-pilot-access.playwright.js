// PILOT_CHECK=pilot-access via scripts/check-pilot.py. Loopback and disposable synthetic records only.
export default async function pilotAccess({ browser, origin, api, button, assert }) {
  assert(new URL(origin).origin === origin && origin.startsWith('http://127.0.0.1:'), 'Expected the local Pilot harness')
  const cookieName = 'lexiguide_rehearsal_' + new URL(origin).port
  const action = (page, name) => page.locator('[data-auth-action="' + name + '"]')
  const role = (page, name) => page.locator('[data-auth-role="' + name + '"]')
  const providers = ['email', 'google', 'wechat', 'phone']
  const contexts = []
  let external = 0
  async function device() {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 } })
    contexts.push(context)
    context.setDefaultTimeout(10000)
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue()
      external++
      return route.abort()
    })
    const page = await context.newPage()
    await page.goto(origin)
    await action(page, 'log-in').waitFor()
    return page
  }
  async function fits(page, step) {
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Horizontal overflow at ' + step)
  }
  async function cleanForm(page) {
    assert(!await page.getByText(/Practice only\.|Sharing a device\?|合成資料演練，請使用|使用共用裝置時/).count(),
      'Retired login or registration notice is still present')
    assert(!await page.locator('form select').count() && !await page.getByText(/Test account|測試帳戶/).count(),
      'An account selector is still present on the login form')
  }
  async function active(page, account) {
    await button(page, 'Sign out').waitFor()
    const session = (await page.context().cookies(origin + '/api/me')).find(c => c.name === cookieName)
    assert(session && !session.secure && session.httpOnly && session.sameSite === 'Strict' &&
      session.domain === '127.0.0.1' && session.path === '/api', 'Unexpected loopback session cookie')
    assert(!(await page.context().cookies(origin + '/')).some(c => c.name === cookieName),
      'Preview cookie was sent outside the API')
    const me = await api(page, '/api/me')
    assert(me.status === 200 && me.body.userId === account, 'Wrong session for ' + account)
    assert(await page.evaluate(() => !localStorage.length && !sessionStorage.length), 'Credentials or data persisted')
  }
  async function logout(page) {
    await button(page, 'Sign out').click()
    await action(page, 'log-in').waitFor()
    assert((await api(page, '/api/me')).status === 401, 'Old session survived sign-out')
    assert(!(await page.context().cookies()).some(c => c.name === cookieName), 'Sign-out did not clear the preview cookie')
    for (const name of ['Username', 'Password']) {
      assert(await page.getByLabel(name, { exact: true }).inputValue() === '', 'Credentials retained after sign-out')
    }
  }
  const created = new Set()
  const password = 'Only-a-test-2027'
  const field = (page, name) => page.getByLabel(name, { exact: true })
  async function checkRegistrationFields(page, kind) {
    const codeLabel = { student: 'Invitation code', teacher: 'Teacher invitation code', guardian: 'Parent invitation code' }[kind]
    for (const name of ['Username', 'Password', 'Confirm password', codeLabel]) {
      const required = name !== 'Invitation code'
      const input = field(page, name)
      assert(await input.evaluate(node => node.required) === required, 'Incorrect required state for ' + name)
      const label = page.locator('.access-label').filter({ has: page.getByText(name, { exact: true }) })
      const star = label.locator('sup[aria-hidden="true"]').filter({ hasText: '*' })
      assert(await star.isVisible() === required, 'Incorrect required marker for ' + name)
      if (!required) assert(await label.getByText('(optional)').isVisible(), 'Invitation code not marked optional')
    }
    return field(page, codeLabel)
  }
  async function checkPasswordToggles(page) {
    const original = field(page, 'Password')
    const confirmation = field(page, 'Confirm password')
    const form = page.locator('form')
    await form.evaluate(node => node.addEventListener('submit', () => { node.dataset.submitted = 'yes' }, { once: true }))
    for (const [toggle, first, second] of [
      [null, 'password', 'password'],
      ['Show confirmation password', 'password', 'text'],
      ['Show password', 'text', 'text'],
      ['Hide confirmation password', 'text', 'password'],
      ['Hide password', 'password', 'password'],
    ]) {
      if (toggle) await button(page, toggle).click()
      assert(await original.getAttribute('type') === first && await confirmation.getAttribute('type') === second,
        'Password visibility is not independent at ' + (toggle || 'initial render'))
    }
    assert(!await form.getAttribute('data-submitted'), 'Password visibility submitted the registration form')
    assert(await original.inputValue() === password && await confirmation.inputValue() === 'wrong-again',
      'A visibility toggle changed the entered passwords')
  }
  async function accountLogin(page, account) {
    const [kind, suffix] = account.split('-')
    const username = (kind === 'guardian' ? 'parent' : kind) + '-' + suffix
    await role(page, kind).click()
    const first = !created.has(account)
    if (first) await button(page, 'Sign in').click()
    await field(page, 'Username').fill(username)
    await field(page, 'Password').fill(password)
    if (first) {
      await field(page, 'Confirm password').fill(password)
      const invitation = await checkRegistrationFields(page, kind)
      await invitation.fill(username.toUpperCase() + '-2027')
      await fits(page, 'registration')
      await button(page, 'Create account').click()
      created.add(account)
    } else {
      assert(!await page.locator('form input[name="code"]').count(), 'Returning user asked for a registration code')
      await button(page, 'Log in').click()
    }
    await active(page, account)
  }
  async function blockedCookie() {
    const page = await device()
    // Simulate an otherwise valid registration where the user agent drops Set-Cookie.
    await page.route(origin + '/api/auth/register', async route => {
      const response = await route.fetch()
      assert(response.ok(), 'Temporary account was not created')
      // route.fetch also writes to the isolated request context's shared jar.
      await page.context().clearCookies({ name: cookieName })
      const headers = response.headers()
      delete headers['set-cookie']
      await route.fulfill({ status: response.status(), headers, body: await response.body() })
    })
    await button(page, 'Sign in').click()
    await field(page, 'Username').fill('cookie.recovery')
    await field(page, 'Password').fill(password)
    await field(page, 'Confirm password').fill(password)
    await button(page, 'Create account').click()
    await page.getByRole('alert').filter({ hasText: 'Account created, but' }).waitFor()
    assert(!await page.locator('.login-celebration,.session-ended,input[name="code"]').count(),
      'A blocked cookie should not report a successful or expired session or request another code')
    await field(page, 'Username').fill('cookie.recovery')
    await field(page, 'Password').fill(password)
    await button(page, 'Log in').click()
    await button(page, 'Start reading').waitFor()
    await logout(page)
  }
  async function personalReading(student, schoolReport) {
    const page = await device()
    await button(page, 'Sign in').click()
    const code = await checkRegistrationFields(page, 'student')
    assert(await code.inputValue() === '', 'An invitation code was prefilled')
    await field(page, 'Username').fill('private.reader')
    await field(page, 'Password').fill(password)
    await field(page, 'Confirm password').fill(password)
    await button(page, 'Create account').click()
    await button(page, 'Start reading').waitFor()
    const actor = (await api(page, '/api/me')).body
    assert(actor.personal === true && actor.userId && actor.roles.join() === 'student', 'Expected a personal student')
    const { learners } = (await api(page, '/api/pilot/workspace')).body
    assert(learners.length === 1 && learners[0].id === actor.userId && learners[0].canRead &&
      !learners[0].attempts.length && !learners[0].approvals.length, 'Personal workspace inherited school records')
    assert((await api(page, schoolReport)).status === 404, 'Personal account saw the school report')
    await page.getByText('Personal learner', { exact: true }).first().waitFor()
    await fits(page, 'personal reading home')
    const before = (await api(page, '/api/auth/session')).body
    const extending = page.waitForResponse(response => response.url() === origin + '/api/auth/session/renew')
    await button(page, 'My account').click()
    const renewed = await (await extending).json()
    assert(renewed.expiresMs > before.expiresMs && renewed.expiresMs - renewed.nowMs === 60 * 60_000
      && renewed.absoluteExpiresMs === null, 'Activity did not extend the student session on the server')
    await page.getByText('No school linked.', { exact: true }).waitFor()
    assert(!await page.getByText(/School and parent approvals|needs school and parent approval|Your approval/).count(),
      'Personal account showed school approval information')
    await fits(page, 'personal account')
    await button(page, 'Today’s reading').click()
    await button(page, 'Start reading').click()
    await page.locator('.passage input[value="p3s2"]').check()
    await button(page, 'Submit selected sentence').click()
    await page.locator('#reading-reason').fill('He finds it hard to make friends.')
    await button(page, 'Submit explanation').click()
    await button(page, 'Next question').click()
    await page.getByText('Question 2 / 3', { exact: true }).waitFor()
    const [attempt] = (await api(page, '/api/pilot/workspace')).body.learners[0].attempts
    const report = '/api/pilot/attempts/' + attempt.attemptId + '/report'
    assert((await api(student, report)).status === 404, 'A school student saw a personal report')
    await logout(page)
    await field(page, 'Username').fill('private.reader')
    await field(page, 'Password').fill(password)
    await button(page, 'Log in').click()
    await active(page, actor.userId)
    await button(page, 'Continue reading').click()
    await page.getByText('Question 2 / 3', { exact: true }).waitFor()
    await logout(page)
    return { report, id: actor.userId }
  }
  async function adult(page, account, provider, returning = false) {
    const [kind, suffix] = account.split('-')
    const teacher = kind === 'teacher'
    await role(page, kind).click()
    await page.getByText('Other test login methods').click()
    await cleanForm(page)
    for (const item of providers) await page.locator('[data-auth-provider="' + item + '"]').waitFor()
    await fits(page, kind + ' options')
    await page.locator('[data-auth-provider="' + provider + '"]').click()
    await action(page, 'fill-code').click()
    await action(page, 'verify').click()
    if (teacher) await action(page, 'fill-factor').click()
    if (!returning) {
      await action(page, 'school-code').click()
      await page.locator('.access-target').filter({ hasText: (teacher ? 'class-' : 'student-') + suffix }).waitFor()
      await fits(page, kind + ' confirmation')
    } else {
      assert(!await action(page, 'school-code').count(), 'Returning adult asked to link again')
    }
    if (teacher || !returning) await action(page, 'confirm').click()
    await active(page, account)
  }
  async function privateReport(page, report) {
    await page.getByText('No reports shared yet.', { exact: true }).waitFor()
    assert((await api(page, report)).status === 404, 'A private report was readable')
    const workspace = await api(page, '/api/pilot/workspace')
    assert(workspace.status === 200 && workspace.body.learners.length === 1 &&
      !workspace.body.learners[0].attempts.length, 'A private attempt appeared in the family workspace')
    assert(!await button(page, 'View report').count() && !await page.locator('.released-answers').count(),
      'Private answers or report control visible')
  }

  try {
    await (await import('./check-pilot-session.playwright.js')).default({ browser, origin, api, button, assert })
    await blockedCookie()
    const reader = await device()
    await fits(reader, 'student sign-in')
    await cleanForm(reader)
    await button(reader, '繁體中文').click()
    await reader.getByRole('heading', { name: '學生登入' }).waitFor()
    await cleanForm(reader)
    await fits(reader, 'Chinese sign-in')
    await button(reader, 'English').click()
    assert(!await reader.getByText('Get test code').count(), 'Random code issuer still visible')
    assert((await api(reader, '/api/auth/rehearsal/student', { account: 'student-a' })).status === 404,
      'Removed test code API was reachable')
    await button(reader, 'Sign in').click()
    await cleanForm(reader)
    await reader.getByText(/special characters/i).first().waitFor()
    await reader.getByText(/practice roster/).waitFor()
    await button(reader, '繁體中文').click()
    await field(reader, '邀請碼').waitFor()
    await reader.getByText(/演練名冊/).waitFor()
    await button(reader, 'English').click()
    await field(reader, 'Username').fill('student-a')
    await field(reader, 'Password').fill(password)
    await field(reader, 'Confirm password').fill('wrong-again')
    await field(reader, 'Invitation code').fill('TEACHER-A-2027')
    await checkPasswordToggles(reader)
    await button(reader, 'Create account').click()
    await reader.getByRole('alert').filter({ hasText: 'do not match' }).waitFor()
    await field(reader, 'Confirm password').fill(password)
    // A different role and another student's valid invitation must fail indistinguishably.
    // The correct owners of both codes will still register later in this test.
    for (const code of ['TEACHER-A-2027', 'STUDENT-B-2027']) {
      await field(reader, 'Invitation code').fill(code)
      const [response] = await Promise.all([
        reader.waitForResponse(r => r.url() === origin + '/api/auth/register'),
        button(reader, 'Create account').click(),
      ])
      assert(response.status() === 401, 'Wrong roster pairing accepted')
      const alert = reader.getByRole('alert').filter({ hasText: 'Check your role, username and invitation code' })
      await alert.waitFor()
      assert(!/student-b|teacher-a/i.test(await alert.innerText()), 'Invitation owner disclosed')
      assert((await api(reader, '/api/me')).status === 401, 'An invalid pairing started a session')
    }
    await button(reader, 'Log in').click()
    await accountLogin(reader, 'student-a')
    const celebration = reader.locator('.login-celebration')
    const success = reader.getByRole('status').filter({ hasText: 'Logged in successfully!' })
    await success.waitFor()
    await celebration.locator('.login-confetti').waitFor()
    assert(await celebration.evaluate(node => {
      const box = node.querySelector('.login-success').getBoundingClientRect()
      return Math.abs((box.left + box.right - innerWidth) / 2) < 1 &&
        getComputedStyle(node).pointerEvents === 'none' &&
        node.querySelector('.login-confetti').getAnimations({ subtree: true }).length > 0
    }), 'Login feedback should be centred with moving confetti and allow clicks through')
    await celebration.waitFor({ state: 'detached', timeout: 6000 })
    await button(reader, 'Start reading').first().click()
    await reader.locator('#reading-question').waitFor()
    const reasons = ['He finds it hard to make friends.', 'He goes to the park every day.', 'Leo is no longer afraid.']
    await button(reader, 'Back to workspace').click()
    await button(reader, 'Continue reading').click()
    await reader.locator('#reading-question').waitFor()
    for (const [i, id] of ['p3s2', 'p4s1', 'p4s2'].entries()) {
      await reader.locator('.passage input[value="' + id + '"]').check()
      await button(reader, 'Submit selected sentence').click()
      await reader.locator('#reading-reason').fill(reasons[i])
      await button(reader, 'Submit explanation').click()
      await button(reader, i === 2 ? 'Finish reading' : 'Next question').click()
      if (i === 0) {
        await reader.getByText('Question 2 / 3', { exact: true }).waitFor()
        await logout(reader)
        await field(reader, 'Username').fill('student-a')
        await field(reader, 'Password').fill('wrong-password')
        await button(reader, 'Log in').click()
        await reader.getByRole('alert').filter({ hasText: 'Check your role, username and password' }).waitFor()
        assert(!await celebration.count(), 'Failed login showed a success message')
        await reader.emulateMedia({ reducedMotion: 'reduce' })
        await accountLogin(reader, 'student-a')
        await success.waitFor()
        assert(!await celebration.locator('.login-confetti').isVisible(), 'Confetti ignored reduced motion')
        await reader.reload()
        await button(reader, 'Continue reading').waitFor()
        assert(!await celebration.count(), 'Restoring a session repeated the login celebration')
        await reader.emulateMedia({ reducedMotion: 'no-preference' })
        console.log('PASS registration and login celebrations, failed login, reduced motion and session restore')
        await button(reader, 'Continue reading').click()
        await reader.getByText('Question 2 / 3', { exact: true }).waitFor()
      }
    }
    await reader.getByText('Reading complete', { exact: true }).waitFor()
    await fits(reader, 'completed reading')
    await button(reader, 'Back to workspace').click()
    await button(reader, 'View report').waitFor()
    assert(!await button(reader, 'Share with guardian').count(), 'Student can publish a report')
    const item = (await api(reader, '/api/pilot/workspace')).body.learners[0].attempts[0]
    const report = '/api/pilot/attempts/' + item.attemptId + '/report'
    const personal = await personalReading(reader, report)
    const sibling = await reader.context().newPage()
    await sibling.goto(origin)
    await button(sibling, 'View report').waitFor()
    await logout(reader)
    await action(sibling, 'log-in').waitFor()
    await sibling.close()
    await button(reader, 'Sign in').click()
    await field(reader, 'Username').fill('student-a')
    await field(reader, 'Password').fill(password)
    await field(reader, 'Confirm password').fill(password)
    await field(reader, 'Invitation code').fill('STUDENT-A-2027')
    await button(reader, 'Create account').click()
    await reader.getByRole('alert').filter({ hasText: 'already used' }).waitFor()
    await button(reader, 'Log in').click()
    await accountLogin(reader, 'student-b')
    await button(reader, 'Start reading').first().waitFor()
    assert(!await button(reader, 'View report').count(), 'Student B saw the last reader’s work')
    assert((await api(reader, report)).status === 404, 'Student B could read student A’s work')
    await logout(reader)
    await accountLogin(reader, 'student-a')
    await button(reader, 'View report').click()
    await reader.getByText('Finished the reading', { exact: true }).waitFor()
    assert(!await reader.locator('.teach-next').count(), 'Student received teacher instructions')
    await button(reader, 'My account').click()
    await reader.getByText('Manage data', { exact: true }).click()
    await button(reader, 'Get confirmation code').click()
    const [download] = await Promise.all([
      reader.waitForEvent('download'), button(reader, 'Download data').click(),
    ])
    assert(!await download.failure(), 'Student export failed')
    await download.delete()
    await logout(reader)
    console.log('PASS fixed-code enrollment, role and replay checks, password login, reading, shared-device sign-out, separation and return')

    const family = await device()
    const teacher = await device()
    for (const [page, id] of [[family, 'guardian-a'], [teacher, 'teacher-a']]) {
      await accountLogin(page, id)
      await logout(page)
      await accountLogin(page, id)
      assert((await api(page, personal.report)).status === 404, 'School adult saw a personal report')
      const { learners } = (await api(page, '/api/pilot/workspace')).body
      assert(!learners.some(l => l.id === personal.id), 'Personal learner appeared in a school roster')
    }
    console.log('PASS optional invitation code, roster pairing, required markers, private reading, progress and school isolation')
    console.log('PASS teacher and parent invitation-only registration and password return')
    await button(family, 'Refresh').waitFor()
    await privateReport(family, report)
    await button(teacher, 'Review answers').click()
    const release = teacher.locator('.reading-release')
    await release.getByLabel('Verified guardian').selectOption('guardian-a')
    const publish = button(release, 'Share with guardian')
    assert(await publish.isDisabled(), 'Publishing enabled before review')
    await release.getByRole('checkbox', { name: /^I have reviewed/ }).check()
    await fits(teacher, 'teacher review')
    await publish.click()
    await release.getByText('Shared with guardian-a').waitFor()
    await button(family, 'Refresh').click()
    await button(family, 'View report').click()
    const answers = family.locator('.released-answers')
    for (const reason of reasons) await answers.getByText(reason, { exact: true }).waitFor()
    assert(!await family.locator('.report-stats,.reading-release').count(), 'Family saw teacher-only details')
    const released = (await api(family, report)).body
    assert(released.approvedAnswers.length === 3 && !('events' in released) && !('teacherRelease' in released),
      'Family received more than the approved answers')
    await fits(family, 'shared answers')
    await button(release, 'Withdraw access').click()
    await publish.waitFor()
    await answers.waitFor({ state: 'detached' })
    await family.reload()
    await button(family, 'Refresh').waitFor()
    await privateReport(family, report)
    console.log('PASS teacher review, family access and withdrawal')

    for (const [page, account, primary] of [[teacher, 'teacher-a', 'email'], [family, 'guardian-a', 'wechat']]) {
      await logout(page)
      await adult(page, account, primary)
      await logout(page)
      await adult(page, account, primary, true)
      await logout(page)
      for (const provider of providers.filter(item => item !== primary)) {
        await adult(page, account, provider)
        await logout(page)
      }
    }
    assert(!external, 'A simulated sign-in or reading request left the test origin')
    console.log('PASS four simulated providers for both adult roles, first link and returning sign-in')
  } finally {
    await Promise.all(contexts.map(context => context.close()))
  }
}
