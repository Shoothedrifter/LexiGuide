// PILOT_CHECK=subject-isolation via scripts/check-pilot.py, on disposable local TLS only.
export default async function subjectIsolation({ signIn, button, assert, api }) {
  const student = await signIn('student-a')
  const panel = student.locator('.chinese-subject')
  const key = (where, name) => button(where, name).press('Enter')
  const tab = name => key(panel.locator('nav'), name)
  const compact = async page => assert(await page.evaluate(() =>
    document.documentElement.scrollWidth <= innerWidth + 1), 'Subject overflow at 375px')
  const read = async path => {
    const result = await api(student, path)
    assert(result.status === 200, 'Could not read ' + path)
    return result.body
  }
  await student.setViewportSize({ width: 375, height: 812 })
  const story = student.locator('.pilot-shelf article').filter({ hasText: 'A New City' })
  await key(story, 'Start reading')
  await student.locator('input[name=evidence][value=p3s2]').press('Space')
  await key(student, 'Submit selected sentence')
  await student.getByLabel('Why does this sentence support your answer?').fill('He finds it hard to make friends.')
  await key(student, 'Submit explanation')
  await key(student, 'Next question')
  await student.locator('.question-card').getByText('Question 2 / 3', { exact: true }).waitFor()
  const question = await student.locator('#reading-question').innerText()
  await key(student, '繁體中文')
  await button(student, '返回工作區').waitFor()
  assert(await student.locator('#reading-question').innerText() === question, 'Locale changed the English question')
  await key(student, '返回工作區')
  const attempt = (await read('/api/pilot/workspace')).learners[0].attempts.find(a => a.pack === 'reading-01.v1')
  const englishPath = '/api/pilot/attempts/' + attempt.attemptId
  const english = await read(englishPath)
  const plan = (await read('/api/me/plan')).items
  const measurement = await read('/api/pilot/measurements')
  assert(english.index === 1 && english.subject !== 'zh-Hant', 'Wrong English position')

  // Control browser capabilities without sending speech to any provider.
  await student.evaluate(() => {
    const voices = [{ lang: 'zh-HK', localService: false }, { lang: 'zh-CN', localService: true }]
    const synth = Object.assign(new EventTarget(), {
      getVoices: () => voices, calls: [],
      speak: utterance => { synth.calls.push({ ...utterance.voice, text: utterance.text }) },
      cancel: () => {},
    })
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true })
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class {
      constructor(text) { this.text = text }
    }, configurable: true })
  })
  await key(student, '中文科')
  await panel.getByText(/待中文教師審核/).waitFor()
  for (const name of ['主頁', '閱讀', '文言', '字詞', '寫作', '我']) await button(panel.locator('nav'), name).waitFor()
  await compact(student)
  await tab('閱讀')
  await panel.getByText(/未找到本機粵語語音/).waitFor()
  assert(!await panel.getByRole('button', { name: '粵語朗讀全文' }).isEnabled(), 'Remote voice allowed')
  await student.evaluate(() => {
    speechSynthesis.getVoices().push({ lang: 'yue-Hant-HK', localService: true })
    speechSynthesis.dispatchEvent(new Event('voiceschanged'))
  })
  await key(panel, '粵語朗讀全文')
  const voice = await student.evaluate(() => speechSynthesis.calls)
  assert(voice.length === 1 && voice[0].localService && voice[0].lang === 'yue-Hant-HK'
    && voice[0].text.includes('雨'), 'Wrong voice or passage')
  await key(panel, '停止朗讀')
  await key(panel, '顯示提示')
  await panel.locator('.cn-hints li').first().waitFor()
  await key(student, 'English')
  await panel.getByRole('radio', { name: '為了不讓雨水沾濕書本。' }).press('Space')
  await key(panel, '核對答案')
  await panel.getByText(/第 2 題，共 2 題/).waitFor()
  await panel.locator('.cn-feedback').getByText(/雨/).first().waitFor()
  await compact(student)
  await key(student, '繁體中文')
  await panel.getByText(/第 2 題，共 2 題/).waitFor()
  const device = await signIn('student-a')
  await device.setViewportSize({ width: 375, height: 812 })
  await key(device, 'Chinese subject')
  const second = device.locator('.chinese-subject')
  await key(second.locator('nav'), '閱讀')
  await second.getByText(/第 2 題，共 2 題/).waitFor()
  await compact(device)
  await device.context().close()

  await tab('文言')
  await panel.getByText(/自編淺文言/).waitFor()
  await key(panel, '粵語朗讀第 1 句')
  await compact(student)
  await tab('字詞')
  await panel.getByRole('radio', { name: '晴' }).press('Space')
  await key(panel, '核對答案')
  await panel.getByText(/第 2 題，共 2 題/).waitFor()
  await compact(student)
  await tab('寫作')
  await panel.getByRole('radio').nth(2).press('Space')
  await key(panel, '核對答案')
  for (const text of ['三時、操場、雨天改到禮堂。', '明天下午三時在操場集合。', '各位同學，明天下午三時在操場集合。如遇下雨，改到禮堂。']) {
    await panel.getByRole('textbox').fill(text)
    await key(panel, '儲存這一步')
    await panel.locator('.cn-feedback').getByText(text, { exact: true }).waitFor()
    await compact(student)
  }
  const checks = panel.getByRole('checkbox')
  for (let i = 0; i < 3; i++) await checks.nth(i).press('Space')
  await key(panel, '完成自查')
  await panel.getByText(/已完成這份練習/).waitFor()
  await tab('我')
  await panel.getByText('提取資料', { exact: true }).waitFor()
  await compact(student)
  const chinese = await read('/api/me/chinese')
  assert(chinese.subject === 'zh-Hant' && chinese.tasks.reading.version === 1 && chinese.tasks.writing.version === 5,
    'Wrong Chinese task position')
  assert(JSON.stringify((await read('/api/me/plan')).items) === JSON.stringify(plan), 'English recommendation changed')
  assert(JSON.stringify(await read('/api/pilot/measurements')) === JSON.stringify(measurement), 'Measurement changed')
  assert(JSON.stringify(await read(englishPath)) === JSON.stringify(english), 'English record changed')
  assert(await student.evaluate(() => !localStorage.length && !sessionStorage.length), 'Subject stored private data on device')
  await key(student, '返回工作區')
  await key(story, '繼續閱讀')
  await student.locator('#reading-question').waitFor()
  assert(await student.locator('#reading-question').innerText() === question, 'Lost English position')
  await key(student, 'English')
  await student.locator('.question-card').getByText('Question 2 / 3', { exact: true }).waitFor()
  await compact(student)
}
