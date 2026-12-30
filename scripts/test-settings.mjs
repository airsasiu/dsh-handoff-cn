// Offline checks for handoff preferences: permission inheritance, saved
// defaults (mode / permission / missing docs), live Config reads, and the
// Settings options route. No live DSH process or real session is touched.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { apply, __testing, readPreferences } from '../index.js'

const here = path.dirname(fileURLToPath(import.meta.url))
let workspaceCounter = 0
async function makeWorkspace({ docs = true } = {}) {
  const root = await fs.mkdtemp(path.join(here, `.test-settings-cwd-${workspaceCounter++}-`))
  const cwd = path.join(root, 'work')
  await fs.mkdir(cwd)
  if (docs) {
    await fs.writeFile(path.join(cwd, 'AGENTS.md'), '# 规则\n')
    await fs.writeFile(path.join(cwd, 'PROJECT_STATE.md'), '# 状态\n')
  }
  return { root, cwd, home: path.join(root, '.test-home') }
}

const ev = (type, data, seq) => ({ type, seq, time: Date.now(), data })
const snapshot = {
  session: { id: 'session-current', createdAt: 1, header: { agentPreset: 'standard' } },
  events: [
    ev('turn/start', { turn: 1 }, 1),
    ev('user/message', { content: [{ type: 'text', text: '继续上个会话的工作' }], source: { kind: 'user' } }, 2),
    ev('assistant/message', { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'text', text: '已完成一部分。' }] } }, 3),
    ev('turn/end', { turn: 1, reason: { kind: 'completed' } }, 4),
  ],
}
const builtinPresets = [
  { id: 'standard', name: 'standard', order: 1 },
  { id: 'cordis', name: 'cordis', order: 5 },
]
const builtinPermissions = [
  { value: 'read-only', name: 'Read Only' },
  { value: 'workspace-write', name: 'Workspace Write' },
  { value: 'danger-full-access', name: 'Full access' },
  { value: 'auto', name: 'Auto review' },
]
const labels = { 'standard': '标准模式 (standard)', 'cordis': '创造模式 (cordis) · 当前' }
const pickMode = id => ({ answers: [{ id: 'preset', selected: [labels[id]] }] })
const pickDocs = label => ({ answers: [{ id: 'projectDocs', selected: [label] }] })

function makeHarness({ cwd, config = {}, answers = [], presets = builtinPresets, sourcePermission = 'auto', permissionService = true, setError = null, connection = undefined } = {}) {
  process.env.DSH_HOME = path.join(path.dirname(cwd), '.test-home')
  const calls = { create: null, targetSets: [], questions: [], sourceFollowups: [], targetFollowup: null, events: [], routes: [], queries: [], select: null, rename: null }
  let answerIndex = 0
  const target = {
    session: { id: 'session-child' },
    model: { select(selection) { calls.select = selection } },
    followup(message) { calls.targetFollowup = message; calls.events.push('followup') },
  }
  const sourceAgent = {
    session: { id: 'session-current', header: { agentPreset: 'standard' } },
    ctx: {},
    model: { current: () => ({ provider: 'provider', model: 'model' }) },
    followup(message) { calls.sourceFollowups.push(message); calls.events.push('source-followup') },
  }
  const permissionPresets = permissionService ? {
    catalog() {
      return { options: builtinPermissions, defaultOptions: builtinPermissions.slice(0, 3), defaultPreset: 'workspace-write' }
    },
    current(session) {
      calls.queries.push(session.id)
      return session.id === 'session-child' ? 'workspace-write' : sourcePermission
    },
    optionOf(name) {
      const option = builtinPermissions.find(item => item.value === name)
      return option || { value: name, name }
    },
    set(session, name) {
      calls.targetSets.push({ sessionId: session.id, preset: name })
      calls.events.push(`permission:${name}`)
      if (setError) throw setError
    },
  } : undefined
  const ctx = {
    get(name) {
      if (name === 'permissionPresets') return permissionPresets
      if (name === 'connection') return connection
      return undefined
    },
    commands: { register(definition) { calls.command = definition } },
    agentPresets: {
      async list() { return presets },
      presetForSession() { return 'cordis' },
      composedPreset() { return 'standard' },
    },
    userQuestions: {
      async ask(request) {
        calls.questions.push(request)
        const next = answers[answerIndex++]
        if (typeof next === 'function') return next(request)
        if (next === undefined) throw Object.assign(new Error('cancelled'), { code: 'ASK_ABORTED' })
        return next
      },
    },
    sessionQuery: { async readSession(id) { if (id === 'session-current') return snapshot; throw new Error('not found') } },
    sessionController: {
      async create(options) { calls.create = options; return { sessionId: 'session-child' } },
      async resolveAgent() { return { agent: target } },
    },
    sessionTitle: {
      get() { return { title: '权限设置' } },
      rename(session, title) { calls.rename = { session, title } },
    },
    workingDirectory: { get() { return cwd } },
    workspaceRegistry: {
      list: () => [{ id: 'ws-1', sessionIds: ['session-current'] }],
      async archiveSession() { calls.archived = true },
    },
    inject(deps, callback) {
      const child = {
        webServer: {
          register(route) {
            calls.routes.push(route)
            return () => { route.disposed = true }
          },
        },
      }
      const disposer = callback(child)
      if (typeof disposer === 'function') calls.cleanup = disposer
    },
  }
  apply(ctx, config)
  return { calls, sourceAgent, run: () => calls.command.handler({ agent: sourceAgent, signal: new AbortController().signal }) }
}

