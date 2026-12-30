/**
 * Independent work groups for @local/dsh-handoff-cn.
 *
 * A work group is plugin-owned data: it never edits the native Workspace
 * registry or a Session log. By default every handoff edge joins the same
 * group as its source; existing handoff edges are backfilled once from the
 * durable Session logs. The browser may later be switched back to the native
 * Workspace list at any time without touching this data.
 */
import { randomUUID } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const ROUTE_PREFIX = '/handoff-cn/api/work-groups'
const VERSION = 1
const TITLE_MAX = 80
const MAX_BODY = 64 * 1024
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

export class WorkGroupError extends Error {
  constructor(code, message, status = 400, state) {
    super(message)
    this.name = 'WorkGroupError'
    this.code = code
    this.status = status
    this.state = state
  }
}

function emptyState() {
  return { version: VERSION, revision: 0, groups: [], assignments: {}, parents: {}, scanned: {} }
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key)
}

function clone(value) {
  return structuredClone(value)
}

function cleanId(value) {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  if (text.length === 0 || text.length > 200) return undefined
  if (text === '__proto__' || text === 'constructor' || text === 'prototype') return undefined
  if (!/^[A-Za-z0-9._:-]+$/.test(text)) return undefined
  return text
}

function cleanTitle(value) {
  if (typeof value !== 'string') return undefined
  const text = value.replace(/\s+/g, ' ').trim()
  if (text.length === 0) return undefined
  return Array.from(text).slice(0, TITLE_MAX).join('')
}

function cleanFallback(value) {
  if (typeof value !== 'string') return ''
  return Array.from(value.replace(/\s+/g, ' ').trim()).slice(0, 200).join('')
}

function finiteTime(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback
}

/** Parent session id carried by our (or the upstream plugin's) handoff follow-up. */
export function parentSessionIdOf(snapshot) {
  for (const ev of snapshot?.events ?? []) {
    if (ev.type !== 'user/message') continue
    const source = ev.data?.source
    if (source?.kind === 'handoff' && typeof source.parentSessionId === 'string' && source.parentSessionId) {
      return source.parentSessionId
    }
  }
  return undefined
}

/** Normalize a persisted document; unknown fields are dropped, malformed rows ignored. */
export function normalizeState(raw) {
  const state = emptyState()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return state
  state.revision = Number.isInteger(raw.revision) && raw.revision >= 0 ? raw.revision : 0
  const seenGroups = new Set()
  for (const item of Array.isArray(raw.groups) ? raw.groups : []) {
    if (!item || typeof item !== 'object') continue
    const id = cleanId(item.id)
    if (!id || seenGroups.has(id)) continue
    if (typeof item.workspaceId !== 'string' || item.workspaceId.length > 200) continue
    const createdAt = finiteTime(item.createdAt, 0)
    const automatic = item.automatic === true
    const anchorSessionId = cleanId(item.anchorSessionId)
    seenGroups.add(id)
    state.groups.push({
      id,
      workspaceId: item.workspaceId,
      title: cleanTitle(item.title) ?? null,
      automatic,
      anchorSessionId: anchorSessionId ?? null,
      fallbackTitle: cleanFallback(item.fallbackTitle),
      createdAt,
      updatedAt: finiteTime(item.updatedAt, createdAt),
    })
  }
  for (const [key, value] of Object.entries(raw.assignments && typeof raw.assignments === 'object' ? raw.assignments : {})) {
    const sessionId = cleanId(key)
    if (!sessionId || !value || typeof value !== 'object') continue
    const groupId = value.groupId === null ? null : cleanId(value.groupId)
    if (groupId === undefined) continue
    const origin = value.origin === 'manual' || value.origin === 'handoff' || value.origin === 'auto' ? value.origin : 'auto'
    state.assignments[sessionId] = { groupId, origin, updatedAt: finiteTime(value.updatedAt, 0) }
  }
  for (const [child, parent] of Object.entries(raw.parents && typeof raw.parents === 'object' ? raw.parents : {})) {
    const childId = cleanId(child)
    const parentId = cleanId(parent)
    if (childId && parentId && childId !== parentId) state.parents[childId] = parentId
  }
  for (const key of Object.keys(raw.scanned && typeof raw.scanned === 'object' ? raw.scanned : {})) {
    const sessionId = cleanId(key)
    if (sessionId) state.scanned[sessionId] = true
  }
  return state
}

