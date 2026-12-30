// Offline checks of the Settings → 会话交接 client page: rendering, immediate
// configForms writes, risk confirmation for Auto review / Full access, save
// refusal feedback, option loading/retry, locale dictionaries, registration.
import assert from 'node:assert/strict'

const storage = new Map()
globalThis.window = {
  __ModuleLoader__: { load(entry) { loaderEntry = entry } },
  localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(String(key), value) },
}
let loaderEntry
const injectedStyles = []
globalThis.document = {
  createElement(tag) { return { tagName: tag, dataset: {}, textContent: '', remove() {} } },
  head: { appendChild(node) { injectedStyles.push(node) } },
}

const runtime = { cursor: 0, states: [], refs: [], effects: [], pending: [] }
const ReactMock = {
  createElement(type, props, ...children) { return { type, props: props || {}, children } },
  useState(initial) {
    const i = runtime.cursor++
    if (!(i in runtime.states)) runtime.states[i] = typeof initial === 'function' ? initial() : initial
    return [runtime.states[i], value => { runtime.states[i] = typeof value === 'function' ? value(runtime.states[i]) : value }]
  },
  useRef(initial) {
    const i = runtime.cursor++
    if (!(i in runtime.refs)) runtime.refs[i] = { current: initial }
    return runtime.refs[i]
  },
  useEffect(fn, deps) { runtime.pending.push({ i: runtime.cursor++, fn, deps }) },
  useSyncExternalStore(_subscribe, getSnapshot) { runtime.cursor++; return getSnapshot() },
}

await import('../client.js')
assert.ok(loaderEntry, 'client module loaded')
const plugin = loaderEntry.factory(name => {
  assert.equal(name, 'react')
  return ReactMock
})
const {
  makeSettingsPage, normalizeSettings, permissionTitle, permissionDetail, DICTS,
} = plugin.__testing

assert.deepEqual(normalizeSettings(undefined), { modePolicy: 'ask', modePreset: '', permissionPolicy: 'inherit', permissionPreset: '', docsPolicy: 'ask' })
assert.deepEqual(normalizeSettings({ modePolicy: 'bogus', permissionPolicy: 'bogus', docsPolicy: 'bogus', modePreset: 12 }), {
  modePolicy: 'ask', modePreset: '', permissionPolicy: 'inherit', permissionPreset: '', docsPolicy: 'ask',
})
assert.deepEqual(normalizeSettings({ modePolicy: 'fixed', modePreset: 'cordis', permissionPolicy: 'fixed', permissionPreset: 'auto', docsPolicy: 'cancel' }), {
  modePolicy: 'fixed', modePreset: 'cordis', permissionPolicy: 'fixed', permissionPreset: 'auto', docsPolicy: 'cancel',
})

const zhSettingsKeys = Object.keys(DICTS.zh).filter(key => key.startsWith('settings.'))
assert.ok(zhSettingsKeys.length > 40)
for (const key of zhSettingsKeys) assert.deepEqual(typeof DICTS.en[key], 'string', `missing English setting copy: ${key}`)
assert.equal(permissionTitle(key => DICTS.zh[key] || key, 'auto', 'Auto review'), '自动审查')
assert.equal(permissionTitle(key => DICTS.en[key] || key, 'workspace-write', 'Workspace Write'), 'Workspace Write')
assert.equal(permissionTitle(key => DICTS.zh[key] || key, 'team-custom', 'Team Custom'), 'Team Custom')
assert.match(permissionDetail(key => DICTS.zh[key] || key, 'auto', {}), /无沙箱运行/)
assert.equal(permissionDetail(key => DICTS.zh[key] || key, 'read-only', { description: 'host text' }), 'host text')

