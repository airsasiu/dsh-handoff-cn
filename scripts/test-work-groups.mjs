// Offline validation of the independent work-group model, persistence, and HTTP API.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import {
  WorkGroupError, WorkGroupStore, __testing, handleRequest, normalizeState,
} from '../work-groups.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = await fs.mkdtemp(path.join(here, '.test-work-groups-'))
const file = path.join(root, 'work-groups.json')
let clock = 1000
let idSeq = 0
const makeStore = () => new WorkGroupStore({
  file,
  now: () => ++clock,
  randomId: () => `id-${++idSeq}`,
  logger: { warn() {} },
})

const handoff = (parentSessionId) => ({
  events: [{
    type: 'user/message',
    data: { content: [{ type: 'text', text: 'handoff' }], source: { kind: 'handoff', parentSessionId } },
  }],
})
const snapshots = new Map([
  ['session-a', { events: [{ type: 'user/message', data: { source: { kind: 'user' } } }] }],
  ['session-b', handoff('session-a')],
  ['session-c', handoff('session-b')],
  ['session-d', { events: [] }],
  ['session-x', { events: [] }],
])
const ws1 = { id: 'ws-1', sessionIds: ['session-a', 'session-b', 'session-c', 'session-d'] }
const ws2 = { id: 'ws-2', sessionIds: ['session-x'] }
const ctx = {
  workspaceRegistry: { list: () => [ws1, ws2] },
  sessionQuery: { async readSession(id) { const value = snapshots.get(id); if (!value) throw new Error('not-found'); return value } },
  logger: { warn() {} },
}
const addSession = (id, workspace = ws1) => { workspace.sessionIds.push(id) }
const byGroup = (state, groupId) => Object.entries(state.assignments).filter(([, a]) => a.groupId === groupId).map(([id]) => id).sort()

// 1. Backfill existing handoff chains, including a multi-hop chain, from logs.
let store = makeStore()
let state = await store.refresh(ctx)
assert.equal(state.groups.length, 1)
let groupA = state.groups[0]
assert.equal(groupA.automatic, true)
assert.equal(groupA.anchorSessionId, 'session-a')
assert.equal(groupA.workspaceId, 'ws-1')
assert.equal(groupA.title, null)
assert.deepEqual(byGroup(state, groupA.id), ['session-a', 'session-b', 'session-c'])
assert.equal(state.assignments['session-b'].origin, 'handoff')
assert.equal(state.parents['session-c'], 'session-b')
assert.equal(state.assignments['session-d'], undefined)
assert.equal(state.assignments['session-x'], undefined)
assert.equal(state.revision, 1)
const firstCreatedAt = groupA.createdAt

// 2. Reload from disk, then refresh again: idempotent, no duplicate groups/revisions.
store = makeStore()
state = await store.refresh(ctx)
assert.equal(state.revision, 1)
assert.equal(state.groups.length, 1)
assert.equal(state.groups[0].id, groupA.id)
assert.equal(state.groups[0].createdAt, firstCreatedAt)

// 3. A handoff from an ungrouped source creates a new group for both; one from
//    a grouped source joins the existing group.
addSession('session-e')
let recorded = await store.recordHandoff(ctx, { sourceId: 'session-d', childId: 'session-e', workspaceId: 'ws-1', sourceTitle: '独立工作' })
state = recorded.state
const groupD = state.groups.find(g => g.id === recorded.groupId)
assert.ok(groupD && groupD.id !== groupA.id)
assert.equal(groupD.anchorSessionId, 'session-d')
assert.equal(groupD.fallbackTitle, '独立工作')
assert.deepEqual(byGroup(state, groupD.id), ['session-d', 'session-e'])
assert.equal(state.parents['session-e'], 'session-d')
addSession('session-f')
recorded = await store.recordHandoff(ctx, { sourceId: 'session-b', childId: 'session-f', workspaceId: 'ws-1', sourceTitle: '文档更新' })
state = recorded.state
assert.equal(recorded.groupId, groupA.id)
assert.deepEqual(byGroup(state, groupA.id), ['session-a', 'session-b', 'session-c', 'session-f'])
assert.equal(state.parents['session-f'], 'session-b')

// 4. Rename is validated, persisted, and revision-checked.
await assert.rejects(
  () => store.applyAction(ctx, { action: 'renameGroup', groupId: groupA.id, title: '   ', expectedRevision: state.revision }),
  error => error instanceof WorkGroupError && error.code === 'invalid-title',
)
state = await store.applyAction(ctx, { action: 'renameGroup', groupId: groupA.id, title: '  文档项目  ', expectedRevision: state.revision })
assert.equal(state.groups.find(g => g.id === groupA.id).title, '文档项目')
await assert.rejects(
  () => store.applyAction(ctx, { action: 'renameGroup', groupId: groupA.id, title: '旧版本', expectedRevision: state.revision - 1 }),
  error => error instanceof WorkGroupError && error.code === 'conflict' && error.state.revision === state.revision,
)