/** Read authoritative workspace-owned Session ids for this profile. */
export function collectSessions(ctx) {
  const sessions = new Map()
  const workspaceIds = new Set([''])
  for (const workspace of ctx.workspaceRegistry.list()) {
    const workspaceId = String(workspace.id)
    workspaceIds.add(workspaceId)
    for (const raw of Array.isArray(workspace.sessionIds) ? workspace.sessionIds : []) {
      const sessionId = cleanId(raw)
      if (sessionId && !sessions.has(sessionId)) sessions.set(sessionId, workspaceId)
    }
  }
  return { sessions, workspaceIds }
}

function makeAutoGroup(draft, { workspaceId, anchorSessionId, fallbackTitle, now, randomId, reuse = true }) {
  const existing = reuse
    ? draft.groups.find(group => group.automatic && group.workspaceId === workspaceId
      && group.anchorSessionId === anchorSessionId)
    : undefined
  if (existing) return existing
  const group = {
    id: `wg-${randomId()}`,
    workspaceId,
    title: null,
    automatic: true,
    anchorSessionId,
    fallbackTitle,
    createdAt: now,
    updatedAt: now,
  }
  draft.groups.push(group)
  return group
}

/** Empty folders remain available as drop targets until explicitly deleted. */
function pruneDraft(draft, sessions, workspaceIds, now) {
  let changed = false
  const groups = new Map(draft.groups.map(group => [group.id, group]))
  for (const sessionId of Object.keys(draft.assignments)) {
    if (!sessions.has(sessionId)) {
      delete draft.assignments[sessionId]
      changed = true
    }
  }
  for (const child of Object.keys(draft.parents)) {
    if (!sessions.has(child)) {
      delete draft.parents[child]
      changed = true
    }
  }
  for (const sessionId of Object.keys(draft.scanned)) {
    if (!sessions.has(sessionId)) {
      delete draft.scanned[sessionId]
      changed = true
    }
  }
  for (const [sessionId, assignment] of Object.entries(draft.assignments)) {
    if (assignment.groupId === null) continue
    const group = groups.get(assignment.groupId)
    const workspaceId = sessions.get(sessionId)
    if (!group || group.workspaceId !== workspaceId) {
      // An invalid pointer falls back to automatic lineage instead of hiding the Session.
      draft.assignments[sessionId] = { groupId: null, origin: 'auto', updatedAt: now }
      changed = true
    }
  }
  const kept = draft.groups.filter(group => workspaceIds.has(group.workspaceId))
  if (kept.length !== draft.groups.length) {
    draft.groups = kept
    changed = true
  }
  return changed
}

/**
 * Derive missing memberships from handoff parent edges. Explicit/manual
 * assignments are preserved; their descendants inherit them until the next
 * manual move. Returns true when the draft changed.
 */
