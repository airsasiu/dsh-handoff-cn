/**
 * @local/dsh-handoff-cn — Client half.
 *
 * Keeps the Chinese handoff hint beside the composer and adds an independent
 * work-group view for the sidebar. The group view is an opt-in occupant of the
 * existing `sidebar.workspaces` single slot: while active it shadows only the
 * browsing region, while its footer switch removes that occupant again so the
 * untouched native browser returns. The native Workspace data and APIs are
 * never rewritten.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-handoff-cn',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useRef, useState, useSyncExternalStore } = React

    const NS = 'handoffCnWorkGroups'
    const API_WORK_GROUPS = '/handoff-cn/api/work-groups'
    const VIEW_MODE_KEY = 'dsh.handoff-cn.work-group-view.v1'
    const COLLAPSED_KEY = 'dsh.handoff-cn.work-groups.collapsed.v1'
    const VIEW_GROUPS = 'groups'
    const VIEW_NATIVE = 'native'
    const POLL_MS = 5000
    const ROW_LIMIT = 5

    const CACHE_TTL_MS = 5 * 60 * 1000
    // For a 1M window: warm 300k / 450k, cold 200k / 350k.
    // Smaller windows shrink these proportionally so the hint stays useful.
    const WARM_SOFT_MAX = 300000
    const WARM_STRONG_MAX = 450000
    const COLD_SOFT_MAX = 200000
    const COLD_STRONG_MAX = 350000

    const DICTS = {
      zh: {
        'view.title': '会话文件夹',
        'view.switchToNative': '切回原生列表',
        'view.switchToGroups': '文件夹视图',
        'view.switchToNativeHint': '切回 DSH 原生工作区列表，使用全部原生管理功能',
        'view.switchToGroupsHint': '按文件夹整理会话',
        'view.loading': '正在读取文件夹…',
        'view.loadFailed': '读取文件夹失败：{message}',
        'view.retry': '重试',
        'view.newGroupAria': '在「{name}」中新建文件夹',
        'view.newGroupPlaceholder': '文件夹名称',
        'view.save': '保存',
        'view.cancel': '取消',
        'view.renameAria': '重命名文件夹「{name}」',
        'view.deleteAria': '删除文件夹「{name}」',
        'view.confirm': '删除「{name}」？其中的会话会移回项目根目录，不会被删除。',
        'view.delete': '删除文件夹',
        'view.groupEmpty': '拖入会话，或用会话旁的 ⋯ 移入。',
        'view.dragHint': '{name} · 拖动排序，或按 Alt + ↑ / ↓',
        'view.dragSession': '拖到文件夹归类，拖到项目标题移出',
        'view.dropRoot': '拖到这里移回项目根目录',
        'view.moreRows': '展开其余 {n} 个会话',
        'view.lessRows': '收起会话',
        'view.reordered': '已调整文件夹顺序。',
        'view.otherWorkspace': '未关联工作区',
        'view.untitledWorkspace': '未命名工作区',
        'view.untitledGroup': '未命名文件夹',
        'view.noSessions': '这个工作区还没有可见会话',
        'view.noWorkspaces': '还没有工作区或会话',
        'view.loadingSessions': '正在读取会话列表…',
        'view.noGroupsHint': '点项目旁的 + 新建文件夹，再拖入会话。首次 /handoff 也会自动建文件夹。',
        'view.archivedHint': '还有 {n} 个已归档会话未显示；切回原生列表可查看。',
        'view.toggle': '切换视图',
        'view.moveAria': '移动会话「{name}」',
        'view.moveTo': '移动「{name}」到：',
        'view.ungroupedOption': '移回项目根目录',
        'view.noOtherGroups': '请先点项目旁的 + 新建文件夹。',
        'view.source': '接自：{name}',
        'view.conflict': '文件夹已在别处更新，请重试。',
        'view.saveFailed': '操作失败：{message}',
        'view.renamed': '已重命名文件夹。',
        'view.created': '已新建文件夹。',
        'view.moved': '已移动会话。',
        'view.removed': '已移回项目根目录。',
        'view.deleted': '已删除文件夹，所有会话均保留。',
        'view.rail': '展开侧栏查看会话文件夹',
        'session.new': '新会话',
        'session.untitled': '未命名会话',
        'status.waiting': '等待你处理',
        'status.compact.waiting': '待处理',
        'status.running': '进行中',
        'status.compact.running': '进行中',
        'status.failed': '上轮运行失败',
        'status.compact.failed': '失败',
        'status.unread': '有新进展',
        'status.compact.unread': '未读',
        'time.now': '刚刚',
        'time.minutes': '{n}分钟',
        'time.hours': '{n}小时',
        'time.days': '{n}天',
      },
      en: {
        'view.title': 'Session folders',
        'view.switchToNative': 'Back to native list',
        'view.switchToGroups': 'Folder view',
        'view.switchToNativeHint': 'Return to the native DSH workspace list with all native management actions',
        'view.switchToGroupsHint': 'Organize sessions in folders',
        'view.loading': 'Loading folders…',
        'view.loadFailed': 'Could not load folders: {message}',
        'view.retry': 'Retry',
        'view.newGroupAria': 'Create a folder in {name}',
        'view.newGroupPlaceholder': 'Folder name',
        'view.save': 'Save',
        'view.cancel': 'Cancel',
        'view.renameAria': 'Rename folder {name}',
        'view.deleteAria': 'Delete folder {name}',
        'view.confirm': 'Delete “{name}”? Sessions will move to the workspace root, not be deleted.',
        'view.delete': 'Delete folder',
        'view.groupEmpty': 'Drag sessions here or use ⋯ on a session.',
        'view.dragHint': '{name} · Drag to reorder or press Alt + ↑ / ↓',
        'view.dragSession': 'Drop on a folder to file, or on the workspace heading to remove',
        'view.dropRoot': 'Drop here to move to workspace root',
        'view.moreRows': 'Show remaining sessions ({n})',
        'view.lessRows': 'Show fewer sessions',
        'view.reordered': 'Folder order updated.',
        'view.otherWorkspace': 'No workspace',
        'view.untitledWorkspace': 'Untitled workspace',
        'view.untitledGroup': 'Untitled folder',
        'view.noSessions': 'No visible sessions in this workspace yet',
        'view.noWorkspaces': 'No workspaces or sessions yet',
        'view.loadingSessions': 'Loading sessions…',
        'view.noGroupsHint': 'Use + to create a folder and drag sessions into it. Your first /handoff also creates a folder.',
        'view.archivedHint': '{n} archived sessions are hidden here; switch back to the native list to view them.',
        'view.toggle': 'Switch view',
        'view.moveAria': 'Move session {name}',
        'view.moveTo': 'Move {name} to:',
        'view.ungroupedOption': 'Move to workspace root',
        'view.noOtherGroups': 'Use + beside the workspace to create a folder first.',
        'view.source': 'From: {name}',
        'view.conflict': 'Folders changed elsewhere. Please retry.',
        'view.saveFailed': 'Action failed: {message}',
        'view.renamed': 'Folder renamed.',
        'view.created': 'Folder created.',
        'view.moved': 'Session moved.',
        'view.removed': 'Session moved to workspace root.',
        'view.deleted': 'Folder deleted. All sessions kept.',
        'view.rail': 'Expand the sidebar to view session folders',
        'session.new': 'New session',
        'session.untitled': 'Untitled session',
        'status.waiting': 'Waiting for you',
        'status.compact.waiting': 'Action',
        'status.running': 'Running',
        'status.compact.running': 'Running',
        'status.failed': 'Last run failed',
        'status.compact.failed': 'Failed',
        'status.unread': 'New activity',
        'status.compact.unread': 'Unread',
        'time.now': 'now',
        'time.minutes': '{n}min',
        'time.hours': '{n}h',
        'time.days': '{n}d',
      },
    }

    Object.assign(DICTS.zh, {
      'menu.more': '更多操作：{name}', 'menu.new': '新建对话', 'menu.newIn': '在「{name}」中新建对话',
      'menu.folder': '新建文件夹', 'menu.rename': '重命名', 'menu.up': '上移', 'menu.down': '下移',
      'menu.handoff': '交接到新会话', 'menu.source': '查看来源会话', 'menu.move': '移动到文件夹',
      'menu.copy': '复制项目路径', 'menu.copied': '已复制项目路径。', 'menu.open': '在文件资源管理器中打开',
      'menu.remove': '移除项目', 'menu.project': '项目名称', 'menu.pinned': '已置顶',
      'menu.archiveAll': '归档全部会话', 'menu.archiveConfirm': '归档「{name}」的全部会话？包括折叠和搜索未显示的会话。',
      'menu.confirm': '从列表移除「{name}」？该项目的文件夹归属会被清除。不会删除磁盘文件或会话日志。',
      'menu.finishing': '新对话已创建，但未能放入文件夹：{message}',
    })
    Object.assign(DICTS.en, {
      'menu.more': 'More actions: {name}', 'menu.new': 'New session', 'menu.newIn': 'New session in {name}',
      'menu.folder': 'New folder', 'menu.rename': 'Rename', 'menu.up': 'Move up', 'menu.down': 'Move down',
      'menu.handoff': 'Hand off to new session', 'menu.source': 'Open source session', 'menu.move': 'Move to folder',
      'menu.copy': 'Copy workspace path', 'menu.copied': 'Workspace path copied.', 'menu.open': 'Open in file manager',
      'menu.remove': 'Remove workspace', 'menu.project': 'Workspace name', 'menu.pinned': 'Pinned',
      'menu.archiveAll': 'Archive all sessions', 'menu.archiveConfirm': 'Archive all sessions in “{name}”, including collapsed and filtered sessions?',
      'menu.confirm': 'Remove “{name}” from the list? Folder assignments will be cleared. Files and session logs will not be deleted.',
      'menu.finishing': 'Session created but not filed: {message}',
    })
    const STYLES = `
.wg-snippet { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.wg-pin { color: var(--dsw-alias-brand-primary); flex: none; font-size: 12px; line-height: 20px; }
.wg-root { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; box-sizing: border-box; color: var(--dsw-alias-label-primary); }
.wg-root.wg-wide { flex: none; max-height: 100cqh; }
.wg-toolbar { flex: none; display: flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 4px 0 var(--dsh-sidebar-row-padding, 12px); box-sizing: border-box; }
.wg-toolbar-title { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-secondary); font-size: 12px; font-weight: 500; line-height: 20px; }
.wg-count { flex: none; min-width: 16px; height: 16px; padding: 0 4px; box-sizing: border-box; border-radius: 8px; background: color-mix(in srgb, var(--dsw-alias-label-primary) 9%, transparent); color: var(--dsw-alias-label-secondary); font-size: 10px; line-height: 16px; text-align: center; }
.wg-link-button { flex: none; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 11px; line-height: 24px; padding: 0 6px; white-space: nowrap; cursor: pointer; }
.wg-link-button:hover { color: var(--dsw-alias-label-primary); background: color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent); }
.wg-link-button:focus-visible, .wg-icon-button:focus-visible, .wg-group-toggle:focus-visible, .wg-ws-toggle:focus-visible, .wg-session-main:focus-visible, .wg-move-option:focus-visible, .wg-text-button:focus-visible, .wg-rail-button:focus-visible, .wg-toggle:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.wg-scroll { flex: 1; min-height: 0; overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain; scrollbar-gutter: stable; padding: 4px 5px 18px 5px; box-sizing: border-box; }
.wg-workspace { position: relative; }
.wg-workspace + .wg-workspace { margin-top: 5px; }
.wg-workspace-head { display: flex; align-items: center; gap: 1px; height: 32px; padding: 0 2px 0 3px; box-sizing: border-box; border-radius: 8px; }
.wg-workspace-head:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent); }
.wg-ws-toggle { flex: 1; min-width: 0; display: flex; align-items: center; gap: 5px; height: 28px; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; font-weight: 600; line-height: 20px; text-align: left; padding: 0 2px; cursor: pointer; }
.wg-ws-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wg-ws-count { flex: none; color: var(--dsw-alias-label-secondary); font-size: 11px; font-weight: 400; line-height: 16px; }
.wg-chevron { flex: none; width: 16px; height: 16px; display: inline-flex; align-items: center; justify-content: center; color: var(--dsw-alias-label-secondary); transition: transform 120ms ease; }
.wg-chevron.wg-open { transform: rotate(90deg); }
.wg-icon-button { flex: none; width: 26px; height: 26px; display: inline-flex; align-items: center; justify-content: center; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-secondary); padding: 0; cursor: pointer; }
.wg-icon-button:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent); color: var(--dsw-alias-label-primary); }
.wg-icon-button:disabled { opacity: .45; cursor: default; }
.wg-group { margin: 1px 0 1px 12px; border-radius: 7px; }
.wg-group-head { display: flex; align-items: center; gap: 1px; min-height: 30px; padding: 0 3px; border-radius: 7px; }
.wg-group-head:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent); }
.wg-group-toggle svg { flex: none; }
.wg-group-toggle[draggable=true] { cursor: grab; }
.wg-group > .wg-rows { margin-left: 16px; border-left: 1px solid var(--dsw-alias-border-l1); }
.wg-root [data-drop=inside] { outline: 1px solid var(--dsw-alias-brand-primary); outline-offset: -1px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent); }
.wg-group[data-drop=before] { box-shadow: 0 -2px var(--dsw-alias-brand-primary); }
.wg-group[data-drop=after] { box-shadow: 0 2px var(--dsw-alias-brand-primary); }
.wg-confirm { overflow-wrap: anywhere; margin: 4px; padding: 8px; font-size: 12px; background: var(--dsw-alias-bg-layer-2); border-radius: 8px; }
.wg-confirm .wg-danger { color: var(--dsw-alias-state-error-primary); }
.wg-group-toggle { flex: 1; min-width: 0; display: flex; align-items: center; gap: 3px; border: 0; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; font-weight: 600; line-height: 18px; text-align: left; padding: 6px 0; cursor: pointer; }
.wg-group-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wg-group-count { flex: none; color: var(--dsw-alias-label-secondary); font-size: 11px; font-weight: 400; line-height: 16px; padding: 0 2px 0 3px; }
.wg-group-actions { flex: none; display: flex; align-items: center; }
.wg-rows { display: flex; flex-direction: column; gap: 1px; padding: 2px 2px 4px; }
.wg-session { display: flex; flex-wrap: wrap; align-items: stretch; gap: 0; border-radius: 7px; color: var(--dsw-alias-label-primary); }
.wg-session > .wg-move-panel { flex: 1 0 calc(100% - 26px); box-sizing: border-box; min-width: 0; overflow-wrap: anywhere; }
.wg-session.wg-selected { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 17%, transparent); }
.wg-session:not(.wg-selected):hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent); }
.wg-session-main { flex: 1; min-width: 0; display: flex; align-items: flex-start; gap: 5px; border: 0; border-radius: 7px; background: transparent; color: inherit; font: inherit; text-align: left; padding: 6px 2px 6px 5px; cursor: pointer; }
.wg-dot-cell { flex: none; width: 16px; height: 20px; display: flex; align-items: center; justify-content: center; }
.wg-dot { width: 8px; height: 8px; border-radius: 50%; box-sizing: border-box; }
.wg-dot-idle { background: transparent; }
.wg-dot-ongoing { background: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 24%, transparent); }
.wg-dot-warning { background: var(--dsw-alias-state-warn-primary); }
.wg-dot-success { background: var(--dsw-alias-state-success-primary); }
.wg-dot-error { background: var(--dsw-alias-state-error-primary); }
.wg-session-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.wg-session-title { display: flex; align-items: baseline; min-width: 0; overflow: hidden; white-space: nowrap; font-size: 13px; font-weight: 400; line-height: 20px; }
.wg-selected .wg-session-title { font-weight: 600; }
.wg-session-source { flex: none; color: var(--dsw-alias-label-secondary); font-size: 14px; line-height: 20px; cursor: help; }
.wg-title-base { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wg-title-tail { flex: none; white-space: nowrap; }
.wg-session-side { flex: none; display: flex; align-items: flex-start; padding: 4px 2px 0 0; }
.wg-session-time { flex: none; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 20px; white-space: nowrap; }
.wg-session-side .wg-icon-button { width: 24px; height: 24px; margin-top: -2px; opacity: .7; }
.wg-session:hover .wg-icon-button, .wg-session:focus-within .wg-icon-button { opacity: 1; }
.wg-drop-root { flex: none; box-sizing: border-box; display: flex; justify-content: center; align-items: center; min-height: 36px; border: 1px dashed var(--dsw-alias-brand-primary); border-radius: 7px; font-size: 12px; color: var(--dsw-alias-brand-primary); }
.wg-rail-root { align-items: center; padding-top: 6px; }
.wg-rail-button { position: relative; width: 36px; height: 36px; display: inline-flex; align-items: center; justify-content: center; border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.wg-rail-button:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 9%, transparent); color: var(--dsw-alias-label-primary); }
.wg-rail-count { position: absolute; top: 3px; right: 2px; min-width: 14px; height: 14px; padding: 0 3px; box-sizing: border-box; border-radius: 7px; background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); font-size: 9px; font-weight: 600; line-height: 14px; text-align: center; }
.wg-empty, .wg-state { padding: 10px 8px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; }
.wg-hint { margin: 5px 3px 4px; padding: 8px 9px; border: 1px dashed color-mix(in srgb, var(--dsw-alias-border-l2) 70%, transparent); border-radius: 8px; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 17px; }
.wg-empty-group { padding: 5px 8px 8px 30px; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; }
.wg-rows .wg-more { align-self: flex-start; margin-left: 20px; font-size: 12px; line-height: 28px; }
.wg-banner { margin: 2px 5px 6px; padding: 5px 8px; border: 1px solid transparent; border-radius: 7px; font-size: 11px; line-height: 16px; }
.wg-banner.wg-error { color: var(--dsw-alias-state-error-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 30%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 9%, transparent); }
.wg-banner.wg-info { color: var(--dsw-alias-label-secondary); border-color: color-mix(in srgb, var(--dsw-alias-border-l1) 85%, transparent); background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 55%, transparent); }
.wg-editor { flex: 1; min-width: 0; display: flex; align-items: center; gap: 3px; padding: 3px 0; }
.wg-input { flex: 1; min-width: 0; height: 27px; box-sizing: border-box; border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px; outline: none; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; line-height: 18px; padding: 0 6px; }
.wg-input:focus { border-color: var(--dsw-alias-brand-primary); }
.wg-input::placeholder { color: var(--dsw-alias-label-secondary); }
.wg-text-button { flex: none; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 11px; line-height: 20px; padding: 3px 5px; white-space: nowrap; cursor: pointer; }
.wg-text-button:hover { color: var(--dsw-alias-label-primary); background: color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent); }
.wg-text-button.wg-primary { color: var(--dsw-alias-brand-primary); font-weight: 600; }
.wg-text-button:disabled { opacity: .45; cursor: default; }
.wg-move-panel { margin: 1px 4px 5px 22px; padding: 6px; display: flex; flex-direction: column; gap: 1px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); }
.wg-move-label { padding: 2px 5px 4px; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; }
.wg-move-option { width: 100%; display: flex; align-items: center; gap: 5px; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; line-height: 18px; text-align: left; padding: 5px 6px; box-sizing: border-box; cursor: pointer; }
.wg-move-option:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent); }
.wg-move-option:disabled { opacity: .5; cursor: default; }
.wg-move-option.wg-quiet { color: var(--dsw-alias-label-secondary); }
.wg-move-empty { padding: 4px 6px 6px; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; }
.wg-toggle { display: flex; align-items: center; gap: 8px; flex: 1 1 auto; min-width: 0; width: 100%; height: 34px; box-sizing: border-box; margin: 1px 0; padding: 0 12px; border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 13px; line-height: 20px; text-align: left; cursor: pointer; }
.wg-toggle:hover { color: var(--dsw-alias-label-primary); background: color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent); }
.wg-toggle.wg-active { color: var(--dsw-alias-label-primary); font-weight: 500; }
.wg-toggle-icon { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; }
.wg-toggle-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wg-toggle-rail { flex: none; width: 36px; height: 36px; margin: 3px 0; padding: 0; justify-content: center; border-radius: 8px; }
.wg-toggle-rail .wg-toggle-label { display: none; }
`

    function limitsFor(windowTokens) {
      const w = typeof windowTokens === 'number' && windowTokens > 0 ? windowTokens : 1000000
      return {
        soft: Math.min(WARM_SOFT_MAX, Math.round(w * 0.45)),
        strong: Math.min(WARM_STRONG_MAX, Math.round(w * 0.65)),
        coldSoft: Math.min(COLD_SOFT_MAX, Math.round(w * 0.30)),
        coldStrong: Math.min(COLD_STRONG_MAX, Math.round(w * 0.50)),
      }
    }

    function interpolate(text, vars) {
      return String(text).replace(/\{(\w+)\}/g, (match, key) => (
        vars && Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match
      ))
    }

    function fallbackTranslate(key, vars) {
      const dictionary = DICTS.zh
      return interpolate(dictionary[key] === undefined ? key : dictionary[key], vars)
    }

    function messageOf(error) {
      return String(error && error.message ? error.message : error || 'unknown')
    }

    function shortSessionId(id) {
      const text = String(id || '').replace(/^session-/, '')
      return text ? text.slice(0, 8) : '…'
    }

    function basenameOf(path) {
      const text = String(path || '').replace(/[\\/]+$/, '')
      const at = Math.max(text.lastIndexOf('/'), text.lastIndexOf('\\'))
      return at >= 0 ? text.slice(at + 1) : text
    }

    function readStorage(key) {
      try {
        return window.localStorage.getItem(key)
      } catch {
        return null
      }
    }

    function writeStorage(key, value) {
      try {
        window.localStorage.setItem(key, value)
      } catch { /* browser storage unavailable: view state stays in memory */ }
    }

    function loadCollapsed() {
      try {
        const parsed = JSON.parse(readStorage(COLLAPSED_KEY) || '[]')
        return new Set(Array.isArray(parsed) ? parsed.filter(value => typeof value === 'string') : [])
      } catch {
        return new Set()
      }
    }

    function saveCollapsed(values) {
      try { writeStorage(COLLAPSED_KEY, JSON.stringify([...values])) } catch { /* ignore */ }
    }

    function createViewModeStore() {
      let mode = VIEW_NATIVE === readStorage(VIEW_MODE_KEY) ? VIEW_NATIVE : VIEW_GROUPS
      const listeners = new Set()
      return {
        getSnapshot: () => mode,
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        set(next) {
          if ((next !== VIEW_GROUPS && next !== VIEW_NATIVE) || next === mode) return
          mode = next
          writeStorage(VIEW_MODE_KEY, mode)
          for (const listener of [...listeners]) {
            try { listener() } catch (error) { console.warn('handoff-cn: view listener failed', error) }
          }
        },
      }
    }

    function installStyles() {
      const style = document.createElement('style')
      style.dataset.handoffCn = 'work-groups'
      style.textContent = STYLES
      document.head.appendChild(style)
      return () => { style.remove() }
    }

    /** Current row representing the main view, mirroring native lineage for hidden child origins. */
    function currentRowSessionId(list) {
      if (!list || !list.byId) return undefined
      let session = Object.values(list.byId).find(row => row && row.retainedBy && (row.retainedBy.mainView ?? 0) > 0)
      const seen = new Set()
      while (session && (session.origin === 'subagent' || session.origin === 'side')
        && session.parentId !== undefined && !seen.has(session.id)) {
        seen.add(session.id)
        const parent = list.byId[session.parentId]
        if (!parent) break
        session = parent
      }
      return session && session.id
    }

    function sessionVisible(summary, currentId, archived) {
      if (!summary) return false
      if (summary.origin === 'subagent' || summary.origin === 'side') return false
      if (summary.blank && summary.id !== currentId) return false
      if (archived.has(summary.id)) return false
      return true
    }

    function titleOfSummary(summary, t) {
      if (!summary) return t('session.untitled')
      if (summary.blank) return t('session.new')
      const title = typeof summary.title === 'string' ? summary.title.trim() : ''
      if (title) return title
      const display = typeof summary.displayTitle === 'string' ? summary.displayTitle.trim() : ''
      return display || t('session.untitled')
    }

    /**
     * Keep the generated continuation suffix (「 Sprint N」, plus legacy
     * 「（续）」/「（续2）」) out of the ellipsized portion. Long similar session
     * titles then stay distinguishable by their visible tail instead of all
     * ending at the same common prefix.
     */
    function splitContinuationTitle(value) {
      const text = String(value ?? '')
      const match = /((?:^|[ \t]+)Sprint[ \t]+\d+|（续\d*）|\(续\d*\))$/iu.exec(text)
      if (!match) return { base: text, tail: '' }
      return { base: text.slice(0, match.index), tail: match[0] }
    }

    function parentTitleOf(parentId, byId, t) {
      const parent = byId[parentId]
      if (parent) {
        const title = typeof parent.title === 'string' ? parent.title.trim() : ''
        if (title) return title
        const display = typeof parent.displayTitle === 'string' ? parent.displayTitle.trim() : ''
        if (display) return display
      }
      return shortSessionId(parentId)
    }

    function relativeTimeLabel(updatedAt, now, t) {
      const delta = Math.max(0, now - Number(updatedAt || 0))
      if (delta < 60 * 1000) return t('time.now')
      if (delta < 60 * 60 * 1000) return t('time.minutes', { n: Math.floor(delta / 60000) })
      if (delta < 24 * 60 * 60 * 1000) return t('time.hours', { n: Math.floor(delta / 3600000) })
      return t('time.days', { n: Math.floor(delta / 86400000) })
    }

    function statusOf(summary, statusMap, t) {
      const status = statusMap && typeof statusMap.get === 'function'
        ? statusMap.get(summary.id)
        : statusMap ? statusMap[summary.id] : undefined
      const running = status && typeof status.running === 'boolean' ? status.running : Boolean(summary.running)
      if (status && status.pendingInteraction) {
        return { kind: 'warning', label: t('status.waiting'), compact: t('status.compact.waiting') }
      }
      if (running) {
        return { kind: 'ongoing', label: t('status.running'), compact: t('status.compact.running') }
      }
      if (status && status.completionUnread) {
        if (status.completionFailed) return { kind: 'error', label: t('status.failed'), compact: t('status.compact.failed') }
        return { kind: 'success', label: t('status.unread'), compact: t('status.compact.unread') }
      }
      return { kind: 'idle', label: '', compact: null }
    }

    function rowOf(summary, byId, assignments, parents, currentId, panelActive, t) {
      const parentId = parents[summary.id]
      const source = parentId && parentId !== summary.id && typeof parentId === 'string'
        ? { id: parentId, title: parentTitleOf(parentId, byId, t), label: t('view.source', { name: parentTitleOf(parentId, byId, t) }) }
        : null
      return {
        id: summary.id,
        title: titleOfSummary(summary, t),
        summary,
        source,
        updatedAt: Number(summary.updatedAt || 0),
        selected: !panelActive && summary.id === currentId,
      }
    }

    function sortRows(left, right) {
      if (Boolean(left.summary.blank) !== Boolean(right.summary.blank)) return left.summary.blank ? -1 : 1
      if (right.updatedAt !== left.updatedAt) return right.updatedAt - left.updatedAt
      return left.id < right.id ? -1 : left.id > right.id ? 1 : 0
    }

    Object.assign(DICTS.zh, {
      'search.input': '搜索会话标题、正文或文件夹',
      'search.clear': '清空搜索',
      'search.pending': '正在搜索正文…',
      'search.error': '正文搜索失败，仍显示本地匹配：{message}',
      'search.partial': '正文结果未全部显示，请缩小搜索范围。',
      'search.empty': '没有匹配的会话或文件夹',
    })
    Object.assign(DICTS.en, {
      'search.input': 'Search titles, messages or folders',
      'search.clear': 'Clear search',
      'search.pending': 'Searching messages…',
      'search.error': 'Message search failed. Showing local matches: {message}',
      'search.partial': 'Some message results are omitted. Narrow your search.',
      'search.empty': 'No matching sessions or folders',
    })

    // Start with the visible model: native full-text hits must never resurrect
    // archived sessions, subagents or sessions outside the current workspace list.
    function filterFolderModel(model, query, items = []) {
      const needle = query.trim().toLowerCase()
      if (!needle) return model
      const hits = new Map()
      for (const { sessionId, snippet } of items) {
        if (!hits.has(sessionId)) hits.set(sessionId, String(snippet || '').replace(/\s+/g, ' ').trim())
      }
      const matches = title => title.toLowerCase().includes(needle)
      function matchingRows(rows) {
        return rows.filter(row => matches(row.title) || hits.has(row.id))
          .map(row => hits.get(row.id) ? { ...row, snippet: hits.get(row.id) } : row)
      }
      const workspaces = []
      let groupCount = 0
      let visibleCount = 0
      for (const workspace of model.workspaces) {
        const groups = []
        for (const group of workspace.groups) {
          const byName = matches(group.title)
          const rows = byName ? group.rows : matchingRows(group.rows)
          if (!byName && !rows.length) continue
          groups.push({ ...group, rows })
          visibleCount += rows.length
        }
        const ungrouped = matchingRows(workspace.ungrouped)
        if (!groups.length && !ungrouped.length) continue
        groupCount += groups.length
        visibleCount += ungrouped.length
        workspaces.push({ ...workspace, groups, ungrouped, archivedCount: 0 })
      }
      return { ...model, workspaces, groupCount, visibleCount, archivedCount: 0 }
    }

    function useFolderSearch(model, props, t) {
      const [text, setText] = useState('')
      const [composing, setComposing] = useState(false)
      const [result, setResult] = useState(null)
      const input = useRef(null)
      const query = text.trim()
      const active = Boolean(query)
      const search = props.native?.search
      const request = active && !composing && props.wide !== false && typeof search === 'function'
      useEffect(() => {
        setResult(null)
        if (!request) return
        const controller = new AbortController()
        const timer = setTimeout(async () => {
          try {
            const { items, hasMore } = await search(query, controller.signal)
            if (!controller.signal.aborted) setResult({ query, items, hasMore })
          } catch (error) {
            if (!controller.signal.aborted) setResult({ query, error: messageOf(error) })
          }
        }, 250)
        return () => { clearTimeout(timer); controller.abort() }
      }, [query, request, search])
      const response = request && result?.query === query ? result : null
      const filtered = filterFolderModel(model, query, response?.items)
      let feedback = ''
      if (active && model.ready && !composing) {
        if (request && !response) feedback = t('search.pending')
        else if (response?.error) feedback = t('search.error', { message: response.error })
        else if (response?.hasMore) feedback = t('search.partial')
        else if (!filtered.workspaces.length) feedback = t('search.empty')
      }
      function clear() {
        setText('')
        setComposing(false)
      }
      function clearAndFocus() {
        clear()
        input.current?.focus()
      }
      const control = h('div', { role: 'search', style: { flex: 'none', padding: '0 8px 5px' } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 3 } },
          h('input', {
            ref: input, type: 'text', role: 'searchbox', className: 'wg-input', value: text,
            placeholder: t('search.input'), 'aria-label': t('search.input'),
            onChange: event => setText(event.target.value),
            onCompositionStart: () => setComposing(true),
            onCompositionEnd: () => setComposing(false),
            onKeyDown: event => {
              if (event.key !== 'Escape' || !text || composing || event.nativeEvent?.isComposing) return
              event.preventDefault()
              event.stopPropagation()
              clearAndFocus()
            },
          }),
          text ? h('button', {
            type: 'button', className: 'wg-icon-button', onClick: clearAndFocus,
            title: t('search.clear'), 'aria-label': t('search.clear'),
          }, '×') : null),
        feedback ? h('div', {
          role: 'status', className: `wg-banner ${response?.error ? 'wg-error' : 'wg-info'}`,
          style: { margin: '4px 0 0', overflowWrap: 'anywhere', maxHeight: '5em', overflowY: 'auto' },
        }, feedback) : null)
      return { model: filtered, active, control, clear }
    }

    /**
     * Pure derivation of the grouped browsing model from the Client's native
     * Workspace/Session snapshots plus the plugin-owned group state.
     */
    function buildWorkGroupModel(sessionState, workspaceState, data, t, panelActive) {
      const translate = typeof t === 'function' ? t : fallbackTranslate
      const byId = sessionState && sessionState.byId ? sessionState.byId : {}
      const ids = sessionState && Array.isArray(sessionState.ids) ? sessionState.ids : Object.keys(byId)
      const archived = new Set(workspaceState && Array.isArray(workspaceState.archivedSessionIds) ? workspaceState.archivedSessionIds : [])
      const currentId = currentRowSessionId(sessionState)
      const pinOrder = new Map((workspaceState?.pinnedSessionIds ?? []).map((id, index) => [id, index]))
      const makeRow = summary => ({
        ...rowOf(summary, byId, assignments, parents, currentId, panelActive, translate),
        pinned: pinOrder.has(summary.id),
      })
      function compareRows(left, right) {
        if (left.pinned !== right.pinned) return left.pinned ? -1 : 1
        if (left.pinned) return pinOrder.get(left.id) - pinOrder.get(right.id)
        return sortRows(left, right)
      }
      const assignments = data && data.assignments ? data.assignments : {}
      const parents = data && data.parents ? data.parents : {}
      const groups = data && Array.isArray(data.groups) ? data.groups : []
      const groupById = new Map(groups.map(group => [group.id, group]))
      const items = workspaceState && Array.isArray(workspaceState.items) ? workspaceState.items : []
      const accounted = new Set()
      const sources = items.map(workspace => {
        const sessionIds = Array.isArray(workspace.sessionIds) ? workspace.sessionIds : []
        for (const id of sessionIds) accounted.add(id)
        return { ...workspace, workspaceId: String(workspace.workspaceId) }
      })
      const unaccounted = ids.filter(id => !accounted.has(id) && byId[id])
      if (unaccounted.length > 0) {
        sources.push({ workspaceId: '', path: '', title: translate('view.otherWorkspace'), sessionIds: unaccounted, unaccounted: true })
      }
      let groupCount = 0
      let visibleCount = 0
      let archivedCount = 0
      const workspaces = []
      for (const workspace of sources) {
        const workspaceId = String(workspace.workspaceId)
        const members = []
        let workspaceArchived = 0
        for (const id of new Set(Array.isArray(workspace.sessionIds) ? workspace.sessionIds : [])) {
          const summary = byId[id]
          if (!summary) continue
          if (archived.has(id)) {
            if (summary.origin !== 'subagent' && summary.origin !== 'side') workspaceArchived += 1
            continue
          }
          if (!sessionVisible(summary, currentId, archived)) continue
          members.push(summary)
        }
        archivedCount += workspaceArchived
        visibleCount += members.length
        const buckets = new Map()
        const ungroupedRows = []
        for (const summary of members) {
          const assignment = assignments[summary.id]
          const group = assignment && assignment.groupId ? groupById.get(assignment.groupId) : undefined
          if (group && String(group.workspaceId) === workspaceId) {
            if (!buckets.has(group.id)) buckets.set(group.id, [])
            buckets.get(group.id).push(summary)
          } else {
            ungroupedRows.push(makeRow(summary))
          }
        }
        const visibleGroups = []
        for (const group of groups) {
          if (String(group.workspaceId) !== workspaceId) continue
          const groupMembers = buckets.get(group.id) || []
          const anchor = group.anchorSessionId ? byId[group.anchorSessionId] : undefined
          const anchorTitle = anchor ? titleOfSummary(anchor, translate) : ''
          const title = group.title || anchorTitle || group.fallbackTitle || translate('view.untitledGroup')
          const rows = groupMembers.map(makeRow).sort(compareRows)
          groupCount += 1
          visibleGroups.push({
            id: group.id,
            title,
            automatic: group.automatic === true,
            empty: groupMembers.length === 0,
            rows,
          })
        }
        if (workspace.unaccounted && !members.length) continue
        ungroupedRows.sort(compareRows)
        const title = !workspace.unaccounted && typeof workspace.title === 'string' && workspace.title.trim()
          ? workspace.title.trim()
          : (!workspace.unaccounted && basenameOf(workspace.path)) || translate('view.untitledWorkspace')
        workspaces.push({
          workspaceId,
          title: workspace.unaccounted ? translate('view.otherWorkspace') : title,
          path: workspace.path || '',
          unaccounted: Boolean(workspace.unaccounted),
          groups: visibleGroups,
          ungrouped: ungroupedRows,
          archivedCount: workspaceArchived,
        })
      }
      const ready = Boolean(sessionState && sessionState.phase === 'ready'
        && workspaceState && workspaceState.phase === 'ready' && workspaceState.state !== 'loading')
      return { workspaces, currentId, groupCount, visibleCount, archivedCount, ready }
    }

    function createNativeActions(ctx) {
      const { sessions, uiWorkspace, workspaces } = ctx
      function unwrap(result) {
        if (!result.ok) throw new Error(result.error.message)
        return result.value
      }
      return {
        newSession: workspaceId => uiWorkspace.startSession(workspaceId),
        createBlank: workspaceId => sessions.create({ workspaceId }),
        renameWorkspace: (id, title) => workspaces.rename(id, title),
        removeWorkspace: id => workspaces.delete(id),
        async archiveAllSessions(id) {
          const archived = await uiWorkspace.archiveAllSessions(id)
          if (archived.length) ctx.emit('workspace/sessions-archived', archived)
          return archived
        },
        async openDirectory(path) {
          const response = await fetch('open-in-app/open', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ app: 'explorer', path }),
          })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
        },
        async search(query, signal) {
          return unwrap(await sessions.search(query, signal))
        },
        async handoff(id) {
          const result = await sessions.using(id, { source: 'workspaceOperation' },
            ref => ref.binding.session.command('/handoff'))
          const value = unwrap(result)
          if (!value.matched) throw new Error('/handoff: command not found')
          return value
        },
      }
    }

    async function apiRequest(method, payload, signal) {
      const response = await fetch(new URL(API_WORK_GROUPS, document.baseURI).href, {
        method,
        credentials: 'same-origin',
        headers: payload === undefined ? undefined : { 'content-type': 'application/json' },
        body: payload === undefined ? undefined : JSON.stringify(payload),
        signal,
      })
      let body
      try {
        body = await response.json()
      } catch {
        throw new Error('HTTP ' + response.status)
      }
      if (!body || typeof body !== 'object') throw new Error('HTTP ' + response.status)
      return body
    }

    function Glyph({ name, size = 16 }) {
      const common = {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      }
      if (name === 'groups') {
        return h('svg', common, h('path', { d: 'M1.5 4a1 1 0 0 1 1-1h4l1.6 1.8h5.4a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1Z' }))
      }
      if (name === 'chevron') return h('svg', common, h('path', { d: 'M6 3.75 10.25 8 6 12.25' }))
      if (name === 'plus') return h('svg', common, h('path', { d: 'M8 3v10M3 8h10' }))
      if (name === 'compose') return h('svg', common, h('path', { d: 'M8 2H3a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V8M6 10l.6-2.6L12.5 1.5l2 2-5.9 5.9Z' }))
      if (name === 'addFolder') return h('svg', common, h('path', { d: 'M14 7V5H8L6 3H2v10h6m4-4v6m-3-3h6' }))
      if (name === 'more') {
        return h('svg', { ...common, fill: 'currentColor', stroke: 'none' },
          h('circle', { cx: 3.25, cy: 8, r: 1.1 }), h('circle', { cx: 8, cy: 8, r: 1.1 }), h('circle', { cx: 12.75, cy: 8, r: 1.1 }))
      }
      if (name === 'edit') return h('svg', common, h('path', { d: 'm3 11.2.5-2.3 6.8-6.8a1.1 1.1 0 0 1 1.6 0l1.1 1.1a1.1 1.1 0 0 1 0 1.6l-6.8 6.8L4 12l-1-1Z' }), h('path', { d: 'm9.4 3.1 2.6 2.6' }))
      if (name === 'trash') return h('svg', common, h('path', { d: 'M3.25 4.5h9.5M6 4.5V3h4v1.5M4.75 4.5l.55 8h5.4l.55-8M6.7 7v3M9.3 7v3' }))
      return null
    }

    /** The small permanent switch at the sidebar foot; visible in both views. */
    function ViewModeToggle(props) {
      const rawT = typeof props.t === 'function' ? props.t : fallbackTranslate
      const t = (key, vars) => interpolate(rawT(key, vars), vars)
      const store = props.viewMode
      const mode = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
      const active = mode === VIEW_GROUPS
      const label = active ? t('view.switchToNative') : t('view.switchToGroups')
      const hint = active ? t('view.switchToNativeHint') : t('view.switchToGroupsHint')
      return h('button', {
        type: 'button',
        className: `wg-toggle${active ? ' wg-active' : ''}${props.wide ? '' : ' wg-toggle-rail'}`,
        title: hint,
        'aria-label': label,
        'data-work-group-view-toggle': mode,
        onClick: () => { store.set(active ? VIEW_NATIVE : VIEW_GROUPS) },
      },
        h('span', { className: 'wg-toggle-icon' }, h(Glyph, { name: 'groups', size: 16 })),
        h('span', { className: 'wg-toggle-label' }, label))
    }

    function HandoffHint({ sessionId, useProjection, useSession, runHandoff }) {
      const pressure = useProjection('contextPressure')
      const metadata = useProjection('sessionListMetadata')
      const running = useSession(session => Boolean(session && session.running))

      const tokens = pressure && typeof pressure.pressureTokens === 'number' ? pressure.pressureTokens : undefined
      const contextWindow = pressure && typeof pressure.contextWindow === 'number' ? pressure.contextWindow : undefined
      const lastPromptAt = metadata && typeof metadata.lastPromptAt === 'number' ? metadata.lastPromptAt : null

      const [cold, setCold] = useState(false)
      const [pending, setPending] = useState(false)
      const warmRef = useRef(null)

      useEffect(() => {
        if (running) {
          warmRef.current = Date.now()
          setCold(false)
          return undefined
        }
        const since = warmRef.current ?? lastPromptAt
        if (since == null) {
          setCold(false)
          return undefined
        }
        const remain = since + CACHE_TTL_MS - Date.now()
        if (remain <= 0) {
          setCold(true)
          return undefined
        }
        setCold(false)
        const timer = setTimeout(() => setCold(true), remain)
        return () => clearTimeout(timer)
      }, [running, tokens, lastPromptAt])

      if (tokens === undefined) return null

      const limits = limitsFor(contextWindow)
      let level = 'none'
      if (cold) {
        if (tokens >= limits.coldStrong) level = 'strong'
        else if (tokens >= limits.coldSoft) level = 'soft'
      } else {
        if (tokens >= limits.strong) level = 'strong'
        else if (tokens >= limits.soft) level = 'soft'
      }
      if (level === 'none') return null

      const k = Math.round(tokens / 1000)
      const why = cold
        ? '缓存已冷，新会话更划算。'
        : level === 'strong'
          ? '上下文较长，可以考虑交接到新会话。'
          : '上下文开始变长，可以准备交接。'
      const action = running ? '当前回合结束后可交接。' : '点击打开交接准备（等同于输入 /handoff）。'
      const label = `上下文约 ${k}k tokens。${why}${action}`
      const color = level === 'strong'
        ? 'var(--dsw-alias-state-error-primary)'
        : 'var(--dsw-alias-state-warn-primary)'
      const disabled = running || pending

      const onClick = async () => {
        if (disabled) return
        setPending(true)
        try {
          await runHandoff(sessionId)
        } catch (error) {
          console.warn('handoff-cn: handoff failed', error)
        } finally {
          setPending(false)
        }
      }

      return h('button', {
        type: 'button',
        title: label,
        'aria-label': label,
        disabled,
        onClick: () => { void onClick() },
        'data-handoff-cn': level,
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          gap: '5px',
          height: '28px',
          padding: '0 6px',
          border: 'none',
          borderRadius: '6px',
          background: 'transparent',
          color,
          font: 'inherit',
          fontSize: '12px',
          lineHeight: '1',
          whiteSpace: 'nowrap',
          cursor: disabled ? 'default' : 'pointer',
          opacity: disabled ? 0.55 : 1,
        },
      },
        h('span', {
          'aria-hidden': true,
          style: {
            width: '8px',
            height: '8px',
            borderRadius: '50%',
            border: `2px solid ${color}`,
            boxSizing: 'border-box',
            flex: 'none',
          },
        }),
        h('span', null, pending ? '准备中…' : `交接 ${k}k`),
      )
    }

    /**
     * The grouped browsing region. It mounts only while the view mode selects
     * it; switching back disposes its slot occupant and reveals ui-workspace.
     */
    function WorkGroupsBrowser(props) {
      const rawT = typeof props.t === 'function' ? props.t : fallbackTranslate
      const t = (key, vars) => interpolate(rawT(key, vars), vars)
      const wide = props.wide !== false
      const useSessions = typeof props.useSessions === 'function' ? props.useSessions : null
      const useWorkspaces = typeof props.useWorkspaces === 'function' ? props.useWorkspaces : null
      const useSessionStatus = typeof props.useSessionStatus === 'function' ? props.useSessionStatus : null
      const usePanelInfo = typeof props.usePanelInfo === 'function' ? props.usePanelInfo : null
      const useSectionScroller = typeof props.useSectionScroller === 'function' ? props.useSectionScroller : null
      const sessionState = useSessions ? useSessions(state => state) : undefined
      const workspaceState = useWorkspaces ? useWorkspaces(state => state) : undefined
      const statusMap = useSessionStatus ? useSessionStatus(state => state) : undefined
      const panelActive = usePanelInfo ? usePanelInfo(info => Boolean(info && info.activePanelId !== null)) : false
      const scroller = useSectionScroller ? useSectionScroller() : null

      const [remote, setRemote] = useState({ data: null, error: null })
      const [reloadSeq, setReloadSeq] = useState(0)
      const [collapsed, setCollapsed] = useState(loadCollapsed)
      const [editor, setEditor] = useState(null)
      const [pending, setPending] = useState(false)
      const [notice, setNotice] = useState(null)
      const editorInput = useRef(null)
      const focusAfter = useRef(null)
      const dragging = useRef(null)
      const [drop, setDrop] = useState(null)
      const [rootTarget, setRootTarget] = useState(null)
      const [expandedLevels, setExpandedLevels] = useState(() => new Set())
      const firstRevealed = useRef(null)

      const idsKey = sessionState && Array.isArray(sessionState.ids) ? sessionState.ids.join('|') : ''
      const workspaceKey = workspaceState && Array.isArray(workspaceState.items)
        ? workspaceState.items.map(item => `${item.workspaceId}:${Array.isArray(item.sessionIds) ? item.sessionIds.join(',') : ''}`).join('|')
        : ''

      useEffect(() => {
        if (!wide) return undefined
        let stopped = false
        let controller = null
        const load = () => {
          if (controller) controller.abort()
          controller = typeof AbortController === 'function' ? new AbortController() : null
          apiRequest('GET', undefined, controller ? controller.signal : undefined).then(payload => {
            if (stopped) return
            if (!payload || payload.ok !== true || !payload.state) throw new Error((payload && payload.message) || (payload && payload.error) || 'invalid response')
            setRemote(current => {
              // A GET that started before a local mutation may resolve after
              // its response; never let an older revision replace newer data.
              if (current.data && Number(payload.state.revision) < Number(current.data.revision)) {
                return { data: current.data, error: null }
              }
              return { data: payload.state, error: null }
            })
          }).catch(error => {
            if (stopped || (error && error.name === 'AbortError')) return
            setRemote(current => ({ data: current.data, error: messageOf(error) }))
          })
        }
        load()
        const timer = setInterval(load, POLL_MS)
        return () => {
          stopped = true
          clearInterval(timer)
          if (controller) controller.abort()
        }
      }, [wide, reloadSeq, idsKey, workspaceKey])

      useEffect(() => {
        if (!editor || !editorInput.current) return
        try { editorInput.current.focus() } catch { /* ignore */ }
      }, [editor && editor.kind, editor && editor.groupId, editor && editor.workspaceId])

      useEffect(() => {
        if (!notice) return undefined
        if (notice.tone === 'error') return undefined
        const timer = setTimeout(() => setNotice(null), 6500)
        return () => clearTimeout(timer)
      }, [notice])

      // Inline editors and the move disclosure unmount the control that had
      // focus. Return keyboard focus to the stable trigger after the commit
      // (or to the workspace's + when an empty group itself was removed).
      useEffect(() => {
        const target = focusAfter.current
        if (!target || editor || pending) return
        focusAfter.current = null
        if (typeof document === 'undefined' || !document.querySelector) return
        const id = String(target.id ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')
        const element = document.querySelector(`[data-wg-action="${target.action}"][data-wg-id="${id}"]`)
        if (element && typeof element.focus === 'function') element.focus()
      }, [editor, remote.data, pending])

      const fullModel = buildWorkGroupModel(sessionState, workspaceState, remote.data, t, panelActive)
      const search = useFolderSearch(fullModel, props, t)
      const model = search.model
      const native = props.native
      const bindings = props.useContextMenu?.()
      const menuResolver = useRef(null)
      menuResolver.current = resolveMenu
      useEffect(() => {
        const dispose = ['session', 'handoffFolder', 'handoffProject'].map(target => props.menus.register({
          target, id: `handoff-cn.${target}`, order: 390,
          resolve: value => value.handoffSidebar ? menuResolver.current(target, value) : [],
        }))
        return () => dispose.forEach(remove => remove())
      }, [props.menus])
      const now = Date.now()

      async function perform(operation, successKey) {
        if (pending) return
        setPending(true)
        setNotice(null)
        try {
          await operation()
          if (successKey) setNotice({ tone: 'info', text: t(successKey) })
        } catch (error) {
          setNotice({ tone: 'error', text: t('view.saveFailed', { message: messageOf(error) }) })
        } finally { setPending(false) }
      }

      function createSession(workspaceId, groupId) {
        return perform(async () => {
          search.clear()
          reveal(`workspace:${workspaceId}`)
          if (!groupId) return native.newSession(workspaceId)
          // Never move an existing blank session (possibly with an unsent draft) into a folder.
          const sessionId = await native.createBlank(workspaceId)
          try {
            const result = await apiRequest('POST', { action: 'assignNewSession', sessionId, workspaceId, groupId })
            if (!result.ok) throw new Error(result.message || result.error)
            setRemote(current => current.data?.revision > result.state.revision ? current : { data: result.state, error: null })
            reveal(`group:${groupId}`)
          } catch (error) {
            setNotice({ tone: 'error', text: t('menu.finishing', { message: messageOf(error) }) })
          }
          props.openSession(sessionId)
        })
      }

      function resolveMenu(kind, value) {
        const { workspaceId, groupId, sessionId } = value
        const ws = fullModel.workspaces.find(w => w.workspaceId === workspaceId)
        if (!ws || !wide) return []
        const action = (id, run, extra) => ({ id, label: extra?.label ?? t(`menu.${id}`), run, disabled: pending, ...extra })
        if (kind === 'handoffProject') {
          const editProject = kind => {
            search.clear()
            setEditor({ kind, workspaceId, value: ws.title })
          }
          return [action('new', () => createSession(workspaceId)), action('folder', () => beginCreateGroup(workspaceId)),
            ws.path && native.openDirectory && action('open', () => perform(() => native.openDirectory(ws.path)), { separatorBefore: true }),
            ws.path && action('copy', () => perform(() => navigator.clipboard.writeText(ws.path), 'menu.copied'), { icon: { key: 'workspace.copy' } }),
            native.renameWorkspace && action('rename', () => editProject('project'), { icon: { key: 'workspace.rename' } }),
            native.archiveAllSessions && action('archiveAll', () => editProject('archiveAll'), { separatorBefore: true, icon: { key: 'workspace.archive' } }),
            native.removeWorkspace && action('remove', () => editProject('remove'), { danger: true, separatorBefore: true }),
          ].filter(Boolean)
        }
        if (kind === 'handoffFolder') {
          const index = ws.groups.findIndex(g => g.id === groupId)
          const group = ws.groups[index]
          if (!group) return []
          const step = (id, target, position) => action(id, () => applyMutation({ action: 'reorderGroup', groupId, targetId: target.id, position }, 'view.reordered'), { disabled: pending || search.active || !target })
          return [action('new', () => createSession(workspaceId, groupId)),
            action('rename', () => beginRename(group), { icon: { key: 'workspace.rename' } }),
            step('up', ws.groups[index - 1], 'before'), step('down', ws.groups[index + 1], 'after'),
            action('delete', () => setEditor({ kind: 'delete', groupId, revision: remote.data.revision }),
              { label: t('view.delete'), danger: true, separatorBefore: true, icon: { key: 'workspace.delete' } })]
        }
        const current = remote.data.assignments[sessionId]?.groupId ?? null
        const row = (current ? ws.groups.find(g => g.id === current)?.rows : ws.ungrouped)?.find(r => r.id === sessionId)
        if (!row) return []
        const move = groupId => applyMutation({ action: 'moveSession', sessionId, groupId }, groupId ? 'view.moved' : 'view.removed')
        const destinations = ws.groups.filter(g => g.id !== current).map(g => ({ id: g.id, label: g.title, run: () => move(g.id) }))
        return [action('handoff', () => {
          props.openSession(sessionId) // The native mode / document question belongs to the source conversation.
          return native.handoff(sessionId).catch(error => setNotice({ tone: 'error', text: t('view.saveFailed', { message: messageOf(error) }) }))
        }, { disabled: !!(pending || row.summary.blank || row.summary.running || ['ongoing', 'warning'].includes(statusOf(row.summary, statusMap, t).kind)) }),
        row.source && action('source', () => { search.clear(); props.openSession(row.source.id) }),
        destinations.length > 0 && action('move', undefined, { children: destinations, separatorBefore: true }),
        current && { id: 'root', label: t('view.ungroupedOption'), disabled: pending, run: () => move(null) },
        ].filter(Boolean)
      }

      function menuFor(workspace, group, row) {
        const name = row?.title ?? group?.title ?? workspace.title
        const kind = row ? 'session' : group ? 'handoffFolder' : 'handoffProject'
        const target = { kind, value: { handoffSidebar: true, workspaceId: workspace.workspaceId, displayTitle: name,
          ...(row ? { sessionId: row.id } : group ? { groupId: group.id } : {}) } }
        const id = row?.id ?? group?.id ?? workspace.workspaceId
        const opener = `handoff-cn:${kind}:${id}`
        const label = t('menu.more', { name })
        const trigger = handlers => bindings?.getTriggerProps(target, handlers, opener) ?? handlers
        const open = event => {
          event.stopPropagation()
          const rect = event.currentTarget.getBoundingClientRect()
          props.menus.open(target, { x: rect.left, y: rect.bottom }, { opener })
        }
        const button = h('button', {
          type: 'button', className: 'wg-icon-button', title: label, 'aria-label': label, 'aria-haspopup': 'menu',
          'data-wg-action': kind, 'data-wg-id': id, disabled: pending,
          ...trigger(), onClick: open,
        }, h(Glyph, { name: 'more', size: 15 }))
        return { trigger, button, open }
      }

      function newButton(workspace, group) {
        const label = t('menu.newIn', { name: group?.title ?? workspace.title })
        return h('button', { type: 'button', className: 'wg-icon-button', title: label, 'aria-label': label,
          disabled: pending, onClick: () => createSession(workspace.workspaceId, group?.id),
        }, h(Glyph, { name: 'compose', size: 15 }))
      }

      function toggleCollapsed(key) {
        setCollapsed(current => {
          const next = new Set(current)
          if (next.has(key)) next.delete(key)
          else next.add(key)
          saveCollapsed(next)
          return next
        })
      }

      function reveal(key) {
        setCollapsed(current => {
          if (!current.has(key)) return current
          const next = new Set(current)
          next.delete(key)
          saveCollapsed(next)
          return next
        })
      }

      function beginCreateGroup(workspaceId) {
        search.clear()
        reveal(`workspace:${workspaceId}`)
        setEditor(current => ({
          kind: 'create', workspaceId, value: current && current.kind === 'create' && current.workspaceId === workspaceId ? current.value : '',
        }))
      }

      function beginRename(group) {
        setEditor({ kind: 'rename', groupId: group.id, value: group.title })
      }

      function cancelEditor() {
        const current = editor
        if (current) {
          focusAfter.current = current.kind === 'create'
            ? { action: 'add', id: current.workspaceId }
            : current.groupId ? { action: 'handoffFolder', id: current.groupId } : { action: 'handoffProject', id: current.workspaceId }
        }
        setEditor(null)
      }

      function applyMutation(payload, successKey, focusOnSuccess, revision = remote.data?.revision) {
        if (pending) return
        setPending(true)
        const expectedRevision = revision ?? 0
        apiRequest('POST', { ...payload, expectedRevision }).then(result => {
          if (result && result.state) {
            setRemote(current => {
              if (current.data && Number(result.state.revision) < Number(current.data.revision)) {
                return { data: current.data, error: null }
              }
              return { data: result.state, error: null }
            })
          }
          if (result && result.ok === true) {
            if (payload.action === 'moveSession' && payload.groupId) reveal(`group:${payload.groupId}`)
            if (focusOnSuccess) focusAfter.current = focusOnSuccess
            setEditor(null)
            if (successKey) setNotice({ tone: 'info', text: t(successKey) })
          } else if (result && result.error === 'conflict') {
            if (editor?.kind === 'delete') setEditor(null)
            setNotice({ tone: 'error', text: t('view.conflict') })
          } else {
            setNotice({ tone: 'error', text: t('view.saveFailed', { message: (result && (result.message || result.error)) || 'unknown' }) })
          }
        }).catch(error => {
          setNotice({ tone: 'error', text: t('view.saveFailed', { message: messageOf(error) }) })
        }).finally(() => setPending(false))
      }

      function endDrag() {
        dragging.current = null
        setDrop(null)
        setRootTarget(null)
      }

      function dragSource(workspace, item) {
        if (workspace.unaccounted || editor || pending || (search.active && item.kind === 'folder')) return { draggable: false }
        return {
          draggable: true,
          onDragStart(event) {
            event.stopPropagation()
            event.dataTransfer.effectAllowed = 'move'
            event.dataTransfer.setData('application/x-handoff-cn', item.kind)
            dragging.current = { ...item, workspaceId: workspace.workspaceId, revision: remote.data.revision }
            if (item.kind === 'session' && item.groupId) setRootTarget(workspace)
          },
          onDragEnd: endDrag,
        }
      }

      function dropTarget(workspace, groupId = null) {
        const workspaceId = workspace.workspaceId
        function accept(event, commit) {
          const item = dragging.current
          if (!item || item.workspaceId !== workspaceId || pending || editor) return
          if (item.groupId === groupId || (item.kind === 'folder' && !groupId)) return
          event.preventDefault()
          event.stopPropagation()
          event.dataTransfer.dropEffect = 'move'
          let position = 'inside'
          if (item.kind === 'folder') {
            const bounds = event.currentTarget.getBoundingClientRect()
            position = event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after'
          }
          if (!commit) {
            if (drop?.workspaceId !== workspaceId || drop.groupId !== groupId || drop.position !== position) {
              setDrop({ workspaceId, groupId, position })
            }
            return
          }
          endDrag()
          if (item.kind === 'folder') {
            applyMutation({ action: 'reorderGroup', groupId: item.groupId, targetId: groupId, position }, 'view.reordered', null, item.revision)
          } else {
            reveal(`workspace:${workspaceId}`)
            applyMutation({ action: 'moveSession', sessionId: item.sessionId, groupId }, groupId ? 'view.moved' : 'view.removed', null, item.revision)
          }
        }
        return {
          'data-drop': drop?.workspaceId === workspaceId && drop.groupId === groupId ? drop.position : undefined,
          onDragOver: event => accept(event, false),
          onDragLeave(event) {
            if (!event.currentTarget.contains(event.relatedTarget)) setDrop(null)
          },
          onDrop: event => accept(event, true),
        }
      }

      function saveEditor() {
        if (!editor || pending) return
        const title = String(editor.value || '').trim()
        if (!title) return
        if (editor.kind === 'project') {
          perform(async () => { await native.renameWorkspace(editor.workspaceId, title); cancelEditor() })
        } else if (editor.kind === 'create') {
          applyMutation({ action: 'createGroup', workspaceId: editor.workspaceId, title }, 'view.created', { action: 'add', id: editor.workspaceId })
        } else {
          applyMutation({ action: 'renameGroup', groupId: editor.groupId, title }, 'view.renamed', { action: 'handoffFolder', id: editor.groupId })
        }
      }

      function renderEditor(placeholder) {
        if (!editor) return null
        return h('div', { className: 'wg-editor' },
          h('input', {
            ref: editorInput,
            className: 'wg-input',
            type: 'text',
            value: editor.value,
            maxLength: 80,
            placeholder,
            'aria-label': placeholder,
            disabled: pending,
            onChange: event => {
              const value = event.target.value
              setEditor(current => current ? { ...current, value } : current)
            },
            onKeyDown: event => {
              if (event.nativeEvent?.isComposing) return
              if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); saveEditor() }
              else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancelEditor() }
            },
          }),
          h('button', { type: 'button', className: 'wg-text-button wg-primary', disabled: pending || !String(editor.value || '').trim(), onClick: saveEditor }, t('view.save')),
          h('button', { type: 'button', className: 'wg-text-button', disabled: pending, onClick: cancelEditor }, t('view.cancel')))
      }

      function renderLevel(workspace, group) {
        const rows = group ? group.rows : workspace.ungrouped
        const level = group ? `folder:${group.id}` : `root:${workspace.workspaceId}`
        const expanded = expandedLevels.has(level)
        const hidden = search.active ? 0 : rows.length - ROW_LIMIT
        let visible = rows
        if (hidden > 0 && !expanded) {
          visible = rows.slice(0, ROW_LIMIT)
          const current = rows.find(row => row.id === model.currentId)
          if (current && !visible.includes(current)) visible[ROW_LIMIT - 1] = current
        }
        const label = t(expanded ? 'view.lessRows' : 'view.moreRows', { n: hidden })
        return h('div', { key: level, className: 'wg-rows' },
          visible.map(row => renderSessionRow(row, workspace)),
          hidden > 0 ? h('button', {
            type: 'button', className: 'wg-link-button wg-more', 'aria-expanded': expanded,
            'aria-label': `${label} · ${group ? group.title : workspace.title}`,
            onClick: event => {
              firstRevealed.current = !expanded && event?.detail === 0
                ? rows.find(row => !visible.includes(row))?.id : null
              setExpandedLevels(previous => {
                const next = new Set(previous)
                if (next.has(level)) next.delete(level)
                else next.add(level)
                return next
              })
            },
          }, label) : null)
      }

      function renderSessionRow(row, workspace) {
        const status = statusOf(row.summary, statusMap, t)
        const trailing = status.kind === 'warning' ? status.compact : relativeTimeLabel(row.updatedAt, now, t)
        const menu = menuFor(workspace, null, row)
        const assignment = remote.data && remote.data.assignments ? remote.data.assignments[row.id] : undefined
        const currentGroupId = assignment && assignment.groupId ? assignment.groupId : null
        const sourceTitle = row.source ? `${row.title} · ${row.source.label}` : row.title
        const titleParts = splitContinuationTitle(row.title)
        const dot = h('span', {
          className: `wg-dot wg-dot-${status.kind}`,
          title: status.label || undefined,
          role: status.label ? 'img' : undefined,
          'aria-label': status.label || undefined,
        })
        const text = h('span', { className: 'wg-session-text' },
          h('span', { className: 'wg-session-title' },
            h('span', { className: 'wg-title-base' }, titleParts.base),
            titleParts.tail ? h('span', { className: 'wg-title-tail' }, titleParts.tail) : null),
          row.snippet ? h('span', { className: 'wg-snippet', title: row.snippet }, row.snippet) : null)
        const main = h('button', {
          type: 'button',
          className: 'wg-session-main',
          ref: firstRevealed.current === row.id ? element => {
            if (element) {
              firstRevealed.current = null
              element.focus()
            }
          } : undefined,
          ...dragSource(workspace, { kind: 'session', sessionId: row.id, groupId: currentGroupId }),
          ...menu.trigger(),
          title: workspace.unaccounted ? sourceTitle : `${sourceTitle}\n${t('view.dragSession')}`,
          'aria-label': sourceTitle,
          'aria-current': row.selected ? 'true' : undefined,
          onClick: () => {
            if (typeof props.openSession === 'function') props.openSession(row.id)
          },
        },
          h('span', { className: 'wg-dot-cell' }, dot),
          text, row.source ? h('span', { className: 'wg-session-source', title: row.source.label, 'aria-hidden': true }, '↳') : null)
        const side = h('span', { className: 'wg-session-side' },
          row.pinned ? h('span', { className: 'wg-pin', title: t('menu.pinned'), 'aria-label': t('menu.pinned') }, '↑') : null,
          h('span', { className: 'wg-session-time', title: status.label || undefined }, trailing),
          menu.button)
        return h('div', {
          key: row.id,
          className: `wg-session${row.selected ? ' wg-selected' : ''}`,
          'data-work-group-session': row.id,
        }, main, side)
      }

      if (!wide) {
        return h('div', { className: 'wg-root wg-rail-root', 'data-work-groups-view': 'rail' },
          h('button', {
            type: 'button', className: 'wg-rail-button', title: t('view.rail'), 'aria-label': t('view.rail'),
            onClick: () => { if (typeof props.expandSidebar === 'function') props.expandSidebar() },
          }, h(Glyph, { name: 'groups', size: 18 }), model.groupCount > 0 ? h('span', { className: 'wg-rail-count' }, String(model.groupCount)) : null))
      }

      const content = []
      if (remote.error && !remote.data) {
        content.push(h('div', { key: 'load-error', className: 'wg-banner wg-error', role: 'alert' },
          t('view.loadFailed', { message: remote.error }), ' ',
          h('button', { type: 'button', className: 'wg-text-button wg-primary', onClick: () => setReloadSeq(value => value + 1) }, t('view.retry'))))
      } else if (!remote.data) {
        content.push(h('div', { key: 'loading', className: 'wg-state', role: 'status' }, t('view.loading')))
      } else if (!sessionState || !workspaceState || !model.ready) {
        content.push(h('div', { key: 'loading-sessions', className: 'wg-state', role: 'status' }, t('view.loadingSessions')))
      } else if (!search.active && model.workspaces.length === 0) {
        content.push(h('div', { key: 'no-workspaces', className: 'wg-empty' }, t('view.noWorkspaces')))
      } else {
        if (remote.error) {
          content.push(h('div', { key: 'stale-error', className: 'wg-banner wg-error', role: 'status' },
            t('view.loadFailed', { message: remote.error }), ' ',
            h('button', { type: 'button', className: 'wg-text-button wg-primary', onClick: () => setReloadSeq(value => value + 1) }, t('view.retry'))))
        }
        if (!search.active && model.groupCount === 0 && model.visibleCount > 0) {
          content.push(h('div', { key: 'no-groups-hint', className: 'wg-hint' }, t('view.noGroupsHint')))
        }
        for (const workspace of model.workspaces) {
          const workspaceCollapsed = !search.active && collapsed.has(`workspace:${workspace.workspaceId}`)
          const projectMenu = workspace.unaccounted ? null : menuFor(workspace)
          const creating = editor && editor.kind === 'create' && editor.workspaceId === workspace.workspaceId
          const total = workspace.groups.reduce((sum, group) => sum + group.rows.length, 0) + workspace.ungrouped.length
          const heading = h('div', { className: 'wg-workspace-head', key: 'head', ...dropTarget(workspace) },
            h('button', {
              type: 'button', className: 'wg-ws-toggle', 'aria-expanded': search.active ? undefined : !workspaceCollapsed,
              ...projectMenu?.trigger(),
              title: workspace.title,
              onClick: search.active ? projectMenu?.open : () => toggleCollapsed(`workspace:${workspace.workspaceId}`),
            },
              search.active ? null : h('span', { className: `wg-chevron${workspaceCollapsed ? '' : ' wg-open'}` }, h(Glyph, { name: 'chevron', size: 12 })),
              h('span', { className: 'wg-ws-name' }, workspace.title),
              h('span', { className: 'wg-ws-count' }, String(total))),
            projectMenu && newButton(workspace),
            workspace.unaccounted ? null : h('button', {
              type: 'button', className: 'wg-icon-button', title: t('view.newGroupAria', { name: workspace.title }),
              'data-wg-action': 'add', 'data-wg-id': workspace.workspaceId,
              'aria-label': t('view.newGroupAria', { name: workspace.title }), disabled: pending,
              onClick: () => beginCreateGroup(workspace.workspaceId),
            }, h(Glyph, { name: 'addFolder', size: 15 })), projectMenu?.button)
          const children = []
          if (editor?.workspaceId === workspace.workspaceId && editor.kind === 'project') {
            children.push(h('div', { key: 'project' }, renderEditor(t('menu.project'))))
          }
          if (editor?.workspaceId === workspace.workspaceId && ['remove', 'archiveAll'].includes(editor.kind)) {
            const remove = editor.kind === 'remove'
            children.push(h('div', { key: 'project-confirm', role: 'group', className: 'wg-confirm',
              onKeyDown: event => { if (event.key === 'Escape' && !pending) { event.stopPropagation(); cancelEditor() } },
            }, h('div', null, t(remove ? 'menu.confirm' : 'menu.archiveConfirm', { name: workspace.title })),
            h('button', { type: 'button', className: 'wg-text-button', ref: editorInput, disabled: pending, onClick: cancelEditor }, t('view.cancel')),
            h('button', { type: 'button', className: 'wg-text-button wg-danger', disabled: pending,
              onClick: () => perform(async () => {
                if (remove) await native.removeWorkspace(workspace.workspaceId)
                else await native.archiveAllSessions(workspace.workspaceId)
                setEditor(null)
              }),
            }, t(remove ? 'menu.remove' : 'menu.archiveAll'))))
          }
          if (creating) children.push(h('div', { key: 'create-editor', className: 'wg-group' }, h('div', { className: 'wg-group-head' }, renderEditor(t('view.newGroupPlaceholder')))))
          if (!workspaceCollapsed) {
            for (const group of workspace.groups) {
              const groupCollapsed = !search.active && collapsed.has(`group:${group.id}`)
              const folderMenu = menuFor(workspace, group)
              const renaming = editor && editor.kind === 'rename' && editor.groupId === group.id
              const deleting = editor?.kind === 'delete' && editor.groupId === group.id
              const header = renaming
                ? h('div', { className: 'wg-group-head', key: 'edit' }, renderEditor(t('view.newGroupPlaceholder')))
                : h('div', { className: 'wg-group-head', key: 'head' },
                  h('button', {
                    type: 'button', className: 'wg-group-toggle', 'aria-expanded': search.active ? undefined : !groupCollapsed,
                    ...dragSource(workspace, { kind: 'folder', groupId: group.id }),
                    title: search.active ? t('menu.more', { name: group.title }) : t('view.dragHint', { name: group.title }),
                    'aria-keyshortcuts': search.active ? undefined : 'Alt+ArrowUp Alt+ArrowDown',
                    ...folderMenu.trigger({ onKeyDown: event => {
                      if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key) || editor || search.active) return
                      event.preventDefault()
                      event.stopPropagation()
                      const up = event.key === 'ArrowUp'
                      const target = workspace.groups[workspace.groups.indexOf(group) + (up ? -1 : 1)]
                      if (target) applyMutation({ action: 'reorderGroup', groupId: group.id, targetId: target.id, position: up ? 'before' : 'after' }, 'view.reordered')
                    } }),
                    onClick: search.active ? folderMenu.open : () => toggleCollapsed(`group:${group.id}`),
                  },
                    search.active ? null : h('span', { className: `wg-chevron${groupCollapsed ? '' : ' wg-open'}` }, h(Glyph, { name: 'chevron', size: 12 })),
                    h(Glyph, { name: 'groups', size: 15 }),
                    h('span', { className: 'wg-group-title' }, group.title),
                    h('span', { className: 'wg-group-count' }, group.empty ? '0' : String(group.rows.length))),
                  h('span', { className: 'wg-group-actions' }, newButton(workspace, group), folderMenu.button))
              const rows = []
              if (deleting) rows.push(h('div', {
                key: 'confirm', className: 'wg-confirm', role: 'group', 'aria-label': t('view.deleteAria', { name: group.title }),
                onKeyDown: event => { if (event.key === 'Escape' && !pending) { event.stopPropagation(); cancelEditor() } },
              }, h('div', null, t('view.confirm', { name: group.title })),
              h('button', { ref: editorInput, type: 'button', className: 'wg-text-button', disabled: pending, onClick: cancelEditor }, t('view.cancel')),
              h('button', { type: 'button', className: 'wg-text-button wg-danger', disabled: pending,
                onClick: () => applyMutation({ action: 'deleteGroup', groupId: group.id }, 'view.deleted', { action: 'add', id: workspace.workspaceId }, editor.revision),
              }, t('view.delete'))))
              if (!groupCollapsed && !renaming) {
                if (group.empty) rows.push(h('div', { key: 'empty', className: 'wg-empty-group' }, t('view.groupEmpty')))
                else {
                  rows.push(renderLevel(workspace, group))
                }
              }
              children.push(h('div', { key: group.id, className: 'wg-group', 'data-work-group': group.id, ...dropTarget(workspace, group.id) }, header, rows))
            }
            if (workspace.ungrouped.length > 0) {
              children.push(renderLevel(workspace, null))
            }
            if (total === 0 && !creating) children.push(h('div', { key: 'none', className: 'wg-empty' }, t('view.noSessions')))
          }
          content.push(h('section', { key: workspace.workspaceId || '__other__', className: 'wg-workspace', 'data-work-group-workspace': workspace.workspaceId }, heading, children))
        }
        if (model.archivedCount > 0) content.push(h('div', { key: 'archived-hint', className: 'wg-hint' }, t('view.archivedHint', { n: model.archivedCount })))
      }

      return h('section', { className: 'wg-root wg-wide', 'aria-label': t('view.title'), 'data-work-groups-view': 'groups' },
        rootTarget ? h('div', { className: 'wg-drop-root', ...dropTarget(rootTarget) }, t('view.dropRoot')) : h('div', { className: 'wg-toolbar' },
          h('div', { className: 'wg-toolbar-title' },
            h(Glyph, { name: 'groups', size: 15 }),
            h('span', null, t('view.title')),
            model.groupCount > 0 ? h('span', { className: 'wg-count' }, String(model.groupCount)) : null),
          h('button', {
            type: 'button', className: 'wg-link-button', title: t('view.switchToNativeHint'),
            onClick: () => { if (typeof props.switchToNative === 'function') props.switchToNative() },
          }, t('view.switchToNative'))),
        search.control,
        notice ? h('div', { className: `wg-banner ${notice.tone === 'error' ? 'wg-error' : 'wg-info'}`, role: notice.tone === 'error' ? 'alert' : 'status' }, notice.text) : null,
        h('div', { className: 'wg-scroll', ref: scroller ? scroller.bindScrollerRef : undefined }, content))
    }

    return {
      inject: ['slots', 'sessions', 'locale', 'uiWorkspace', 'contextMenus', 'workspaces'],
      __testing: {
        limitsFor, buildWorkGroupModel, filterFolderModel, createNativeActions, statusOf, relativeTimeLabel, currentRowSessionId,
        createViewModeStore, loadCollapsed, saveCollapsed, splitContinuationTitle, DICTS,
      },
      apply(ctx) {
        const viewMode = createViewModeStore()
        const native = createNativeActions(ctx)
        const labelText = key => {
          try { return ctx.locale.bind(NS)(key) } catch { return fallbackTranslate(key) }
        }
        ctx.effect(() => ctx.locale.register(NS, DICTS), 'handoff-cn: work-group dictionaries')
        ctx.effect(() => installStyles(), 'handoff-cn: work-group styles')

        const runHandoff = sessionId => ctx.sessions.using(sessionId, { source: 'handoff-cn' }, async reference => {
          const result = await reference.binding.session.command('/handoff')
          if (result && result.ok === false) console.warn('handoff-cn: command refused', result)
          return result
        })
        ctx.effect(
          () => ctx.slots.inject('conversation.input.right', () => ctx.slots.register(
            {
              name: 'conversation.input.right',
              id: 'handoff-cn.hint',
              order: 950,
              inject: () => ({ runHandoff }),
            },
            HandoffHint,
          )),
          'handoff-cn: composer hint',
        )

        // A permanent additive footer action works in both views, including the
        // collapsed rail, so returning from the native browser is discoverable.
        ctx.effect(
          () => ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register(
            {
              name: 'sidebar.footer.action',
              id: 'handoff-cn.work-group-toggle',
              order: 100,
              locale: NS,
              label: () => labelText(viewMode.getSnapshot() === VIEW_GROUPS ? 'view.switchToNative' : 'view.switchToGroups'),
              inject: () => ({ viewMode }),
            },
            ViewModeToggle,
          )),
          'handoff-cn: work-group view switch',
        )

        // Shadow the native browsing region only while groups are selected.
        // Disposing this occupant returns ui-workspace's untouched browser.
        ctx.effect(() => ctx.slots.inject('sidebar.workspaces', () => {
          let disposeRegistration
          const sync = () => {
            if (viewMode.getSnapshot() === VIEW_GROUPS) {
              if (!disposeRegistration) {
                disposeRegistration = ctx.slots.register({
                  name: 'sidebar.workspaces',
                  priority: -1,
                  locale: NS,
                  inject: () => ({
                    native, menus: ctx.contextMenus,
                    openSession: sessionId => {
                      try { ctx.uiWorkspace.openSession(sessionId) } catch (error) { console.warn('handoff-cn: open session failed', error) }
                    },
                    switchToNative: () => viewMode.set(VIEW_NATIVE),
                  }),
                }, WorkGroupsBrowser)
              }
            } else if (disposeRegistration) {
              const dispose = disposeRegistration
              disposeRegistration = undefined
              dispose()
            }
          }
          const unsubscribe = viewMode.subscribe(sync)
          sync()
          return () => {
            unsubscribe()
            if (disposeRegistration) {
              const dispose = disposeRegistration
              disposeRegistration = undefined
              dispose()
            }
          }
        }), 'handoff-cn: grouped sidebar browser')
      },
    }
  },
})
