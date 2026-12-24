// Offline simulation of the host flow with fake Cordis services (no live plugin).
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { apply, __testing } from '../index.js'

const here = path.dirname(fileURLToPath(import.meta.url))
let workspaceCounter = 0
async function makeWorkspace() {
  const root = await fs.mkdtemp(path.join(here, `.test-cwd-${workspaceCounter++}-`))
  const cwd = path.join(root, 'work')
  await fs.mkdir(cwd)
  return { root, cwd, home: path.join(root, '.test-home') }
}

const ev = (type, data, seq) => ({ type, seq, time: Date.now(), data })
const parent = {
  session: { id: 'session-parent', createdAt: 1 },
  events: [
    ev('turn/start', { turn: 1 }, 1),
    ev('user/message', { content: [{ type: 'text', text: '旧的目标：把文档翻译成中文' }], source: { kind: 'user' } }, 2),
    ev('assistant/message', { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'reasoning', text: 'thinking' }, { type: 'text', text: '旧进展：初稿已完成。' }] } }, 3),
    ev('turn/end', { turn: 1, reason: { kind: 'completed' } }, 4),
  ],
}
const current = {
  session: { id: 'session-current', createdAt: 2, header: undefined },
  events: [
    ev('turn/start', { turn: 1 }, 1),
    ev('user/message', { content: [{ type: 'text', text: '把这份文档改成中文' }], source: { kind: 'handoff', form: 'notice', parentSessionId: 'session-parent', summary: 'x' } }, 2),
    ev('user/message', { content: [{ type: 'text', text: '把这份文档改成中文' }], source: { kind: 'user' } }, 3),
    ev('assistant/message', { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'reasoning', text: 'thinking' }, { type: 'text', text: '已完成初稿。' }] } }, 4),
    ev('turn/end', { turn: 1, reason: { kind: 'completed' } }, 5),
    ev('turn/start', { turn: 2 }, 6),
    ev('user/message', { content: [{ type: 'text', text: '下一步检查图片' }], source: { kind: 'user' } }, 7),
    ev('assistant/message', { turn: 2, step: 1, message: { role: 'assistant', content: [{ type: 'text', text: '图片路径已修好。' }] } }, 8),
    ev('turn/end', { turn: 2, reason: { kind: 'completed' } }, 9),
  ],
}

const presets = [
  { id: 'standard', name: 'standard', order: 1 },
  { id: 'cordis', name: 'cordis', order: 5 },
  { id: 'broken', name: 'Broken', broken: 'missing dependency' },
]
const labels = __testing.presetChoices(presets, 'cordis').map(choice => ({ id: choice.id, label: choice.label }))
assert.deepEqual(labels, [
  { id: 'cordis', label: '创造模式 (cordis) · 当前' },
  { id: 'standard', label: '标准模式 (standard)' },
])
const docsQuestion = __testing.projectDocsQuestion(['AGENTS.md'])
assert.equal(docsQuestion.options[0].label, '先补齐项目文档（推荐）')
// The native card strips the recommendation suffix before submitting its value.
const docActions = docsQuestion.options.map(option => option.label.replace(/（推荐）$/, ''))
const [DOCS_INIT, DOCS_PROCEED, DOCS_CANCEL] = docActions
const pick = (id, label) => ({ answers: [{ id, selected: [label] }] })

