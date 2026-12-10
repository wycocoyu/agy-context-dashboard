# Antigravity Dashboard v1.0.29

## v1.0.29 更新内容

- **语言选择器 SVG 箭头旋转与下拉菜单打磨（[#282](https://github.com/wycocoyu/agy-context-dashboard/pull/282)）**：将共享语言选择器（`mountLanguagePicker`）中的 Unicode `⌄` / `⌃` 与 `✓` 升级为基于 `createElementNS` 的零 HTML 注入细线条 SVG（`12×12` 居中箭头支持 `0deg ↔ 180deg` 原地平滑旋转并遵循减弱动态，`13×13` 强调色对勾）；调整菜单行高与最大高度使桌面端 12 种语言一屏无多余滚动条，补齐 `color-scheme` 与主题暗色滚动条，并仅在键盘导航（`:focus-visible`）时显示焦点框。
- **安装脚本自动清理旧版本残留文件（[#283](https://github.com/wycocoyu/agy-context-dashboard/pull/283)）**：`manage.py install` 覆盖安装时自动清理源码中已移除的旧技能与脚本目录，同时严格保留 `.data`、`node_modules`、`data`、`history-v1`、`usage-v1`、`sdk` 与 `*.log` 等私有数据，且不穿透符号链接。
- **稳定版剥离仅限 Beta 的实验特性（[#275](https://github.com/wycocoyu/agy-context-dashboard/issues/275)、[#281](https://github.com/wycocoyu/agy-context-dashboard/pull/281)）**：将额度耗尽预测、移交新会话（Beta）与内置 `agy-handoff` 技能从稳定版 `dev`/`main` 中移除（仅保留在 `beta` 实验分支），重置倒计时、「剩余 / 已用」模式与周期时间基准线保持不变。
- **中文 Agent 仓库指南与 CI 文档过滤（[#279](https://github.com/wycocoyu/agy-context-dashboard/pull/279)）**：新增精简中文版 `AGENTS.md`，并让 CI 跳过仅修改 `README.zh-CN.md` 的触发。

## 安装与升级

- **桌面端扩展包**：将 `antigrative-dashboard-1.0.29.zip` 解压到 `~/.gemini/config/plugins/` 之外的独立目录，运行 `python3 manage.py install`（Windows 用 `python manage.py install` 或 `./install.ps1`；已安装用户也可直接在面板点击「检查更新」，详情见 [README.md](README.md)）。
- **IDE 扩展包**：下载 `antigrative-dashboard-ide-1.0.29.vsix`，在 IDE 扩展视图选择「从 VSIX 安装」。
- **CLI 状态栏**：运行 `python3 manage.py install-cli`（或 `python3 manage.py install --with-cli`）。

---

## What changed in v1.0.29

- **Language picker SVG chevron rotation & dropdown polish ([#282](https://github.com/wycocoyu/agy-context-dashboard/pull/282))**: Replaced the Unicode `⌄` / `⌃` caret and `✓` mark in `mountLanguagePicker` with zero-HTML-sink `createElementNS` SVGs (`12×12` chevron with centered `0deg ↔ 180deg` rotation and `prefers-reduced-motion` support, `13×13` accent checkmark), fitted all 12 languages on desktop without an unnecessary scrollbar, added `color-scheme` and theme-aware scrollbar colors, and scoped focus outlines to `:focus-visible`.
- **Installer prunes stale runtime files while preserving private data ([#283](https://github.com/wycocoyu/agy-context-dashboard/pull/283))**: `manage.py install` now removes files and directories deleted from the source tree (such as retired skills or scripts from older/beta installs) while preserving `.data`, `node_modules`, `data`, `history-v1`, `usage-v1`, `sdk`, and `*.log` without traversing symlinks.
- **Beta-only experiment cleanup ([#275](https://github.com/wycocoyu/agy-context-dashboard/issues/275), [#281](https://github.com/wycocoyu/agy-context-dashboard/pull/281))**: Removed the quota-exhaustion forecast, Handoff to New Session (Beta), and bundled `agy-handoff` skill from stable `dev`/`main` surfaces. Reset countdowns, Left/Used quota mode, and the in-track cycle pace marker remain unchanged.
- **Repository agent guide & CI docs filter ([#279](https://github.com/wycocoyu/agy-context-dashboard/pull/279))**: Added a concise Chinese `AGENTS.md` guide and skipped CI verification for `README.zh-CN.md`-only changes.

## Install or update

- **Desktop App bundle**: Extract `antigrative-dashboard-1.0.29.zip` to a standalone folder outside `~/.gemini/config/plugins/` and run `python3 manage.py install` (`python manage.py install` or `./install.ps1` on Windows, or use **Check for updates** in the panel; see [README.en.md](README.en.md)).
- **IDE extension**: Download `antigrative-dashboard-ide-1.0.29.vsix` and choose **Install from VSIX…** in the IDE Extensions view.
- **CLI status line**: Run `python3 manage.py install-cli` (or `python3 manage.py install --with-cli`).
