// Pure folder-model regressions: no browser, live sessions or profile writes.
import assert from 'node:assert/strict'

let entry
globalThis.window = { __ModuleLoader__: { load(module) { entry = module } } }
await import('../client.js')
const { buildWorkGroupModel, filterFolderModel, DICTS } = entry.factory(() => ({})).__testing
const summaries = [
  ['one', 'Quick Start', 1], ['two', '二', 2], ['three', '三', 3],
  ['four', '四', 4], ['five', '五', 5], ['six', '六', 6], ['seven', '七', 7],
  ['hidden', 'Quick Start', 8], ['archived', 'Quick Start', 9],
]
const byId = Object.fromEntries(summaries.map(([id, title, updatedAt]) => [id, { id, title, updatedAt }]))
byId.hidden.origin = 'subagent'
const ids = Object.keys(byId)
const sessions = { phase: 'ready', ids, byId }
const workspaces = {
  phase: 'ready', items: [{ workspaceId: 'a', title: 'A', sessionIds: ids }],
  archivedSessionIds: ['archived'], pinnedSessionIds: ['one', 'three', 'four'],
}
const data = {
  groups: ['文档', 'Empty'].map(title => ({ id: title, title, workspaceId: 'a', automatic: false })),
  assignments: Object.fromEntries(['one', 'two', 'three'].map(id => [id, { groupId: '文档' }])),
}
const model = buildWorkGroupModel(sessions, workspaces, data, null, false)
const original = structuredClone(model)
const ws = model.workspaces[0]
const rowIds = rows => rows.map(row => row.id)
assert.deepEqual(rowIds(ws.groups[0].rows), ['one', 'three', 'two'])
assert.deepEqual(rowIds(ws.ungrouped), ['four', 'seven', 'six', 'five'])
assert.deepEqual(ws.ungrouped.map(row => row.pinned), [true, false, false, false])
assert.equal(filterFolderModel(model, '   '), model)
const byName = filterFolderModel(model, '档')
assert.equal(byName.visibleCount, 3)
assert.equal(byName.groupCount, 1)
assert.equal(filterFolderModel(model, 'empty').groupCount, 1)
const found = filterFolderModel(model, ' QUICK ', [
  { sessionId: 'six', snippet: 'a\n quick  answer' }, { sessionId: 'six', snippet: 'duplicate' },
  { sessionId: 'two', snippet: 'quick' }, { sessionId: 'archived' }, { sessionId: 'hidden' },
  { sessionId: 'one' }, { sessionId: 'unknown' },
])
assert.equal(found.visibleCount, 3)
assert.equal(found.archivedCount, 0)
assert.deepEqual(rowIds(found.workspaces[0].groups[0].rows), ['one', 'two'])
assert.equal(found.workspaces[0].ungrouped[0].snippet, 'a quick answer')
assert.equal(filterFolderModel(model, 'no match').workspaces.length, 0)
assert.deepEqual(model, original)
assert.deepEqual(Object.keys(DICTS.zh).sort(), Object.keys(DICTS.en).sort())
console.log('folder search: pin order, title, folder, body, hidden rows, counts and clearing OK')
