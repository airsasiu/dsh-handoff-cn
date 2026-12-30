/**
 * Handoff preferences: defaults, validation, and display names.
 *
 * The values live in this plugin's Config (DSH projects it as the
 * `handoff-cn` settings namespace). Each Config field is declared `.volatile()`,
 * so DSH hands the Host a live handle that is read with `.get()` at handoff
 * time; a settings-page write therefore affects the next handoff without a
 * plugin reload. Plain values are accepted too, so offline tests and older
 * compositions can pass a plain object.
 */

export const PREFERENCE_DEFAULTS = Object.freeze({
  /** 'ask' | 'inherit' | 'fixed' — what the new session's Agent preset should be. */
  modePolicy: 'ask',
  /** Preset id used when modePolicy is 'fixed'; empty means "not chosen yet". */
  modePreset: '',
  /** 'inherit' | 'fixed' — where the new session's permission preset comes from. */
  permissionPolicy: 'inherit',
  /** Permission preset name used when permissionPolicy is 'fixed'. */
  permissionPreset: '',
  /** 'ask' | 'init' | 'proceed' | 'cancel' — what to do when project docs are missing. */
  docsPolicy: 'ask',
})

const MODE_POLICIES = new Set(['ask', 'inherit', 'fixed'])
const PERMISSION_POLICIES = new Set(['inherit', 'fixed'])
const DOCS_POLICIES = new Set(['ask', 'init', 'proceed', 'cancel'])

/** Product labels for DSH's built-in permission presets (Chinese, as the Host messages are). */
export const PERMISSION_LABELS_ZH = Object.freeze({
  'read-only': '仅可查看',
  'workspace-write': '工作区内修改',
  'danger-full-access': '完全权限',
  auto: '自动审查',
})

/** Resolve a DSH built-in permission name, falling back to a host-supplied label. */
export function permissionLabelZh(value, hostName) {
  const builtin = PERMISSION_LABELS_ZH[value]
  if (builtin) return builtin
  const supplied = typeof hostName === 'string' ? hostName.trim() : ''
  return supplied || String(value ?? '')
}

function readField(config, key) {
  const raw = config?.[key]
  if (raw && typeof raw.get === 'function') {
    try { return raw.get() } catch { return undefined }
  }
  return raw
}

/**
 * Read the live preference values, coercing anything missing or unrecognised
 * back to the conservative defaults.
 */
export function readPreferences(config) {
  const text = (key) => {
    const value = readField(config, key)
    return typeof value === 'string' ? value.trim() : ''
  }
  const modePolicy = text('modePolicy')
  const permissionPolicy = text('permissionPolicy')
  const docsPolicy = text('docsPolicy')
  return {
    modePolicy: MODE_POLICIES.has(modePolicy) ? modePolicy : PREFERENCE_DEFAULTS.modePolicy,
    modePreset: text('modePreset'),
    permissionPolicy: PERMISSION_POLICIES.has(permissionPolicy) ? permissionPolicy : PREFERENCE_DEFAULTS.permissionPolicy,
    permissionPreset: text('permissionPreset'),
    docsPolicy: DOCS_POLICIES.has(docsPolicy) ? docsPolicy : PREFERENCE_DEFAULTS.docsPolicy,
  }
}