// 5. Manual group creation, moving in/out, cross-workspace refusal, deletion guard.
state = await store.applyAction(ctx, { action: 'createGroup', workspaceId: 'ws-1', title: '临时收集', expectedRevision: state.revision })
const manual = state.groups.find(g => g.title === '临时收集')
assert.equal(manual.automatic, false)
assert.equal(manual.anchorSessionId, null)
state = await store.applyAction(ctx, { action: 'moveSession', sessionId: 'session-c', groupId: manual.id, expectedRevision: state.revision })
assert.equal(state.assignments['session-c'].origin, 'manual')
assert.equal(state.assignments['session-c'].groupId, manual.id)
assert.deepEqual(byGroup(state, groupA.id), ['session-a', 'session-b', 'session-f'])
await assert.rejects(
  () => store.applyAction(ctx, { action: 'moveSession', sessionId: 'session-x', groupId: manual.id, expectedRevision: state.revision }),
  error => error instanceof WorkGroupError && error.code === 'cross-workspace',
)
state = await store.applyAction(ctx, { action: 'deleteGroup', groupId: manual.id, expectedRevision: state.revision })
assert.equal(state.parents['session-c'], 'session-b')
assert.equal(state.assignments['session-c'].groupId, null)
assert.equal(state.assignments['session-c'].origin, 'manual')
assert.ok(!state.groups.some(g => g.id === manual.id))

// 6. Automatic folders remain drop targets after the last member moves out; explicit
//    ungrouped is not re-derived on refresh.
state = await store.applyAction(ctx, { action: 'moveSession', sessionId: 'session-d', groupId: null, expectedRevision: state.revision })
assert.ok(state.groups.some(g => g.id === groupD.id), 'still referenced by e')
state = await store.applyAction(ctx, { action: 'moveSession', sessionId: 'session-e', groupId: null, expectedRevision: state.revision })
assert.ok(state.groups.some(g => g.id === groupD.id))
assert.equal(state.assignments['session-d'].groupId, null)
assert.equal(state.assignments['session-e'].groupId, null)
const revisionBefore = state.revision
state = await store.refresh(ctx)
assert.equal(state.revision, revisionBefore)
assert.equal(state.assignments['session-d'].groupId, null)

// 7. Moving a source sets where future children go; existing children stay put.
state = await store.applyAction(ctx, { action: 'createGroup', workspaceId: 'ws-1', title: '后续分支', expectedRevision: state.revision })
const branch = state.groups.find(g => g.title === '后续分支')
state = await store.applyAction(ctx, { action: 'moveSession', sessionId: 'session-b', groupId: branch.id, expectedRevision: state.revision })
addSession('session-h')
recorded = await store.recordHandoff(ctx, { sourceId: 'session-b', childId: 'session-h', workspaceId: 'ws-1', sourceTitle: '分支' })
state = recorded.state
assert.equal(recorded.groupId, branch.id)
assert.equal(state.assignments['session-b'].groupId, branch.id)
assert.equal(state.assignments['session-h'].groupId, branch.id)
assert.equal(state.assignments['session-f'].groupId, groupA.id, 'existing child remains in its assigned group')
assert.equal(state.assignments['session-c'].groupId, null, 'explicitly ungrouped child remains ungrouped')

// A handoff from an explicitly ungrouped source starts a fresh group, even if
// an older automatic group anchored on that source still has other children.
state = await store.applyAction(ctx, { action: 'moveSession', sessionId: 'session-b', groupId: null, expectedRevision: state.revision })
addSession('session-k')
recorded = await store.recordHandoff(ctx, { sourceId: 'session-b', childId: 'session-k', workspaceId: 'ws-1', sourceTitle: '重新开始' })
state = recorded.state
assert.notEqual(recorded.groupId, branch.id)
const restarted = state.groups.find(g => g.id === recorded.groupId)
assert.equal(restarted.automatic, true)
assert.equal(restarted.anchorSessionId, 'session-b')
assert.equal(restarted.fallbackTitle, '重新开始')
assert.deepEqual(byGroup(state, restarted.id), ['session-b', 'session-k'])
assert.equal(state.assignments['session-h'].groupId, branch.id, 'older child stays in the former manual group')

// 8. Revision conflicts serialize correctly under concurrent mutations.
const competing = await Promise.allSettled([
  store.applyAction(ctx, { action: 'renameGroup', groupId: groupA.id, title: '并发一', expectedRevision: state.revision }),
  store.applyAction(ctx, { action: 'renameGroup', groupId: groupA.id, title: '并发二', expectedRevision: state.revision }),
])
assert.equal(competing.filter(r => r.status === 'fulfilled').length, 1)
const rejected = competing.find(r => r.status === 'rejected')
assert.equal(rejected.reason.code, 'conflict')
state = store.snapshot()