// ---------------------------------------------------------------------------
// Minimal hooks renderer: state survives rerenders; effects rerun by deps.
// ---------------------------------------------------------------------------
function mount(Component, props = {}) {
  runtime.cursor = 0
  runtime.states = []
  runtime.refs = []
  runtime.effects = []
  runtime.pending = []
  const render = () => {
    runtime.cursor = 0
    runtime.pending = []
    const tree = Component(props)
    for (const pending of runtime.pending) {
      const previous = runtime.effects[pending.i]
      const changed = !previous || !previous.deps || !pending.deps
        || pending.deps.some((value, index) => !Object.is(value, previous.deps[index]))
      if (!changed) continue
      if (previous && typeof previous.cleanup === 'function') previous.cleanup()
      runtime.effects[pending.i] = { deps: pending.deps, cleanup: pending.fn() }
    }
    return tree
  }
  const unmount = () => {
    for (const effect of runtime.effects) if (effect && typeof effect.cleanup === 'function') effect.cleanup()
    runtime.effects = []
  }
  return { render, unmount }
}

function collect(node, predicate, result = []) {
  if (node === null || node === undefined || typeof node === 'boolean') return result
  if (Array.isArray(node)) { for (const item of node) collect(item, predicate, result); return result }
  if (typeof node === 'string' || typeof node === 'number') return result
  if (predicate(node)) result.push(node)
  for (const child of node.children || []) collect(child, predicate, result)
  return result
}
function textOf(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  return (node.children || []).map(textOf).join('')
}
function byClass(tree, name) { return collect(tree, node => typeof node.props.className === 'string' && node.props.className.split(' ').includes(name)) }
function radios(tree, name) { return collect(tree, node => node.type === 'input' && node.props.type === 'radio' && node.props.name === name) }
function buttons(tree) { return collect(tree, node => node.type === 'button') }
function buttonByText(tree, text) { return buttons(tree).find(node => textOf(node) === text) }
function selectByAria(tree, label) { return collect(tree, node => node.type === 'select' && node.props['aria-label'] === label)[0] }

const flush = async (rounds = 8) => { for (let i = 0; i < rounds; i++) await new Promise(resolve => setImmediate(resolve)) }

function makeForm(initial = {}, { writable = true, status = 'ready' } = {}) {
  const values = { ...initial }
  let revision = 1
  const listeners = new Set()
  const mutations = []
  const control = { accept: true, throwError: null }
  const form = {
    getSnapshot() {
      return { status, value: status === 'unavailable' ? undefined : { ...values }, writable, revision, base: {}, user: {} }
    },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    async mutate(ops) {
      mutations.push(structuredClone(ops))
      if (control.throwError) throw control.throwError
      if (!control.accept) return false
      for (const op of ops) if (op.op === 'set') values[op.path[0]] = op.value
      revision += 1
      for (const listener of [...listeners]) listener()
      return true
    },
    async set(field, value) { return form.mutate([{ op: 'set', path: [field], value }]) },
  }
  return { form, values, mutations, control }
}

function optionsResponse() {
  return {
    ok: true,
    status: 200,
    async json() {
      return {
        ok: true,
        options: {
          modes: [
            { id: 'standard', name: '标准模式', label: '标准模式', description: '处理代码、文件和资料。' },
            { id: 'cordis', name: '创造模式', label: '创造模式', description: '定制 DSH。' },
          ],
          permissions: [
            { value: 'read-only', name: 'Read Only', description: '只读预览。' },
            { value: 'workspace-write', name: 'Workspace Write', description: '只改工作区。' },
            { value: 'danger-full-access', name: 'Full access', description: '' },
            { value: 'auto', name: 'Auto review', description: '' },
          ],
          notes: [],
          defaultPermissionPreset: 'workspace-write',
        },
      }
    },
  }
}
function installFetch(handler) {
  const requests = []
  globalThis.fetch = async (url, init) => {
    requests.push({ url, init })
    return handler(url, init)
  }
  return requests
}

