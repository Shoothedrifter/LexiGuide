// PILOT_CHECK=site-accessibility-pilot via scripts/check-pilot.py on a disposable TLS site.
export default async function pilotAccessibility({ signIn, assert, button, api }) {
  for (const actor of ['student-a', 'teacher-a', 'guardian-a']) {
    const page = await signIn(actor)
    await page.setViewportSize({ width: 375, height: 812 })
    await page.locator('.pilot-desk').waitFor()
    assert(await page.evaluate(() => !localStorage.length && !sessionStorage.length), 'Settings wrote without user input')
    await button(page, '繁體中文').press('Enter')
    const settings = button(page, '閱讀排版')
    await settings.press('Enter')
    const dialog = page.getByRole('dialog')
    await dialog.locator('#font').press('End')
    await page.keyboard.press('Escape')
    assert(await settings.evaluate(el => el === document.activeElement), 'Dialog lost focus')
    const fit = async () => {
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 &&
        getComputedStyle(document.documentElement).fontSize === '27px'), actor + ' overflow or wrong text size')
    }
    await fit()
    if (actor === 'teacher-a') {
      await page.getByText('布置閱讀作業', { exact: true }).first().press('Enter')
      await page.getByLabel('作業名稱').fill('請使用自己的話說明所選的原文句子如何支持你的答案'.repeat(3))
      await page.getByRole('button', { name: '發佈作業' }).waitFor()
      await fit()
    }
    if (actor === 'student-a') {
      await button(page, '我的檔案與起點練習').press('Enter')
      await button(page, '寫作練習').press('Enter')
      await page.getByLabel('我的句子').fill('A city park can be quiet in the early morning.')
      await fit()
      await button(page, '所有起點練習').press('Enter')
      await button(page, '我的檔案與起點練習').press('Enter')
      await page.locator('.pilot-shelf article').filter({ hasText: 'A New City' }).getByRole('button').press('Enter')
      await page.locator('#reading-question').waitFor()
      await fit()
      const row = (await api(page, '/api/pilot/workspace')).body.learners[0].attempts[0]
      await settings.press('Enter')
      await dialog.locator('summary').filter({ hasText: '詞語標註' }).click()
      await dialog.getByLabel('詞語標註').selectOption('syllables')
      await dialog.getByLabel('字體', { exact: true }).selectOption('serif')
      await page.keyboard.press('Escape')
      const view = (await api(page, '/api/pilot/attempts/' + row.attemptId)).body
      assert(view.version === 0 && view.hints.length === 0, 'Device preference changed an attempt')
      if (view.help.chinese && view.help.listen) {
        await page.evaluate(() => {
          window.voiceLog = []
          Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: class { constructor(text) { this.text = text } } })
          Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
            getVoices: () => [{ name: 'Cloud', lang: 'zh-HK', localService: false }, { name: 'Local', lang: 'yue-HK', localService: true }],
            speak: utterance => { window.voiceLog.push([utterance.text, utterance.voice.localService, utterance.lang]); utterance.onend?.() },
            cancel() {},
          } })
        })
        await button(page, '顯示中文題目').press('Enter')
        await button(page, '聆聽粵語說明').press('Enter')
        const result = await page.evaluate(() => window.voiceLog)
        assert(result.length === 1 && result[0][1] === true && result[0][2] === 'yue-HK', 'Wrong Cantonese voice')
        const after = (await api(page, '/api/pilot/attempts/' + row.attemptId)).body
        assert(after.question.zh === result[0][0] && after.version === 1 && !after.hints.length, 'Cantonese read changed the question or added hints')
      }
      assert(await page.evaluate(() => localStorage.length === 1 && !sessionStorage.length
        && Object.keys(JSON.parse(localStorage.getItem('lexiguide.display'))).sort().join(',') ===
        'fontFamily,fontSize,fontWeight,letterSpacing,lineHeight,lineWidth,marking,readingLayout'), 'Unexpected pilot storage')
    }
    await page.screenshot({ path: 'output/playwright/learning/a11y-pilot-' + actor.split('-')[0] + '.png' })
  }
}
