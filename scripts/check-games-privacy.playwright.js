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
  const withinView = async (locator, label) => {
    await locator.waitFor()
    assert(await locator.evaluate(el => {
      const rect = el.getBoundingClientRect()
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.bottom - 2)
      return rect.top >= 0 && rect.bottom <= innerHeight && el.contains(hit)
    }), label + ' is off screen or hidden beneath the navigation')
  }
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
  const categories = ['Word meanings', 'Spelling and word building', 'Sentences', 'Reading for clues']
  const sizes = [2, 3, 3, 3]
  let offset = 0
  for (const [i, title] of categories.entries()) {
    const group = library.getByRole('region', { name: title, exact: true })
    assert(await group.getByRole('article').count() === sizes[i], 'Missing games in ' + title)
    for (const [name] of tasks.slice(offset, offset + sizes[i])) {
      assert(await button(group, 'Start ' + name).isVisible(), 'Wrong game group for ' + name)
    }
    offset += sizes[i]
  }
  await student.emulateMedia({ reducedMotion: 'reduce' })
  const harbour = library.getByRole('region', { name: 'My harbour' })
  assert(await harbour.getByRole('progressbar').count() === 1, 'Missing harbour progress')
  await enter(harbour, 'Chapter 2')
  await harbour.getByRole('heading', { name: 'The paper fish' }).waitFor()
  await enter(harbour, 'Flag')
  assert(await harbour.locator('[aria-pressed="true"]').filter({ hasText: 'Flag' }).count() === 1, 'Missing decoration')

  // Temporary choices and sample puzzles must not send private answers.
  const startData = await send(student, games)
  await enter(library, 'Start Meaning match')
  await enter(library, 'Umbrella')
  await enter(library, 'journey')
  await enter(library, 'Check answer')
  await library.getByText('Try another word before you check.', { exact: true }).waitFor()
  assert((await send(student, games)).runs.length === startData.runs.length, 'Umbrella spent a saved step')
  await enter(library, 'Leave without saving')
  await enter(library, 'Start Make a clue')
  await enter(library, 'Someone is tired')
  await library.getByLabel('Clue 1').fill('She yawned twice.')
  assert(await button(library, 'Try my puzzle').isDisabled(), 'Only one clue required')
  await library.getByLabel('Clue 2').fill('Her eyes closed.')
  await enter(library, 'Try my puzzle')
  await enter(library, 'Someone is tired')
  await enter(library, 'Edit my clue')
  assert(await library.getByLabel('Clue 1').inputValue() === 'She yawned twice.', 'Story preview wiped a clue')
  await enter(library, 'Back to Clue Maker')
  await enter(library, 'Solve the first puzzle')
  await enter(library, 'Excited')
  await enter(library, 'Try again')
  assert(await button(library, 'Excited').evaluate(el => document.activeElement === el), 'Retry lost keyboard focus')
  await enter(library, 'Nervous')
  await library.getByText('The shaking hands are a clue.', { exact: true }).waitFor()
  await enter(library, 'Back to Clue Maker')
  await enter(library, 'All games')
  assert((await send(student, games)).runs.length === startData.runs.length, 'Sample puzzle wrote a run')

  const respond = async value => {
    if (Array.isArray(value)) {
      for (const part of value) await enter(library, part)
    } else if (typeof value === 'string') await enter(library, value)
    else await library.getByLabel('Your answer', { exact: true }).fill(value.text)
  }
  for (const [index, [name, first, last]] of tasks.entries()) {
    await enter(library, 'Start ' + name)
    if (name === 'Meaning match') {
      await enter(library, 'Lantern')
      await enter(library, 'Show a hint')
      await library.getByText('The first letter is s.', { exact: true }).waitFor()
    }
    if (name === 'Make a clue') {
      await enter(library, 'Write a riddle')
      await respond({ text: 'This is an umbrella.' })
      assert(await button(library, 'Check answer').isDisabled(), 'Secret word not hidden')
      await respond(first)
      await enter(library, 'Try my puzzle')
      await enter(library, 'umbrella')
      await enter(library, 'Edit my clue')
      assert(await library.getByLabel('Your answer', { exact: true }).inputValue() === first.text, 'Puzzle preview erased the draft')
    }
    await library.getByText('Step 1 of 2', { exact: true }).waitFor()
    if (name === 'Second look') {
      await enter(library, 'Brave breath')
      await library.getByLabel('Missing letters').fill('ity')
      await enter(library, 'Safe breath')
    }
    if (name === 'Spelling desk') {
      await withinView(library.getByLabel('Your answer', { exact: true }), 'Shark Bay spelling field')
      await enter(library, 'Peek')
      await library.getByText('bridge', { exact: true }).waitFor()
      await enter(library, 'Catch letters')
      const catchArea = library.getByRole('group', { name: 'Letter catcher' })
      await catchArea.press('ArrowLeft')
      await catchArea.press('Enter')
      const answer = library.getByLabel('Your answer', { exact: true })
      assert((await answer.inputValue()).length === 1, 'Keyboard catch failed')
      await enter(library, 'Undo')
      assert(await answer.inputValue() === '', 'Undo did not remove a letter')
      assert(!(await catchArea.getByRole('checkbox').count()), 'Motion enabled despite reduced motion')
      await student.emulateMedia({ reducedMotion: 'no-preference' })
      await catchArea.getByRole('checkbox').check()
      await catchArea.getByText('Caught b', { exact: true }).waitFor()
      assert(await answer.inputValue() === 'b', 'The falling letter did not land in the selected lane')
      await catchArea.getByText('Missed it. Try the next one.', { exact: true }).waitFor()
      assert(await answer.inputValue() === 'b', 'A missed letter changed the answer')
      await catchArea.getByRole('checkbox').uncheck()
      await student.emulateMedia({ reducedMotion: 'reduce' })
      await enter(library, 'Shark Bay')
    }
    if (name === 'Word workshop' || name === 'Syllable steps' || name === 'Sentence shuffle') {
      await enter(library, first[0])
      await enter(library, 'Undo')
      assert(!await button(library, first[0]).isDisabled(), 'Missing piece after undo')
    }
    if (name === 'Notice board') {
      await enter(library, 'Ferry route')
      await enter(library, 'Wait for the fast ferry')
      await enter(library, 'Try again')
      await enter(library, 'Walk to Pier 6')
      await enter(library, 'Next stop')
      await enter(library, 'Take the slow ferry')
      await enter(library, 'Next stop')
      await library.getByText('You made it home.', { exact: true }).waitFor()
      await enter(library, 'Club notices')
    }
    if (!index) {
      await enter(library, 'Read again')
      await library.getByLabel('Explain your thinking').fill('This explanation stays private.')
    }
    await respond(first)
    if (name === 'Sentence shuffle') {
      await enter(library, 'Piece 1 · The ferry')
      await enter(library, 'Move right')
      await button(library, 'Piece 2 · The ferry').waitFor()
      await enter(library, 'Move left')
      await button(library, 'Piece 1 · The ferry').waitFor()
    }
    if (name === 'Parts of speech') await library.getByText('watch → Verb', { exact: true }).waitFor()
    if (name === 'Preposition path') await library.getByText('The cat is under the chair.', { exact: true }).waitFor()
    if (name === 'Evidence hunt') {
      await withinView(library.getByRole('region', { name: 'Evidence board' }).getByText(first, { exact: true }), 'Selected evidence')
      await enter(library, 'Unpin')
      assert(await button(library, 'Check answer').isDisabled(), 'Unpinned evidence was submitted')
      await respond(first)
    }
    await enter(library, 'Check answer')
    await library.getByText('Feedback', { exact: true }).first().waitFor()
    await withinView(library.locator('.game-feedback strong.game-verdict'), name + ' feedback')
    await enter(library, 'Next step')
    await library.getByText('Step 2 of 2', { exact: true }).waitFor()
    await fit(student)
    await enter(library, 'Pause and return')
    if (!index) {
      await button(library, 'Continue ' + name).waitFor()
      await student.reload()
    }
    if (!index) {
      const recommended = library.getByRole('region', { name: 'Your next challenge' })
      await recommended.getByRole('heading', { name }).waitFor()
      await enter(recommended, 'Resume game')
    } else await enter(library, 'Continue ' + name)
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
      await enter(library, 'Ferry bell')
      await respond(first)
      await enter(library, 'Check answer')
      await enter(library, 'Next step')
      await respond(last)
      await enter(library, 'Check answer')
      await library.getByText('Practice round complete', { exact: true }).waitFor()
      await library.getByText('3 round lights', { exact: true }).waitFor()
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
  assert(await harbour.getByRole('progressbar').evaluate(el => el.value === 11), 'Harbour is not using completed activities')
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
