// Offline checks of the client half: view switching, pure grouped model, hint, and render paths.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const storage = new Map()
const localStorageMock = {
  getItem(key) { return storage.has(key) ? storage.get(key) : null },
  setItem(key, value) { storage.set(key, String(value)) },
}
let loaderEntry
globalThis.window = { __ModuleLoader__: { load(entry) { loaderEntry = entry } }, localStorage: localStorageMock }
const injectedStyles = []
globalThis.document = {
  createElement(tag) { return { tagName: tag, dataset: {}, textContent: '', remove() { const i = injectedStyles.indexOf(this); if (i >= 0) injectedStyles.splice(i, 1) } } },
  head: { appendChild(node) { injectedStyles.push(node) } },
}
await import('../client.js')
assert.ok(loaderEntry)
const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
assert.equal(loaderEntry.id, manifest.name)
for (const provider of ['api-session-controller', 'api-workspace-controller', 'client-locale',
  'client-ui-slots', 'client-ui-sidebar', 'client-ui-conversation', 'client-ui-context-menu', 'client-ui-workspace']) {
  assert.ok(manifest.dsh.client.inject.includes(`@deepseek-ai/dsh-${provider}`), `Missing provider: ${provider}`)
}

const hookState = { i: 0, values: [], refs: [], effects: [] }
const ReactMock = {
  createElement(type, props, ...children) { return { type, props: props || {}, children } },
  useState(initial) {
    const i = hookState.i++
    if (!(i in hookState.values)) hookState.values[i] = typeof initial === 'function' ? initial() : initial
    return [hookState.values[i], value => { hookState.values[i] = typeof value === 'function' ? value(hookState.values[i]) : value }]
  },
  useRef(initial) {
    const i = hookState.i++
    if (!hookState.refs[i]) hookState.refs[i] = { current: initial }
    return hookState.refs[i]
  },
  useEffect(fn, deps) { const i = hookState.i++; hookState.effects[i] = { fn, deps } },
  useSyncExternalStore(subscribe, getSnapshot) { hookState.i++; return getSnapshot() },
}
const plugin = loaderEntry.factory(name => {
  assert.equal(name, 'react', `Unexpected browser module: ${name}`)
  return ReactMock
})
assert.deepEqual(plugin.inject, ['slots', 'sessions', 'locale', 'uiWorkspace', 'contextMenus', 'workspaces'])
assert.equal(typeof plugin.__testing.buildWorkGroupModel, 'function')

// ---------------------------------------------------------------------------
// Fake client context: priority-aware slot ledger and live view switching.
// ---------------------------------------------------------------------------
const registrations = new Map()
const effectDisposers = []
const opened = []
const providers = new Map()
let captured
const ctx = {
  contextMenus: {
    register(provider) { providers.set(provider.target, provider); return () => providers.delete(provider.target) },
    open(target) { captured = target },
  },
  workspaces: {},
  effect(fn) { const dispose = fn(); if (typeof dispose === 'function') effectDisposers.push(dispose); return dispose || (() => {}) },
  locale: {
    register(namespace, dictionaries) { assert.equal(namespace, 'handoffCnWorkGroups'); assert.ok(dictionaries.zh && dictionaries.en); return () => {} },
    bind(namespace) {
      assert.equal(namespace, 'handoffCnWorkGroups')
      return key => plugin.__testing.DICTS.zh[key] || key
    },
  },
  sessions: { using: async (_id, _options, operation) => operation({}) },
  uiWorkspace: { openSession(id) { opened.push(id) } },
  slots: {
    inject(name, callback) { const dispose = callback(); return typeof dispose === 'function' ? dispose : () => {} },
    register(options, component) {
      assert.equal(options.name, 'sidebar.workspaces' === options.name ? options.name : options.name)
      if (!registrations.has(options.name)) registrations.set(options.name, [])
      const entry = { options, component, active: true }
      registrations.get(options.name).push(entry)
      return () => {
        if (!entry.active) return
        entry.active = false
        const list = registrations.get(options.name)
        const i = list.indexOf(entry)
        if (i >= 0) list.splice(i, 1)
      }
    },
  },
}
function registerNativeWorkspace() {
  registrations.set('sidebar.workspaces', [{ options: { name: 'sidebar.workspaces', priority: 0 }, component: () => null, active: true }])
}
function winner(name) {
  const list = (registrations.get(name) || []).filter(entry => entry.active)
  return list.sort((a, b) => (a.options.priority ?? 0) - (b.options.priority ?? 0))[0]
}
registerNativeWorkspace()
plugin.apply(ctx)