// Folder order survives refresh; unrelated workspaces and assignments are untouched.
const mutate = async payload => { state = await store.applyAction(ctx, { ...payload, expectedRevision: state.revision }) }
await mutate({ action: 'createGroup', workspaceId: 'ws-2', title: '第二工作区' })
const foreign = state.groups.at(-1).id
const original = state.groups.map(g => g.id)
const assignments = structuredClone(state.assignments)
const reorder = { action: 'reorderGroup', groupId: groupA.id, targetId: groupD.id, position: 'after' }
await mutate(reorder)
assert.deepEqual(state.groups.map(g => g.id), [groupD.id, groupA.id, ...original.slice(2)])
const afterMove = state.revision
await mutate(reorder)
assert.equal(state.revision, afterMove)
await assert.rejects(() => mutate({ ...reorder, targetId: foreign }), { code: 'cross-workspace' })
await assert.rejects(() => mutate({ ...reorder, position: 'bad' }), { code: 'invalid-position' })
await mutate({ ...reorder, groupId: branch.id, position: 'before' })
assert.equal(state.groups[0].id, branch.id)
assert.deepEqual(state.assignments, assignments)
await mutate({ action: 'deleteGroup', groupId: restarted.id })
assert.equal(state.parents['session-k'], 'session-b')
for (const id of ['session-b', 'session-k']) assert.equal(state.assignments[id].groupId, null)

// 9. Persistence round-trip after all mutations.
const reloaded = makeStore()
const fromDisk = await reloaded.refresh(ctx)
assert.deepEqual(fromDisk, state)

// 10. Normalization tolerates corrupt/unexpected documents without prototype writes.
assert.deepEqual(normalizeState({ groups: [{ id: '__proto__' }] }).groups, [])
assert.equal(normalizeState({ groups: 'bad', assignments: null }).revision, 0)
assert.equal(__testing.cleanTitle('a'.repeat(100)).length, 80)
assert.equal(__testing.cleanId('constructor'), undefined)

// 11. HTTP carrier: host/origin fence, method handling, error shape.
async function request(method, body, headers = { host: '127.0.0.1:10199' }) {
  const req = Readable.from(body === undefined ? [] : [JSON.stringify(body)])
  req.method = method
  req.url = '/handoff-cn/api/work-groups'
  req.headers = headers
  const res = {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(key, value) { this.headers[key.toLowerCase()] = value },
    end(chunk) { this.body = String(chunk ?? '') },
  }
  await handleRequest(ctx, store, req, res, undefined)
  return { status: res.statusCode, json: JSON.parse(res.body) }
}
let http = await request('GET')
assert.equal(http.status, 200)
assert.equal(http.json.ok, true)
assert.equal(http.json.state.revision, state.revision)
assert.equal((await request('GET', undefined, { host: 'evil.example' })).status, 403)
assert.equal((await request('POST', { action: 'renameGroup' }, { host: '127.0.0.1:10199', origin: 'http://evil.example' })).status, 403)
assert.equal((await request('DELETE')).status, 405)
http = await request('POST', { action: 'renameGroup', groupId: groupA.id, title: 'HTTP 名称', expectedRevision: state.revision })
assert.equal(http.status, 200)
state = http.json.state
assert.equal(state.groups.find(g => g.id === groupA.id).title, 'HTTP 名称')
http = await request('POST', { action: 'renameGroup', groupId: groupA.id, title: '过时', expectedRevision: state.revision - 1 })
assert.equal(http.status, 409)
assert.equal(http.json.error, 'conflict')
assert.equal(http.json.state.revision, state.revision)

// Native creation makes refresh advance the revision before the filing request.
const filing = { action: 'assignNewSession', workspaceId: ws1.id, sessionId: 'session-new', groupId: branch.id }
assert.equal((await request('POST', filing)).json.error, 'session-not-found')
addSession(filing.sessionId)
snapshots.set(filing.sessionId, { events: [] })
http = await request('POST', filing)
assert.equal(http.status, 200)
assert.equal(http.json.state.revision, state.revision + 2)
state = http.json.state
assert.equal(state.assignments[filing.sessionId].origin, 'manual')
assert.equal(state.assignments[filing.sessionId].groupId, branch.id)
assert.deepEqual((await request('POST', filing)).json.state, state, 'same target is idempotent')
for (const [changes, code] of [
  [{ action: 'moveSession' }, 'conflict'], [{ workspaceId: ws2.id }, 'cross-workspace'],
  [{ workspaceId: undefined }, 'cross-workspace'], [{ groupId: foreign }, 'cross-workspace'],
  [{ groupId: null }, 'invalid-group'], [{ groupId: 'missing' }, 'group-not-found'],
  [{ groupId: groupA.id }, 'already-assigned'], [{ sessionId: 'session-k' }, 'already-assigned'],
]) {
  const failure = await request('POST', { ...filing, ...changes })
  assert.equal(failure.json.error, code)
  assert.ok(failure.json.message)
  assert.deepEqual(store.snapshot(), state)
}
addSession('session-fork')
snapshots.set('session-fork', handoff('session-a'))
http = await request('POST', { ...filing, sessionId: 'session-fork', expectedRevision: state.revision })
assert.equal(http.status, 200)
assert.equal(http.json.state.assignments['session-fork'].groupId, branch.id)
assert.equal(http.json.state.parents['session-fork'], 'session-a')
assert.deepEqual(await makeStore().refresh(ctx), http.json.state)

await fs.rm(root, { recursive: true, force: true })
console.log('work groups: backfill, inheritance, rename, move, delete, conflicts, persistence, HTTP OK')