function makeHarness({ cwd, answers = [], presetList = presets, sourcePreset = 'cordis' }) {
  // WorkGroupStore resolves its file in its constructor inside apply().
  process.env.DSH_HOME = path.join(path.dirname(cwd), '.test-home')
  const calls = { register: null, create: null, followup: null, select: null, rename: null, presetLookups: [], questions: [], sourceFollowup: null, archived: false }
  let answerIndex = 0
  const target = {
    session: { id: 'session-child' },
    model: { select(selection) { calls.select = selection } },
    followup(message) { calls.followup = message },
  }
  const sourceAgent = {
    // The header is the creation-time preset. The user has since switched this
    // Session to Creator (`cordis`); handoff must offer the recorded selection.
    session: { id: 'session-current', header: { agentPreset: 'standard' } },
    ctx: { agent: true },
    model: { current: () => ({ provider: 'gc-code-deepseek', model: 'deepseek-v4.1-flash' }) },
    followup(message) { calls.sourceFollowup = message },
  }
  const ctx = {
    inject() {},
    commands: { register(definition) { calls.register = definition } },
    agentPresets: {
      async list() { return presetList },
      presetForSession(session) { calls.presetLookups.push(session.id); return sourcePreset },
      composedPreset() { calls.presetLookups.push('composed'); return 'standard' },
    },
    userQuestions: {
      async ask(request) {
        calls.questions.push(request)
        const next = answers[answerIndex++]
        if (typeof next === 'function') return next(request)
        if (next instanceof Error) throw next
        if (next === undefined) throw Object.assign(new Error('question cancelled'), { code: 'ASK_ABORTED' })
        return next
      },
    },
    sessionQuery: { async readSession(id) { if (id === 'session-current') return current; if (id === 'session-parent') return parent; throw new Error('SESSION_QUERY_SESSION_NOT_FOUND') } },
    sessionController: {
      async create(options) { calls.create = options; return { sessionId: 'session-child' } },
      async resolveAgent() { return { agent: target } },
    },
    sessionTitle: {
      get(session) { return session.id === 'session-current' || session === target.session ? { title: '文档更新' } : undefined },
      rename(session, title) { calls.rename = { session, title } },
    },
    workingDirectory: { get() { return cwd } },
    workspaceRegistry: {
      list: () => [{ id: 'ws-1', sessionIds: ['session-current'] }],
      async archiveSession() { calls.archived = true },
    },
  }
  apply(ctx)
  return {
    ctx, calls, sourceAgent,
    run: () => calls.register.handler({ agent: sourceAgent, signal: new AbortController().signal }),
  }
}

// ---------------------------------------------------------------------------
// Pure helpers: project docs, preset choices, and the source-session prompt.
// ---------------------------------------------------------------------------
const docsWorkspace = await makeWorkspace()
const emptyDocs = await __testing.inspectProjectDocs(docsWorkspace.cwd)
assert.deepEqual(emptyDocs, { complete: false, missing: ['AGENTS.md', 'PROJECT_STATE.md'] })
await fs.mkdir(path.join(docsWorkspace.cwd, 'AGENTS.md'))
assert.deepEqual(await __testing.inspectProjectDocs(docsWorkspace.cwd), { complete: false, missing: ['AGENTS.md', 'PROJECT_STATE.md'] })
await fs.rm(path.join(docsWorkspace.cwd, 'AGENTS.md'), { recursive: true })
await fs.writeFile(path.join(docsWorkspace.cwd, 'AGENTS.md'), '# 规则\n')
assert.deepEqual(await __testing.inspectProjectDocs(docsWorkspace.cwd), { complete: false, missing: ['PROJECT_STATE.md'] })
await fs.writeFile(path.join(docsWorkspace.cwd, 'PROJECT_STATE.md'), '# 状态\n')
assert.deepEqual(await __testing.inspectProjectDocs(docsWorkspace.cwd), { complete: true, missing: [] })

const duplicateChoices = __testing.presetChoices([
  { id: 'b', name: 'Same', order: 2 },
  { id: 'a', name: 'Same', order: 1 },
  { id: 'ok', name: 'OK', order: 0 },
], 'missing')
assert.deepEqual(duplicateChoices.map(choice => choice.label), ['OK', 'Same (a)', 'Same (b)'])
assert.equal(__testing.selectedPresetId(pick('preset', '标准模式 (standard)'), labels), 'standard')
assert.equal(__testing.selectedPresetId(pick('preset', '创造模式 (cordis) · 当前（推荐）'), labels), 'cordis')
assert.equal(__testing.selectedPresetId({ answers: [{ id: 'preset', selected: [], custom: 'cordis' }] }, labels), 'cordis')
assert.equal(__testing.selectedPresetId(pick('preset', 'not-a-preset'), labels), undefined)
assert.match(__testing.projectDocsQuestion(['PROJECT_STATE.md']).question, /PROJECT_STATE\.md/)
assert.match(__testing.projectDocsInstruction(['PROJECT_STATE.md']), /project-init/)
assert.match(__testing.projectDocsInstruction(['PROJECT_STATE.md']), /确认草稿前，不要写入或覆盖/)
console.log('project docs / preset helpers: OK')