// ---------------------------------------------------------------------------
// A. render defaults, switch to fixed mode, choose a mode from the select.
// ---------------------------------------------------------------------------
{
  const fake = makeForm({})
  const requests = installFetch(() => optionsResponse())
  const renderer = mount(makeSettingsPage(fake.form))
  let tree = renderer.render()
  assert.equal(tree.props['data-handoff-cn-settings'], 'ready')
  assert.match(textOf(tree), /会话交接/)
  assert.match(textOf(tree), /这些偏好只影响以后用 \/handoff 创建的新会话/)
  await flush()
  tree = renderer.render()
  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, '/handoff-cn/api/settings')
  assert.equal(requests[0].init.credentials, 'same-origin')

  let modeRadios = radios(tree, 'hc-mode-policy')
  assert.equal(modeRadios.length, 3)
  assert.deepEqual(modeRadios.map(node => node.props.checked), [true, false, false])
  assert.equal(modeRadios[2].props.disabled, false, 'fixed mode is selectable once modes loaded')
  let permissionRadios = radios(tree, 'hc-permission-policy')
  assert.equal(permissionRadios.length, 2)
  assert.deepEqual(permissionRadios.map(node => node.props.checked), [true, false])
  const docsRadios = radios(tree, 'hc-docs-policy')
  assert.equal(docsRadios.length, 4)
  assert.deepEqual(docsRadios.map(node => node.props.checked), [true, false, false, false])

  // Choose "always fixed"; entering fixed must pair policy + preset atomically.
  modeRadios[2].props.onChange({ target: { checked: true } })
  await flush()
  tree = renderer.render()
  assert.deepEqual(fake.values, { modePolicy: 'fixed', modePreset: 'standard' })
  assert.deepEqual(fake.mutations.at(-1), [
    { op: 'set', path: ['modePolicy'], value: 'fixed' },
    { op: 'set', path: ['modePreset'], value: 'standard' },
  ])
  let select = selectByAria(tree, '固定使用的模式')
  assert.ok(select, 'fixed mode select rendered')
  assert.equal(select.props.value, 'standard')
  assert.deepEqual(collect(select, node => node.type === 'option').map(node => node.props.value), ['standard', 'cordis'])
  assert.match(textOf(tree), /已保存，将在下次交接时生效。/)
  assert.match(textOf(tree), /处理代码、文件和资料。/)

  select.props.onChange({ target: { value: 'cordis' } })
  await flush()
  tree = renderer.render()
  assert.equal(fake.values.modePreset, 'cordis')
  assert.equal(fake.values.modePolicy, 'fixed')
  assert.equal(selectByAria(tree, '固定使用的模式').props.value, 'cordis')

  // Back to asking: only the policy field changes.
  radios(tree, 'hc-mode-policy')[0].props.onChange({ target: { checked: true } })
  await flush()
  tree = renderer.render()
  assert.deepEqual(fake.values, { modePolicy: 'ask', modePreset: 'cordis' })
  assert.equal(selectByAria(tree, '固定使用的模式'), undefined)
  renderer.unmount()
  console.log('settings UI A: defaults render, fixed mode pair write, select update, back to ask: OK')
}

