// Run against a disposable local build. Virtual time avoids timing a real reader.
async initial => {
  const origin = await initial.evaluate(() => location.origin)
  const p = await initial.context().browser().newPage({ viewport: { width: 375, height: 812 } })
  const errors = []
  p.setDefaultTimeout(4500)
  p.on('pageerror', e => errors.push(e.message))
  const btn = name => p.getByRole('button', { name, exact: true })
  const go = name => btn(name).click()
  const open = () => p.getByRole('link', { name: 'Compare three layouts' }).press('Enter')
  const current = () => p.getByLabel('Try a layout').inputValue()
  try {
    await p.clock.install()
    await p.goto(origin + '/#read-city')
    const opener = p.locator('.role-type > button')
    await opener.click()
    const dialog = p.getByRole('dialog')
    await dialog.locator('.reading-sample').waitFor()
    await dialog.getByLabel('Try a layout').waitFor()
    await p.keyboard.press('Escape')
    if (!await opener.evaluate(node => node === document.activeElement) || !p.url().endsWith('#read-city'))
      throw Error('Reading settings did not return to the reader')
    await p.goto(origin + '/#me/settings')
    await p.getByLabel('Try a layout').selectOption('spaced')
    await open()
    await go('Start')
    await go('Show the text')
    await go('Stop and go back')
    if (await current() !== 'spaced') throw Error('Interrupted trial changed the reader')
    await open()
    const outcomes = {
      fast: 'That was too fast to compare',
      changed: 'The comparison was interrupted',
      tied: 'No clear preference yet',
      measured: 'Try shorter lines',
    }
    for (const [scenario, result] of Object.entries(outcomes)) {
      await go(scenario === 'fast' ? 'Start' : 'Test again')
      for (let i = 0; i < 3; i++) {
        await go('Show the text')
        if (scenario === 'changed' && i === 0) {
          await go('Larger text')
          await go('Smaller text')
        }
        if (scenario !== 'fast') await p.clock.fastForward(24000)
        await go('I finished reading')
        await go(['To keep the books dry', 'To help newcomers find the hall', 'To keep the sand cool'][i])
        await go(i === 1 || scenario === 'tied' ? 'Easy' : 'OK')
      }
      await p.getByRole('heading', { name: result, exact: true }).waitFor()
      if (scenario !== 'measured' && await btn('Apply this layout').count()) throw Error('Suggested a layout after ' + scenario)
    }
    await go('Apply this layout')
    await p.getByLabel('Try a layout').waitFor()
    await p.reload()
    if (await current() !== 'short-lines') throw Error('Confirmed layout missing after reload')
    if (await p.locator('main #font').inputValue() !== '18') throw Error('Trial changed font size')
    if (errors.length) throw Error(errors.join(', '))
    return {cancelled:true, invalidTiming:true, interrupted:true, tied:true, validRounds:3, confirmed:true}
  } finally { await p.close() }
}