// ---------------------------------------------------------------------------
// Pure preference reading: defaults, coercion, live volatile handles.
// ---------------------------------------------------------------------------
assert.deepEqual(__testing.readPreferences(undefined), {
  modePolicy: 'ask', modePreset: '', permissionPolicy: 'inherit', permissionPreset: '', docsPolicy: 'ask',
})
assert.deepEqual(readPreferences({ modePolicy: 'bogus', permissionPolicy: 'bogus', docsPolicy: 'bogus', modePreset: 42 }), {
  modePolicy: 'ask', modePreset: '', permissionPolicy: 'inherit', permissionPreset: '', docsPolicy: 'ask',
})
const liveValues = { modePolicy: 'fixed', modePreset: 'standard', permissionPolicy: 'fixed', permissionPreset: 'auto', docsPolicy: 'init' }
const liveConfig = Object.fromEntries(Object.keys(liveValues).map(key => [key, { get: () => liveValues[key] }]))
assert.deepEqual(readPreferences(liveConfig), liveValues)
liveValues.permissionPreset = 'workspace-write'
assert.equal(readPreferences(liveConfig).permissionPreset, 'workspace-write', 'volatile handles are read live')
assert.equal(__testing.permissionLabelZh('auto', 'whatever'), '自动审查')
assert.equal(__testing.permissionLabelZh('team-custom', 'Team Custom'), 'Team Custom')
console.log('preference defaults and live handles: OK')

// ---------------------------------------------------------------------------
// Defaults: the mode is still asked; the source permission now follows.
// ---------------------------------------------------------------------------
const inheritWorkspace = await makeWorkspace()
const inherit = makeHarness({ cwd: inheritWorkspace.cwd, answers: [pickMode('cordis')], sourcePermission: 'auto' })
const inheritResult = await inherit.run()
assert.equal(inheritResult.kind, 'success')
assert.deepEqual(inherit.calls.questions.map(request => request.questions[0].id), ['preset'])
assert.deepEqual(inherit.calls.create, { workspaceId: 'ws-1', agentPreset: 'cordis' })
assert.deepEqual(inherit.calls.targetSets, [{ sessionId: 'session-child', preset: 'auto' }])
assert.equal(inherit.calls.queries[0], 'session-current', 'reads the source permission, not the freshly created default')
assert.ok(inherit.calls.events.indexOf('permission:auto') < inherit.calls.events.indexOf('followup'), 'permission is applied before the first-prompt follow-up')
assert.equal(inherit.calls.targetFollowup.source.parentSessionId, 'session-current')
assert.match(inheritResult.text, /新会话权限：自动审查（继承自来源会话）/)
assert.deepEqual(inherit.calls.select, { provider: 'provider', model: 'model' })
console.log('default flow: mode question kept, Auto review inherited before first prompt: OK')