assert.equal(winner('sidebar.workspaces').component, registrations.get('sidebar.workspaces').find(entry => entry.active && entry.options.priority === -1).component)
assert.equal(injectedStyles.length, 1)
assert.equal(winner('conversation.input.right').options.id, 'handoff-cn.hint')
assert.equal(winner('sidebar.footer.action').options.id, 'handoff-cn.work-group-toggle')

const footer = winner('sidebar.footer.action')
const viewMode = footer.options.inject().viewMode
assert.equal(viewMode.getSnapshot(), 'groups')
assert.equal(footer.options.label(), '切回原生列表')
assert.equal(winner('sidebar.workspaces').options.priority, -1)
assert.equal(winner('sidebar.workspaces').options.locale, 'handoffCnWorkGroups')

// Switch to native: our shadow occupant disappears; the native occupant remains winner.
viewMode.set('native')
assert.equal(storage.get('dsh.handoff-cn.work-group-view.v1'), 'native')
assert.equal(footer.options.label(), '文件夹视图')
assert.equal(winner('sidebar.workspaces').options.priority, 0)
assert.equal(registrations.get('sidebar.workspaces').length, 1)
// Switch back: the group view is installed again, without duplicating registrations.
viewMode.set('groups')
assert.equal(winner('sidebar.workspaces').options.priority, -1)
assert.equal(registrations.get('sidebar.workspaces').length, 2)
const persistentStore = plugin.__testing.createViewModeStore()
assert.equal(persistentStore.getSnapshot(), 'groups')
persistentStore.set('native')
assert.equal(plugin.__testing.createViewModeStore().getSnapshot(), 'native')
persistentStore.set('groups')

// Footer toggle renders from the shared store in wide and rail forms.
hookState.i = 0; hookState.values = []; hookState.refs = []; hookState.effects = []
const wideToggle = footer.component({ wide: true, t: (key, vars) => Object.entries(vars || {}).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), plugin.__testing.DICTS.zh[key] || key), viewMode })
assert.equal(wideToggle.props['aria-pressed'], undefined, 'an action whose label changes is not a pressed-state switch')
assert.equal(wideToggle.props['aria-label'], '切回原生列表')
assert.match(JSON.stringify(wideToggle), /切回原生列表/)
const railToggle = footer.component({ wide: false, viewMode })
assert.match(railToggle.props.className, /wg-toggle-rail/)
assert.equal(railToggle.props['aria-label'], '切回原生列表')

const browser = winner('sidebar.workspaces')
const browserPropsBase = {
  useContextMenu: () => ({ getTriggerProps: (target, handlers) => ({ ...handlers, onContextMenu: () => ctx.contextMenus.open(target) }) }),
  wide: true,
  t: (key, vars) => Object.entries(vars || {}).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), plugin.__testing.DICTS.zh[key] || key),
  openSession(id) { opened.push(id) },
  switchToNative() { viewMode.set('native') },
  expandSidebar() {},
  useSectionScroller: () => ({ bindScrollerRef() {} }),
  ...browser.options.inject(),
}