export function reconcileDraft(draft, sessions, now) {
  let changed = false
  const parents = draft.parents
  const children = new Map()
  for (const [child, parent] of Object.entries(parents)) {
    if (!sessions.has(child) || sessions.get(child) !== sessions.get(parent) || child === parent) continue
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent).push(child)
  }
  // Propagate every assigned member (including an explicit null = ungrouped)
  // to unassigned descendants, breadth first so multi-hop handoff chains join.
  const queue = []
  for (const sessionId of sessions.keys()) {
    if (!hasOwn(draft.assignments, sessionId)) continue
    const assignment = draft.assignments[sessionId]
    if (assignment.groupId !== null) {
      const group = draft.groups.find(item => item.id === assignment.groupId)
      if (!group) {
        delete draft.assignments[sessionId]
        changed = true
        continue
      }
    }
    queue.push(sessionId)
  }
  while (queue.length > 0) {
    const sourceId = queue.shift()
    const assignment = draft.assignments[sourceId]
    if (!assignment) continue
    for (const childId of children.get(sourceId) ?? []) {
      if (hasOwn(draft.assignments, childId)) continue
      draft.assignments[childId] = { groupId: assignment.groupId, origin: 'handoff', updatedAt: now }
      changed = true
      queue.push(childId)
    }
  }
  // Each remaining component with at least one handoff edge is one work:
  // promote its original source plus all derived Sessions into a new group.
  for (const rootId of sessions.keys()) {
    if (hasOwn(draft.assignments, rootId)) continue
    if ((children.get(rootId) ?? []).length === 0) continue
    // Process only the topmost unassigned source in this component.
    let top = rootId
    const seen = new Set([rootId])
    for (;;) {
      const currentParent = parents[top]
      if (!currentParent || sessions.get(currentParent) !== sessions.get(top) || hasOwn(draft.assignments, currentParent)
        || seen.has(currentParent) || currentParent === top) break
      seen.add(currentParent)
      top = currentParent
    }
    if (top !== rootId) continue
    const workspaceId = sessions.get(rootId)
    const group = makeAutoGroup(draft, {
      workspaceId,
      anchorSessionId: rootId,
      fallbackTitle: '',
      now,
      randomId: () => randomUUID(),
    })
    changed = true
    const pending = [rootId]
    while (pending.length > 0) {
      const sourceId = pending.shift()
      if (!hasOwn(draft.assignments, sourceId)) {
        draft.assignments[sourceId] = {
          groupId: group.id, origin: sourceId === rootId ? 'auto' : 'handoff', updatedAt: now,
        }
      }
      for (const childId of children.get(sourceId) ?? []) {
        if (hasOwn(draft.assignments, childId)) continue
        draft.assignments[childId] = { groupId: group.id, origin: 'handoff', updatedAt: now }
        pending.push(childId)
      }
    }
  }
  return changed
}

function defaultFile() {
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(home, 'handoff-cn', 'work-groups.json')
}

/** Durable, serialized store for plugin-owned work groups. */
export class WorkGroupStore {
  constructor(options = {}) {
    this.file = options.file || defaultFile()
    this.now = options.now || (() => Date.now())
    this.randomId = options.randomId || (() => randomUUID())
    this.logger = options.logger || console
    this.state = emptyState()
    this.loaded = false
    this.chain = Promise.resolve()
    this.tempSeq = 0
  }

  run(operation) {
    const result = this.chain.then(operation, operation)
    this.chain = result.then(() => undefined, () => undefined)
    return result
  }

