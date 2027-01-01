// Exercise the ordinary family inquiry flow against a disposable pilot school.
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export default async function familyContact({ signIn, button, api, assert }) {
  const family = await signIn('guardian-a')
  const child = family.getByRole('combobox', { name: 'Child', exact: true })
  const contact = family.getByRole('combobox', { name: 'Contact', exact: true })
  const evidence = family.locator('.family-evidence')
  const message = family.getByRole('textbox', { name: /^Message text/ })
  let sent = 0
  family.on('request', req => {
    if (req.method() === 'POST' && /\/threads\/[^/]+\/messages$/.test(req.url())) sent++
  })
  async function request(page, path, data) {
    const response = await api(page, path, data)
    assert(response.status === 200, 'Fixture failed at ' + path + ' (' + response.status + ')')
    return response.body
  }
  async function shot(number, state, target) {
    const dest = process.env.FAMILY_CONTACT_CAPTURE
    if (!dest) return
    const directory = join(dest, number, process.env.FAMILY_CONTACT_VERSION || 'after')
    await mkdir(directory, { recursive: true })
    for (const [width, height] of [[1440, 900], [375, 812]]) {
      await family.setViewportSize({ width, height })
      await target.scrollIntoViewIfNeeded()
      const geometry = await target.evaluate(el => {
        const { x, y, width, height } = el.getBoundingClientRect()
        const hit = document.elementFromPoint(x + width / 2, y + height / 2)
        return { x, y, width, height, language: document.documentElement.lang,
          font: getComputedStyle(el).fontSize, centerHit: hit?.tagName, hitTarget: el.contains(hit) }
      })
      await writeFile(join(directory, state + '-' + width + '.json'), JSON.stringify(geometry, null, 2))
      for (const fullPage of [false, true]) {
        await family.screenshot({ path: join(directory, state + '-' + width + (fullPage ? '-full' : '') + '.png'), fullPage })
      }
    }
  }
  async function openWork(id, title, number) {
    await child.selectOption(id)
    await button(evidence, 'See all work').click()
    await button(evidence.locator('.family-entry').filter({ hasText: title }), 'Open').click()
    const ask = evidence.getByRole('link', { name: 'Ask the school about this work' })
    await shot(number, 'source', ask)
    await ask.click()
    await contact.waitFor()
  }
  const teacherB = await signIn('teacher-b')
  const studentB = await signIn('student-b')
  const root = '/api/pilot/assignments'
  const title = 'After school at the park'
  const created = await request(teacherB, root, { classId: 'class-b', target: 'student', targetId: 'student-b',
    pack: 'reading-01.v1', title, rubric: 'Find the clue.', material: '', due: '2030-03-02', supportLimit: 2 })
  const path = root + '/' + created.id
  const { attemptId } = await request(studentB, path + '/start', {})
  let version = 0
  for (const [action, value] of [['pick', 'p3s2'], ['reason', 'He finds it hard to make friends'], ['next', ''],
    ['pick', 'p4s1'], ['reason', 'He goes to the park every day'], ['next', ''],
    ['pick', 'p4s2'], ['reason', 'He was afraid before but now he feels safe'], ['next', '']]) {
    await request(studentB, '/api/pilot/attempts/' + attemptId + '/actions',
      { action, value, version: version++, requestId: randomUUID() })
  }
  await request(studentB, path + '/submissions', { expectedVersion: 0, requestId: randomUUID(), reflection: 'A new detail.' })
  const release = (await request(teacherB, root)).assignments.find(a => a.id === created.id).recipients[0].versions[0]
  await request(teacherB, path + '/share', { learnerId: 'student-b', version: 1, shareRevision: release.shareRevision,
    shareAudience: release.shareAudience, family: { example: 2, words: true, scene: 'journey' } })

  await openWork('student-b', title, '170')
  await shot('170', 'default', contact)
  assert(!await contact.inputValue(), 'Work for student-b preselected ' + await contact.locator('option:checked').innerText())
  const options = contact.locator('option')
  const bTeacher = options.filter({ hasText: 'teacher-b' })
  const aTeacher = options.filter({ hasText: 'teacher-a' })
  await bTeacher.waitFor({ state: 'attached' })
  assert((await options.allTextContents()).every(label => !label.includes('student-a')), 'Sibling listed for work inquiry')
  assert((await aTeacher.innerText()).includes('student-b'), 'Missing second authorized teacher')
  await contact.selectOption(await bTeacher.getAttribute('value'))
  assert(await family.getByLabel('Topic').inputValue() === 'reading', 'Reading topic missing')
  assert(!await message.inputValue(), 'Work text automatically included')
  await shot('170', 'chosen', contact)
  await message.fill('Which line should we revisit together?')
  await button(family, 'Refresh inbox').click()
  await message.waitFor()
  assert(await message.inputValue() === 'Which line should we revisit together?', 'Refresh discarded a valid draft')
  await button(family, 'Preview message').click()
  const confirm = button(family, 'Confirm and send')
  await family.getByText('class-b · student-b · teacher-b · Reading', { exact: true }).waitFor()
  await shot('170', 'preview', confirm)
  for (const language of ['en', 'zh']) {
    if (language === 'zh') await button(family, '繁體中文').click()
    for (const width of [320, 375, 760, 761, 1020, 1021, 1280, 1440]) {
      await family.setViewportSize({ width, height: width < 760 ? 812 : 900 })
      const identity = family.locator('.inbox-identity')
      await identity.waitFor()
      assert((await identity.innerText()).includes('class-b · student-b · teacher-b'), 'Incomplete recipient identity')
      assert(await identity.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Clipped recipient at ' + width)
    }
    if (language === 'zh') {
      await shot('170', 'preview-zh', button(family, '確認送出'))
      await button(family, 'English').click()
    }
  }
  await family.setViewportSize({ width: 320, height: 812 })
  for (const [label, clicks, size] of [['Smaller text', 1, 16], ['Larger text', 4, 27], ['Smaller text', 3, 18]]) {
    for (let i = 0; i < clicks; i++) await button(family, label).click()
    const shown = await family.locator('.inbox-identity').evaluate(el => ({
      size: parseFloat(getComputedStyle(document.documentElement).fontSize),
      fits: el.scrollWidth <= el.clientWidth + 1,
    }))
    assert(shown.size === size && shown.fits, 'Recipient text sizing failed at ' + size)
  }
  await contact.selectOption(await aTeacher.getAttribute('value'))
  assert(!await confirm.count() && !await message.inputValue(), 'Preview or draft crossed teachers')
  // Simulate an authorised roster with no matching thread while the shared work is still open.
  await family.route('**/api/pilot/threads', route => route.fulfill({ json: { threads: [] } }))
  await button(family, 'Refresh inbox').click()
  await family.getByText('No authorised contact is available.', { exact: true }).waitFor()
  assert(!await message.count() && !await confirm.count(), 'Empty roster still allowed a message')
  await family.unroute('**/api/pilot/threads')
  await button(family, 'Refresh inbox').click()
  await bTeacher.waitFor({ state: 'attached' })
  assert(!await contact.inputValue() && !await confirm.count(), 'Roster recovery restored a stale recipient')
  await family.reload()
  await contact.waitFor()
  assert(!await contact.inputValue() && !await confirm.count(), 'Reload reused the previous recipient')
  await family.goBack()
  await child.waitFor()
  await family.goForward()
  await contact.waitFor()
  assert(!await contact.inputValue() && !await confirm.count(), 'Forward restored a previous recipient or preview')
  await family.goBack()
  await child.waitFor()

  const teacherA = await signIn('teacher-a')
  const studentA = await signIn('student-a')
  const writing = '/api/pilot/writing'
  const task = (await request(teacherA, writing)).catalog[0].task
  await request(teacherA, writing + '/publish', { classId: 'class-a', task, requestId: randomUUID() })
  const work = (await request(studentA, writing)).works[0]
  const workPath = writing + '/' + work.id
  await request(studentA, workPath + '/submit', { expectedSeq: 0, expectedVersion: 0, rubricVersion: 1,
    requestId: randomUUID(), draft: { step: 5, plan: ['invite', 'Friday', 'hall', 'ask for a reply'],
      subject: 'Come to the concert', first: 'Private rough draft', final: 'Hello Kit, come to the hall on Friday. Please reply. Jo',
      checks: [true, true, true] } })
  const writingVersion = async () => (await request(teacherA, writing)).works.find(row => row.id === work.id).versions[0]
  const item = await writingVersion()
  await request(teacherA, workPath + '/share', { requestId: randomUUID(), submissionVersion: 1,
    shareRevision: item.shareRevision, shareAudience: item.shareAudience, shared: true })
  await openWork('student-a', task.title, 'C106')
  await family.locator('.inbox-identities li').filter({ hasText: 'student-a · class-a · teacher-a' }).waitFor()
  await shot('C106', 'single-candidate', contact)
  assert(!await contact.inputValue(), 'Writing inquiry preselected a recipient')
  await contact.selectOption(await aTeacher.getAttribute('value'))
  assert(await family.getByLabel('Topic').inputValue() === 'homework', 'Writing topic defaulted to reading')
  await message.fill('Can we practise the invitation together?')
  await button(family, 'Preview message').click()
  await shot('C106', 'writing-preview', confirm)
  await request(teacherA, workPath + '/share', { requestId: randomUUID(), submissionVersion: 1,
    shareRevision: (await writingVersion()).shareRevision, shared: false })
  await button(family, 'Refresh inbox').click()
  await confirm.waitFor({ state: 'detached' })
  assert(!await message.count() || !await message.inputValue(), 'Withdrawn inquiry kept the draft')
  await family.getByText('This shared work is no longer available. Reopen the family catalogue.', { exact: true }).waitFor()
  await shot('C107', 'withdrawn', button(family, 'Refresh inbox'))
  assert(sent === 0, 'A message was sent without confirmation')
}