// ---------------------------------------------------------------------------
// Missing docs → choose "仍然交接" → deliberately pick another preset → create.
// ---------------------------------------------------------------------------
const mainWorkspace = await makeWorkspace()
const main = makeHarness({
  cwd: mainWorkspace.cwd,
  answers: [pick('projectDocs', DOCS_PROCEED), pick('preset', '创造模式 (cordis) · 当前')],
})
process.env.DSH_HOME = mainWorkspace.home
assert.equal(main.calls.register.name, 'handoff')
assert.ok(main.calls.register.input)
const result = await main.run()
assert.equal(result.kind, 'success')
assert.deepEqual(main.calls.questions.map(request => request.questions[0].id), ['projectDocs', 'preset'])
assert.equal(main.calls.questions[0].agent, main.sourceAgent)
assert.match(main.calls.questions[0].questions[0].question, /缺少 AGENTS\.md、PROJECT_STATE\.md/)
assert.match(main.calls.questions[0].questions[0].detail, /草稿仍需要你确认/)
assert.deepEqual(main.calls.questions[1].questions[0].options.map(option => option.label), [
  '创造模式 (cordis) · 当前（推荐）', '标准模式 (standard)',
])
assert.match(main.calls.questions[1].questions[0].detail, /来源会话当前模式：创造模式 \(cordis\) · 当前/)
assert.equal(main.calls.sourceFollowup, null, 'declining doc initialization must not start a source-session turn')
assert.deepEqual(main.calls.create, { workspaceId: 'ws-1', agentPreset: 'cordis' })
assert.deepEqual(main.calls.select, { provider: 'gc-code-deepseek', model: 'deepseek-v4.1-flash' })
assert.equal(main.calls.rename.title, '文档更新 Sprint 1')
assert.deepEqual(main.calls.presetLookups, ['session-current'])
assert.equal(main.calls.followup.source.kind, 'handoff')
assert.equal(main.calls.followup.source.parentSessionId, 'session-current')
assert.equal(main.calls.followup.role, 'user')
assert.match(main.calls.followup.content[0].text, /请先读取下面的交接简报文件/)

const groupFile = path.join(process.env.DSH_HOME, 'handoff-cn', 'work-groups.json')
const grouped = JSON.parse(await fs.readFile(groupFile, 'utf8'))
assert.equal(grouped.groups.length, 1)
assert.equal(grouped.assignments['session-current'].groupId, grouped.groups[0].id)
assert.equal(grouped.assignments['session-child'].groupId, grouped.groups[0].id)
assert.equal(grouped.parents['session-child'], 'session-current')
console.log('work group:', grouped.groups[0].id, '| members: session-current, session-child')

