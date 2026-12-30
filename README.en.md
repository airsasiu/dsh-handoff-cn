# Handoff CN

[简体中文](README.md) · **English**

[![Version](https://img.shields.io/github/v/tag/airsasiu/dsh-handoff-cn?label=version&color=2563eb)](https://github.com/airsasiu/dsh-handoff-cn/tags)
![Tested with DSH](https://img.shields.io/badge/DSH-0.4.0--rc.2-475569)
[![License: MIT](https://img.shields.io/badge/license-MIT-16835d)](LICENSE)

**Continue a long DeepSeek Harness conversation in a fresh session.** Type `/handoff` to create a local brief and a new session in the same workspace. The new session is asked to summarize the goal, current status and next step, then wait for your confirmation.

The brief and opening instructions are **in Chinese**, even when you read this English guide. Handoff CN is an unofficial plugin.

[Download ZIP](https://github.com/airsasiu/dsh-handoff-cn/archive/refs/heads/main.zip) · [Detailed guide (Chinese)](docs/guide.md) · [Report an issue](https://github.com/airsasiu/dsh-handoff-cn/issues)

## How it works

Suppose you have agreed on an outline in `Documentation` and want to start writing in a fresh context. Run `/handoff`, choose a mode (or preselect it under **Settings → Session handoff**), then open `Documentation Sprint 1` in the sidebar. The original session stays open. The next handoff creates `Documentation Sprint 2`.

| Feature | Behavior |
| --- | --- |
| Brief | Traces the original goal and includes recent requests and replies, not full tool logs. |
| Preflight | Checks project documents, keeps the current model and offers available agent modes. |
| Handoff settings | Preselect the new session's mode, permission (inherits the source by default, including Auto review) and missing-document behavior under **Settings → Session handoff**, so no card is needed each time. |
| Folders | Groups related sessions automatically. Drag sessions between folders without changing their handoff history. |
| Sidebar | Search titles, message text and folder names. Expand beyond five sessions per level or switch back to the native list. |
| Context reminder | Prompts you as context usage grows. It never starts a handoff automatically. |

## Install

Tested on **Windows with DSH 0.4.0-rc.2**. Other versions are unverified. No build is required; install one runtime dependency (`@deepseek-ai/schemastery`, DSH's schema library for plugin settings).

1. Extract the [ZIP](https://github.com/airsasiu/dsh-handoff-cn/archive/refs/heads/main.zip) to a permanent folder or clone the repository:

   ```sh
   git clone https://github.com/airsasiu/dsh-handoff-cn.git
   ```

2. Find the folder containing both `package.json` and `cordis.patch.yml` and install the runtime dependency (either command works; the repository ships a `pnpm-lock.yaml` and a Windows-oriented `.npmrc`):

   ```sh
   pnpm install
   # or: npm install
   ```

   Replace the example path below with its **absolute path** and send this request in DSH:

   ```text
   Use plugin_manager install_bundle to install @local/dsh-handoff-cn from D:\Plugins\dsh-handoff-cn-main. Verify activation and tell me whether a restart is needed.
   ```

3. Review the path and approve the installation. **Keep the folder and its `node_modules` in place** because DSH links to it. Look for the view switch at the bottom of the sidebar and try `/handoff` in a test session.

If `AGENTS.md` or `PROJECT_STATE.md` is missing, choose **仍然交接** (continue anyway). Only the optional document setup flow requires the separate `project-init` skill.

## Troubleshooting: Failed to load plugins

If several plugins report `missed the module table`, a required browser module was unavailable at startup. DSH supplies React and its built-in client modules. **Do not install a second React or copy internal DSH packages into this plugin.**

1. Save your work, fully quit and restart DSH, then reload the browser page if applicable. Note the first error and affected plugins.
2. If Plugin Manager is accessible, disable only `@local/dsh-handoff-cn` and restart. If that helps, re-enable it to check whether the error returns. Keep your profile and session data intact.
3. If startup still fails or the UI is unavailable, report the exact DSH version, Desktop or Web, OS, installation source and first error. Redact paths, session content and credentials.

## Data and privacy

Briefs in `.dsh/handoff/` contain conversation excerpts and local paths. The new session is instructed to read the brief. Add `.dsh/handoff/` to each project's `.gitignore` and never post unsanitized briefs or logs in public issues.

Folder assignments live in `DSH_HOME/handoff-cn/work-groups.json`. Deleting a folder returns its sessions to the workspace root without deleting them.

Handoff preferences live in DSH's own user-settings document under this plugin's `handoff-cn` namespace (its Config row). They only hold preference strings such as a mode ID, a permission preset name and a document policy, never conversation content or secrets. Changes made in **Settings → Session handoff** save immediately and apply from the next `/handoff`; existing sessions' permissions are never changed.

## Handoff settings (Settings → Session handoff)

Open DSH's system settings and choose **Session handoff** on the left. All three preferences can be chosen ahead of time, save immediately, and keep the original interactive behavior when unset:

| Preference | Default | Choices |
| --- | --- | --- |
| New session mode | Ask on every handoff | Inherit the source session's current mode; or fix one available mode (no mode card) |
| New session permission | Inherit the source session's current permission | Fix any available preset, such as **Auto review**, **Workspace Write**, **Read Only** or **Full access** |
| Missing project documents | Ask on every handoff | Fill in first; hand off anyway; cancel (irrelevant when both documents exist) |

- **Permission inheritance:** after creating the new session and before queueing its first handoff message, the plugin reads the source session's effective permission preset and applies it through DSH's permission service. If the source was switched to Auto review with `/permission`, later handoffs use Auto review too under the default setting. A source with a custom sandbox/approval combination that matches no named preset keeps DSH's default; the handoff result says so instead of guessing.
- **Risk acknowledgement:** before you can fix **Auto review** or **Full access** in these settings, the page requires the same kind of explicit acknowledgement as DSH's permission picker; cancelling saves nothing. Entering "always use this permission" never picks a risky preset silently: it keeps a safe saved choice or prefers Workspace Write.
- **Failures never drop the handoff:** if a permission preset is unavailable, Auto review fails its admission check or the permission service is absent, the session and brief are still created with DSH's default permission, and the `/handoff` result explains why. Use `/permission` to adjust it there.
- **Stale fixed mode:** if a fixed Agent preset was removed or is unavailable, handoff stops with guidance to update the setting instead of silently choosing another mode.
- **Storage and compatibility:** the fields are `.volatile()` fields of this plugin's Config, edited by the DSH `settings.section` page through `configForms`. The Host reads them live on the next `/handoff`, so no reload is needed. Missing or unrecognised values fall back to the conservative defaults above.

## Update or uninstall

- **Update:** Run `git pull --ff-only` in the checkout or replace the plugin files in place with a fresh ZIP. Ask DSH to re-enable `handoff-cn` via `plugin_manager` and verify activation.
- **Uninstall:** Ask DSH to remove `@local/dsh-handoff-cn` before deleting the linked directory.

## Contributing

Include OS, DSH and plugin versions, reproduction steps and expected behavior in [issues](https://github.com/airsasiu/dsh-handoff-cn/issues). Run `pnpm install` once, then the seven offline checks below from the repository root with Node.js 24 before submitting a pull request. For UI changes, describe what you tested in DSH.

```sh
node scripts/test-handoff.mjs
node scripts/test-work-groups.mjs
node scripts/test-client.mjs
node scripts/test-search.mjs
node scripts/test-actions.mjs
node scripts/test-settings.mjs
node scripts/test-settings-ui.mjs
```

## License and credits

[MIT](LICENSE) © 2026 airsasiu. Inspired by `@lukstei/dsh-session-handoff`. This independent implementation requires neither that plugin nor a separate tabs plugin.
