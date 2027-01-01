// Run only against a build with VITE_WADE_DEMO=1.
async initial => {
  const context = await initial.context().browser().newContext({ viewport: { width: 375, height: 812 } })
  try {
    const page = await context.newPage()
    const origin = await initial.evaluate(() => location.origin)
    const previous = await initial.context().browser().newContext()
    try {
      const old = await previous.newPage()
      const api = []
      old.on('request', req => { if (req.url().startsWith(origin + '/api/')) api.push(req.method()) })
      await old.addInitScript(() => {
        localStorage.setItem('lexiguide.student', '{"name":"Existing learner","studentId":"existing"}')
        sessionStorage.setItem('lexiguide.pendingOperation', 'retained')
      })
      await old.goto(origin)
      if (!await old.getByRole('alert').filter({ hasText: 'separate browser' }).count()) throw Error('Mixed storage was not blocked')
      if (api.length || !await old.evaluate(() => sessionStorage.getItem('lexiguide.pendingOperation') === 'retained'
        && localStorage.getItem('lexiguide.student')?.includes('Existing learner'))) throw Error('Normal data accessed or overwritten')
    } finally { await previous.close() }
    const materials = []
    page.on('request', request => {
      if (new URL(request.url()).pathname.startsWith('/api/materials')) materials.push(request.method())
    })
    // A demo build must remain closed even when paired with an upload-enabled server.
    await page.route('**/api/health', route => route.fulfill({ json: { materials: true, materialLayoutModel: true } }))
    await page.addInitScript(() => {
      localStorage.setItem('lexiguide.reading.language', 'zh')
      localStorage.setItem('lexiguide.settings', JSON.stringify({ fontSize: 24 }))
    })
    for (const path of ['/#materials', '/materials', '/materials/', '/']) {
      await page.goto(origin + path)
      await page.getByRole('navigation').waitFor()
      if (await page.locator('input[type=file], .material-reader-shell').count()) throw Error('Upload route still accessible at ' + path)
      await page.getByRole('button', { name: '開始閱讀', exact: true }).waitFor()
      const ordered = page.getByRole('region', { name: '今天的學習計劃' }).locator('ol')
      if (!await ordered.getByRole('listitem').first().getByRole('button', { name: /A New City/ }).isVisible()) {
        throw Error('First numbered step does not match the featured reading')
      }
      if (await page.getByRole('button', { name: /Use my schoolwork|使用我的功課/ }).count()) throw Error('Upload button still present')
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Home overflow at 375px and 24px text')
    }
    const school = page.getByRole('link', { name: /校本練習/ })
    if (!await school.isVisible()) throw Error('Missing school practice shortcut on Home')
    await school.press('Enter')
    await page.getByRole('heading', { name: '尋找線索' }).waitFor()
    await page.goBack()
    await school.waitFor()
    if (!await school.evaluate(el => document.activeElement === el)) throw Error('Practice shortcut lost focus on Back')
    await page.getByRole('link', { name: '教師報告', exact: true }).press('Enter')
    await page.getByText('等候學生選句或索取提示。', { exact: true }).waitFor()
    await page.getByRole('link', { name: '學生首頁', exact: true }).press('Enter')
    await page.getByRole('heading', { name: '今天的學習計劃', exact: true }).waitFor()
    if (!await page.getByRole('button', { name: '開始閱讀', exact: true }).isVisible() ||
        !await page.getByText('第一次閱讀，可以由這篇示例故事開始。', { exact: true }).isVisible()) {
      throw Error('Opening an empty report counted as prior reading')
    }
    await page.getByRole('link', { name: '我的', exact: true }).press('Enter')
    const create = page.getByRole('link', { name: '建立學生檔案' })
    if (!await create.isVisible()) throw Error('Missing profile setup in Traditional Chinese')
    await create.press('Enter')
    await page.getByLabel('名字或暱稱').fill('River')
    await page.getByLabel('年級').selectOption('Form 2')
    await page.getByRole('button', { name: 'English', exact: true }).press('Enter')
    if (await page.getByLabel('Your first name or nickname').inputValue() !== 'River' ||
      await page.getByLabel('Your form').inputValue() !== 'Form 2') throw Error('Profile values changed with language')
    await page.getByRole('button', { name: '繁中', exact: true }).press('Enter')
    await page.getByRole('button', { name: '儲存檔案' }).press('Enter')
    await page.getByRole('link', { name: '編輯學生檔案' }).waitFor()
    await page.getByRole('link', { name: '首頁', exact: true }).press('Enter')
    await page.getByRole('button', { name: '開始閱讀', exact: true }).press('Enter')
    await page.getByRole('heading', { name: /Which sentence gives Leo/ }).waitFor()
    if (materials.length) throw Error('Unexpected materials network access')
    return { mixedStorageBlocked: true, blockedRoutes: 3, restoredLanguage: 'zh-Hant', mobileLargeText: true }
  } finally { await context.close() }
}
