// Run with playwright-cli run-code --filename from the local application.
async initial => {
  const origin = await initial.evaluate(() => location.origin)
  const ctx = await initial.context().browser().newContext({ viewport: { width: 375, height: 812 } })
  const p = await ctx.newPage()
  const link = name => p.getByRole('link', { name, exact: true })
  const button = name => p.getByRole('button', { name, exact: true })
  const radio = name => p.getByRole('radio', { name, exact: true })
  const seen = text => p.getByText(text, { exact: true }).waitFor()
  const route = hash => p.waitForURL(u => u.hash === hash)
  const nav = p.getByRole('navigation', { name: 'Student navigation' })
  const me = p.getByRole('navigation', { name: 'Me sections' })
  const errors = []
  p.on('pageerror', e => errors.push(e.message))
  p.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + new URL(r.url()).pathname) })
  async function active(nav, name) {
    const item = nav.getByRole('link', { name, exact: true })
    await item.waitFor()
    if (await item.getAttribute('aria-current') !== 'page') throw Error('Wrong active tab for ' + name)
  }
  async function pressLink(name) { await link(name).click() }
  async function goMe() { await nav.getByRole('link', { name: 'Me', exact: true }).click() }
  async function noOverflow() {
    if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) throw Error('Mobile overflow')
  }
  try {
    await p.goto(origin)
    await goMe()
    await active(me, 'My page')
    const order = await me.getByRole('link').allTextContents()
    if (order.join('|') !== 'My page|How I learn|Trophies|My learning|Effort and mood|Set up') throw Error('Me sections do not follow the prototype')
    async function columns(selector) {
      await p.setViewportSize({ width: 1440, height: 900 })
      const widths = await p.locator(selector).evaluate(el => getComputedStyle(el).gridTemplateColumns)
      if (widths !== '642px 402px') throw Error(selector + ' columns: ' + widths)
      await p.setViewportSize({ width: 375, height: 812 })
      await noOverflow()
    }
    await columns('.me-columns')
    await pressLink('Games')
    await active(nav, 'Me')
    await pressLink('Start exercise')
    await button('re').click()
    await pressLink('Back to practice menu')
    await pressLink('Back to My page')
    await route('#me')
    if (!await link('Games').evaluate(el => el === document.activeElement)) throw Error('Return focus lost on My page')
    await pressLink('Set up')
    await pressLink('School practice')
    if (await link('Back to My page').getAttribute('href', { timeout: 2000 }) !== '#me/setup') throw Error('Lost the originating Me section')
    await pressLink('Back to My page')
    await route('#me/setup')
    if (!await link('School practice').evaluate(el => el === document.activeElement)) throw Error('Lost the shortcut focus on Set up')
    await pressLink('Starting check')
    await link('writing · Start').waitFor()
    if (await p.locator('.check-list [href^="#check/"]').count() !== 4) throw Error('Missing individual starting checks')
    await pressLink('writing · Start')
    const draft = 'The library has a bright window.'
    await p.getByLabel('My response').fill(draft)
    await pressLink('Stop for now')
    await button('← Back').click()
    await route('#me/setup')
    await pressLink('Create learner profile')
    await p.getByLabel('Your first name or nickname').fill('River')
    await p.getByLabel('Your form').selectOption('Form 2')
    await button('Choose what to keep').press('Enter')
    await p.getByRole('checkbox', { name: /practice progress/ }).uncheck()
    await button('Previous step').click()
    if (await p.getByLabel('Your first name or nickname').inputValue() !== 'River'
      || await p.getByLabel('Your form').inputValue() !== 'Form 2') throw Error('Lost guest profile draft on Back')
    if (await p.evaluate(() => localStorage.getItem('lexiguide.student'))) throw Error('Profile saved before confirmation')
    await button('Choose what to keep').click()
    if (await p.getByRole('checkbox', { name: /practice progress/ }).isChecked()) throw Error('Guest transfer choice reset')
    await p.getByRole('checkbox', { name: /practice progress/ }).check()
    await button('Save profile').click()
    await pressLink('My page')
    await p.getByLabel('My page background').selectOption('Lavender')
    await p.reload()
    if (await p.getByLabel('My page background').inputValue() !== 'Lavender') throw Error('Personal colour lost')

    const sections = [['Set up', '#me/setup'], ['My learning', '#me/progress'], ['How I learn', '#me/habits'],
      ['Trophies', '#me/trophies'], ['Effort and mood', '#me/mood'], ['My page', '#me']]
    for (const [name, hash] of sections) {
      await me.getByRole('link', { name, exact: true }).click()
      await route(hash)
      await p.reload()
      await active(me, name)
      await noOverflow()
      if (name === 'Effort and mood') await button('Mixed').click()
      if (name === 'Trophies') await seen('Complete a story to earn this badge.')
    }
    await p.goBack()
    await active(me, 'Effort and mood')
    if (await button('Mixed').getAttribute('aria-pressed') !== 'true') throw Error('Mood lost')
    await p.goForward()
    await active(me, 'My page')
    await pressLink('Set up')
    await pressLink('Settings')
    await columns('.layout-designer')
    await p.locator('main #font').focus()
    await p.keyboard.press('ArrowRight')
    await p.reload()
    if (await p.locator('main #font').inputValue() !== '19') throw Error('Existing continuous font size was rounded to a preset')
    await p.getByLabel('Try a layout').selectOption('spaced')
    await button('Light green').click()
    await p.reload()
    if (await p.getByLabel('Try a layout').inputValue() !== 'spaced' || await button('Light green').getAttribute('aria-pressed') !== 'true') throw Error('Reading preferences lost')
    await button('← Back').click()
    await active(me, 'Set up')
    await pressLink('My page')
    if (await p.getByLabel('My page background').inputValue() !== 'Lavender') throw Error('Reader colour replaced profile colour')

    await pressLink('My learning')
    await seen('0 of 4 skills completed')
    await link('writing · Continue').waitFor()
    await pressLink('Starting check')
    const choices = { reading: 'Rosa decided to walk home.', words: 'Pavement', writing: draft, speaking: 'A sentence' }
    for (const [skill, answer] of Object.entries(choices)) {
      await pressLink(skill + (skill === 'writing' ? ' · Continue' : ' · Start'))
      if (skill === 'reading') await columns('.check-reading')
      if (skill === 'writing') {
        if (await p.getByLabel('My response').inputValue() !== draft) throw Error('Guest check did not transfer')
      } else {
        if (skill === 'speaking') {
          await seen('Self-check only. No recording.')
          await pressLink('Skip for now')
          await pressLink('speaking · Start')
        }
        await radio(answer).check()
      }
      await pressLink('Stop for now')
      await p.reload()
      await pressLink(skill + ' · Continue')
      await p.reload()
      if (skill !== 'writing' && !await radio(answer).isChecked()) throw Error('Partial check lost for ' + skill)
      await button('Finish this skill').click()
      await seen('Your response · ' + answer)
      await pressLink('All skills')
    }
    await pressLink('words · View response')
    const secondTab = await ctx.newPage()
    await secondTab.goto(origin + '/#check/words')
    await secondTab.getByText('Your response · Pavement', { exact: true }).waitFor()
    await button('Revisit response').click()
    await radio('Ticket').check()
    await secondTab.waitForFunction(() => document.querySelector('input:checked')?.parentElement?.textContent?.trim() === 'Ticket')
    await secondTab.close()
    await pressLink('Stop for now')
    await button('← Back').click()
    await active(me, 'My learning')
    await seen('4 of 4 skills completed')
    await pressLink('Starting check')
    await pressLink('words · Continue revision')
    await p.reload()
    if (!await radio('Ticket').isChecked()) throw Error('Revision lost')
    await button('Cancel changes').click()
    await seen('Your response · Pavement')
    await button('Revisit response').click()
    await radio('I am not sure').check()
    await button('Save revised response').click()
    await p.reload()
    await seen('Your response · I am not sure')
    await pressLink('All skills')
    await button('← Back').click()
    await seen('4 of 4 skills completed')

    for (const [category, first, second] of [
      ['school', 'Inside her house', 'To stay dry outside'], ['game', 're', 'Anya rereads the directions.'],
      ['dse', 'The meeting place', 'Arrive at 4 pm'], ['chinese', '課室窗台', '泥土乾了'],
    ]) {
      const zh = category === 'chinese'
      if (category === 'school' || category === 'game') {
        await goMe()
        await pressLink(category === 'school' ? 'School practice' : 'Games')
        await active(nav, 'Me')
      } else {
        await nav.getByRole('link', { name: 'Home', exact: true }).click()
        await pressLink('School practice, languages and games')
        await link(zh ? '從短文找線索' : 'Read a short notice').waitFor()
        if (await p.locator('.practice-hub article a').count() < 4) throw Error('Missing practice destinations')
        await pressLink(zh ? '從短文找線索' : 'Read a short notice')
        await active(nav, 'Home')
      }
      if (category === 'dse') {
        await pressLink('Starting check')
        await pressLink('words · View response')
        await seen('Your response · I am not sure')
        await pressLink('All skills')
        await button('← Back').click()
        await route('#practice/dse')
      }
      await pressLink(category === 'game' ? 'Continue exercise' : zh ? '開始練習' : 'Start exercise')
      await p.setViewportSize({ width: 1440, height: 900 })
      if (await p.locator('.practice-exercise').evaluate(el => el.getBoundingClientRect().width) > 680) throw Error('Drill too wide')
      await p.setViewportSize({ width: 375, height: 812 })
      if (category === 'game') {
        await seen('re')
        await button('read').click()
      } else await radio(first).check()
      const menu = zh ? '返回練習選單' : 'Back to practice menu'
      await pressLink(menu)
      await p.goForward()
      await p.reload()
      if (category === 'game') await seen('re + read')
      else if (!await radio(first).isChecked()) throw Error('Selection lost for ' + category)
      await button(zh ? '核對答案' : 'Check answer').click()
      await p.reload()
      await button(zh ? '下一題' : 'Next question').click()
      await pressLink(menu)
      await pressLink(zh ? '繼續練習' : 'Continue exercise')
      await radio(second).check()
      await noOverflow()
      await button(zh ? '核對答案' : 'Check answer').click()
      await button(zh ? '完成' : 'Finish').click()
      const score = category === 'school' ? '1 / 2' : '2 / 2'
      await seen(score)
      await pressLink(menu)
      await p.reload()
      await pressLink(zh ? '查看結果' : 'View result')
      await seen(score)
      if (category === 'game') {
        await button('Try again').click()
        await seen('Choose a prefix.')
        if (!await button('Check answer').isDisabled()) throw Error('Old game choice survived retry')
      }
    }
    // A pasted detail URL has no in-app caller. Its parent must not push the detail back onto history.
    for (const [hash, parentLink, parent] of [['#check/words', 'All skills', '#check'], ['#practice/school/activity', 'Back to practice menu', '#practice/school']]) {
      const direct = await ctx.newPage()
      await direct.goto(origin + '/' + hash)
      if (hash.includes('school')) await direct.getByText('1 / 2', { exact: true }).waitFor()
      await direct.getByRole('link', { name: parentLink, exact: true }).click()
      await direct.waitForURL(u => u.hash === parent)
      if (parent.startsWith('#practice')) await direct.getByRole('link', { name: 'All practice', exact: true }).click()
      await direct.getByRole('button', { name: '← Back', exact: true }).click()
      await direct.waitForURL(u => u.hash === '#student-home')
      await direct.close()
    }
    const visitor = await initial.context().browser().newContext()
    try {
      const guest = await visitor.newPage()
      await guest.goto(origin + '/#check/words')
      await guest.getByRole('radio', { name: 'Ticket', exact: true }).check()
      await guest.getByRole('link', { name: 'Me', exact: true }).click()
      await guest.getByRole('link', { name: 'Create learner profile' }).click()
      await guest.getByLabel('Your first name or nickname').fill('Kit')
      await guest.getByRole('button', { name: 'Choose what to keep' }).click()
      await guest.getByRole('checkbox', { name: /practice progress/ }).uncheck()
      await guest.getByRole('button', { name: 'Save profile' }).click()
      await guest.getByRole('link', { name: 'Set up', exact: true }).click()
      await guest.getByRole('link', { name: 'Starting check' }).click()
      await guest.getByRole('link', { name: 'words · Start', exact: true }).waitFor()
    } finally { await visitor.close() }
    if (errors.length) throw Error(errors.join(', '))
    return { meSections: 6, exerciseResults: 4, startingChecks: 4, guestTransfer: true, guestOptOut: true, crossTabRevision: true, retainedCompletionDuringRevision: true, directLinkReturns: 2 }
  } catch (error) {
    throw Error([error.message, await p.evaluate(() => location.hash), ...errors, (await p.locator('body').innerText()).slice(0,1100)].join('\n'))
  } finally { await ctx.close() }
}