// ---------------------------------------------------------------------------
// B. permission: entering fixed picks a safe preset; Auto review / Full access
//    wait for acknowledgement and never write while the dialog is pending.
// ---------------------------------------------------------------------------
{
  const fake = makeForm({})
  installFetch(() => optionsResponse())
  const renderer = mount(makeSettingsPage(fake.form))
  renderer.render()
  await flush()
  let tree = renderer.render()

  radios(tree, 'hc-permission-policy')[1].props.onChange({ target: { checked: true } })
  await flush()
  tree = renderer.render()
  assert.deepEqual(fake.values, { permissionPolicy: 'fixed', permissionPreset: 'workspace-write' })
  let select = selectByAria(tree, '固定使用的权限')
  assert.equal(select.props.value, 'workspace-write')
  assert.match(textOf(tree), /只改工作区。/)
  const before = fake.mutations.length

  // Auto review: pending confirmation, no write, confirm disabled.
  select.props.onChange({ target: { value: 'auto' } })
  tree = renderer.render()
  assert.equal(fake.mutations.length, before, 'choosing Auto review must not write before risk acknowledgement')
  assert.equal(fake.values.permissionPreset, 'workspace-write')
  let confirm = byClass(tree, 'hc-confirm')[0]
  assert.ok(confirm, 'risk confirmation rendered')
  assert.match(textOf(confirm), /确认在交接设置中启用自动审查？/)
  assert.match(textOf(confirm), /自动审查不使用沙箱/)
  assert.match(textOf(confirm), /实验性/)
  let enable = buttonByText(confirm, '启用自动审查')
  assert.ok(enable)
  assert.equal(enable.props.disabled, true)
  let ack = collect(confirm, node => node.type === 'input' && node.props.type === 'checkbox')[0]
  assert.equal(ack.props.checked, false)
  ack.props.onChange({ target: { checked: true } })
  tree = renderer.render()
  confirm = byClass(tree, 'hc-confirm')[0]
  enable = buttonByText(confirm, '启用自动审查')
  assert.equal(enable.props.disabled, false)
  enable.props.onClick()
  await flush()
  tree = renderer.render()
  assert.equal(byClass(tree, 'hc-confirm').length, 0)
  assert.equal(fake.values.permissionPolicy, 'fixed')
  assert.equal(fake.values.permissionPreset, 'auto')
  assert.deepEqual(fake.mutations.at(-1), [
    { op: 'set', path: ['permissionPolicy'], value: 'fixed' },
    { op: 'set', path: ['permissionPreset'], value: 'auto' },
  ])
  select = selectByAria(tree, '固定使用的权限')
  assert.equal(select.props.value, 'auto')
  assert.match(textOf(tree), /无沙箱运行/)
  assert.match(textOf(tree), /自动审查 \(EXP\)/)

  // Full access: cancel leaves the saved value untouched.
  const afterAuto = fake.mutations.length
  select.props.onChange({ target: { value: 'danger-full-access' } })
  tree = renderer.render()
  confirm = byClass(tree, 'hc-confirm')[0]
  assert.ok(confirm)
  assert.match(textOf(confirm), /确认在交接设置中固定为完全权限？/)
  assert.equal(fake.mutations.length, afterAuto)
  buttonByText(confirm, '取消').props.onClick()
  tree = renderer.render()
  assert.equal(byClass(tree, 'hc-confirm').length, 0)
  assert.equal(fake.mutations.length, afterAuto)
  assert.equal(fake.values.permissionPreset, 'auto')
  assert.equal(selectByAria(tree, '固定使用的权限').props.value, 'auto')

  // Switching to a safe preset writes directly without a confirmation.
  selectByAria(tree, '固定使用的权限').props.onChange({ target: { value: 'read-only' } })
  await flush()
  tree = renderer.render()
  assert.equal(byClass(tree, 'hc-confirm').length, 0)
  assert.equal(fake.values.permissionPreset, 'read-only')
  assert.equal(fake.mutations.length, afterAuto + 1)

  // Back to inherit never needs a confirmation and leaves the saved preset in place.
  radios(tree, 'hc-permission-policy')[0].props.onChange({ target: { checked: true } })
  await flush()
  tree = renderer.render()
  assert.equal(fake.values.permissionPolicy, 'inherit')
  assert.equal(fake.values.permissionPreset, 'read-only')
  renderer.unmount()
  console.log('settings UI B: safe default on fixed, Auto/Full risk gates, cancel, direct safe switch, inherit: OK')
}

