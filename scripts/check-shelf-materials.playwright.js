// Run against the normal build. Independent contexts exercise a direct shelf visit.
async initial => {
  const origin = new URL(initial.url()).origin
  for (const enabled of [false, true, null]) {
    const context = await initial.context().browser().newContext({ viewport: { width: 375, height: 812 } })
    try {
      await context.route('**/api/health', route => enabled === null ? route.abort() : route.fulfill({ json: { materials: enabled } }))
      const page = await context.newPage()
      await page.goto(origin + '/#read')
      await page.locator('.reading-shelf').waitFor()
      const link = page.getByRole('link', { name: 'My materials', exact: true })
      if (enabled) {
        await link.click({ timeout: 5000 })
        await page.getByRole('heading', { name: 'Material reader' }).waitFor({ timeout: 5000 })
        if (new URL(page.url()).hash !== '#materials') throw Error('Could not open materials from shelf')
      } else if (await link.count()) throw Error('Shelf exposed materials without confirmed availability')
    } finally { await context.close() }
  }
  return { checked: 3 }
}
