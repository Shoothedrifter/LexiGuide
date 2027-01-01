// Run with playwright-cli run-code --filename against a disposable, local demo site.
async initial => {
  const { origin, hostname } = new URL(initial.url())
  if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname)) throw Error('Use a local demo server')
  const context = await initial.context().browser().newContext({ viewport: { width: 375, height: 812 } })
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  const errors = [], actions = []
  const check = (ok, reason) => { if (!ok) throw Error(reason) }
  context.on('weberror', event => errors.push(event.error().message))
  await context.route('**/*', route => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin !== origin || url.pathname === '/api/tts') { errors.push('Unexpected network request'); return route.abort() }
    if (url.pathname.endsWith('/actions')) actions.push(req.postDataJSON())
    return route.continue()
  })
  await context.addInitScript(() => {
    window.spoken = []
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class { constructor(text) { this.text = text } } })
    Object.defineProperty(window, 'speechSynthesis', { value: {
      getVoices: () => [{ name: 'Cloud', lang: 'zh-HK', localService: false }, { name: 'Reader', lang: 'en-US', localService: true }],
      speak: u => { window.spoken.push(u.text); u.onstart?.(); u.onend?.() }, cancel() {},
    } })
  })
  const go = route => page.goto(origin + '/' + route)
  const role = (role, name) => page.getByRole(role, { name, exact: true })
  const button = name => role('button', name)
  const link = name => role('link', name)
  async function reach(target) {
    await target.waitFor()
    for (let i = 0; i < 70; i++) {
      if (await target.evaluate(el => document.activeElement === el)) {
        check(await target.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none'), 'No visible focus on ' + target)
        return
      }
      await page.keyboard.press('Tab')
    }
    throw Error('Unreachable by Tab ' + target)
  }
  async function activate(el) { await reach(el); await page.keyboard.press('Enter') }
  async function fit(step) {
    const problem = await page.evaluate(() => {
      const html = document.documentElement
      if (innerWidth !== 375 || getComputedStyle(html).fontSize !== '27px') return 'Scale or viewport changed'
      const bad = [...document.querySelectorAll('button,a,label,p,summary,h1,h2,h3,fieldset,textarea,.portal-card')].find(el => {
        if (!el.getClientRects().length || el.closest('[hidden]')) return false
        const b = el.getBoundingClientRect()
        return b.left < -1 || b.right > innerWidth + 1 || (el.clientWidth && el.scrollWidth > el.clientWidth + 2)
      })
      return bad ? bad.tagName + ' ' + bad.className + ' ' + bad.textContent.slice(0, 50) : html.scrollWidth > innerWidth + 1 ? 'Document overflow' : ''
    })
    check(!problem, step + ' ' + problem)
    await page.screenshot({ path: 'output/playwright/learning/a11y-' + step + '.png' })
  }
  try {
    await go('#me/settings')
    await activate(button('繁中'))
    const size = page.locator('#font')
    await reach(size)
    await page.keyboard.press('End')
    check(await size.inputValue() === '27', 'Text size does not reach 150% of 18px')
    await page.locator('summary').filter({ hasText: '詞語標註' }).click()
    await page.getByLabel('詞語標註').selectOption('syllables')
    await page.getByLabel('字體', { exact: true }).selectOption('serif')
    for (const label of ['字距', '行距', '字重', '每行字數']) {
      await reach(role('slider', label))
      await page.keyboard.press('End')
    }
    await fit('settings')
    await page.locator('.settings-extra').filter({ has: page.locator('.voice-style-picker') }).locator('summary').click()
    await activate(page.getByRole('button', { name: /Claire.*溫暖活潑/ }))
    await page.reload()
    await page.locator('.reading-sample').waitFor()
    check(await page.locator('.reading-sample').evaluate(el => {
      const css = getComputedStyle(el)
      return css.fontWeight === '700' && css.fontFamily.includes('Georgia') && parseFloat(css.letterSpacing) > 2 && parseFloat(css.lineHeight) > 54
    }), 'Preview did not restore all controls')
    await go('#read-city')
    const city = page.locator('input[value="p1s1"]')
    await city.waitFor()
    await reach(city)
    await page.keyboard.press('Space')
    check(await city.isChecked() && actions.length === 0, 'Preferences or selection created a reading event')
    check((await page.locator('.story-sentence').first().ariaSnapshot()).includes('a new city last month.'), 'Spoken word was split')
    await page.locator('.story-sentence [data-annotation="syllables"]').first().waitFor()
    await activate(button('city · 詞義'))
    await activate(button('聆聽粵語詞義'))
    await page.getByText(/此裝置暫時無法朗讀/).waitFor()
    await activate(button('重試朗讀'))
    check(await page.getByText('城市', { exact: true }).isVisible() && !await page.evaluate(() => window.spoken.length), 'No-voice fallback')
    await activate(button('聆聽單詞'))
    check(await page.evaluate(() => window.spoken.join('') === 'city'), 'Spoken word includes annotations')
    await activate(button('返回句子'))
    check(actions.length === 1 && actions[0].value === 'p1s1' && await city.isChecked(), 'Lookup lost the original sentence or retry added support')
    await fit('reading')
    await activate(button('聆聽故事'))
    await page.waitForFunction(() => window.spoken.length === 2)
    check(await page.evaluate(() => window.spoken[1].startsWith('Leo moved to a new city last month.')), 'Annotated text leaked to narration')
    await activate(button('顯示中文題目'))
    await activate(button('聆聽粵語說明'))
    await button('重試朗讀').waitFor()
    check(actions.filter(a => a.action === 'translate').length === 1 && await page.evaluate(() => window.spoken.length === 2),
      'Cantonese help fell back to a remote reader or changed support')
    await page.evaluate(() => {
      const voices = window.speechSynthesis.getVoices()
      window.speechSynthesis.getVoices = () => [...voices, { name: 'Local HK', lang: 'yue-HK', localService: true }]
      window.speechSynthesis.speak = u => {
        window.cantonese = [u.voice?.lang, u.voice?.localService, u.text]
        window.spoken.push(u.text)
        u.onstart?.()
        u.onend?.()
      }
    })
    await activate(button('重試朗讀'))
    check(await page.evaluate(() => window.cantonese?.[0] === 'yue-HK' && window.cantonese[1] &&
      window.cantonese[2] === document.querySelector('.question-card p[lang="zh-Hant"]')?.textContent),
    'The retry must use the local Cantonese voice and the visible question')
    await activate(button('試一道獨立題'))
    await page.getByRole('heading', { name: /Which sentence shows Mina/ }).waitFor()
    const aids = page.locator('.story-gloss, [data-annotation], .question-card [lang=zh-Hant], .passage .help-controls, .question-help')
    check(!await aids.count() && !await button('聆聽粵語說明').count(), 'Independent mode exposed learning support')
    check(await page.locator('.story-sentence').first().evaluate(el => getComputedStyle(el).fontFamily.includes('Georgia')),
      'Independent mode lost typography')
    await fit('independent')
    await activate(page.getByRole('link', { name: /跳到可選句子/ }))
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown')
    await activate(button('提交所選句子'))
    await page.getByRole('textbox').fill('She moves her bag to free the seat.')
    await activate(button('提交解釋'))
    await activate(button('完成獨立題'))
    await page.getByRole('heading', { name: /Which sentence gives Leo/ }).waitFor()
    check(!actions.some(a => a.action === 'hint') && await page.evaluate(() => window.spoken.length === 3), 'Unexpected aid')
    await go('#write/task/story/understand')
    await activate(button('我明白了'))
    await activate(button('開始寫作'))
    await page.getByLabel('故事草稿').fill('A long walk through a busy city led me home.')
    await fit('writing')
    await activate(button('English'))
    check(await page.getByLabel('Story draft').inputValue() === 'A long walk through a busy city led me home.', 'Draft lost on language switch')
    await activate(button('繁中'))
    await activate(button('我已完成草稿'))
    await activate(button('查看回饋'))
    await role('heading', '回顧修改').waitFor()
    await fit('feedback')
    await go('#practice/school/activity')
    await button('核對答案').waitFor()
    await fit('practice')
    await go('#check/words')
    await page.getByRole('radio', { name: 'Pavement' }).press('Space')
    await activate(button('完成這項技能練習'))
    await button('重新作答').waitFor()
    await fit('check')
    await go('#words/seed-shelf')
    await activate(button('聆聽並選擇'))
    await activate(button('改用文字卡'))
    await activate(button('顯示詞義'))
    await fit('words')
    await go('#demo')
    await activate(button('建立示範課室'))
    const parent = await link('家長 · Robin').getAttribute('href')
    await activate(link('教師 · Ms Lee'))
    await activate(link('布置作業'))
    await page.getByLabel('作業名稱').fill('請找出最能支持你所選答案的原文句子並用自己的話說明原因'.repeat(3))
    await page.getByLabel('截止日期').fill('2030-01-10')
    await reach(button('發佈作業'))
    await fit('classroom')
    await activate(link('示範課室 · 教師 · Ms Lee'))
    await activate(link('評分準則'))
    await page.getByText('暫時沒有評分準則。', { exact: true }).waitFor()
    await go(parent)
    await page.getByText('教師分享作業後，你可在此查看。', { exact: true }).waitFor()
    await activate(link('學校'))
    await page.getByLabel('見面備忘').fill('在家中可以如何練習？')
    await reach(button('複製見面備忘'))
    await fit('family')
    await go('#me/settings')
    await activate(button('恢復預設排版'))
    check(await size.inputValue() === '18' && await page.getByLabel('字體', { exact: true }).inputValue() === 'sans', 'Reset failed')
    // No additional school release is needed to exercise a first lookup in a new version.
    const sample = { packId: 'orchard', version: 'orchard.v2', title: 'The Orchard', grade: 'F1', wordCount: 6 }
    const sentences = [{ id: 'tree1', paragraph: 1, text: 'The orchard has many fruit trees.' }]
    const glosses = { tree1: { term: 'orchard', meaning: 'Land planted with fruit trees.', chinese: '果園' } }
    await page.route('**/api/packs', route => route.fulfill({ json: [sample] }))
    await page.route('**/api/packs/orchard/orchard.v2', route => route.fulfill({ json: { ...sample, sentences, glosses } }))
    let version = 0
    await page.route('**/api/evidence-reading/**', route => {
      const data = route.request().postDataJSON()
      if (data.action) {
        check(data.action === 'gloss' && data.value === 'tree1', 'Lookup used the word instead of its sentence ID')
        version++
      } else check(data.pack === 'orchard.v2', 'Wrong reading version')
      return route.fulfill({ json: { pack: sample.version, title: sample.title, version, sentences, index: 0, total: 1,
        question: { en: 'What does the orchard contain?' }, help: { level: 3, chinese: true, listen: true },
        stage: 'evidence', hints: [], picks: [], reason: '', check: { status: 'not-started' } } })
    })
    await go('#read')
    await page.reload()
    await activate(page.getByRole('region', { name: sample.title }).getByRole('link', { name: '開始閱讀' }))
    for (let i = 0; i < 2; i++) {
      await activate(button('orchard · 詞義'))
      await page.getByText('已儲存至故事詞包。', { exact: true }).waitFor()
      await activate(button('返回句子'))
    }
    await go('#words/orchard.v2')
    await page.getByText('orchard', { exact: true }).waitFor()
    const cards = await page.evaluate(() => {
      const key = Object.keys(localStorage).find(k => k.startsWith('lexiguide.words.v1.'))
      return JSON.parse(localStorage.getItem(key)).find(p => p.id === 'orchard.v2')?.cards
    })
    check(cards?.length === 1 && cards[0].source.sentenceId === 'tree1' && cards[0].source.sentence === sentences[0].text,
      'Word pack duplicated a card or lost its source')
    check(errors.length === 0, errors.join(', '))
    return { width: 375, scale: '150%', keyboard: true, localOnly: true, noVoiceFallback: true }
  } finally { await context.close() }
}
