# Handoff CN

**简体中文** · [English](README.en.md)

[![Version](https://img.shields.io/github/v/tag/airsasiu/dsh-handoff-cn?label=version&color=2563eb)](https://github.com/airsasiu/dsh-handoff-cn/tags)
![Tested with DSH](https://img.shields.io/badge/DSH-0.4.0--rc.2-475569)
[![License: MIT](https://img.shields.io/badge/license-MIT-16835d)](LICENSE)

**DeepSeek Harness 的中文会话交接与文件夹插件** · Chinese session handoff and folder management for DeepSeek Harness.

在长对话里输入 `/handoff`，把目标、近期进展和关键回复整理成中文简报，交给同一工作区的新会话。新会话先说明它理解的**目标、现状和下一步**，等你确认后再继续。

[下载 ZIP](https://github.com/airsasiu/dsh-handoff-cn/archive/refs/heads/main.zip) · [使用与开发指南](docs/guide.md) · [反馈问题](https://github.com/airsasiu/dsh-handoff-cn/issues)

## 一次交接是什么样的？

假设你刚在「文档改版」里定下目录结构，准备开一个干净的会话逐章修改。输入 `/handoff`，选择新会话的模式（也可以预先在「设置 → 会话交接」里选好），再从侧栏打开「文档改版 Sprint 1」。

> **目标：** 按新目录重写入门教程，让读者能跑通第一个示例。
>
> **现状：** 目录已确认，示例代码尚未验证。
>
> **下一步：** 先运行示例，确认输出后再改第一章。是否继续？

这是示例回复。插件保留原会话，不会自动关闭或切换标签页。再次交接时，标题会递增为 `Sprint 2`。

| 功能 | 实际行为 |
| --- | --- |
| 中文简报 | 沿交接链回溯最初目标，摘录近期请求和回复，不复制整段工具日志。 |
| 交接前检查 | 检查项目文档，沿用当前模型，可选择标准、创造或其他可用模式。 |
| 交接设置 | 在「设置 → 会话交接」预先选好新会话模式、权限（默认继承来源会话，包括自动审查）和缺少项目文档时的处理，不必每次点选。 |
| 会话文件夹 | 交接链默认归入同一文件夹；可拖拽整理，移动不改变交接来源。 |
| 侧栏搜索 | 查标题、正文和文件夹名；同层默认显示 5 个会话，支持展开和切回原生列表。 |
| 长对话提醒 | 根据上下文用量显示交接提示，是否交接由你决定。 |

## 安装

非官方本地插件，已在 **Windows · DSH 0.4.0-rc.2** 上使用。其他版本尚未验证。无需编译；安装时只需安装一个运行时依赖（`@deepseek-ai/schemastery`，DSH 插件设置使用的 schema 库）。

1. [下载并解压 ZIP](https://github.com/airsasiu/dsh-handoff-cn/archive/refs/heads/main.zip)，或使用 Git：

   ```sh
   git clone https://github.com/airsasiu/dsh-handoff-cn.git
   ```

2. 找到直接包含 `package.json` 和 `cordis.patch.yml` 的目录，安装运行时依赖（任选其一；仓库已带 `pnpm-lock.yaml` 和针对 Windows 的 `.npmrc`）：

   ```sh
   pnpm install
   # 或：npm install
   ```

   然后将下方示例路径替换为你的**绝对路径**，发送到 DSH 对话：

   ```text
   请用 plugin_manager 的 install_bundle 从本地目录 D:\Plugins\dsh-handoff-cn-main 安装 @local/dsh-handoff-cn，检查插件是否已生效，并告诉我是否需要重启。
   ```

3. 核对路径并批准安装。DSH 会链接到该目录，**安装后请保留它和其中的 `node_modules`**。确认侧栏底部出现视图切换入口，再用测试会话试一次 `/handoff`。

如果提示缺少 `AGENTS.md` 或 `PROJECT_STATE.md`，可选择「仍然交接」。只有「先补齐项目文档」流程需要单独安装的 `project-init` 技能。

## 启动报错：Failed to load plugins

如果多个插件同时报 `missed the module table`，表示客户端加载时找不到所需模块。DSH 提供共享的 React 和内置客户端模块，**不要在插件目录安装 React 或复制 DSH 内置包**。

1. 保存工作，完全退出并重新启动 DSH；浏览器用户重新加载页面。记录第一条错误和失败的插件名。
2. 如果能打开插件管理器，单独停用 `@local/dsh-handoff-cn` 后重启对比。若恢复正常，再单独启用它，确认能否复现。不要删除配置或会话数据。
3. 如果无法进入界面或仍然报错，请提供 DSH 完整版本、桌面版或 Web、操作系统、安装来源和脱敏后的首条启动错误。不要公开个人路径、会话内容或凭据。

## 数据与隐私

交接简报写入当前工作区的 `.dsh/handoff/`，包含对话原文节选和本地路径，新会话会按提示读取它。**建议在使用插件的每个项目中将 `.dsh/handoff/` 加入 `.gitignore`**。请勿把未经脱敏的简报或日志贴到公开 Issue。

文件夹归属保存在 `DSH_HOME/handoff-cn/work-groups.json`。删除文件夹会把会话移回项目根目录，不会删除会话。

交接设置保存在 DSH 自己的用户设置文档中本插件的 `handoff-cn` 命名空间（即该插件行的 Config）。它只包含模式 ID、权限预设名、文档处理策略这类偏好，不含对话内容或密钥；在「设置 → 会话交接」里的修改即时保存，从下一次 `/handoff` 开始生效，不会改动已有会话的权限。

## 交接设置（设置 → 会话交接）

打开 DSH 的系统设置，在左侧选择 **会话交接**。三项偏好都可以提前选好；修改立即保存，未设置时保持原有交互：

| 偏好 | 默认 | 可选值 |
| --- | --- | --- |
| 新会话模式 | 每次交接时询问 | 继承来源会话当前模式；或固定使用某个可用模式（不再弹模式卡片） |
| 新会话权限 | 继承来源会话当前权限 | 固定使用某个可用权限预设，例如「自动审查」「工作区内修改」「仅可查看」「完全权限」 |
| 缺少项目文档时 | 每次交接时询问 | 先补齐项目文档；仍然交接；取消交接（文档齐全时不受影响） |

- **权限继承**：新会话创建后、首条交接消息排队前，插件读取来源会话当前生效的权限预设并通过 DSH 的权限服务应用到新会话。来源会话用 `/permission` 切到「自动审查」后，默认设置下后续交接也会自动采用「自动审查」。来源是单独的沙箱/审批自定义组合（无法对应某个命名预设）时不会猜测，新会话保留 DSH 默认权限并在交接结果里提示。
- **风险确认**：在设置中把固定权限选为「自动审查」或「完全权限」前，页面会像 DSH 自带的权限选择器一样要求勾选风险确认；取消不会保存。进入“固定使用”时不会自动选中有风险的权限，优先保留已选的安全权限或「工作区内修改」。
- **失败不阻断交接**：权限预设暂时不可用、自动审查未通过准入或权限服务缺失时，新会话仍会创建并排队简报，但保留 DSH 默认权限，并在 `/handoff` 的结果里写明原因。可用 `/permission` 手动调整。
- **模式失效**：固定模式的预设如果被卸载或不可用，交接会报错并提示到设置里修改，不会悄悄改用别的模式。
- **存储与兼容**：这些字段是本插件 Config 的 `.volatile()` 字段，由 DSH 的 `settings.section` 设置页与 `configForms` 读写；设置值在 Host 端下一次 `/handoff` 时即时读取，无需重载插件。首次使用或字段缺失时回到上表的保守默认值。

## 更新与卸载

- **更新**：Git 用户在插件目录执行 `git pull --ff-only`；ZIP 用户用新版替换原目录中的插件文件。然后请 DSH 通过 `plugin_manager` 重新启用 `handoff-cn` 并验证。
- **卸载**：先请 DSH 移除 `@local/dsh-handoff-cn`，再自行处理本地插件目录。

## 参与开发

欢迎提交 [Issue](https://github.com/airsasiu/dsh-handoff-cn/issues) 或 Pull Request。反馈问题时请附操作系统、DSH 与插件版本、复现步骤和预期结果。提交改动前请先 `pnpm install`，再按[开发指南](docs/guide.md)运行七组离线测试；涉及界面的改动请注明实测范围。

## 许可与致谢

[MIT License](LICENSE) © 2026 airsasiu。交接流程的设计灵感来自 `@lukstei/dsh-session-handoff`。本插件独立实现，不依赖该插件或额外的标签页插件。