// ---------------------------------------------------------------------------
// C. docs policy writes, refusal feedback and state restoration.
// ---------------------------------------------------------------------------
{
  const fake = makeForm({ docsPolicy: 'ask' })
  installFetch(() => optionsResponse())
  const renderer = mount(makeSettingsPage(fake.form))
  renderer.render()
  await flush()
  let tree = renderer.render()
  radios(tree, 'hc-docs-policy')[2].props.onChange({ target: { checked: true } })
  await flush()
  tree = renderer.render()
  assert.equal(fake.values.docsPolicy, 'proceed')
  assert.deepEqual(fake.mutations.at(-1), [{ op: 'set', path: ['docsPolicy'], value: 'proceed' }])
  assert.deepEqual(radios(tree, 'hc-docs-policy').map(node => node.props.checked), [false, false, true, false])
  assert.match(textOf(tree), /已保存，将在下次交接时生效。/)

  // A refused write reports it and the checked state stays at the old value.
  fake.control.accept = false
  radios(tree, 'hc-docs-policy')[3].props.onChange({ target: { checked: true } })
  await flush()
  tree = renderer.render()
  assert.equal(fake.values.docsPolicy, 'proceed')
  assert.deepEqual(radios(tree, 'hc-docs-policy').map(node => node.props.checked), [false, false, true, false])
  const alert = collect(tree, node => node.props.role === 'alert')[0]
  assert.ok(alert)
  assert.match(textOf(alert), /保存被 DSH 拒绝，已恢复为当前有效值。/)
  fake.control.accept = true
  fake.control.throwError = new Error('network down')
  radios(tree, 'hc-docs-policy')[3].props.onChange({ target: { checked: true } })
  await flush()
  tree = renderer.render()
  assert.match(textOf(collect(tree, node => node.props.role === 'alert')[0]), /保存失败：network down/)
  renderer.unmount()
  console.log('settings UI C: docs policy write, refusal alert, transport error alert: OK')
}

// ---------------------------------------------------------------------------
// D. options fetch error + retry, partial notes, unavailable and read-only.
// ---------------------------------------------------------------------------
{
  const fake = makeForm({})
  let fail = true
  const requests = installFetch(() => fail
    ? { ok: false, status: 500, async json() { return { ok: false, error: 'internal' } } }
    : optionsResponse())
  const renderer = mount(makeSettingsPage(fake.form))
  renderer.render()
  await flush()
  let tree = renderer.render()
  assert.match(textOf(tree), /加载可选模式或权限失败：internal/)
  assert.equal(radios(tree, 'hc-mode-policy')[2].props.disabled, true, 'fixed mode disabled without options')
  assert.equal(radios(tree, 'hc-permission-policy')[1].props.disabled, true)
  assert.match(textOf(tree), /无法读取可用模式/)
  assert.match(textOf(tree), /无法读取权限预设列表/)
  fail = false
  buttonByText(tree, '重试').props.onClick()
  renderer.render()
  await flush()
  tree = renderer.render()
  assert.equal(requests.length, 2)
  assert.doesNotMatch(textOf(tree), /加载可选模式或权限失败/)
  assert.equal(radios(tree, 'hc-mode-policy')[2].props.disabled, false)
  assert.equal(radios(tree, 'hc-permission-policy')[1].props.disabled, false)
  assert.equal(byClass(tree, 'hc-status-error').length, 0)
  renderer.unmount()

  const unavailable = makeForm({}, { status: 'unavailable' })
  installFetch(() => optionsResponse())
  const renderer2 = mount(makeSettingsPage(unavailable.form))
  let tree2 = renderer2.render()
  assert.equal(tree2.props['data-handoff-cn-settings'], 'unavailable')
  assert.match(textOf(tree2), /无法读取交接设置/)
  renderer2.unmount()

  const readonly = makeForm({}, { writable: false })
  installFetch(() => optionsResponse())
  const renderer3 = mount(makeSettingsPage(readonly.form))
  renderer3.render()
  await flush()
  tree2 = renderer3.render()
  assert.match(textOf(tree2), /当前设置是只读的，无法在这里修改。/)
  assert.ok(radios(tree2, 'hc-mode-policy').every(node => node.props.disabled === true))
  assert.ok(radios(tree2, 'hc-permission-policy').every(node => node.props.disabled === true))
  assert.ok(radios(tree2, 'hc-docs-policy').every(node => node.props.disabled === true))
  renderer3.unmount()
  console.log('settings UI D: loading error + retry, unavailable, read-only: OK')
}

