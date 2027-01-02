import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { signOutOfTeam, watchTeamSession } from '../src/lib/team-session.ts'

function browser(t: TestContext, gated = true) {
  const origin = 'https://demo.example'
  const reload = t.mock.fn()
  const setItem = t.mock.fn()
  const callbacks = new Map()
  const send = t.mock.fn(async (_url: string, _options?: RequestInit) => Response.json({ ok: true }))
  const page = {
    location: { origin, reload }, localStorage: { setItem }, fetch: send as typeof fetch,
    addEventListener: (type: string, callback: Function) => callbacks.set(type, callback),
  }
  Object.assign(globalThis, { document: { querySelector: () => gated ? {} : null }, window: page })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window')
    Reflect.deleteProperty(globalThis, 'document')
  })
  watchTeamSession()
  return { page, origin, callbacks, send, reload, setItem }
}

test('regular builds do not install the team session watcher', t => {
  const { page, callbacks, send } = browser(t, false)
  assert.equal(page.fetch, send)
  assert.equal(callbacks.size, 0)
})

test('only an explicit first-party team challenge reloads the app', async t => {
  const { page, send, reload, origin } = browser(t)
  for (const [status, marker, url] of [
    [401, '', origin + '/api/learner'], [403, 'required', origin + '/api/packs'],
    [401, 'required', origin + '.other/api/packs'], [401, 'required', origin + '/api/packs'],
  ] as const) {
    const response = new Response(null, { status, headers: { 'X-LexiGuide-Team-Auth': marker } })
    Object.defineProperty(response, 'url', { value: url })
    send.mock.mockImplementationOnce(async () => response)
    assert.equal(await page.fetch(url), response)
    assert.equal(reload.mock.callCount(), url === origin + '/api/packs' && status === 401 ? 1 : 0)
  }
})

test('logout requires acknowledgement and publishes only a timestamp to other tabs', async t => {
  const { send, reload, setItem, callbacks } = browser(t)
  send.mock.mockImplementationOnce(async () => Response.json({ ok: false }))
  await assert.rejects(signOutOfTeam)
  assert.equal(reload.mock.callCount(), 0)
  assert.equal(setItem.mock.callCount(), 0)
  await signOutOfTeam()
  const [url, options] = send.mock.calls[1].arguments
  assert.equal(url, '/api/team/logout')
  assert.equal(options?.credentials, 'same-origin')
  assert.equal(options?.method, 'POST')
  assert.equal(new Headers(options?.headers).get('X-LexiGuide-Client'), 'web')
  assert.equal(reload.mock.callCount(), 1)
  const [key, newValue] = setItem.mock.calls[0].arguments
  assert.match(newValue, /^\d+$/)
  callbacks.get('storage')({ key: 'unrelated', newValue })
  assert.equal(reload.mock.callCount(), 1)
  callbacks.get('storage')({ key, newValue })
  assert.equal(reload.mock.callCount(), 2)
})