// ---------------------------------------------------------------------------
// Pure grouped model: flat rows, recent order, source hints, hidden archived/child rows.
// ---------------------------------------------------------------------------
const T = (key, vars) => Object.entries(vars || {}).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), plugin.__testing.DICTS.zh[key] || key)
const summary = (id, title, updatedAt, extra = {}) => ({ id, title, displayTitle: title, updatedAt, blank: false, running: false, retainedBy: {}, cwd: 'D:\\work', ...extra })
const byId = {
  'session-a': summary('session-a', '文档项目', 100),
  'session-b': summary('session-b', '文档项目 Sprint 1', 300, { parentId: undefined }),
  'session-c': summary('session-c', '文档项目 Sprint 2', 500, { retainedBy: { mainView: 1 } }),
  'session-d': summary('session-d', '另一件事', 400),
  'session-old': summary('session-old', '旧会话', 50),
  'session-sub': summary('session-sub', '子 agent', 600, { origin: 'subagent' }),
  'session-blank': summary('session-blank', '', 700, { blank: true }),
  'session-x': summary('session-x', '其他工作区会话', 200),
}
const sessionState = { phase: 'ready', ids: Object.keys(byId), byId }
const workspaceState = {
  phase: 'ready', state: 'ready', archivedSessionIds: ['session-old'], pinnedSessionIds: [],
  items: [
    { workspaceId: 'workspace-1', title: '文档工作区', path: 'D:\\work', sessionIds: ['session-a', 'session-b', 'session-c', 'session-d', 'session-old', 'session-sub', 'session-blank'] },
    { workspaceId: 'workspace-2', title: '第二工作区', path: 'D:\\second', sessionIds: ['session-x'] },
  ],
}
const core = () => ({ version: 1, revision: 7, parents: { 'session-b': 'session-a', 'session-c': 'session-b' }, groups: [
  { id: 'wg-auto', workspaceId: 'workspace-1', title: null, automatic: true, anchorSessionId: 'session-a', fallbackTitle: '文档项目', createdAt: 10, updatedAt: 500 },
  { id: 'wg-empty', workspaceId: 'workspace-1', title: '临时分组', automatic: false, anchorSessionId: null, fallbackTitle: '临时分组', createdAt: 20, updatedAt: 20 },
  { id: 'wg-2', workspaceId: 'workspace-2', title: '第二组', automatic: false, anchorSessionId: null, fallbackTitle: '第二组', createdAt: 30, updatedAt: 30 },
], assignments: {
  'session-a': { groupId: 'wg-auto', origin: 'auto' },
  'session-b': { groupId: 'wg-auto', origin: 'handoff' },
  'session-c': { groupId: 'wg-auto', origin: 'handoff' },
  'session-x': { groupId: 'wg-2', origin: 'manual' },
} })
const model = plugin.__testing.buildWorkGroupModel(sessionState, workspaceState, core(), T, false)
assert.equal(model.ready, true)
assert.equal(model.workspaces.length, 2)
assert.equal(model.groupCount, 3)
const reversed = { ...core(), groups: core().groups.reverse() }
assert.deepEqual(plugin.__testing.buildWorkGroupModel(sessionState, workspaceState, reversed, T, false).workspaces[0].groups.map(g => g.id), ['wg-empty', 'wg-auto'])
assert.equal(model.archivedCount, 1)
assert.equal(model.visibleCount, 5, 'four visible rows in workspace 1 plus one in workspace 2; archived/subagent/blank excluded')
const ws1 = model.workspaces[0]
const auto = ws1.groups.find(group => group.id === 'wg-auto')
assert.equal(auto.title, '文档项目')
assert.equal(auto.automatic, true)
assert.deepEqual(auto.rows.map(row => row.id), ['session-c', 'session-b', 'session-a'], 'group rows are flat and ordered by recent activity')
assert.equal(auto.rows[0].selected, true)
assert.equal(auto.rows[1].source.title, '文档项目')
assert.match(auto.rows[1].source.label, /^接自：文档项目/)
assert.match(auto.rows[0].source.label, /文档项目 Sprint 1/)
assert.equal(auto.rows[2].source, null)
assert.ok(!JSON.stringify(model).includes('session-sub'), 'subagent rows stay hidden')
assert.ok(!JSON.stringify(model).includes('session-old'), 'archived rows stay hidden from the list')
assert.ok(!JSON.stringify(model).includes('session-blank'), 'non-current blank rows stay hidden')
assert.deepEqual(ws1.ungrouped.map(row => row.id), ['session-d'])
assert.equal(ws1.groups.find(group => group.id === 'wg-empty').empty, true)
assert.equal(ws1.archivedCount, 1)
assert.equal(model.workspaces[1].groups[0].title, '第二组')

// Selected blank row and manual-ungrouped membership are represented without fake groups.
const blankModel = plugin.__testing.buildWorkGroupModel(
  { ...sessionState, byId: {
    ...byId,
    'session-c': { ...byId['session-c'], retainedBy: {} },
    'session-blank': { ...byId['session-blank'], retainedBy: { mainView: 1 } },
  } },
  workspaceState, { ...core(), assignments: {} }, T, true,
)
assert.ok(blankModel.workspaces[0].ungrouped.some(row => row.id === 'session-blank' && row.summary.blank))
assert.equal(blankModel.workspaces[0].groups.length, 2, 'empty folders remain available')
assert.equal(blankModel.workspaces[0].ungrouped.find(row => row.id === 'session-a').selected, false, 'panel-active suppresses selection styling')

