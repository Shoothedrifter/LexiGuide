// Run this function through Playwright CLI run-code on an isolated local demo.
// Fixture directory: node test/material-ocr-fixture.ts /tmp/lexiguide-step5-fixtures
async (page) => {
  const fixtures = '/tmp/lexiguide-step5-fixtures'
  const assertions = []
  const focusAt = []
  const assert = (condition, message) => { if (!condition) throw new Error(message) }
  const button = name => page.getByRole('button', { name, exact: typeof name === 'string' })
  const heading = name => page.getByRole('heading', { name, exact: typeof name === 'string' })

  async function focusThroughTab(target) {
    await target.waitFor()
    for (let steps = 0; steps < 35; steps++) {
      if (await target.evaluate(element => element === document.activeElement)) return steps
      await page.keyboard.press('Tab')
    }
    throw new Error('Control was not reachable by Tab: ' + await target.innerText())
  }

  async function activate(target, key = 'Enter') {
    await focusThroughTab(target)
    await page.keyboard.press(key)
  }

  async function noteFocus(stage) {
    focusAt.push(await page.evaluate(stage => ({
      stage, tag: document.activeElement?.tagName, text: document.activeElement?.getAttribute('aria-label')
        ?? document.activeElement?.textContent?.trim().slice(0, 55),
    }), stage))
  }

  async function noHorizontalScroll(label) {
    const size = await page.evaluate(() => ({ viewport: innerWidth, content: document.documentElement.scrollWidth }))
    assert(size.content <= size.viewport + 1, label + ': ' + JSON.stringify(size))
    return size
  }

  async function uploadFrom(name, filename, expectCamera = false) {
    const control = expectCamera ? button(name) : page.getByLabel(name, { exact: true })
    const input = expectCamera ? page.locator('#material-camera') : control
    await focusThroughTab(control)
    if (expectCamera) assert(await input.getAttribute('capture') === 'environment', 'Rear camera capture hint is missing')
    // Inject the captured fixture without automating a native camera or file picker.
    await input.setInputFiles(fixtures + '/' + filename)
    if (expectCamera) await page.getByRole('status').filter({ hasText: 'Photo selected' }).waitFor()
    const uploadStart = Date.now()
    await activate(button('Upload file'))
    return uploadStart
  }

  await page.setViewportSize({ width: 390, height: 844 })
  const devtools = await page.context().newCDPSession(page)
  await devtools.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await devtools.send('Accessibility.enable')
  const axHas = async (role, name) => {
    const { nodes } = await devtools.send('Accessibility.getFullAXTree')
    return nodes.some(node => !node.ignored && node.role?.value === role && (!name || name.test(node.name?.value ?? '')))
  }

  await activate(button('Use my schoolwork'))
  await heading('Material reader').waitFor()
  await noteFocus('reader')
  assert(await axHas('button', /^Take a photo$/), 'The camera control must have an accessible role and name')
  assert(await axHas('button', /^Choose PDF or image$/), 'The regular file picker must be accessible')
  const photoStart = await uploadFrom('Take a photo', 'worksheet.png', true)
  await heading('Passage 1 of 2').waitFor()
  await activate(button('Next passage'))
  await page.getByText('Do not skip question 2.', { exact: true }).waitFor()
  const firstReadableFromUploadMs = Date.now() - photoStart
  assert(await button('Start guided reading').isDisabled(), 'OCR source needs confirmation before guiding')
  await activate(button('Show original image'))
  const original = page.getByRole('img', { name: 'Original image' })
  await original.evaluate(img => img.decode())
  assert(await axHas('image', /^Original image$/), 'The preview needs an accessible alternative')
  await activate(page.getByRole('checkbox', { name: 'I checked this passage against the original.' }), 'Space')

  await page.evaluate(() => {
    const speak = speechSynthesis.speak.bind(speechSynthesis)
    window.materialDemoSpeech = []
    speechSynthesis.speak = utterance => {
      utterance.addEventListener('start', () => window.materialDemoSpeech.push({
        text: utterance.text, local: utterance.voice?.localService === true, at: Date.now(),
      }))
      speak(utterance)
    }
  })
  const playbackStart = Date.now()
  await activate(button('Read passage'))
  await page.waitForFunction(() => window.materialDemoSpeech.some(
    item => item.text === 'Do not skip question 2.' && item.local,
  ), undefined, { timeout: 12000 })
  const spoken = await page.evaluate(() => window.materialDemoSpeech.find(item => item.text === 'Do not skip question 2.'))
  const firstAudibleFromReadActionMs = spoken.at - playbackStart
  assertions.push('camera input with rear-camera hint', 'clear OCR', 'original preview', 'real local voice')
  const mobile = await noHorizontalScroll('390 CSS pixel mobile reader')
  await page.screenshot({ path: 'output/playwright/material-demo-mobile.png', fullPage: true })

  await activate(button('Start guided reading'))
  await heading(/What specifically/).waitFor()
  await noteFocus('goal')
  await activate(button('Find the main idea'))
  await heading(/How do you feel/).waitFor()
  await noteFocus('confidence')
  await activate(button(/Confidence 3 of 5/))
  await heading('Guided reading').waitFor()
  await noteFocus('chat')
  assert(await axHas('log', /^Conversation$/), 'Conversation must be represented as an accessible log')
  assert(await axHas('button', /View source: page 1, passage 2/i), 'Citation must have an accessible button name')
  await activate(button('View source: page 1, passage 2'))
  await page.getByRole('img', { name: 'Original image' }).evaluate(img => img.decode())
  await activate(button('Back to chat'))
  await heading('Guided reading').waitFor()
  const answer = page.getByRole('textbox', { name: 'Type your answer' })
  await focusThroughTab(answer)
  await page.keyboard.insertText('I should read the story again and answer question 2.')
  await activate(button('Send'))
  await button('View source: page 1, passage 2').nth(1).waitFor()
  assert(await page.getByRole('button', { name: /microphone|record/i }).count() === 0, 'Material practice must keep upstream ASR unavailable')

  await page.reload()
  await page.getByRole('log', { name: 'Conversation' }).getByText(/I should read the story again/).waitFor()
  await button('View source: page 1, passage 2').nth(1).waitFor()
  await activate(button('End Session'))
  const answers = ['Listening first helped me notice the rule.', 'The negative word was easy to miss.', 'I will reread the instructions.']
  for (const [index, text] of answers.entries()) {
    await page.getByRole('progressbar', { name: 'Reflection question ' + (index + 1) + ' of 3' }).waitFor()
    await noteFocus('reflection-' + (index + 1))
    await focusThroughTab(page.getByRole('textbox'))
    await page.keyboard.insertText(text)
    await activate(button('Next →'))
    if (index === 0) {
      await page.getByRole('progressbar', { name: 'Reflection question 2 of 3' }).waitFor()
      await page.reload()
    }
  }
  await activate(button(/Confidence 4 of 5/))
  await button('Use my schoolwork').waitFor()
  assert(focusAt.every(({ tag }) => ['H1', 'H2', 'P'].includes(tag)), 'Material steps need heading or question focus: ' + JSON.stringify(focusAt))
  assertions.push('keyboard-only goal, confidence, citations, chat and reflection', 'refresh during chat and reflection')

  await activate(button('Use my schoolwork'))
  await activate(button('Upload another file'))
  await uploadFrom('Choose PDF or image', 'defocused.png')
  await heading(/Passage 1 of/).waitFor()
  const warning = page.getByRole('status').filter({ hasText: 'Some words are unclear' })
  if (!await warning.isVisible()) await activate(button('Next passage'))
  await warning.waitFor()
  assert(await button('Read passage').isDisabled(), 'Low-confidence text must not be read aloud')
  assert(await button('Replay sentence').isDisabled(), 'Low-confidence text must not be replayed')
  assert(await button('Start guided reading').count() === 0, 'Low-confidence text must not be sent to the tutor')
  await activate(button('Show original image'))
  await original.evaluate(img => img.decode())
  assert(await axHas('status'), 'The review notice needs a live status role')
  await page.screenshot({ path: 'output/playwright/material-demo-blur.png', fullPage: true })

  await page.setViewportSize({ width: 760, height: 850 })
  await page.evaluate(() => document.documentElement.style.setProperty('--font-scale', '2'))
  const text200 = await noHorizontalScroll('200% reader text')
  await page.evaluate(() => document.documentElement.style.removeProperty('--font-scale'))
  await page.setViewportSize({ width: 320, height: 760 })
  const narrow = await noHorizontalScroll('320 CSS pixel reader')
  await activate(button('Upload another file'))
  await uploadFrom('Choose PDF or image', 'worksheet.png')
  await heading('Passage 1 of 2').waitFor()
  await activate(button('Next passage'))
  await page.getByText('Do not skip question 2.', { exact: true }).waitFor()
  assert(await button('Read passage').isEnabled(), 'A clearer replacement must restore text-to-speech')
  await activate(button('Remove file'))
  await page.getByRole('status').filter({ hasText: 'File removed' }).waitFor()
  await page.reload()
  await heading('Read your own schoolwork').waitFor()
  assertions.push('blur has an original-image fallback and blocks play/tutor', 'clear replacement playable', 'deletion stays deleted after reload', 'Chromium accessibility tree')
  return { assertions, focusAt, mobile, text200, narrow, firstReadableFromUploadMs, firstAudibleFromReadActionMs }
}
