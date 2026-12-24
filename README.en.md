# Handoff CN

[简体中文](README.md) · **English**

[![Version](https://img.shields.io/github/v/tag/airsasiu/dsh-handoff-cn?label=version&color=2563eb)](https://github.com/airsasiu/dsh-handoff-cn/tags)
![Tested with DSH](https://img.shields.io/badge/DSH-0.3.0--rc.5-475569)
[![License: MIT](https://img.shields.io/badge/license-MIT-16835d)](LICENSE)

**Continue a long DeepSeek Harness conversation in a fresh session.** Type `/handoff` to create a local brief and a new session in the same workspace. The new session is asked to summarize the goal, current status and next step, then wait for your confirmation.

The brief and opening instructions are **in Chinese**, even when you read this English guide. Handoff CN is an unofficial plugin.

[Download ZIP](https://github.com/airsasiu/dsh-handoff-cn/archive/refs/heads/main.zip) · [Detailed guide (Chinese)](docs/guide.md) · [Report an issue](https://github.com/airsasiu/dsh-handoff-cn/issues)

## How it works

Suppose you have agreed on an outline in `Documentation` and want to start writing in a fresh context. Run `/handoff`, choose a mode, then open `Documentation Sprint 1` in the sidebar. The original session stays open. The next handoff creates `Documentation Sprint 2`.

| Feature | Behavior |
| --- | --- |
| Brief | Traces the original goal and includes recent requests and replies, not full tool logs. |
| Preflight | Checks project documents, keeps the current model and offers available agent modes. |
| Folders | Groups related sessions automatically. Drag sessions between folders without changing their handoff history. |
| Sidebar | Search titles, message text and folder names. Expand beyond five sessions per level or switch back to the native list. |
| Context reminder | Prompts you as context usage grows. It never starts a handoff automatically. |

## Install

Tested on **Windows with DSH 0.3.0-rc.5**. Other versions are unverified. No build or manual npm install is required.

1. Extract the [ZIP](https://github.com/airsasiu/dsh-handoff-cn/archive/refs/heads/main.zip) to a permanent folder or clone the repository:

   ```sh
   git clone https://github.com/airsasiu/dsh-handoff-cn.git
   ```

2. Find the folder containing both `package.json` and `cordis.patch.yml`. Replace the example path below with its **absolute path** and send this request in DSH:

   ```text
   Use plugin_manager install_bundle to install @local/dsh-handoff-cn from D:\Plugins\dsh-handoff-cn-main. Verify activation and tell me whether a restart is needed.
   ```

3. Review the path and approve the installation. **Keep the folder in place** because DSH links to it. Look for the view switch at the bottom of the sidebar and try `/handoff` in a test session.

If `AGENTS.md` or `PROJECT_STATE.md` is missing, choose **仍然交接** (continue anyway). Only the optional document setup flow requires the separate `project-init` skill.

## Troubleshooting: Failed to load plugins

If several plugins report `missed the module table`, a required browser module was unavailable at startup. DSH supplies React and its built-in client modules. **Do not install a second React or copy internal DSH packages into this plugin.**

1. Save your work, fully quit and restart DSH, then reload the browser page if applicable. Note the first error and affected plugins.
2. If Plugin Manager is accessible, disable only `@local/dsh-handoff-cn` and restart. If that helps, re-enable it to check whether the error returns. Keep your profile and session data intact.
3. If startup still fails or the UI is unavailable, report the exact DSH version, Desktop or Web, OS, installation source and first error. Redact paths, session content and credentials.

## Data and privacy

Briefs in `.dsh/handoff/` contain conversation excerpts and local paths. The new session is instructed to read the brief. Add `.dsh/handoff/` to each project's `.gitignore` and never post unsanitized briefs or logs in public issues.

Folder assignments live in `DSH_HOME/handoff-cn/work-groups.json`. Deleting a folder returns its sessions to the workspace root without deleting them.

## Update or uninstall

- **Update:** Run `git pull --ff-only` in the checkout or replace the plugin files in place with a fresh ZIP. Ask DSH to re-enable `handoff-cn` via `plugin_manager` and verify activation.
- **Uninstall:** Ask DSH to remove `@local/dsh-handoff-cn` before deleting the linked directory.

## Contributing

Include OS, DSH and plugin versions, reproduction steps and expected behavior in [issues](https://github.com/airsasiu/dsh-handoff-cn/issues). Run the five offline checks from the repository root with Node.js 24 before submitting a pull request. For UI changes, describe what you tested in DSH.

```sh
node scripts/test-handoff.mjs
node scripts/test-work-groups.mjs
node scripts/test-client.mjs
node scripts/test-search.mjs
node scripts/test-actions.mjs
```

## License and credits

[MIT](LICENSE) © 2026 airsasiu. Inspired by `@lukstei/dsh-session-handoff`. This independent implementation requires neither that plugin nor a separate tabs plugin.
