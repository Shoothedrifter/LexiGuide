// Disposable HTTPS pilot only. The second device must resume the same server receipt.
export default async function dailyProgress({ signIn, button, api, assert, codes }) {
  const page = await signIn('student-a')
  await page.setViewportSize({ width: 375, height: 812 })
  const panel = p => p.locator('.daily-progress')
  const open = async (p, name) => button(panel(p), name).press('Enter')
  await panel(page).getByText('Unknown', { exact: true }).waitFor()
  await open(page, 'Short writing')
  await page.getByLabel('Your invitation').fill('Please come to the book club.')
  const step = page.locator('.today-plan li').filter({ hasText: 'Short practice' })
  await button(step, 'Open step').press('Enter')
  assert(await page.getByLabel('Your invitation').inputValue() === 'Please come to the book club.', 'A plan change discarded unsaved writing')
  await open(page, 'Save draft')
  await panel(page).getByText('Draft saved.').waitFor()
  await page.getByLabel('Your invitation').press('End')
  await page.getByLabel('Your invitation').press('Space')
  await open(page, 'Close activity')
  const device = await signIn('student-a')
  await open(device, 'Short writing')
  assert((await device.getByLabel('Your invitation').inputValue()).includes('book club'), 'Draft not resumed')
  await open(device, 'Submit writing')
  await panel(device).getByText('Completed today.').waitFor()
  await open(device, 'Word cards')
  for (const word of ['seed','soil','shelter','path','notice']) {
    await panel(device).getByText(word, { exact: true }).waitFor()
    await open(device, 'Review again')
  }
  await panel(device).getByText('Completed today.').waitFor()
  await page.bringToFront()
  await open(page, 'Word cards')
  await panel(page).getByText('Completed today.').waitFor()
  await page.reload()
  const home = panel(page)
  await home.getByText('2 / 2', { exact: true }).waitFor()
  await open(page, 'My progress')
  await home.getByText('Word cards · 1 / 1', { exact: true }).waitFor()
  const stats = (await api(page, '/api/me/summary')).body
  assert(stats.cardsReviewed === 5 && stats.completed === 2 && stats.activeSeconds !== null, 'Receipt or time missing')
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Progress overflow')
  await page.getByText('Manage data', { exact: true }).click()
  await page.getByLabel('New invitation code').fill(codes['student-a'].pop())
  const download = page.waitForEvent('download')
  await button(page, 'Download data').click()
  const file = await download
  let json = ''
  for await (const chunk of await file.createReadStream()) json += chunk
  await file.delete()
  assert(JSON.stringify(JSON.parse(json).summary) === JSON.stringify(stats), 'Export totals disagree')
  const teacher = await signIn('teacher-a')
  const report = await api(teacher, '/api/pilot/classes/class-a/summary?window=week')
  assert(report.status === 200 && !JSON.stringify(report.body).includes('book club'), 'Private writing leaked')
  const own = report.body.learners.find(row => row.learnerId === 'student-a')
  for (const key of ['started', 'completed', 'cardsReviewed', 'activeSeconds', 'skills', 'coverage']) {
    assert(JSON.stringify(own[key]) === JSON.stringify(stats[key]), 'Class total mismatch ' + key)
  }
  assert(!(await panel(teacher).count()), 'Personal panel shown to a teacher')
}