  async loadInner() {
    if (this.loaded) return
    try {
      const text = await fsp.readFile(this.file, 'utf8')
      this.state = normalizeState(JSON.parse(text))
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        this.logger.warn?.('[handoff-cn] work-group store is unreadable; starting with an empty state', error)
        try { await fsp.rename(this.file, `${this.file}.corrupt-${Date.now()}`) } catch { /* best effort */ }
      }
      this.state = emptyState()
    }
    this.loaded = true
  }

  async saveInner(state) {
    const dir = path.dirname(this.file)
    await fsp.mkdir(dir, { recursive: true })
    const temporary = `${this.file}.${process.pid}.${++this.tempSeq}.tmp`
    try {
      await fsp.writeFile(temporary, JSON.stringify(state, null, 2), 'utf8')
      await fsp.rename(temporary, this.file)
    } catch (error) {
      try { await fsp.unlink(temporary) } catch { /* best effort */ }
      throw error
    }
  }

  async refreshInner(ctx) {
    await this.loadInner()
    const draft = clone(this.state)
    const { sessions, workspaceIds } = collectSessions(ctx)
    let changed = pruneDraft(draft, sessions, workspaceIds, this.now())
    // First use on a mature profile may need to inspect every ungrouped
    // Session once. Read a small bounded batch in parallel: readSession
    // replays a complete log, so sequential reads make the first open very
    // slow on large histories. Later refreshes only touch newly seen ids.
    const pendingIds = [...sessions.keys()].filter(sessionId => !hasOwn(draft.scanned, sessionId))
    const inspected = []
    let next = 0
    const worker = async () => {
      for (;;) {
        const index = next++
        if (index >= pendingIds.length) return
        const sessionId = pendingIds[index]
        try {
          const snapshot = await ctx.sessionQuery.readSession(sessionId)
          inspected.push({ sessionId, parent: cleanId(parentSessionIdOf(snapshot)) })
        } catch {
          // A transiently unreadable log is retried on the next refresh.
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, pendingIds.length) }, () => worker()))
    for (const { sessionId, parent } of inspected) {
      draft.scanned[sessionId] = true
      changed = true
      if (parent && parent !== sessionId) draft.parents[sessionId] = parent
    }
    if (reconcileDraft(draft, sessions, this.now())) changed = true
    if (!changed) return this.snapshot()
    draft.revision += 1
    await this.saveInner(draft)
    this.state = draft
    return this.snapshot()
  }

  /** Backfill existing handoff edges, then return the public snapshot. */
  refresh(ctx) {
    return this.run(async () => {
      await this.refreshInner(ctx)
      return this.snapshot()
    })
  }

  snapshot() {
    return {
      version: this.state.version,
      revision: this.state.revision,
      groups: clone(this.state.groups),
      assignments: clone(this.state.assignments),
      parents: clone(this.state.parents),
    }
  }

  /**
   * Called after a handoff has queued its durable follow-up. If the source is
   * already grouped, the child joins that group; otherwise a new automatic
   * group is created for the source and child.
   */
  recordHandoff(ctx, { sourceId, childId, workspaceId, sourceTitle }) {
    return this.run(async () => {
      await this.refreshInner(ctx)
      const source = cleanId(sourceId)
      const child = cleanId(childId)
      if (!source || !child) throw new WorkGroupError('invalid-session', '来源或新会话 id 无效。', 400)
      const { sessions } = collectSessions(ctx)
      const now = this.now()
      const draft = clone(this.state)
      let assignment = draft.assignments[source]
      let group = assignment?.groupId ? draft.groups.find(item => item.id === assignment.groupId) : undefined
      if (!group) {
        const ws = typeof workspaceId === 'string' ? workspaceId : (sessions.get(source) ?? '')
        group = makeAutoGroup(draft, {
          workspaceId: ws,
          anchorSessionId: source,
          fallbackTitle: cleanFallback(sourceTitle),
          now,
          randomId: this.randomId,
          reuse: false,
        })
        draft.assignments[source] = { groupId: group.id, origin: 'auto', updatedAt: now }
      }
      draft.assignments[child] = { groupId: group.id, origin: 'handoff', updatedAt: now }
      draft.parents[child] = source
      draft.scanned[child] = true
      draft.revision += 1
      await this.saveInner(draft)
      this.state = draft
      return { state: this.snapshot(), groupId: group.id }
    })
  }

  /** Validate and apply one browser mutation with revision-based conflict detection. */
  applyAction(ctx, payload) {
    return this.run(async () => {
      await this.refreshInner(ctx)
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new WorkGroupError('invalid-input', '请求格式无效。', 400)
      }
      // Discovering a native create/fork during refresh can itself advance the
      // revision. Initial filing instead checks the latest membership below.
      const initialFiling = payload.action === 'assignNewSession'
      if (!initialFiling && payload.expectedRevision !== this.state.revision) {
        throw new WorkGroupError('conflict', '工作分组已在别处更新，请基于最新状态重试。', 409, this.snapshot())
      }
      const draft = clone(this.state)
      const now = this.now()
      let changed = false
      switch (payload.action) {
        case 'renameGroup': {
          const group = draft.groups.find(item => item.id === cleanId(payload.groupId))
          if (!group) throw new WorkGroupError('group-not-found', '找不到这个工作分组。', 404)
          const title = cleanTitle(payload.title)
          if (!title) throw new WorkGroupError('invalid-title', '分组名称不能为空。', 400)
          if (group.title !== title) {
            group.title = title
            group.updatedAt = now
            changed = true
          }
          break
        }
        case 'createGroup': {
          const workspaceId = typeof payload.workspaceId === 'string' ? payload.workspaceId : ''
          const { workspaceIds } = collectSessions(ctx)
          if (!workspaceIds.has(workspaceId)) throw new WorkGroupError('workspace-not-found', '找不到这个工作区。', 404)
          const title = cleanTitle(payload.title)
          if (!title) throw new WorkGroupError('invalid-title', '分组名称不能为空。', 400)
          draft.groups.push({
            id: `wg-${this.randomId()}`,
            workspaceId,
            title,
            automatic: false,
            anchorSessionId: null,
            fallbackTitle: title,
            createdAt: now,
            updatedAt: now,
          })
          changed = true
          break
        }
        case 'assignNewSession':
        case 'moveSession': {
          const sessionId = cleanId(payload.sessionId)
          const { sessions } = collectSessions(ctx)
          if (!sessionId || !sessions.has(sessionId)) throw new WorkGroupError('session-not-found', '找不到这个会话。', 404)
          const workspaceId = sessions.get(sessionId)
          if (initialFiling && (!workspaceId || payload.workspaceId !== workspaceId)) {
            throw new WorkGroupError('cross-workspace', '新会话不属于指定工作区，未更改文件夹。', 409)
          }
          const groupId = payload.groupId === null ? null : cleanId(payload.groupId)
          if (groupId === undefined || (initialFiling && groupId === null)) {
            throw new WorkGroupError('invalid-group', '目标文件夹无效。', 400)
          }
          if (groupId !== null) {
            const group = draft.groups.find(item => item.id === groupId)
            if (!group) throw new WorkGroupError('group-not-found', '目标分组不存在。', 404)
            if (group.workspaceId !== workspaceId) {
              throw new WorkGroupError('cross-workspace', '第一版只支持在同一工作区内移动会话。', 409)
            }
          }
          const previous = draft.assignments[sessionId]
          if (initialFiling && previous?.origin === 'manual' && previous.groupId !== groupId) {
            throw new WorkGroupError('already-assigned', '会话已有手动指定的位置，未覆盖。可使用移动菜单重新归类。', 409, this.snapshot())
          }
          if (!previous || previous.groupId !== groupId || previous.origin !== 'manual') {
            draft.assignments[sessionId] = { groupId, origin: 'manual', updatedAt: now }
            changed = true
          }
          break
        }
        case 'reorderGroup': {
          // The existing array is the durable order. Only permute this workspace's slots.
          const source = draft.groups.find(g => g.id === cleanId(payload.groupId))
          const target = draft.groups.find(g => g.id === cleanId(payload.targetId))
          if (!source || !target) throw new WorkGroupError('group-not-found', '找不到文件夹。', 404)
          if (source.workspaceId !== target.workspaceId) throw new WorkGroupError('cross-workspace', '只能在同一工作区内排序。', 409)
          if (!['before', 'after'].includes(payload.position)) throw new WorkGroupError('invalid-position', '排序位置无效。')
          if (source === target) break
          const local = draft.groups.filter(g => g.workspaceId === source.workspaceId)
          const from = local.indexOf(source)
          local.splice(from, 1)
          const to = local.indexOf(target) + Number(payload.position === 'after')
          if (from === to) break
          local.splice(to, 0, source)
          let index = 0
          draft.groups = draft.groups.map(g => g.workspaceId === source.workspaceId ? local[index++] : g)
          changed = true
          break
        }
        case 'deleteGroup': {
          const groupId = cleanId(payload.groupId)
          const group = draft.groups.find(item => item.id === groupId)
          if (!group) throw new WorkGroupError('group-not-found', '找不到这个工作分组。', 404)
          for (const assignment of Object.values(draft.assignments)) {
            if (assignment.groupId !== groupId) continue
            // A manual root assignment prevents backfill from undoing the deletion.
            Object.assign(assignment, { groupId: null, origin: 'manual', updatedAt: now })
          }
          draft.groups = draft.groups.filter(item => item.id !== groupId)
          changed = true
          break
        }
        default:
          throw new WorkGroupError('invalid-action', '不支持的工作分组操作。', 400)
      }
      if (!changed) return this.snapshot()
      draft.revision += 1
      await this.saveInner(draft)
      this.state = draft
      return this.snapshot()
    })
  }
}