// Status precedence and relative time.
const statusMap = new Map([
  ['session-a', { running: true, pendingInteraction: undefined, completionUnread: true }],
  ['session-b', { running: false, pendingInteraction: 'approval', completionUnread: true }],
  ['session-c', { running: false, pendingInteraction: undefined, completionUnread: true, completionFailed: true }],
  ['session-d', { running: false, pendingInteraction: undefined, completionUnread: true, completionFailed: false }],
])
const keyT = key => key
assert.equal(plugin.__testing.statusOf(byId['session-a'], statusMap, keyT).kind, 'ongoing')
assert.equal(plugin.__testing.statusOf(byId['session-b'], statusMap, keyT).kind, 'warning')
assert.equal(plugin.__testing.statusOf(byId['session-c'], statusMap, keyT).kind, 'error')
assert.equal(plugin.__testing.statusOf(byId['session-d'], statusMap, keyT).kind, 'success')
assert.equal(plugin.__testing.statusOf(byId['session-x'], statusMap, keyT).kind, 'idle')
assert.equal(plugin.__testing.relativeTimeLabel(1000, 1000, keyT), 'time.now')
assert.equal(plugin.__testing.relativeTimeLabel(1000, 1000 + 3 * 60000, keyT), 'time.minutes')
assert.deepEqual(plugin.__testing.splitContinuationTitle('我发现了一个问题，就是我很（续2）'), { base: '我发现了一个问题，就是我很', tail: '（续2）' })
assert.deepEqual(plugin.__testing.splitContinuationTitle('Sprint 7 (续)'), { base: 'Sprint 7 ', tail: '(续)' })
assert.deepEqual(plugin.__testing.splitContinuationTitle('文档项目 Sprint 12'), { base: '文档项目', tail: ' Sprint 12' })
assert.deepEqual(plugin.__testing.splitContinuationTitle('Sprint 7'), { base: '', tail: 'Sprint 7' })
assert.deepEqual(plugin.__testing.splitContinuationTitle('普通标题'), { base: '普通标题', tail: '' })

// Dictionary parity catches copy omissions.
assert.deepEqual(Object.keys(plugin.__testing.DICTS.zh).sort(), Object.keys(plugin.__testing.DICTS.en).sort())

