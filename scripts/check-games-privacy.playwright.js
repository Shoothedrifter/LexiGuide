// PILOT_CHECK=games-privacy on a disposable synthetic TLS school.
import { randomUUID } from 'node:crypto'

export default async function gamesPrivacy({ signIn, assert, button, api }) {
  const [student, peer, teacher, outsider, otherSchool] = await Promise.all(
    ['student-a', 'student-b', 'teacher-a', 'teacher-b', 'student-d'].map(actor => signIn(actor)))
  const pages = [student, peer, teacher, outsider, otherSchool]
  for (const page of pages) await page.setViewportSize({ width: 375, height: 812 })
  const games = '/api/me/games'
  const wall = '/api/pilot/game-wall'
  const words = '/api/me/word-reviews'
  const send = async (page, url, data) => {
    const response = await api(page, url, data)
    assert(response.status === 200, 'Unexpected response from ' + url)
    return response.body
  }
  const enter = async (page, name) => {
    const control = button(page, name)
    await control.click({ trial: true })
    await control.press('Enter')
  }
  const fit = async page => assert(await page.evaluate(() =>
    document.documentElement.scrollWidth <= innerWidth + 1), 'Overflow at 375px')
  const card = await send(student, words + '/collect', { source: 'reading-01.v1', sentenceId: 'p1s1' })
  await send(student, words, { cardId: card.cardId, packVersion: card.packVersion,
    reviewId: randomUUID(), mode: 'flip', result: 'again' })
  await enter(student, 'Practice games')
  const library = student.locator('.game-library')
  await library.getByText('city', { exact: true }).first().waitFor({ state: 'attached' })
  // Each pair exercises two different prompts, with keyboard controls for every input type.
  const tasks = [
    ['Meaning match', 'shelter', 'shallow'],
    ['Second look', 'city', 'city'],
    ['Spelling desk', { text: 'bridge' }, { text: 'island' }],
    ['Syllable steps', ['pic', 'nic'], ['to', 'ma', 'to']],
    ['Word workshop', ['un', 'pack'], ['care', 'ful']],
    ['Parts of speech', 'Verb', 'Noun'],
    ['Sentence shuffle', ['The ferry', 'leaves', 'at noon.'], ['We', 'chose', 'the blue trail.']],
    ['Preposition path', 'under', 'between'],
    ['Evidence hunt', 'The grass is wet.', 'A warm light shines under the door.'],
    ['Notice board', 'Room 4', 'Thursday'],
    ['Make a clue', { text: 'It opens above you in the rain.' }, { text: 'It has pages you can turn.' }],
  ]
  const respond = async value => {
    if (Array.isArray(value)) {
      for (const part of value) await enter(library, part)
    } else if (typeof value === 'string') await enter(library, value)
    else await library.getByLabel('Your answer', { exact: true }).fill(value.text)
  }
  for (const [index, [name, first, last]] of tasks.entries()) {
    await enter(library, 'Start ' + name)
    await library.getByText('Step 1 of 2', { exact: true }).waitFor()
    if (!index) {
      await enter(library, 'Read again')
      await library.getByLabel('Explain your thinking').fill('This explanation stays private.')
    }
    await respond(first)
    await enter(library, 'Check answer')
    await library.getByText('Feedback', { exact: true }).first().waitFor()
    await enter(library, 'Next step')
    await library.getByText('Step 2 of 2', { exact: true }).waitFor()
    await fit(student)
    await enter(library, 'Pause and return')
    if (!index) {
      await button(library, 'Continue ' + name).waitFor()
      await student.reload()
    }
    await enter(library, 'Continue ' + name)
    await library.getByText('Step 2 of 2', { exact: true }).waitFor()
    await respond(last)
    const request = student.waitForRequest(r => r.url().endsWith(games) && r.method() === 'POST')
    await enter(library, 'Check answer')
    const final = (await request).postDataJSON()
    await library.getByText('Activity complete', { exact: true }).waitFor()
    if (!index) {
      const original = await send(student, games)
      const repeated = await send(student, games, final)
      assert(JSON.stringify(original.runs) === JSON.stringify(repeated.runs), 'Duplicate completion')
      assert(original.runs[0].rewards.join(',') === 'try,reread,explain,finish', 'Missing process mark')
      assert(!original.showcase.length, 'Showcase must require an explicit choice')
      await enter(library, 'Practise again')
      await respond(first)
      await enter(library, 'Check answer')
      await enter(library, 'Next step')
      await respond(last)
      await enter(library, 'Check answer')
      await library.getByText('Practice round complete', { exact: true }).waitFor()
      await enter(library, 'Back to saved work')
      const after = await send(student, games)
      assert(JSON.stringify(after.runs) === JSON.stringify(original.runs), 'Replay replaced saved work or duplicated rewards')
    }
    await enter(library, 'All games')
    await enter(library, 'Review ' + name)
    await library.getByText('Activity complete', { exact: true }).waitFor()
    assert(await library.getByText('Feedback', { exact: true }).count() === 2, 'Review is missing a step')
    if (!index) {
      await enter(library, 'Add to my showcase')
      await library.getByText('In your private showcase.', { exact: true }).waitFor()
    }
    await enter(library, 'All games')
  }
  assert((await send(student, games)).runs.filter(row => row.completed).length === 11, 'Incomplete catalogue')
  assert((await send(student, words)).missed[0] === card.cardId, 'Game altered word schedule')
  await enter(library, 'Tide')
  await library.getByRole('button', { name: 'Tide', pressed: true }).waitFor()
  await enter(teacher, 'Class wall')
  await enter(teacher, 'Open wall')
  await button(teacher, 'Pause wall').waitFor()
  await enter(peer, 'Practice games')
  await enter(peer, 'Class wall')
  await enter(library, 'Class wall')
  await button(library, 'Share with class-a').waitFor()
  const room = peer.locator('.game-room').filter({ hasText: 'class-a' })
  assert(!(await send(peer, wall)).rooms[0].entries.length, 'Private pin leaked')
  await enter(library, 'Share with class-a')
  await enter(library, 'Confirm sharing')
  await button(room, 'This inspired me').waitFor()
  const entry = (await send(peer, wall)).rooms[0].entries[0]
  assert(Object.keys(entry).sort().join(',') === 'caption,design,id,mine,phrases', 'Private details in post')
  assert(!JSON.stringify(await send(outsider, wall)).includes(entry.id), 'Cross-class leak')
  assert((await api(otherSchool, wall)).status === 404, 'School switch leaked')
  await enter(room, 'This inspired me')
  await room.locator('.game-note').filter({ hasText: 'This inspired me' }).waitFor()
  await teacher.getByText('This inspired me', { exact: true }).waitFor()
  await enter(teacher, 'Pause wall')
  await button(room, 'This inspired me').waitFor({ state: 'detached' })
  await enter(teacher, 'Open wall')
  await button(room, 'This inspired me').waitFor()
  await enter(library, 'Withdraw')
  await button(room, 'This inspired me').waitFor({ state: 'detached' })
  await peer.reload()
  await enter(peer, 'Class wall')
  assert(!JSON.stringify(await send(peer, wall)).includes(entry.id), 'Withdrawn work returned')
  for (const page of pages) {
    await fit(page)
    assert(await page.evaluate(() => !localStorage.length && !sessionStorage.length), 'Device storage in use')
  }
  await enter(student, 'Back to workspace')
  await button(student, 'Practice games').waitFor()
}