export function sendJson(res, status, value) {
  const body = JSON.stringify(value)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.setHeader('content-length', Buffer.byteLength(body))
  res.end(body)
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', chunk => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buffer.length
      if (size > limit) {
        reject(new WorkGroupError('body-too-large', '请求内容过大。', 413))
        req.destroy()
        return
      }
      chunks.push(buffer)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function hostnameOf(hostHeader) {
  const raw = String(hostHeader || '')
  if (raw.startsWith('[')) {
    const end = raw.indexOf(']')
    return end === -1 ? raw.toLowerCase() : raw.slice(0, end + 1).toLowerCase()
  }
  const colon = raw.lastIndexOf(':')
  return (colon === -1 ? raw : raw.slice(0, colon)).toLowerCase()
}

/** Use the same cookie/host fence as DSH's own routes, with a loopback fallback. */
export function rejectionFor(req, connection) {
  if (connection && typeof connection.requestRejection === 'function') {
    try { return connection.requestRejection(req) } catch { return 500 }
  }
  if (!LOOPBACK_HOSTS.has(hostnameOf(req.headers.host))) return 403
  const origin = req.headers.origin
  if (origin) {
    try {
      const url = new URL(origin)
      if (!LOOPBACK_HOSTS.has(url.hostname.toLowerCase()) && !LOOPBACK_HOSTS.has(url.host.toLowerCase())) return 403
    } catch { return 403 }
  }
  return undefined
}

/** One HTTP carrier handler for GET/read and POST/mutate. */
export async function handleRequest(ctx, store, req, res, connection) {
  const rejection = rejectionFor(req, connection)
  if (rejection !== undefined) {
    sendJson(res, rejection, { ok: false, error: rejection === 401 ? 'unauthorized' : 'forbidden' })
    return
  }
  const url = new URL(String(req.url || '/'), 'http://localhost')
  if (url.pathname !== ROUTE_PREFIX) {
    sendJson(res, 404, { ok: false, error: 'not-found' })
    return
  }
  try {
    if (req.method === 'GET') {
      sendJson(res, 200, { ok: true, state: await store.refresh(ctx) })
      return
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
      return
    }
    let payload
    try {
      const raw = await readBody(req, MAX_BODY)
      payload = raw.trim() ? JSON.parse(raw) : {}
    } catch (error) {
      if (error instanceof WorkGroupError) throw error
      throw new WorkGroupError('bad-json', '请求 JSON 无效。', 400)
    }
    sendJson(res, 200, { ok: true, state: await store.applyAction(ctx, payload) })
  } catch (error) {
    const status = error instanceof WorkGroupError ? error.status : 500
    const body = {
      ok: false,
      error: error instanceof WorkGroupError ? error.code : 'internal',
      message: error instanceof Error ? error.message : String(error),
    }
    if (error instanceof WorkGroupError && error.state) body.state = error.state
    if (!(error instanceof WorkGroupError)) ctx.logger?.warn?.('[handoff-cn] work-group API failed', error)
    sendJson(res, status, body)
  }
}

export const __testing = {
  emptyState,
  cleanId,
  cleanTitle,
  pruneDraft,
  reconcileDraft,
  WorkGroupStore,
}