// ---------------------------------------------------------------------------
// Render paths with preloaded hook state: wide grouped view, row move menu, rail.
// ---------------------------------------------------------------------------
function renderBrowser({ wide = true, data = core(), sessions = sessionState, workspaces = workspaceState, rerender = false } = {}) {
  hookState.i = 0
  if (!rerender) hookState.values = [{ data, error: null }, 0, new Set(), null, false, null]
  if (!rerender) hookState.refs = []
  hookState.effects = []
  return browser.component({
    ...browserPropsBase,
    wide,
    useSessions: selector => selector(sessions),
    useWorkspaces: selector => selector(workspaces),
    useSessionStatus: selector => selector(statusMap),
    usePanelInfo: selector => selector({ activePanelId: null }),
  })
}
function textOf(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join(' ')
  return textOf(node.children)
}
const rendered = renderBrowser()
const renderedJson = JSON.stringify(rendered)
const renderedText = textOf(rendered)
assert.match(renderedText, /会话文件夹/)
assert.match(renderedText, /文档工作区/)
assert.match(renderedText, /文档项目\s*Sprint 1/)
assert.match(renderedText, /↳/)
assert.doesNotMatch(renderedText, /接自|其他会话/)
assert.match(renderedJson, /接自：文档项目/)
assert.match(renderedText, /切回原生列表/)
assert.match(renderedText, /拖入会话/)
assert.match(renderedText, /还有 1 个已归档会话未显示/)
assert.ok(!renderedJson.includes('session-sub'))
assert.ok(!renderedText.includes('子 agent'))
function collect(node, predicate, output = []) {
  if (!node || typeof node !== 'object') return output
  if (Array.isArray(node)) { for (const child of node) collect(child, predicate, output); return output }
  if (predicate(node)) output.push(node)
  collect(node.children, predicate, output)
  return output
}
const unregister = hookState.effects.find(effect => effect?.deps?.[0] === ctx.contextMenus).fn()
const sessionRow = collect(rendered, n => n.props['data-work-group-session'] === 'session-b')[0]
sessionRow.children[0].props.onContextMenu()
assert.equal(captured.kind, 'session')
assert.equal(captured.value.sessionId, 'session-b')
const sessionActions = providers.get('session').resolve(captured.value)
assert.deepEqual(providers.get('session').resolve({ sessionId: 'session-b' }), [])
assert.equal(sessionActions.find(a => a.id === 'move').children[0].label, '临时分组')
assert.equal(sessionActions.find(a => a.id === 'root').label, '移回项目根目录')
sessionActions.find(a => a.id === 'source').run()
assert.equal(opened.at(-1), 'session-a')
const before = captured
collect(sessionRow, n => n.props['aria-haspopup'] === 'menu')[0].props.onClick({stopPropagation(){}, currentTarget:{ getBoundingClientRect: () => ({left:1,bottom:5}) }})
assert.deepEqual(before, captured)
const getActions = cls => {
  collect(rendered, n => n.props.className === cls)[0].props.onContextMenu()
  return providers.get(captured.kind).resolve(captured.value)
}
assert.deepEqual(getActions('wg-group-toggle').map(a => a.id), ['new','rename','up','down','delete'])
assert.ok(getActions('wg-ws-toggle').some(a => a.id === 'folder'))
assert.ok(collect(rendered, n => n.props.role === 'searchbox').length)
unregister()
assert.equal(providers.size, 0)
const continuationTails = collect(rendered, node => node.type === 'span' && node.props && node.props.className === 'wg-title-tail').map(node => textOf(node).trim())
assert.ok(continuationTails.includes('Sprint 1'), 'the generated sprint suffix stays outside the ellipsized title base')
assert.ok(continuationTails.includes('Sprint 2'))
const railRendered = renderBrowser({ wide: false })
assert.equal(railRendered.props['data-work-groups-view'], 'rail')
assert.match(railRendered.children[0].props.title, /展开侧栏查看会话文件夹/)
assert.equal(typeof railRendered.children[0].props.onClick, 'function')

// Independent folder/root limits, including a selected session below the cutoff.
const many = core()
const sessions = structuredClone(sessionState)
const workspaces = structuredClone(workspaceState)
for (let i = 0; i < 18; i++) {
  const id = `extra-${i}`
  sessions.ids.push(id)
  sessions.byId[id] = summary(id, id, 1000 + i)
  workspaces.items[0].sessionIds.push(id)
  if (i < 5) many.assignments[id] = { groupId: 'wg-auto', origin: 'manual' }
}
const draw = (rerender = true) => renderBrowser({ data: many, sessions, workspaces, rerender })
const controls = tree => collect(tree, n => n.props.className === 'wg-link-button wg-more')
const idsShown = tree => collect(tree, n => n.props['data-work-group-session']).map(n => n.props['data-work-group-session'])
let limited = draw(false)
assert.deepEqual(controls(limited).map(textOf), ['展开其余 3 个会话', '展开其余 9 个会话'])
assert.equal(idsShown(limited).length, 11)
assert.ok(idsShown(limited).includes('session-c'))
controls(limited)[1].props.onClick()
limited = draw()
assert.deepEqual(controls(limited).map(textOf), ['展开其余 3 个会话', '收起会话'])
assert.equal(idsShown(limited).length, 20)
controls(limited)[0].props.onClick({ detail: 0 })
limited = draw()
const firstNew = collect(limited, n => n.props.className === 'wg-session-main' && n.props.ref)[0]
assert.equal(firstNew.props['aria-label'], 'extra-0')
let focused = false
firstNew.props.ref({ focus() { focused = true } })
assert.equal(focused, true)
assert.equal(idsShown(limited).length, 23)
controls(limited)[1].props.onClick()
assert.equal(idsShown(draw()).length, 14)
const searchBox = collect(draw(), n => n.props.role === 'searchbox')[0]
searchBox.props.onChange({ target: { value: 'extra-' } })
const results = draw()
assert.equal(idsShown(results).length, 18)
assert.equal(controls(results).length, 0)
assert.equal(collect(results, n => n.props.className === 'wg-group-toggle')[0].props.draggable, false)
searchBox.props.onChange({ target: { value: '' } })
assert.equal(idsShown(draw()).length, 14)
assert.equal(controls(renderBrowser()).length, 0)

