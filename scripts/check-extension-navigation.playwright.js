// The enabled school and an unapproved school share the same build, never the same capabilities.
export default async function navigation({ signIn, assert, api, button, origin }) {
  const entries = {
    student: ['Word packs', 'Writing workshop', 'Exam practice', 'Practice games', 'PDF workshop', 'Chinese subject'],
    teacher: ['Word packs', 'Writing workshop', 'Exam practice', 'School inbox', 'PDF workshop'],
    guardian: ['School inbox', 'Writing workshop'],
  }
  const screenshots = process.env.PILOT_CAPTURE === '1'
  for (const [role, names] of Object.entries(entries)) {
    const page = await signIn(role + '-a')
    await page.setViewportSize({ width: 375, height: 812 })
    const links = page.getByRole('navigation', { name: 'School previews' })
    await links.waitFor()
    assert(await links.getByRole('button').count() === names.length, 'Unexpected ' + role + ' navigation')
    const fits = async label => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      label + ' overflows the viewport')
    await fits(role)
    const rail = page.getByRole('navigation', { name: 'Workspace navigation' })
    assert(await rail.count() === 1, 'No primary navigation for ' + role)
    const box = await rail.boundingBox()
    assert(Math.abs(box.y + box.height - 812) < 1 && box.width === 375, role + ' navigation must sit at the bottom')
    const lead = page.locator({ student: '.today-plan', teacher: '.teacher-today', guardian: '.family-week' }[role])
    await lead.waitFor()
    assert((await lead.boundingBox()).y < (await links.boundingBox()).y, 'Extensions displace the main content for ' + role)
    await button(rail, { student: 'Go to Home', teacher: 'Go to Today', guardian: 'Go to This week' }[role]).click()
    await page.waitForFunction(() => document.activeElement?.matches('main, main h1'), undefined, { timeout: 3000 })
    assert(await page.evaluate(() => document.activeElement.getBoundingClientRect().top < innerHeight &&
      !document.querySelector('.school-publish[open]')), 'Home focused a different section or opened the publisher')
    if (screenshots) await page.screenshot({ path: 'output/playwright/extensions/' + role + '-nav.png' })
    await button(page, 'Reading layout').press('Enter')
    await page.getByRole('dialog').locator('#font').press('End')
    await page.keyboard.press('Escape')
    assert(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize === '27px'),
      'Maximum text size was not applied')
    await fits(role + ' at 150%')
    for (const name of names) {
      let releaseLibrary
      if (name === 'PDF workshop') {
        const gate = new Promise(resolve => { releaseLibrary = resolve })
        await page.route('**/api/pilot/materials/pdf', async route => {
          await gate
          await route.continue()
        }, { times: 1 })
      }
      await button(links, name).press('Enter')
      const main = page.locator('.pilot-preview')
      await main.locator('section, .word-desk, .game-library, .rubric-workshop').first().waitFor()
      if (name === 'Chinese subject') {
        const selected = main.locator('.chinese-subject nav button[aria-pressed=true]')
        await selected.hover()
        const ratio = await selected.evaluate(node => {
          const lum = color => color.match(/\d+/g).slice(0, 3).map(n => Number(n) / 255)
            .map(n => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
            .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
          const style = getComputedStyle(node)
          const [lo, hi] = [lum(style.color), lum(style.backgroundColor)].sort((a, b) => a - b)
          return (hi + .05) / (lo + .05)
        })
        assert(ratio >= 4.5, 'Insufficient contrast on the active subject tab')
      }
      if (releaseLibrary) {
        const back = button(page, 'Back to workspace')
        await back.focus()
        releaseLibrary()
        await button(page, 'Open practice PDF').waitFor()
        assert(await back.evaluate(el => el === document.activeElement), 'Library load stole focus from workspace navigation')
      }
      await fits(role + ' ' + name)
      if (screenshots) await page.screenshot({ path: 'output/playwright/extensions/' + role + '-' + name.split(' ')[0] + '.png' })
      await button(page,'Back to workspace').press('Enter')
      await links.waitFor()
    }
    if (role === 'student') {
      await button(page,'繁體中文').press('Enter')
      await button(page,'中文科').waitFor()
      await fits('Chinese navigation')
    }
    await page.close()
  }
  const other = await signIn('student-d')
  for (const [feature,path] of [['words','/api/me/word-reviews'],['games','/api/me/games'],['exams','/api/me/exams'],
    ['chinese','/api/me/chinese'],['writing','/api/pilot/writing'],['pdf','/api/pilot/materials/pdf']]) {
    await other.goto(origin + '/#preview-' + feature)
    await other.locator('main.pilot-desk').waitFor()
    assert(!await other.locator('.pilot-preview, .preview-links').count(), 'Inactive module visible')
    assert((await api(other, path)).status === 404, 'Inactive module reachable')
  }
}
