// npx --offline --package=@playwright/cli -c 'node scripts/record-reading-demo.mjs http://127.0.0.1:5491'
// Add --check instead of an output path to exercise the same interactions without recording.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { delimiter, dirname, join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'

const [site, destination = 'output/playwright/wade-v9-demo.mp4'] = process.argv.slice(2)
const checkOnly = destination === '--check'
const output = resolve(destination)
const studentSize = { width: 1280, height: 1080 }
const teacherSize = { width: 636, height: 1080 }
const wait = ms => checkOnly ? Promise.resolve() : pause(ms)
const button = (page, name) => page.getByRole('button', { name, exact: true })

async function record(origin, directory) {
  // Use the Playwright bundled with the CLI, without adding it to the app's dependencies.
  const require = createRequire(import.meta.url)
  const paths = process.env.PATH.split(delimiter).filter(path => path.endsWith('node_modules/.bin'))
  const { chromium } = require(require.resolve('playwright', { paths: [process.cwd(), ...paths] }))
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' })
  const errors = []
  try {
    async function windowFor(viewport) {
      const context = await browser.newContext({ viewport, serviceWorkers: 'block' })
      await context.route('**/*', route => new URL(route.request().url()).origin === origin
        ? route.continue() : route.abort('blockedbyclient'))
      context.on('weberror', e => errors.push(e.error().name))
      context.on('response', r => { if (r.status() >= 400) errors.push('HTTP ' + r.status()) })
      context.setDefaultTimeout(8000)
      return context.newPage()
    }
    const student = await windowFor(studentSize)
    await student.goto(origin)
    const opened = student.waitForResponse(r => r.url().endsWith('/api/evidence-reading/open'))
    await button(student, 'Start reading').click()
    const { pack, help, version } = await (await opened).json()
    assert.equal(pack, 'reading-01.v1')
    assert.equal(help.policyVersion, 'reading-v1')
    assert.equal(version, 0)
    // Give the teacher an independent browser window. Resizing a popup can crop the opener's video.
    const report = await student.getByRole('link', { name: /Open live teacher report/ }).getAttribute('href')
    if (!report?.startsWith('#city-report/')) throw Error('Missing local report')
    const teacher = await windowFor(teacherSize)
    await teacher.goto(origin + '/' + report)
    await teacher.getByText('Waiting for the first sentence choice or hint.').waitFor()
    await student.bringToFront()
    const pages = [student, teacher]
    await Promise.all(pages.map(page => page.evaluate(async () => { await document.fonts.ready; window.scrollTo(0, 0) })))
    if (!checkOnly) {
      // Only the two rendered viewports are captured. Never include the browser chrome or action labels.
      await Promise.all(pages.map(page => page.screencast.showActions({
        duration: 650, cursor: 'pointer', style: { title: 'display: none' },
      })))
      await Promise.all(pages.map(page => page.screencast.start({
        path: join(directory, page === student ? 'student.webm' : 'teacher.webm'),
        size: page.viewportSize(), fps: 25, quality: 95,
      })))
    }

    const reveal = async (locator, block = 'center') => {
      await locator.waitFor().catch(() => { throw Error('Missing control: ' + locator) })
      if (!checkOnly) {
        await locator.evaluate((el, block) => el.scrollIntoView({ block, behavior: 'smooth' }), block)
        await wait(750)
      }
    }
    const tap = async locator => {
      await reveal(locator, 'nearest')
      await locator.click()
      await wait(650)
    }
    let seq = 0
    const observe = async label => {
      const row = teacher.locator('#event-' + ++seq)
      await row.getByText(label, { exact: true }).waitFor().catch(() => {
        throw Error('Teacher did not receive event ' + seq + ' (' + label + ')')
      })
      await reveal(row, 'nearest')
      await wait(550)
    }
    const pick = async (id, correct) => {
      const sentence = student.locator('.story-sentence').filter({ has: student.locator('input[value="' + id + '"]') })
      await reveal(sentence)
      await tap(sentence)
      assert(await sentence.locator('input').isChecked(), 'Evidence selection did not take effect')
      await tap(button(student, 'Check my evidence'))
      await (correct ? student.getByRole('textbox') : student.getByText(/Try another sentence/)).waitFor()
      await observe(correct ? 'Found supporting evidence' : 'Tried a sentence')
    }
    const explain = async text => {
      const draft = student.getByRole('textbox')
      await tap(draft)
      await draft.pressSequentially(text, { delay: checkOnly ? 0 : 95 })
      assert.equal(await draft.inputValue(), text)
      await tap(button(student, 'Submit explanation'))
      await student.getByText('You connected the evidence to your answer.').waitFor()
      await observe('Explanation matched the demo rubric')
      await teacher.locator('#event-' + seq).getByText(text, { exact: true }).waitFor()
    }
    const next = async number => {
      await tap(button(student, 'Next question'))
      await student.getByText('Question ' + number + ' / 3', { exact: true }).waitFor()
      await observe('Moved to the next question')
    }

    await wait(2400)
    await pick('p1s2', false)
    await tap(button(student, 'I don’t understand'))
    await tap(button(student, 'Rephrase the question'))
    await observe('Asked to rephrase the question')
    await student.getByText('What problem does Leo describe himself?').waitFor()
    await tap(button(student, 'Back to the question'))
    await tap(button(student, 'Get a hint'))
    await observe('Requested hint 1')
    await reveal(student.locator('.lesson-hints li'))
    await tap(button(student, '繁中'))
    await reveal(student.locator('.lesson-hints li').filter({ hasText: /找找 Leo/ }))
    await wait(1300)
    await tap(button(student, 'English'))
    await pick('p3s2', true)
    await explain('He finds it hard to make friends.')
    await next(2)
    await pick('p4s1', true)
    await explain('Every day shows it is a routine.')
    await next(3)
    await pick('p4s2', true)
    await explain('Leo is no longer afraid.')
    await reveal(student.locator('.help-offer'))
    await tap(button(student, 'Try Light'))
    await student.getByText('Reading support · Light', { exact: true }).waitFor()
    await observe('Accepted suggestion · Guided → Light')
    await tap(button(student, 'Return to Guided'))
    await student.getByText('Reading support · Guided', { exact: true }).waitFor()
    await observe('Restored previous level · Light → Guided')
    await tap(button(student, 'Finish reading'))
    await student.getByText('Reading complete', { exact: true }).waitFor()
    await observe('Finished the reading')
    // Keep requested hints separate from automatic previews, even when cards move.
    const stats = teacher.locator('.report-stats > div')
    for (const [label, value] of [
      ['Practice first picks correct without a hint', '2 / 3'],
      ['Practice hints requested', '1'],
      ['Automatic previews', '0'],
      ['Practice evidence retries', '1'],
    ]) {
      const card = stats.filter({ has: teacher.getByText(label, { exact: true }) })
      assert.equal(await card.locator('strong').textContent(), value, label)
    }
    assert.equal(await teacher.locator('.report-log li').count(), seq)
    await reveal(teacher.locator('.teach-next'), 'start')
    await wait(1800)
    await tap(teacher.getByRole('link', { name: /See the observation for question 1/ }))
    assert.equal(await teacher.locator('#event-1:focus').count(), 1)
    await wait(1500)
    await tap(button(student, '繁中'))
    await student.getByText('閱讀完成', { exact: true }).waitFor()
    await tap(button(teacher, '繁中'))
    await teacher.getByText('下一步教甚麼', { exact: true }).waitFor()
    await wait(2500)
    if (!checkOnly) await Promise.all(pages.map(page => page.screencast.stop()))
    assert.deepEqual(errors, [])
    return { pack, policyVersion: help.policyVersion, events: seq, firstPicksWithoutHints: '2/3',
      acceptedReasons: 3, hints: 1, automaticPreviews: 0, retries: 1, restoredLevel: 'Guided', teacherObservation: true, errors }
  } catch (error) {
    if (errors.includes('HTTP 429')) throw Error('HTTP 429: wait for the local API quota to reset before repeating the demo')
    if (errors.length) throw Error('Browser errors: ' + errors.join(', '))
    throw error
  } finally { await browser.close() }
}

