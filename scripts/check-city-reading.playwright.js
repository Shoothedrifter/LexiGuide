// Run with playwright-cli run-code --filename on the local app.
// Cold starts, four-hint timings and reconnects are in check-reading-rehearsal.playwright.js.
async initial => {
  const { origin, hostname } = new URL(initial.url())
  if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname)) throw Error('Use a local demo server')
  const browser = initial.context().browser()
  const viewport = { width: 375, height: 812 }
  const context = await browser.newContext({ viewport })
  const errors = []
  context.on('weberror', e => errors.push(e.error().name))
  context.on('response', r => { if (r.status() >= 400) errors.push('HTTP ' + r.status()) })
  const button = (p, name) => p.getByRole('button', { name, exact: true })
  const page = await context.newPage()
  const why = page.getByRole('textbox')
  const sentence = id => page.locator('input[value="' + id + '"]')

  // A locator may exist yet be unreachable by Tab. Do not use focus(), click() or fill().
  async function tabTo(p, target, reverse = false) {
    await target.waitFor()
    for (let i = 0; i < 45; i++) {
      if (await target.evaluate(el => document.activeElement === el)) return
      await p.keyboard.press(reverse ? 'Shift+Tab' : 'Tab')
    }
    throw Error('Keyboard could not reach ' + target)
  }
  async function activate(target, p = page, reverse = false) {
    await tabTo(p, target, reverse)
    await p.keyboard.press('Enter')
  }
  async function checkLayout(p, step) {
    const size = await p.evaluate(() => ({
      width: innerWidth, scroll: document.documentElement.scrollWidth,
      font: getComputedStyle(document.documentElement).fontSize,
    }))
    if (size.width !== 375 || size.scroll > 375 || size.font !== '24px') {
      throw Error(step + ' layout: ' + JSON.stringify(size))
    }
  }
  async function toggle(p, zh) {
    const next = zh ? 'English' : '繁中'
    await activate(button(p, zh ? '繁中' : 'English'), p)
    await button(p, next).waitFor()
    if (!await button(p, next).evaluate(el => document.activeElement === el)) throw Error('Language switch lost focus')
    if (await p.locator('html').getAttribute('lang') !== (zh ? 'zh-Hant' : 'en')) throw Error('Wrong page language')
    await checkLayout(p, 'Language switch')
  }
  async function choose(id) {
    await activate(page.getByRole('link', { name: /Go to the sentences/ }))
    if (!await page.locator('.passage input:focus').count()) throw Error('Sentence jump lost focus')
    await page.keyboard.press('Space')
    for (let i = 0; i < 14 && !await sentence(id).isChecked(); i++) await page.keyboard.press('ArrowDown')
    if (!await sentence(id).isChecked()) throw Error('Keyboard could not select ' + id)
  }
  async function explain(text) {
    await tabTo(page, why)
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.type(text)
    await activate(button(page, 'Submit explanation'))
  }
  async function readPosition() {
    return page.evaluate(() => {
      const attempt = localStorage.getItem('lexiguide.city.v1.demo')
      const position = JSON.parse(localStorage.getItem('lexiguide.city.progress.' + attempt))
      const level = document.querySelector('.reading-help strong')?.textContent
      return {
        attempt, index: position?.index, version: position?.version, stage: position?.stage,
        level: /Guided|引導/.test(level) ? 3 : null,
        selected: document.querySelector('.passage input:checked')?.value,
        draft: document.querySelector('#reading-reason')?.value,
        route: location.hash,
      }
    })
  }
  async function preserve(stage, draft) {
    const before = await readPosition()
    if (!before.attempt || before.index !== 0 || !Number.isInteger(before.version) || before.stage !== stage ||
        before.selected !== 'p3s2' || before.level !== 3 || before.draft !== draft) throw Error('Wrong starting state at ' + stage)
    const verify = async () => {
      if (JSON.stringify(await readPosition()) !== JSON.stringify(before)) throw Error('Reading changed at ' + stage)
      await page.locator('#reading-question[lang=en]').getByText(/Which sentence gives Leo/).waitFor()
      await page.locator('.story-sentence [lang=en]').getByText(/It is hard to make friends/).waitFor()
    }
    for (const zh of [true, false, true, false]) {
      await toggle(page, zh)
      await verify()
    }
    await page.reload()
    await sentence('p3s2').waitFor()
    await verify()
    await checkLayout(page, 'Refresh ' + stage)
  }

  try {
    await page.goto(origin)
    await activate(button(page, 'Start reading'))
    const question = page.locator('#reading-question')
    await question.waitFor()
    await page.setViewportSize({ width: 1440, height: 900 })
    const story = await page.locator('.passage').boundingBox()
    const card = await page.locator('.question-card').boundingBox()
    if (Math.abs(story.width - 607) > 1 || Math.abs(card.width - 449) > 1 ||
        Math.abs(story.y - card.y) > 1 || Math.abs(card.x - story.x - story.width - 24) > 1) {
      throw Error('Reading columns should align at 607 + 24 + 449: ' + JSON.stringify({ story, card }))
    }
    await page.setViewportSize(viewport)
    const mobile = await question.boundingBox()
    if (mobile.y < 0 || mobile.y + mobile.height > 746 || mobile.y > (await page.locator('.passage').boundingBox()).y) {
      throw Error('Mobile question must be above the fold and precede the story')
    }
    const jump = await page.getByRole('link', { name: /Go to the sentences/ }).boundingBox()
    const navigation = await page.getByRole('navigation', { name: 'Student navigation' }).boundingBox()
    if (jump.y + jump.height > navigation.y) throw Error('Go to the sentences is hidden behind mobile navigation')
    const beforeJump = await readPosition()
    await activate(page.getByRole('link', { name: /Go to the sentences/ }))
    if (!await page.locator('.passage input:focus').count()) throw Error('Story jump lost focus')
    await activate(page.getByRole('link', { name: 'Back to question', exact: true }), page, true)
    if (!await question.evaluate(el => document.activeElement === el) ||
        JSON.stringify(await readPosition()) !== JSON.stringify(beforeJump)) throw Error('Round trip changed the question')
    await activate(button(page, 'Settings'))
    await tabTo(page, page.getByRole('slider', { name: 'Text size in pixels' }))
    await page.keyboard.press('End')
    // Keep this original 24px rehearsal alongside the 27px accessibility rehearsal.
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft')
    await activate(button(page, '← Back'), page, true)
    await page.getByRole('heading', { name: /Which sentence gives Leo/ }).waitFor()
    await checkLayout(page, 'First question')
    const popup = page.waitForEvent('popup')
    await activate(page.getByRole('link', { name: /Open live teacher report/ }))
    const teacher = await popup
    await teacher.getByText('Waiting for the first sentence choice or hint.').waitFor()
    await choose('p1s1')
    const submit = button(page, 'Submit selected sentence')
    await activate(submit)
    await teacher.getByText('Tried a sentence', { exact: true }).waitFor()
    await activate(button(page, 'Get a hint'))
    await teacher.getByText('Requested hint 1', { exact: true }).waitFor()
    await checkLayout(page, 'Hint')
    await choose('p3s2')
    await preserve('evidence')
    await activate(submit)
    await tabTo(page, why)
    const half = 'He finds it hard'
    await page.keyboard.type(half)
    await preserve('reason', half)
    await explain('He finds it hard to make friends.')
    await teacher.getByText('Explanation matched the demo rubric', { exact: true }).waitFor()
    await teacher.getByText('He finds it hard to make friends.', { exact: true }).waitFor()
    await teacher.getByText('0 / 1', { exact: true }).waitFor()
    await activate(button(page, 'Next question'))
    await choose('p4s1')
    await activate(submit)
    await explain('I think this detail matters.')
    await page.getByRole('status').filter({ hasText: 'Try connecting' }).waitFor()
    await explain('It helps me picture his afternoon.')
    await teacher.getByText('Explanation saved for teacher review').waitFor()
    await activate(button(page, 'Next question'))
    await choose('p4s2')
    await activate(submit)
    await explain('Leo is no longer afraid.')
    await activate(button(page, 'Finish reading'))
    await page.getByText('Reading complete').waitFor()
    await checkLayout(page, 'Completion')
    await teacher.getByText('Finished the reading').waitFor()
    await teacher.reload()
    await teacher.getByText('Finished the reading').waitFor()
    await teacher.locator('.report-stats').getByText('2 / 3', { exact: true }).waitFor()
    if (await teacher.getByText('Requested hint 1', { exact: true }).count() !== 1) throw Error('Duplicate hint')
    await checkLayout(teacher, 'Teacher report')
    await toggle(teacher, true)
    await teacher.getByText('解釋已交老師覆核', { exact: true }).waitFor()
    await toggle(teacher, false)
    await activate(teacher.getByRole('link', { name: /See the observation for question 2/ }), teacher)
    if (!await teacher.locator('.report-log li:focus').getByText('Explanation saved for teacher review').count()) {
      throw Error('Report link did not focus the flagged explanation')
    }

    const response = page.waitForResponse(r => r.url().endsWith('/actions'))
    await activate(button(page, 'Try an independent question'))
    const check = await (await response).json()
    if (check.help.level !== 1 || check.question.zh || check.help.chinese || check.help.listen || check.help.frame) {
      throw Error('Independent question returned restricted support')
    }
    await toggle(page, true)
    await page.reload()
    await page.getByRole('heading', { name: /Which sentence shows Mina/ }).waitFor()
    if (await page.locator('.question-card [lang="zh-Hant"], .lesson-hints, .passage .help-controls').count() ||
        await button(page, '顯示中文題目').count()) throw Error('Translation or help visible in independent mode')
    await toggle(page, false)
    await choose('f4')
    await activate(submit)
    await explain('She moves her bag to free the seat.')
    await activate(button(page, 'Finish check'))
    await teacher.locator('.check-summary').getByText('1 / 1', { exact: true }).waitFor()
    await teacher.getByText('Finished the check').waitFor()
    await checkLayout(teacher, 'Independent report')
    await activate(page.getByRole('link', { name: 'Student home', exact: true }))
    await page.getByText('1 of 3 skills practised', { exact: true }).waitFor()
    await checkLayout(page, 'Home')

    const other = await browser.newContext()
    try {
      const readOnly = await other.newPage()
      await readOnly.goto(teacher.url())
      await readOnly.getByText('Finished the reading', { exact: true }).waitFor()
      await readOnly.getByText('2 / 3', { exact: true }).waitFor()
    } finally { await other.close() }
    if (errors.length) throw Error(errors.join(', '))
    return { viewport, fontPx: 24, keyboardOnly: true, mobileOverflow: false, firstPicksWithoutHints: '2/3',
      events: await teacher.locator('.report-log li').count(), teacherReview: true, independent: '1/1',
      languageRoundTripsPerStage: 2, retainedSelectionAndDraftAfterReload: true, errors }
  } finally { await context.close() }
}