// Exercise the registered drop handlers without modifying any real sessions.
const originalFetch = globalThis.fetch
document.baseURI = 'http://localhost/'
const requests = []
globalThis.fetch = async (_, options) => {
  requests.push(JSON.parse(options.body))
  return { json: async () => ({ ok: true, state: core() }) }
}
function drag(kind, destination, y = 5) {
  const tree = renderBrowser()
  const buttons = collect(tree, n => n.props.className === (kind === 'folder' ? 'wg-group-toggle' : 'wg-session-main'))
  const targets = collect(tree, n => n.props['data-work-group'] || n.props.className === 'wg-workspace-head')
  const event = { preventDefault() {}, stopPropagation() {}, dataTransfer: { setData() {} }, clientY: y,
    currentTarget: { getBoundingClientRect: () => ({ top: 0, height: 20 }) } }
  buttons[0].props.onDragStart(event)
  const target = targets.find(n => destination ? n.props['data-work-group'] === destination : n.props.className === 'wg-workspace-head')
  target.props.onDragOver(event)
  target.props.onDrop(event)
  buttons[0].props.onDragEnd()
}
drag('session', 'wg-2')
drag('folder', null)
drag('session', 'wg-auto')
assert.equal(requests.length, 0)
drag('session', 'wg-empty')
drag('session', null)
drag('folder', 'wg-empty', 19)
assert.deepEqual(requests, [
  { action: 'moveSession', sessionId: 'session-c', groupId: 'wg-empty', expectedRevision: 7 },
  { action: 'moveSession', sessionId: 'session-c', groupId: null, expectedRevision: 7 },
  { action: 'reorderGroup', groupId: 'wg-auto', targetId: 'wg-empty', position: 'after', expectedRevision: 7 },
])
await new Promise(resolve => setImmediate(resolve))
ctx.sessions.create = async ({ workspaceId }) => {
  assert.equal(workspaceId, 'workspace-1')
  return 'fresh-id'
}
const folderCreate = collect(renderBrowser(), n => n.props.title === '在「临时分组」中新建对话')[0]
await folderCreate.props.onClick()
assert.deepEqual(requests.at(-1), { action: 'assignNewSession', sessionId: 'fresh-id', workspaceId: 'workspace-1', groupId: 'wg-empty' })
assert.equal(opened.at(-1), 'fresh-id')
globalThis.fetch = originalFetch

// Composer handoff hint still behaves as before (thresholds + click).
function renderHint({ tokens, window = 1000000, running = false, cold = false, lastPromptAt = Date.now() }) {
  hookState.i = 0
  hookState.values = [cold, false]
  hookState.refs = []
  hookState.effects = []
  const hint = winner('conversation.input.right')
  return hint.component({
    sessionId: 's1',
    useProjection: name => name === 'contextPressure' ? { pressureTokens: tokens, contextWindow: window } : { lastPromptAt },
    useSession: selector => selector({ running }),
    ...hint.options.inject(),
  })
}
let calls = 0
registrations.get('conversation.input.right')[0].options.inject = () => ({ runHandoff: async () => { calls++ } })
assert.equal(renderHint({ tokens: 250000 }), null)
const soft = renderHint({ tokens: 320000 })
assert.match(soft.props.title, /上下文约 320k tokens/)
assert.match(JSON.stringify(soft.children), /交接 320k/)
const strong = renderHint({ tokens: 500000 })
assert.match(strong.props.title, /可以考虑交接/)
assert.equal(strong.props['data-handoff-cn'], 'strong')
assert.match(renderHint({ tokens: 220000, cold: true }).props.title, /缓存已冷/)
assert.equal(renderHint({ tokens: 320000, running: true }).props.disabled, true)
assert.equal(renderHint({ tokens: 60000, window: 200000 }), null)
assert.ok(renderHint({ tokens: 95000, window: 200000 }))
await strong.props.onClick()
await new Promise(resolve => setTimeout(resolve, 0))
assert.equal(calls, 1)

// Teardown removes injected style, hint/footer and the conditional shadow occupant.
for (const dispose of effectDisposers.slice().reverse()) dispose()
assert.equal(injectedStyles.length, 0)
assert.equal((registrations.get('sidebar.footer.action') || []).length, 0)
assert.equal(winner('sidebar.workspaces').options.priority, 0)
console.log('client: view switch, grouped model, source hints, render paths, and handoff hint OK')