const files = await fs.readdir(path.join(mainWorkspace.cwd, '.dsh', 'handoff'))
assert.equal(files.length, 1)
const brief = await fs.readFile(path.join(mainWorkspace.cwd, '.dsh', 'handoff', files[0]), 'utf8')
assert.match(brief, /^# 会话交接简报\n/)
assert.match(brief, /更早的会话/)
assert.match(brief, /旧的目标：把文档翻译成中文/)
assert.match(brief, /把这份文档改成中文/)
assert.match(brief, /已完成初稿。/)
assert.match(brief, /图片路径已修好。/)
assert.ok(!brief.includes('thinking'), 'reasoning must not leak into the brief')
assert.match(brief, /## 交接前检查/)
assert.match(brief, /缺少项目文档：`AGENTS\.md`、`PROJECT_STATE\.md`/)
console.log('brief file:', path.join(mainWorkspace.cwd, '.dsh', 'handoff', files[0]), '| chars:', brief.length)

// ---------------------------------------------------------------------------
// Missing docs → "先补齐项目文档": pause, do not create a Session, ask again later.
// ---------------------------------------------------------------------------
const initWorkspace = await makeWorkspace()
await fs.writeFile(path.join(initWorkspace.cwd, 'AGENTS.md'), '# 现有规则\n')
const initHarness = makeHarness({ cwd: initWorkspace.cwd, answers: [pick('projectDocs', DOCS_INIT)] })
process.env.DSH_HOME = initWorkspace.home
const initResult = await initHarness.run()
assert.equal(initResult.kind, 'success')
assert.match(initResult.text, /交接已暂停/)
assert.match(initResult.text, /缺少 PROJECT_STATE\.md/)
assert.equal(initHarness.calls.questions.length, 1)
assert.match(initHarness.calls.questions[0].questions[0].question, /缺少 PROJECT_STATE\.md/)
assert.equal(initHarness.calls.create, null)
assert.equal(initHarness.calls.followup, null)
assert.equal(initHarness.calls.rename, null)
assert.ok(initHarness.calls.sourceFollowup, 'choosing doc initialization starts the source-session agent')
assert.equal(initHarness.calls.sourceFollowup.role, 'user')
assert.equal(initHarness.calls.sourceFollowup.source.kind, 'user')
assert.match(initHarness.calls.sourceFollowup.content[0].text, /project-init/)
assert.match(initHarness.calls.sourceFollowup.content[0].text, /AGENTS\.md/)
assert.match(initHarness.calls.sourceFollowup.content[0].text, /PROJECT_STATE\.md/)
assert.match(initHarness.calls.sourceFollowup.content[0].text, /重新输入 `\/handoff`/)
await assert.rejects(fs.access(path.join(initWorkspace.cwd, '.dsh', 'handoff')))
console.log('missing docs → initialize in source session without creating a new one: OK')

// ---------------------------------------------------------------------------
// Docs complete → no docs question; manual selection can override the current preset.
// ---------------------------------------------------------------------------
const overrideWorkspace = await makeWorkspace()
await fs.writeFile(path.join(overrideWorkspace.cwd, 'AGENTS.md'), '# 规则\n')
await fs.writeFile(path.join(overrideWorkspace.cwd, 'PROJECT_STATE.md'), '# 状态\n')
const override = makeHarness({ cwd: overrideWorkspace.cwd, answers: [pick('preset', '标准模式 (standard)')] })
process.env.DSH_HOME = overrideWorkspace.home
const overrideResult = await override.run()
assert.equal(overrideResult.kind, 'success')
assert.equal(override.calls.questions.length, 1)
assert.equal(override.calls.questions[0].questions[0].id, 'preset')
assert.deepEqual(override.calls.create, { workspaceId: 'ws-1', agentPreset: 'standard' })
assert.equal(override.calls.select.model, 'deepseek-v4.1-flash', 'manual mode selection still copies the model')
const overrideBriefFiles = await fs.readdir(path.join(overrideWorkspace.cwd, '.dsh', 'handoff'))
const overrideBrief = await fs.readFile(path.join(overrideWorkspace.cwd, '.dsh', 'handoff', overrideBriefFiles[0]), 'utf8')
assert.ok(!overrideBrief.includes('## 交接前检查'), 'complete docs need no missing-doc warning')
console.log('complete docs → manual Standard selection overrides current Creator: OK')

// ---------------------------------------------------------------------------
// Cancellation at either question must not create anything.
// ---------------------------------------------------------------------------
const cancelDocsWorkspace = await makeWorkspace()
const cancelDocs = makeHarness({ cwd: cancelDocsWorkspace.cwd, answers: [pick('projectDocs', DOCS_CANCEL)] })
process.env.DSH_HOME = cancelDocsWorkspace.home
const cancelDocsResult = await cancelDocs.run()
assert.match(cancelDocsResult.text, /已取消交接/)
assert.equal(cancelDocs.calls.create, null)
assert.equal(cancelDocs.calls.sourceFollowup, null)
assert.equal(cancelDocs.calls.questions.length, 1)

const cancelModeWorkspace = await makeWorkspace()
await fs.writeFile(path.join(cancelModeWorkspace.cwd, 'AGENTS.md'), '# 规则\n')
await fs.writeFile(path.join(cancelModeWorkspace.cwd, 'PROJECT_STATE.md'), '# 状态\n')
const cancelMode = makeHarness({
  cwd: cancelModeWorkspace.cwd,
  answers: [Object.assign(new Error('cancelled by user'), { code: 'ASK_CANCELLED' })],
})
process.env.DSH_HOME = cancelModeWorkspace.home
const cancelModeResult = await cancelMode.run()
assert.match(cancelModeResult.text, /已取消交接/)
assert.equal(cancelMode.calls.create, null)
assert.equal(cancelMode.calls.questions.length, 1)
assert.equal(cancelMode.calls.questions[0].questions[0].id, 'preset')
console.log('cancelling docs or mode choices leaves the workspace unchanged: OK')

// ---------------------------------------------------------------------------
// A pending doc question reserves the source Session; a second /handoff is refused.
// ---------------------------------------------------------------------------
const busyWorkspace = await makeWorkspace()
let releaseQuestion
const pendingAnswer = new Promise(resolve => { releaseQuestion = resolve })
const busy = makeHarness({ cwd: busyWorkspace.cwd, answers: [() => pendingAnswer] })
process.env.DSH_HOME = busyWorkspace.home
const first = busy.run()
while (busy.calls.questions.length === 0) await new Promise(resolve => setImmediate(resolve))
const second = await busy.run()
assert.equal(second.kind, 'error')
assert.match(second.text, /已有一个待处理的交接流程/)
assert.equal(busy.calls.questions.length, 1, 'the second invocation must not open another question card')
releaseQuestion(pick('projectDocs', DOCS_CANCEL))
assert.match((await first).text, /已取消交接/)
const third = busy.run()
releaseQuestion(pick('projectDocs', DOCS_CANCEL))
assert.match((await third).text, /已取消交接/)
assert.equal(busy.calls.questions.length, 2, 'the guard releases after the first flow settles')
console.log('pending handoff guard: OK')

const { nextTitle, sourcePresetOf } = __testing
assert.equal(nextTitle('文档更新'), '文档更新 Sprint 1')
assert.equal(nextTitle('文档更新 Sprint 1'), '文档更新 Sprint 2')
assert.equal(nextTitle('文档更新 Sprint 9'), '文档更新 Sprint 10')
assert.equal(nextTitle('Sprint 7'), 'Sprint 8')
assert.equal(nextTitle('Release sprint 3'), 'Release Sprint 4')
assert.equal(nextTitle('文档更新（续）'), '文档更新 Sprint 2')
assert.equal(nextTitle('文档更新（续2）'), '文档更新 Sprint 3')
assert.equal(nextTitle('文档更新 (续2)'), '文档更新 Sprint 3')
assert.equal(nextTitle(''), '会话 Sprint 1')
const longBase = '超长标题'.repeat(30)
const longNext = nextTitle(`${longBase} Sprint 9`)
assert.ok(Buffer.byteLength(longNext, 'utf8') <= 80, 'UTF-8 title budget stays within 80 bytes')
assert.ok(longNext.endsWith(' Sprint 10'), 'a digit boundary keeps the incremented suffix intact')

const recordedAgent = { session: { id: 's', header: { agentPreset: 'standard' } } }
assert.equal(sourcePresetOf({ agentPresets: { presetForSession: () => 'cordis', composedPreset: () => 'standard' } }, recordedAgent), 'cordis')
assert.equal(sourcePresetOf({ agentPresets: { presetForSession: () => null, composedPreset: () => 'minimal' } }, { ...recordedAgent, ctx: {} }), 'minimal')
assert.equal(sourcePresetOf({}, recordedAgent), 'standard', 'header fallback covers preset-free or older compositions')
assert.equal(sourcePresetOf({ agentPresets: { presetForSession: () => null } }, { session: { id: 's', header: {} } }), undefined)
console.log('title/mode checks: OK')

await Promise.all([docsWorkspace.root, mainWorkspace.root, initWorkspace.root, overrideWorkspace.root, cancelDocsWorkspace.root, cancelModeWorkspace.root, busyWorkspace.root]
  .map(root => fs.rm(root, { recursive: true, force: true })))
console.log('OK')
