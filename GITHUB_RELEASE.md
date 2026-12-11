# Antigravity Dashboard v1.0.30

## v1.0.30 更新内容

- **修复 v1.0.20–v1.0.28 用户无法升级的阻塞问题（[#287](https://github.com/wycocoyu/agy-context-dashboard/issues/287)、[#288](https://github.com/wycocoyu/agy-context-dashboard/pull/288)）**：v1.0.20–v1.0.28 内嵌的不可变旧更新器仍按冻结清单要求已被移除的 `skills/agy-handoff/SKILL.md`，导致完整未损坏的 v1.0.29 包被拒绝为「未通过安装包校验」。本版发布 ZIP 携带该路径的零字节兼容条目（无 front matter、无指令、无运行时代码，beta 专属的 handoff 技能不会回归），当前及后续更新器也不再要求可选 `skills/` 文件。**卡在 v1.0.20–v1.0.28 的用户在本版成为最新 Release 后即可正常更新。**
- **双半环额度指示器与 Claude 橙色强调（[#289](https://github.com/wycocoyu/agy-context-dashboard/pull/289)，感谢 [@nishuod](https://github.com/nishuod)）**：当激活额度组同时具备 `5h` 与 `weekly` 窗口时，单环升级为 GPT 风格的分体双半环——上半弧（`∩`）表示 5 小时额度、下半弧（`∪`）表示周额度，各自独立呈现正常/警告/危险/未知等级并隐藏零填充弧；仅有周额度的组自动回退完整单环。Claude 额度组现使用赭石橙强调色（深色 `#e07a5f` / 浅色 `#c65d3b`）渲染额度环、`#quota-card` 焦点圆点与进度轨道及侧边面板额度区，同时保留用户自定义 `barColors.quota` 覆盖与危急红色警告态。另修复了隐藏的左挂载圆环仍占用输入框 flex 空隙的问题。
- **新增 `quotaMount` 偏好——左挂载改为可选项（[#290](https://github.com/wycocoyu/agy-context-dashboard/pull/290)）**：新增经验证的持久化设置（`"bar"` / `"left"`），在内嵌 Settings 对话框与原生宿主 Settings 页均可切换，覆盖全部 12 种语言。默认 `"bar"` 保持额度环与文字位于原右侧状态条位置；显式选择 `"left"` 则将紧凑双半环挂载到输入框操作行左缘并隐藏右侧重复 chip。两种模式均支持不刷新会话的热切换，额度卡锚定到实际可见的触发器，缺失或损坏的存量值回退 `"bar"`。

## 安装与升级

- **桌面端扩展包**：将 `antigrative-dashboard-1.0.30.zip` 解压到 `~/.gemini/config/plugins/` 之外的独立目录，运行 `python3 manage.py install`（Windows 用 `python manage.py install` 或 `./install.ps1`；已安装用户也可直接在面板点击「检查更新」，详情见 [README.md](README.md)）。
- **IDE 扩展包**：下载 `antigrative-dashboard-ide-1.0.30.vsix`，在 IDE 扩展视图选择「从 VSIX 安装」。
- **CLI 状态栏**：运行 `python3 manage.py install-cli`（或 `python3 manage.py install --with-cli`）。

---

## What changed in v1.0.30

- **Restore upgrades for users stuck on v1.0.20–v1.0.28 ([#287](https://github.com/wycocoyu/agy-context-dashboard/issues/287), [#288](https://github.com/wycocoyu/agy-context-dashboard/pull/288))**: The immutable legacy updater embedded in v1.0.20–v1.0.28 rejected the intact v1.0.29 package as `Incomplete App runtime` because its frozen file list still required the removed `skills/agy-handoff/SKILL.md`. Release ZIPs now carry a zero-byte compatibility entry at that path (no front matter, instructions, or runtime code — the beta-only handoff skill is not restored), and current/future updaters no longer treat optional `skills/` files as required package identity. **Users blocked on v1.0.20–v1.0.28 can update normally again once this release becomes the latest.**
- **Dual-half-ring quota indicator & Claude orange accent ([#289](https://github.com/wycocoyu/agy-context-dashboard/pull/289), thanks [@nishuod](https://github.com/nishuod))**: The single-window quota ring becomes a GPT-style split dual-half-ring whenever the active group provides both `5h` and `weekly` windows — upper half-arc (`∩`) for the 5-hour quota, lower half-arc (`∪`) for the weekly quota, each with independent ok/warn/danger/unknown severity; weekly-only groups fall back to the full single-circle ring. Claude quota groups now use a terracotta orange accent (`#e07a5f` dark / `#c65d3b` light) across the ring, `#quota-card` spotlight and progress tracks, and side panel quota surfaces, while explicit user `barColors.quota` overrides and critical-red alert states are preserved. Also fixed the hidden left mount still occupying composer flex space.
- **`quotaMount` preference — left-mounted ring is now opt-in ([#290](https://github.com/wycocoyu/agy-context-dashboard/pull/290))**: Added a validated persisted setting (`"bar"` / `"left"`) exposed in both the inline Settings dialog and the native host Settings page across all 12 languages. The default `"bar"` keeps the quota ring + text in the original right-side status bar position; explicit `"left"` mounts the compact dual-half-ring at the composer input row's left edge and hides the duplicate in-bar chip. Both modes hot-switch live without reloading the conversation, the quota card anchors to whichever trigger is visible, and missing or corrupt stored values fall back to `"bar"`.

## Install or update

- **Desktop App bundle**: Extract `antigrative-dashboard-1.0.30.zip` to a standalone folder outside `~/.gemini/config/plugins/` and run `python3 manage.py install` (`python manage.py install` or `./install.ps1` on Windows, or use **Check for updates** in the panel; see [README.en.md](README.en.md)).
- **IDE extension**: Download `antigrative-dashboard-ide-1.0.30.vsix` and choose **Install from VSIX…** in the IDE Extensions view.
- **CLI status line**: Run `python3 manage.py install-cli` (or `python3 manage.py install --with-cli`).