// ---------------------------------------------------------------------------
// Saved preferences remove the cards: fixed mode, fixed permission, proceed.
// ---------------------------------------------------------------------------
const fixedWorkspace = await makeWorkspace({ docs: false })
const fixed = makeHarness({
  cwd: fixedWorkspace.cwd,
  config: { modePolicy: 'fixed', modePreset: 'standard', permissionPolicy: 'fixed', permissionPreset: 'auto', docsPolicy: 'proceed' },
  sourcePermission: 'read-only',
})
const fixedResult = await fixed.run()
assert.equal(fixedResult.kind, 'success')
assert.equal(fixed.calls.questions.length, 0, 'no mode or document card when preferences answer both')
assert.deepEqual(fixed.calls.create, { workspaceId: 'ws-1', agentPreset: 'standard' })
assert.deepEqual(fixed.calls.targetSets, [{ sessionId: 'session-child', preset: 'auto' }])
assert.match(fixedResult.text, /新会话权限：自动审查（按交接设置）/)
const fixedBriefDir = path.join(fixedWorkspace.cwd, '.dsh', 'handoff')
const fixedBrief = await fs.readFile(path.join(fixedBriefDir, (await fs.readdir(fixedBriefDir))[0]), 'utf8')
assert.match(fixedBrief, /缺少项目文档：`AGENTS\.md`、`PROJECT_STATE\.md`/)
console.log('fixed mode / fixed permission / proceed without cards: OK')

// Inherit mode + docs policy "ask" still offers only the missing-docs card.
const inheritModeWorkspace = await makeWorkspace({ docs: false })
const inheritMode = makeHarness({
  cwd: inheritModeWorkspace.cwd, answers: [pickDocs('仍然交接')],
  config: { modePolicy: 'inherit', permissionPolicy: 'inherit' }, sourcePermission: 'workspace-write',
})
const inheritModeResult = await inheritMode.run()
assert.equal(inheritModeResult.kind, 'success')
assert.deepEqual(inheritMode.calls.questions.map(request => request.questions[0].id), ['projectDocs'])
assert.deepEqual(inheritMode.calls.create, { workspaceId: 'ws-1', agentPreset: 'cordis' })
assert.deepEqual(inheritMode.calls.targetSets, [{ sessionId: 'session-child', preset: 'workspace-write' }])
// With complete docs there is no question at all.
const inheritReadyWorkspace = await makeWorkspace()
const inheritReady = makeHarness({ cwd: inheritReadyWorkspace.cwd, config: { modePolicy: 'inherit' } })
assert.equal((await inheritReady.run()).kind, 'success')
assert.equal(inheritReady.calls.questions.length, 0)
console.log('inherit mode: no mode card; docs card only when missing: OK')

// ---------------------------------------------------------------------------
// Missing-document preferences: init / cancel / ask-init all pause; complete
// documents are never affected by the saved missing-doc policy.
// ---------------------------------------------------------------------------
const initWorkspace = await makeWorkspace({ docs: false })
const init = makeHarness({ cwd: initWorkspace.cwd, config: { docsPolicy: 'init' } })
const initResult = await init.run()
assert.equal(initResult.kind, 'success')
assert.match(initResult.text, /交接已暂停/)
assert.equal(init.calls.questions.length, 0)
assert.equal(init.calls.create, null)
assert.equal(init.calls.sourceFollowups.length, 1)
assert.equal(init.calls.sourceFollowups[0].source.kind, 'user')
assert.match(init.calls.sourceFollowups[0].content[0].text, /project-init/)
assert.equal(init.calls.targetSets.length, 0)

const cancelWorkspace = await makeWorkspace({ docs: false })
const cancel = makeHarness({ cwd: cancelWorkspace.cwd, config: { docsPolicy: 'cancel' } })
const cancelResult = await cancel.run()
assert.equal(cancelResult.kind, 'success')
assert.match(cancelResult.text, /已取消交接/)
assert.equal(cancel.calls.questions.length, 0)
assert.equal(cancel.calls.create, null)
assert.equal(cancel.calls.sourceFollowups.length, 0)

const readyInitWorkspace = await makeWorkspace()
const readyInit = makeHarness({ cwd: readyInitWorkspace.cwd, config: { docsPolicy: 'init', modePolicy: 'inherit' } })
assert.equal((await readyInit.run()).kind, 'success')
assert.ok(readyInit.calls.create, 'init policy is irrelevant when both docs exist')
assert.equal(readyInit.calls.sourceFollowups.length, 0)
console.log('missing-doc policies: init, cancel and complete-doc bypass: OK')

