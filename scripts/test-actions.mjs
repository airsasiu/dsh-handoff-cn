// Isolate the client factory helper without booting a second DSH UI.
import assert from 'node:assert/strict'

let entry
globalThis.window = { __ModuleLoader__: { load(value) { entry = value } } }
await import('../client.js')
const { createNativeActions } = entry.factory(() => ({})).__testing
const calls = []
const signal = new AbortController().signal
const searchResults = { items: [{ sessionId: 's', snippet: 'term' }], hasMore: true }
const refused = { ok: false, error: { message: 'denied' } }
let commandResult = { ok: true, value: { matched: true } }
const ctx = {
  emit: (...args) => calls.push(args),
  uiWorkspace: {
    startSession(id) { calls.push(['new', id]) },
    async archiveAllSessions(id) {
      if (id === 'busy') throw new Error('active')
      return id === 'w' ? ['s'] : []
    },
  },
  workspaces: {
    async rename(id, title) { calls.push(['rename', id, title]) },
    async delete(id) { calls.push(['delete', id]) },
  },
  sessions: {
    async create(opts) { calls.push(['create', opts]); return 'fresh' },
    async search(q, s) {
      assert.equal(s, signal)
      return q === 'term' ? { ok: true, value: searchResults } : refused
    },
    async using(id, options, callback) {
      assert.equal(id, 's')
      assert.equal(options.source, 'workspaceOperation')
      return callback({ binding: { session: { async command(line) {
        assert.equal(line, '/handoff')
        return commandResult
      } } } })
    },
  },
}
const actions = createNativeActions(ctx)
actions.newSession('w')
assert.equal(await actions.createBlank('w'), 'fresh')
await actions.renameWorkspace('w', 'new name')
await actions.removeWorkspace('w')
assert.deepEqual(await actions.archiveAllSessions('w'), ['s'])
assert.deepEqual(await actions.archiveAllSessions('empty'), [])
await assert.rejects(actions.archiveAllSessions('busy'), /active/)
assert.deepEqual(calls, [
  ['new', 'w'], ['create', { workspaceId: 'w' }], ['rename', 'w', 'new name'], ['delete', 'w'],
  ['workspace/sessions-archived', ['s']],
])
assert.deepEqual(await actions.search('term', signal), searchResults)
await assert.rejects(actions.search('bad', signal), /denied/)
assert.deepEqual(await actions.handoff('s'), { matched: true })
commandResult = { ok: true, value: { matched: false } }
await assert.rejects(actions.handoff('s'), /handoff/)
commandResult = refused
await assert.rejects(actions.handoff('s'), /denied/)
const realFetch = globalThis.fetch
try {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'open-in-app/open')
    assert.equal(options.method, 'POST')
    assert.deepEqual(JSON.parse(options.body), { app: 'explorer', path: 'D:\\项目 A' })
    return { ok: true }
  }
  await actions.openDirectory('D:\\项目 A')
  globalThis.fetch = async () => ({ ok: false, status: 403 })
  await assert.rejects(actions.openDirectory('D:\\项目 A'), /403/)
} finally {
  globalThis.fetch = realFetch
}
console.log('native actions: new/blank, rename/remove/archive, search, handoff, Explorer and failures OK')