async function main() {
  if (!site || !/^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?\/?$/.test(site)) {
    throw Error('Use a local demo origin such as http://127.0.0.1:5491')
  }
  if (!checkOnly && !output.endsWith('.mp4')) throw Error('Choose an .mp4 output file')
  const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()
  if (checkOnly) return { commit, ...await record(new URL(site).origin) }
  await mkdir(dirname(output), { recursive: true })
  const directory = await mkdtemp(join(dirname(output), '.reading-'))
  try {
    const summary = await record(new URL(site).origin, directory)
    const movie = join(directory, 'demo.mp4')
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error',
      '-i', join(directory, 'student.webm'), '-i', join(directory, 'teacher.webm'),
      '-filter_complex', '[0:v]pad=1284:1080:0:0:color=0x315548[s];[s][1:v]hstack=shortest=1',
      '-an', '-c:v', 'libx264', '-preset', 'fast', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', movie])
    const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration',
      '-of', 'default=nw=1:nk=1', movie], { encoding: 'utf8' }))
    assert(seconds > 0 && seconds < 180, 'Demo outside the three-minute limit')
    await rename(movie, output)
    return { commit, ...summary, seconds, output }
  } finally { await rm(directory, { recursive: true, force: true }) }
}

main().then(console.log).catch(error => {
  // A Playwright timeout may otherwise print a private report URL or a fragment from its call log.
  const source = error.stack?.match(/record-reading-demo\.mjs:\d+/)?.[0] ?? 'recording'
  console.error(source, error.message.split('\n')[0].replace(/(?:https?:\/\/|#city-report\/|\/reports\/)\S+/g, '[local page]'))
  process.exitCode = 1
})