// ---------------------------------------------------------------------------
// D2. A saved fixed mode that disappeared is called out in the select.
// ---------------------------------------------------------------------------
{
  const fake = makeForm({ modePolicy: 'fixed', modePreset: 'ghost' })
  installFetch(() => optionsResponse())
  const renderer = mount(makeSettingsPage(fake.form))
  renderer.render()
  await flush()
  const tree = renderer.render()
  const select = selectByAria(tree, '固定使用的模式')
  assert.ok(select)
  assert.equal(select.props.value, '')
  assert.match(textOf(tree), /已保存的模式「ghost」当前不可用，请重新选择。/)
  select.props.onChange({ target: { value: 'standard' } })
  await flush()
  const next = renderer.render()
  assert.equal(fake.values.modePreset, 'standard')
  assert.equal(selectByAria(next, '固定使用的模式').props.value, 'standard')
  renderer.unmount()
  console.log('settings UI D2: missing saved mode is explained and can be replaced: OK')
}

// ---------------------------------------------------------------------------
// E. English copy follows the passed locale function.
// ---------------------------------------------------------------------------
{
  const fake = makeForm({ permissionPolicy: 'fixed', permissionPreset: 'auto' })
  installFetch(() => optionsResponse())
  const renderer = mount(makeSettingsPage(fake.form), { t: key => DICTS.en[key] || key })
  renderer.render()
  await flush()
  const tree = renderer.render()
  const text = textOf(tree)
  assert.match(text, /Session handoff/)
  assert.match(text, /New session mode/)
  assert.match(text, /Always use this mode/)
  assert.match(text, /New session permission/)
  assert.match(text, /Inherit the source session’s current permission/)
  assert.match(text, /Auto review \(EXP\)/)
  assert.match(text, /When project documents are missing/)
  renderer.unmount()
  console.log('settings UI E: English dictionary renders through props.t: OK')
}

// ---------------------------------------------------------------------------
// F. Registration: optional configForms + slots wiring adds the Settings page.
// ---------------------------------------------------------------------------
{
  const fake = makeForm({})
  const registered = []
  const fakeSlots = {
    inject(_name, callback) { return callback() },
    register(options, component) { registered.push({ options, component }); return () => {} },
  }
  const ctx = {
    contextMenus: { register() { return () => {} } }, workspaces: {}, uiWorkspace: {},
    effect(fn) { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {} },
    locale: {
      register() { return () => {} },
      bind() { return key => DICTS.zh[key] || key },
    },
    sessions: { using: async () => undefined },
    slots: fakeSlots,
    inject(deps, callback) {
      assert.deepEqual(deps, ['configForms', 'slots'])
      const child = {
        get(name) {
          if (name === 'configForms') return { get(namespace) { assert.equal(namespace, 'handoff-cn'); return fake.form } }
          if (name === 'slots') return fakeSlots
          return undefined
        },
        effect(fn) { fn() },
      }
      return callback(child)
    },
  }
  plugin.apply(ctx)
  const entry = registered.find(item => item.options.name === 'settings.section')
  assert.ok(entry, 'settings.section registered')
  assert.equal(entry.options.id, 'handoff-cn')
  assert.equal(entry.options.order, 30)
  assert.equal(entry.options.locale, 'handoffCnWorkGroups')
  assert.equal(entry.options.label(), '会话交接')
  assert.equal(typeof entry.component, 'function')

  // Without ctx.inject (an older/headless client) the rest still registers and nothing throws.
  const oldRegistered = []
  const oldCtx = {
    ...ctx,
    inject: undefined,
    slots: { inject(_name, callback) { return callback() }, register(options, component) { oldRegistered.push({ options, component }); return () => {} } },
  }
  plugin.apply(oldCtx)
  assert.equal(oldRegistered.some(item => item.options.name === 'settings.section'), false)
  assert.ok(oldRegistered.some(item => item.options.name === 'conversation.input.right'))
  console.log('settings UI F: settings.section registration and older-client tolerance: OK')
}

console.log('settings UI: all checks OK')