// ---------------------------------------------------------------------------
// A saved fixed mode that vanished is reported instead of silently replacing it.
// ---------------------------------------------------------------------------
const missingModeWorkspace = await makeWorkspace()
const missingMode = makeHarness({
  cwd: missingModeWorkspace.cwd,
  config: { modePolicy: 'fixed', modePreset: 'ghost' }, presets: [{ id: 'standard', name: 'standard', order: 1 }],
})
const missingModeResult = await missingMode.run()
assert.equal(missingModeResult.kind, 'error')
assert.match(missingModeResult.text, /模式「ghost」当前不可用/)
assert.match(missingModeResult.text, /设置 → 会话交接/)
assert.equal(missingMode.calls.create, null)
assert.equal(missingMode.calls.questions.length, 0)
console.log('unavailable fixed mode stops cleanly with settings guidance: OK')

// ---------------------------------------------------------------------------
// Permission edge cases: custom, unavailable service, failing Auto admission.
// The handoff still completes, keeps DSH's default, and says exactly why.
// ---------------------------------------------------------------------------
const customWorkspace = await makeWorkspace()
const custom = makeHarness({ cwd: customWorkspace.cwd, config: { modePolicy: 'inherit' }, sourcePermission: 'custom' })
const customResult = await custom.run()
assert.equal(customResult.kind, 'success')
assert.equal(custom.calls.targetSets.length, 0)
assert.match(customResult.text, /自定义权限组合，无法自动继承/)
assert.ok(custom.calls.targetFollowup)

const noServiceWorkspace = await makeWorkspace()
const noService = makeHarness({ cwd: noServiceWorkspace.cwd, config: { modePolicy: 'inherit' }, permissionService: false })
const noServiceResult = await noService.run()
assert.equal(noServiceResult.kind, 'success')
assert.match(noServiceResult.text, /没有提供权限预设服务/)
assert.equal(noService.calls.targetSets.length, 0)

const deniedWorkspace = await makeWorkspace()
const admissionError = new Error('Auto review admission is closed')
const denied = makeHarness({
  cwd: deniedWorkspace.cwd, config: { modePolicy: 'inherit', permissionPolicy: 'fixed', permissionPreset: 'auto' }, setError: admissionError,
})
const deniedResult = await denied.run()
assert.equal(deniedResult.kind, 'success')
assert.deepEqual(denied.calls.targetSets, [{ sessionId: 'session-child', preset: 'auto' }])
assert.match(deniedResult.text, /未能把新会话权限设为「自动审查」：Auto review admission is closed/)
assert.match(deniedResult.text, /可在新会话中用 \/permission 调整/)
assert.ok(denied.calls.targetFollowup, 'a permission failure must not drop the created session or its brief')
console.log('permission edge cases: custom, missing service, admission failure: OK')

// ---------------------------------------------------------------------------
// Live Config: changing the volatile handle changes the very next handoff.
// ---------------------------------------------------------------------------
const liveWorkspace = await makeWorkspace()
const live = makeHarness({
  cwd: liveWorkspace.cwd,
  config: liveConfig, docsPolicy: 'proceed',
})
// liveConfig is mutated to the fixed-workspace values above; set a known state.
Object.assign(liveValues, { modePolicy: 'fixed', modePreset: 'standard', permissionPolicy: 'fixed', permissionPreset: 'workspace-write', docsPolicy: 'proceed' })
const liveFirst = await live.run()
assert.equal(liveFirst.kind, 'success')
assert.deepEqual(live.calls.targetSets.at(-1), { sessionId: 'session-child', preset: 'workspace-write' })
liveValues.permissionPreset = 'auto'
liveValues.modePreset = 'cordis'
const liveSecond = await live.run()
assert.equal(liveSecond.kind, 'success')
assert.deepEqual(live.calls.targetSets.at(-1), { sessionId: 'session-child', preset: 'auto' })
assert.equal(live.calls.create.agentPreset, 'cordis')
assert.equal(live.calls.questions.length, 0)
console.log('volatile Config values are read fresh on every handoff: OK')

