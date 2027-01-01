// Start on an English, signed-in synthetic pilot with the bundled sample and local Tesseract.
// Also supports an isolated approved-photo pilot whose allowlist excludes the test JPEG.
// playwright-cli run-code --filename scripts/check-photo-redaction.playwright.js
async (page) => {
  const assert = (condition, message) => { if (!condition) throw new Error(message) }
  const button = name => page.getByRole('button', { name, exact: true })
  const open = button('Open practice photo')
  const discard = button('Discard photo')
  const upload = button('Read covered photo')
  const preview = button('Review covered photo')
  const path = '/api/pilot/materials/photo'
  const requests = []
  const record = request => {
    if (request.url().includes('/api/') && request.method() === 'POST') requests.push(request)
  }
  async function keyboard(control, key = 'Enter') {
    await control.waitFor()
    for (let i = 0; i < 45; i++) {
      if (await control.evaluate(el => document.activeElement === el)) return page.keyboard.press(key)
      await page.keyboard.press('Tab')
    }
    throw new Error('Cannot reach control by Tab: ' + await control.innerText())
  }
  async function fits() {
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Overflow at 375px')
  }
  async function confirm() {
    const checks = page.locator('.photo-review').getByRole('checkbox')
    assert(await checks.count() === 4, 'Expected separate name, class, mark and whole-page checks')
    for (const check of await checks.all()) {
      assert(await upload.isDisabled(), 'Unconfirmed details can be sent')
      await keyboard(check, 'Space')
    }
    assert(await upload.isEnabled(), 'Confirmed image was blocked')
  }
  const inspectPixels = data => page.evaluate(async bytes => {
      const data = new Uint8Array(bytes)
      const chunks = []
      let start = 8
      for (; start < data.length;) {
        const len = new DataView(data.buffer).getUint32(start)
        chunks.push(String.fromCharCode(...data.slice(start + 4, start + 8)))
        start += 12 + len
      }
      const image = await createImageBitmap(new Blob([data], { type: 'image/png' }))
      const sample = document.createElement('canvas')
      sample.width = image.width
      sample.height = image.height
      const context = sample.getContext('2d', { willReadFrequently: true })
      context.drawImage(image, 0, 0)
      image.close()
      const covered = [[0, 0, 800, 85], [0, 400, 256, 100], [605, 180, 195, 130]]
        .every(box => context.getImageData(...box).data.every((v, i) => v === (i % 4 === 3 ? 255 : 0)))
      const body = context.getImageData(30, 110, 550, 250).data
      return { covered, ink: body.some((v, i) => i % 4 !== 3 && v === 0),
        clean: start === data.length && /^IHDR(?:IDAT)+IEND$/.test(chunks.join('')) }
  }, data)
  async function unapprovedFile() {
    const input = page.locator('.photo-review input[type=file]')
    await input.waitFor()
    // Local synthetic JPEG with EXIF orientation 6, comment and an identifying file name.
    await input.evaluate(async el => {
      const canvas = document.createElement('canvas')
      canvas.width = 800
      canvas.height = 500
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, 800, 500)
      ctx.fillStyle = '#000'
      ctx.font = '34px sans-serif'
      ctx.fillText('Private header', 18, 50)
      ctx.fillText('Class 2A', 18, 466)
      ctx.fillText('86/100', 630, 250)
      ctx.fillText('Test passage on a page.', 40, 150)
      const jpg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg'))
      const meta = new Uint8Array([255,225,0,34,69,120,105,102,0,0,73,73,42,0,8,0,0,0,1,0,
        18,1,3,0,1,0,0,0,6,0,0,0,0,0,0,0])
      const note = new TextEncoder().encode('SENSITIVE-EXAMPLE')
      const source = new File([jpg.slice(0, 2), meta, new Uint8Array([255,254,0,note.length + 2]),
        note, jpg.slice(2)], 'SENSITIVE-EXAMPLE.jpeg', { type: 'image/jpeg' })
      const selected = new DataTransfer()
      selected.items.add(source)
      el.files = selected.files
      el.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const canvas = page.locator('.photo-review canvas')
    await canvas.waitFor()
    assert(await canvas.evaluate(el => el.width === 500 && el.height === 800), 'EXIF orientation ignored')
    for (let i = 0; i < 3; i++) await keyboard(button('Rotate right'))
    const coords = page.locator('.photo-review input[type=number]')
    for (const [label, ...area] of [['Name',0,0,800,85], ['Class',0,400,256,100], ['Score',605,180,195,130]]) {
      for (let i = 0; i < area.length; i++) await coords.nth(i).fill(String(area[i]))
      await keyboard(button('Cover ' + label))
    }
    await page.evaluate(() => {
      const create = URL.createObjectURL
      URL.createObjectURL = blob => {
        URL.createObjectURL = create
        window.localPng = blob.arrayBuffer().then(buf => Array.from(new Uint8Array(buf)))
        return create.call(URL, blob)
      }
    })
    await keyboard(preview)
    await upload.waitFor()
    const result = await inspectPixels(await page.evaluate(() => window.localPng))
    assert(result.covered && result.ink && result.clean, 'Private data in local export')
    await confirm()
    assert(requests.length === 0, 'File traffic before confirmation')
    await keyboard(upload)
    await page.locator('.photo-review').getByRole('alert').filter({ hasText: 'Approval was not confirmed' }).waitFor()
    assert(requests.length === 1 && requests[0].url().endsWith(path + '/check')
      && /^[0-9a-f]{64}$/.test(requests[0].postData()), 'Unapproved file left the device')
    assert(!JSON.stringify(requests[0].headers()).includes('SENSITIVE-EXAMPLE'), 'Original filename sent')
    await page.reload()
    return { ...result, exifOrientation: true, unapprovedFileUploads: 0 }
  }
  await page.setViewportSize({ width: 375, height: 812 })
  await page.evaluate(() => { location.hash = 'pilot-photo' })
  const mode = await page.evaluate(async () => (await (await fetch('/api/health')).json()).materialModes.photo)
  // Chromium omits streamed blob bodies in passive request events. Intercept
  // once and forward unchanged so the test can inspect exactly what was sent.
  const inspect = route => route.continue()
  await page.route('**' + path, inspect)
  page.on('request', record)
  try {
    if (mode === 'approved-photo') return await unapprovedFile()
    assert(mode === 'synthetic', 'Choose an isolated, enabled photo test profile')
    await open.waitFor({ timeout: 5000 })
    assert(await page.locator('.photo-review input[type=file]').count() === 0, 'Synthetic mode accepts personal files')
    await keyboard(open)
    await preview.waitFor()
    assert(await preview.isDisabled(), 'Uncovered photo can be reviewed as ready')
    await fits()
    await keyboard(button('Rotate right'))
    const canvas = page.locator('.photo-review canvas')
    assert(await canvas.evaluate(el => el.width === 500 && el.height === 800), 'Rotation did not swap axes')
    const box = await canvas.boundingBox()
    await page.mouse.move(box.x + 10, box.y + 10)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width - 10, box.y + box.height - 10)
    await page.mouse.up()
    await keyboard(button('Crop to selection'))
    assert(await canvas.evaluate(el => el.width > 0 && el.width < 500 && el.height < 800), 'Crop did not remove border pixels')
    await keyboard(discard)
    await keyboard(open)
    await keyboard(button('Cover sample details'))
    await keyboard(preview)
    await upload.waitFor()
    await fits()
    await confirm()
    assert(requests.length === 0, 'Network request before explicit send')
    await keyboard(upload)
    const review = page.getByRole('checkbox', { name: 'I checked every word against the covered photo.' })
    await review.waitFor({ timeout: 20000 })
    const checkText = button('Use checked text')
    assert(await checkText.isDisabled(), 'OCR can be used without checking')
    assert(requests.length === 2 && requests[0].url().endsWith(path + '/check')
      && requests[1].url().endsWith(path), 'Unexpected network calls')
    assert(/^[0-9a-f]{64}$/.test(requests[0].postData()), 'Preflight included more than a digest')
    const sent = requests[1]
    assert(sent.headers()['content-type'] === 'image/png' && !sent.headers()['content-disposition'], 'Unexpected file metadata')
    const result = await inspectPixels(Array.from(sent.postDataBuffer()))
    assert(result.covered && result.ink && result.clean, 'Pixels or metadata unsafe: ' + JSON.stringify(result))
    await page.locator('.photo-review').getByText(/umbrella/i).first().waitFor()
    await keyboard(review, 'Space')
    await keyboard(checkText)
    await page.getByRole('heading', { name: 'Checked text' }).waitFor()
    assert(await page.locator('.photo-review img, .photo-review canvas').count() === 0, 'Preview survived text acceptance')
    await keyboard(button('Clear text'))
    await open.waitFor()
    await page.route('**' + path, route => route.fulfill({
      status: 200, json: { text: 'Synthetic uncertain words', quality: 'needs_review', reviewRequired: true },
    }), { times: 1 })
    await keyboard(open)
    await keyboard(button('Cover sample details'))
    await keyboard(preview)
    await upload.waitFor()
    await confirm()
    await keyboard(upload)
    await review.waitFor()
    assert(await checkText.isDisabled(), 'Low confidence bypasses review')
    await page.locator('.photo-review').getByText(/Some words may be unclear/).waitFor()
    await keyboard(discard)
    await open.waitFor()
    // Cancel after confirmation and verify that a late response cannot revive a preview.
    let received
    const duringUpload = new Promise(resolve => { received = resolve })
    await page.route('**' + path, route => received(route), { times: 1 })
    await keyboard(open)
    await keyboard(button('Cover sample details'))
    await keyboard(preview)
    await upload.waitFor()
    await confirm()
    await keyboard(upload)
    const pending = await duringUpload
    await keyboard(discard)
    await pending.fulfill({ json: { text: 'Late private words', reviewRequired: true } }).catch(() => {})
    await open.waitFor()
    assert(await page.locator('.photo-review img, .photo-review canvas').count() === 0, 'Preview survived cancellation')
    await page.reload()
    await open.waitFor()
    assert(await page.locator('.photo-review img, .photo-review canvas').count() === 0, 'Reload restored a private preview')
    return { width: 375, beforeSend: 0, ...result, localOCR: true, manualCheck: true, simulatedLowConfidence: true, cancelled: true }
  } finally {
    page.off('request', record)
    await page.unroute('**' + path, inspect)
  }
}
