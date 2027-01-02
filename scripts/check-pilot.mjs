import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { delimiter, dirname } from 'node:path'
import { createInterface } from 'node:readline'
import { runInThisContext } from 'node:vm'
import login from './check-pilot-login.playwright.js'
import boundaries from './check-pilot-boundaries.playwright.js'

const input = createInterface({ input: process.stdin })[Symbol.asyncIterator]()
const { origin, codes, restored, check } = JSON.parse((await input.next()).value)
const require = createRequire(import.meta.url)
const paths = process.env.PATH.split(delimiter).filter(p => p.endsWith('node_modules/.bin')).map(p => dirname(dirname(p)))
const { chromium } = require(require.resolve('playwright', { paths: [process.cwd(), ...paths] }))
const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
  args: check === 'pilot-wechat' ? ['--host-resolver-rules=MAP school.test 127.0.0.1', '--no-proxy-server'] : [],
})
const assert = (condition, message) => { if (!condition) throw new Error(message) }
const button = (page, name) => page.getByRole('button', { name, exact: true })
const api = (page, url, body, method) => page.evaluate(async ({ url, body, method }) => {
  const response = await fetch(url, { method: method || (body ? 'POST' : 'GET'), body: JSON.stringify(body),
    headers: { 'X-LexiGuide-Client': 'web', 'Content-Type': 'application/json' } })
  return { status: response.status, body: await response.json() }
}, { url, body, method })
let external = 0
async function signIn(actor) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  await context.route('**/*', route => {
    if (!route.request().url().startsWith(origin + '/')) { external++; return route.abort() }
    return route.continue()
  })
  await page.goto(origin)
  const field = page.getByLabel('Invitation code', { exact: true })
  await field.waitFor()
  if (process.env.PILOT_CAPTURE && actor === 'student-a' && !restored) {
    await page.screenshot({ path: 'output/playwright/pilot/login.png' })
  }
  await field.fill(codes[actor].pop())
  await button(page, 'Sign in').click()
  await button(page, 'Sign out').waitFor()
  return page
}
async function snapshot() {
  console.log('SNAPSHOT')
  assert((await input.next()).value === 'OK', 'Snapshot failed')
}
try {
  if (check) {
    const { default: exercise } = await import('./check-' + check + '.playwright.js')
    await exercise({ signIn, assert, api, button, codes, origin, browser })
    console.log('PASS', check)
  } else if (restored) {
    const learner = await signIn('student-a')
    await learner.getByText('Reading needs school and guardian approval.').waitFor()
    assert((await api(learner, '/api/health')).body.materialModes.photo === 'off', 'Unapproved feature enabled')
    await learner.goto(origin + '/#pilot-photo')
    await learner.getByText('Reading needs school and guardian approval.').waitFor()
    assert(!await learner.locator('.photo-review').count(), 'Photo deep link enabled')
    assert((await api(learner, '/api/pilot/materials/photo', {})).status === 404, 'Photo route still accessible')
    const teacher = await signIn('teacher-b')
    await teacher.getByText('No linked learners.').waitFor()
    assert(!(await api(teacher, '/api/pilot/workspace')).body.learners.length, 'Wrong roster restored')
    console.log('PASS B07 restored candidate, no deleted learner, unapproved features off, revocation retained')
  } else {
    const helpers = { signIn, assert, api, button, codes, origin, snapshot }
    const active = await login(helpers)
    await boundaries({ ...helpers, ...active })
    const photo = await signIn('student-d')
    await runInThisContext(readFileSync(new URL('./check-photo-redaction.playwright.js', import.meta.url), 'utf8'))(photo)
    console.log('PASS B06 photo redaction and local OCR')
  }
  assert(!external, 'Unexpected off-origin request')
} finally {
  await browser.close()
  process.stdin.destroy()
}