// ---------------------------------------------------------------------------
// Settings options catalog and its HTTP route.
// ---------------------------------------------------------------------------
const optionsWorkspace = await makeWorkspace()
const optionsHarness = makeHarness({ cwd: optionsWorkspace.cwd, config: {} })
const settingsRoute = optionsHarness.calls.routes.find(route => route.path === '/handoff-cn/api/settings')
assert.ok(settingsRoute, 'settings options route registered')
assert.equal(optionsHarness.calls.routes.length, 2)

function request({ method = 'GET', url = '/handoff-cn/api/settings', host = '127.0.0.1:4607' } = {}) {
  const req = { method, url, headers: { host } }
  return new Promise(resolve => {
    const res = {
      statusCode: 0, headers: {}, body: '', headersSent: false,
      setHeader(key, value) { this.headers[key.toLowerCase()] = value },
      end(body) { this.headersSent = true; this.body = String(body ?? ''); resolve(this) },
    }
    settingsRoute.handler(req, res)
  })
}
const okResponse = await request()
assert.equal(okResponse.statusCode, 200)
const okBody = JSON.parse(okResponse.body)
assert.equal(okBody.ok, true)
assert.deepEqual(okBody.defaults, { modePolicy: 'ask', modePreset: '', permissionPolicy: 'inherit', permissionPreset: '', docsPolicy: 'ask' })
assert.deepEqual(okBody.options.modes.map(mode => mode.id), ['standard', 'cordis'])
assert.ok(okBody.options.modes.every(mode => typeof mode.label === 'string' && mode.label.length > 0))
assert.deepEqual(okBody.options.permissions.map(option => option.value), ['read-only', 'workspace-write', 'danger-full-access', 'auto'])
assert.equal(okBody.options.defaultPermissionPreset, 'workspace-write')
assert.deepEqual(okBody.options.notes, [])

const postResponse = await request({ method: 'POST' })
assert.equal(postResponse.statusCode, 405)
const wrongPath = await request({ url: '/handoff-cn/api/settings/extra' })
assert.equal(wrongPath.statusCode, 404)
const foreignHost = await request({ host: 'evil.example' })
assert.equal(foreignHost.statusCode, 403)

const deniedRouteWorkspace = await makeWorkspace()
const deniedHarness = makeHarness({
  cwd: deniedRouteWorkspace.cwd,
  config: {},
  connection: { requestRejection: () => 401 },
})
const deniedRoute = deniedHarness.calls.routes.find(route => route.path === '/handoff-cn/api/settings')
const deniedResponse = await new Promise(resolve => {
  deniedRoute.handler(
    { method: 'GET', url: '/handoff-cn/api/settings', headers: { host: '127.0.0.1:4607' } },
    {
      statusCode: 0, headers: {}, body: '', headersSent: false,
      setHeader(key, value) { this.headers[key.toLowerCase()] = value },
      end(body) { this.headersSent = true; this.body = String(body ?? ''); resolve(this) },
    },
  )
})
assert.equal(deniedResponse.statusCode, 401)
assert.deepEqual(JSON.parse(deniedResponse.body), { ok: false, error: 'unauthorized' })

const partial = await __testing.preferenceOptions({
  agentPresets: { async list() { return builtinPresets } },
})
assert.equal(partial.modes.length, 2)
assert.deepEqual(partial.permissions, [])
assert.deepEqual(partial.notes, ['permissions'])
const failedCatalog = await __testing.preferenceOptions({
  agentPresets: { async list() { return builtinPresets } },
  get(name) {
    if (name !== 'permissionPresets') return undefined
    return { catalog() { throw new Error('catalog unavailable') } }
  },
})
assert.deepEqual(failedCatalog.notes, ['permissions'])
assert.equal(failedCatalog.modes.length, 2)
console.log('settings options catalog and authenticated route: OK')

await Promise.all([inheritWorkspace, fixedWorkspace, inheritModeWorkspace, inheritReadyWorkspace, initWorkspace, cancelWorkspace,
  readyInitWorkspace, missingModeWorkspace, customWorkspace, noServiceWorkspace, deniedWorkspace, liveWorkspace, optionsWorkspace, deniedRouteWorkspace]
  .map(work => fs.rm(work.root, { recursive: true, force: true })))
console.log('OK')
