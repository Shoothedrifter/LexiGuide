// PILOT_CHECK=pdf-redaction with scripts/check-pilot.py on an isolated local TLS rehearsal.
export default async function pdfRedaction({ signIn, button, assert, api }) {
  const root = '/api/pilot/materials/pdf'
  const teacher = await signIn('teacher-a')
  const student = await signIn('student-a')
  const requests = []
  const key = (page, name) => page.getByRole('button', { name, exact: true, disabled: false }).press('Enter')
  const check = (page, text) => page.getByLabel(text, { exact: true }).press('Space')
  const fits = async page => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Overflow at 375px')
  for (const page of [student, teacher]) {
    await page.setViewportSize({ width: 375, height: 812 })
    page.on('request', request => {
      if (request.method() === 'POST') requests.push(request)
    })
    await key(page, 'PDF workshop')
    await button(page, 'Open practice PDF').waitFor()
    assert(await page.locator('.pdf-review input[type=file]').count() === 0, 'Personal PDFs selectable')
  }
  assert(await teacher.getByRole('heading', { name: 'Before you share' }).isVisible(), 'Missing PDF privacy guide')
  async function review(page, number) {
    await page.getByRole('heading', { name: 'Page ' + number + ' of 2' }).waitFor()
    for (const name of ['name', 'class', 'score']) await key(page, 'Cover ' + name)
    const covered = await page.locator('.pdf-review canvas').evaluate(canvas => {
      const pixels = canvas.getContext('2d').getImageData(0, 0, 800, 86).data
      return pixels.every((pixel, i) => pixel === (i % 4 === 3 ? 255 : 0))
    })
    assert(covered, 'Incomplete page cover')
    await check(page, 'I checked this covered page')
    await fits(page)
  }
  await key(student, 'Open practice PDF')
  await review(student, 1)
  assert(await button(student, 'Read covered pages').isDisabled(), 'Missing page 2 was accepted')
  await key(student, 'Uncover score')
  assert(!await student.getByLabel('I checked this covered page').isChecked(), 'Mask edit kept approval')
  await key(student, 'Go to page 2')
  await key(student, 'Discard PDF')
  assert(requests.length === 0 && !await student.locator('.pdf-review canvas').count(), 'Cancelled preview survived')
  async function save(page, revise = false) {
    await key(page, revise ? 'Create new revision' : 'Open practice PDF')
    if (page === teacher) {
      await check(page, 'I have permission to use this exercise')
      await page.getByLabel('Teaching purpose').selectOption('discussion')
      await page.getByLabel('Suggested level').selectOption('F2')
    }
    const followsReview = await button(page, 'Read covered pages').evaluate(el =>
      !!(el.compareDocumentPosition(document.querySelector('.pdf-review canvas')) & Node.DOCUMENT_POSITION_PRECEDING))
    assert(followsReview, 'OCR action must follow the covered-page review')
    const before = requests.length
    await review(page, 1)
    await key(page, 'Go to page 2')
    await review(page, 2)
    assert(requests.length === before, 'File sent before final confirmation')
    const response = page.waitForResponse(r => r.url().endsWith(root) && r.request().method() === 'POST')
    await key(page, 'Read covered pages')
    const result = await response
    assert(result.ok() && requests.length === before + 1, 'Not one atomic OCR request')
    const upload = result.request().postDataJSON()
    assert(upload.reviewedPages.length === 2, 'Missing reviewed page')
    for (const [i, row] of upload.reviewedPages.entries()) {
      const bytes = Buffer.from(row.blob, 'base64')
      assert(row.page === i + 1 && row.reviewed && bytes.subarray(1, 4).toString() === 'PNG', 'Wrong derivative')
      assert(!bytes.includes('PRIVATE') && !bytes.includes('%PDF'), 'Raw file or metadata crossed boundary')
    }
    const doc = await result.json()
    assert(!JSON.stringify(doc).includes('PRIVATE') && JSON.stringify(doc).includes('rabbits'), 'Incomplete or unsafe OCR')
    await page.getByText(/A storm broke/).first().waitFor()
    const warnings = page.locator('.pdf-review').getByText(/Low OCR confidence/)
    assert(await warnings.count() === doc.pages.filter(p => p.quality !== 'ready').length, 'OCR warning mismatch')
    assert(!await page.locator('.pdf-review canvas').count(), 'Original page retained')
    await fits(page)
    return doc
  }
  const own = await save(student)
  const privatePath = root + '/' + own.id
  assert((await api(teacher, privatePath + '/1')).status === 404, 'Private student page became teaching material')
  await key(student, 'Delete all revisions')
  await key(student, 'Confirm deletion')
  await button(student, 'Open practice PDF').waitFor()
  assert((await api(student, privatePath + '/1')).status === 404, 'Deleted preview still readable')
  // Simulate the OCR endpoint failing after the user has checked both pages.
  await key(student, 'Open practice PDF')
  await review(student, 1)
  await key(student, 'Go to page 2')
  await review(student, 2)
  await student.route('**' + root, route => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await key(student, 'Read covered pages')
  await student.locator('.pdf-review').getByRole('alert').waitFor()
  assert(!await student.locator('.pdf-review canvas, .pdf-review img, .pdf-review a').count(), 'Failed preview survived')
  await key(student, 'Refresh library')
  await button(student, 'Open practice PDF').waitFor()
  const draft = await save(teacher)
  const path = root + '/' + draft.id
  assert((await api(student, path + '/1')).status === 404, 'Unreviewed draft visible')
  for (const page of [1, 2]) await check(teacher, 'I checked the OCR on page ' + page)
  await teacher.getByLabel('Class for this lesson').selectOption('class-a')
  await teacher.getByLabel('Reading question').selectOption('time')
  assert(await button(teacher, 'Publish to class').isDisabled(), 'Question review skipped')
  await check(teacher, 'I checked the question and source')
  await key(teacher, 'Publish to class')
  await button(teacher, 'Withdraw from class').waitFor()
  await save(teacher, true)
  await key(student, 'Refresh library')
  await key(student, 'Class reading · v1')
  await key(student, 'Go to source')
  assert(await student.evaluate(() => document.activeElement?.textContent?.includes('sunset')), 'Citation lost its paragraph')
  assert((await api(student, path + '/2')).status === 404, 'New revision inherited release')
  const pendingDownload = student.waitForEvent('download')
  await student.getByRole('link', { name: 'Download covered page 2' }).press('Enter')
  const download = await pendingDownload
  const data = await (await import('node:fs/promises')).readFile(await download.path())
  assert(data.subarray(1, 4).toString() === 'PNG' && !data.includes('PRIVATE'), 'Unsafe download')
  await download.delete()
  await fits(student)
  if (process.env.PILOT_CAPTURE) await student.locator('.pdf-review').screenshot({ path: 'output/playwright/extensions/pdf-reading.png' })
  await key(teacher, 'Delete all revisions')
  await key(teacher, 'Confirm deletion')
  await button(teacher, 'Open practice PDF').waitFor()
  await student.getByText(/A storm broke/).first().waitFor({ state: 'detached' })
  assert(!await student.locator('.pdf-review img').count() && (await api(student, path + '/1')).status === 404,
    'Deleted release survived in a reader')
}
