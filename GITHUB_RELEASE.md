# Antigravity Dashboard v1.0.38

## v1.0.38 更新内容（含未公开发布的 v1.0.35 – v1.0.37 全部变更）

- **内嵌 `Token · Cache` 悬浮卡片新增预估费用展示与独立开关（[#374](https://github.com/wycocoyu/agy-context-dashboard/pull/374)、[#377](https://github.com/wycocoyu/agy-context-dashboard/pull/377)）**：有计价请求时在内嵌 `Token · Cache` 悬浮卡片直接显示当前会话的预估费用（`$X.XX (估算)`，附非官方账单提示），并新增默认开启的 `estimatedCost` 设置开关，覆盖全部 12 种语言。
- **原生右键菜单补丁支持宿主升级后自动自愈，并补齐 Antigravity 2.42.0 词条（[#375](https://github.com/wycocoyu/agy-context-dashboard/issues/375)、[#376](https://github.com/wycocoyu/agy-context-dashboard/pull/376)）**：补齐 10 个 Antigravity 2.42.0 会话右键与子菜单漏翻词条（词库达 4,175 条）；记录 `hostMenuPatchDesired` 意图并在 sidecar 启动时自动重装被宿主更新覆盖的补丁，同时将「右键菜单汉化」归入汉化设置分组并增加告警态提示。
- **Gemini 新命名定价适配 + Helium 加入 + 官方价目表安全同步（[#352](https://github.com/wycocoyu/agy-context-dashboard/pull/352)、[#359](https://github.com/wycocoyu/agy-context-dashboard/pull/359)，感谢 [@cheng-zongkai](https://github.com/cheng-zongkai)）**：估算成本定价兼容改名后的 Gemini 标签（`Neon` / `Carbon` / `Hydrogen` / `Argon`），新增 `Gemini Helium` 费率与匿名 HTTPS 官方价目表安全同步。
- **Swarm 面板外框汉化与实验性原生简体中文开关（[#350](https://github.com/wycocoyu/agy-context-dashboard/issues/350)、[#353](https://github.com/wycocoyu/agy-context-dashboard/issues/353)、[#355](https://github.com/wycocoyu/agy-context-dashboard/pull/355)、[#360](https://github.com/wycocoyu/agy-context-dashboard/issues/360)、[#362](https://github.com/wycocoyu/agy-context-dashboard/pull/362)、[#369](https://github.com/wycocoyu/agy-context-dashboard/pull/369)）**：支持 Swarm 侧边栏外框独立汉化与热更新，并新增可选实验开关启用 Antigravity 内置简体中文语言包。
- **额度耗尽预测默认开启 + 联动重置时间双 Tab + 发版 UI 断言修复（[#365](https://github.com/wycocoyu/agy-context-dashboard/pull/365)、[#370](https://github.com/wycocoyu/agy-context-dashboard/pull/370)、[#371](https://github.com/wycocoyu/agy-context-dashboard/pull/371)）**：`quotaForecast` 改为默认开启，重置时间改为联动双 Tab 并去掉 `UTC+8` 与重复倒计时，同时修正 `check-context-composition-ui.mjs` 遗留断言以通过三平台发版校验。

## 安装与升级

- **桌面端扩展包**：将 `antigrative-dashboard-1.0.38.zip` 解压到 `~/.gemini/config/plugins/` 之外的独立目录，运行 `python3 manage.py install`（Windows 用 `python manage.py install` 或 `./install.ps1`，已安装用户也可直接在面板点击「检查更新」，详情见 [README.md](README.md)）。
- **IDE 扩展包**：下载 `antigrative-dashboard-ide-1.0.38.vsix`，在 IDE 扩展视图选择「从 VSIX 安装」。
- **CLI 状态栏**：运行 `python3 manage.py install-cli`（或 `python3 manage.py install --with-cli`）。
- **右键菜单汉化（可选）**：安装后在设置页点击安装或运行 `python3 manage.py host-menu-patch --apply`（macOS 需终端有 App 管理权限，宿主更新后 sidecar 会尝试自动重装，完全重启 Antigravity 后生效）。

---

## What changed in v1.0.38 (includes unpublished v1.0.35 – v1.0.37)

- **Estimated cost row and preference toggle in the inline `Token · Cache` card ([#374](https://github.com/wycocoyu/agy-context-dashboard/pull/374), [#377](https://github.com/wycocoyu/agy-context-dashboard/pull/377))**: Shows the session's estimated USD cost (`$X.XX (Estimated)`) directly inside the inline `Token · Cache` hover card when priced requests exist, paired with a default-on `estimatedCost` toggle across all 12 locales.
- **Auto-reapply native context-menu patch after host updates & Antigravity 2.42.0 labels ([#375](https://github.com/wycocoyu/agy-context-dashboard/issues/375), [#376](https://github.com/wycocoyu/agy-context-dashboard/pull/376))**: Adds 10 missing Antigravity 2.42.0 conversation context/submenu labels (4,175 entries total), persists `hostMenuPatchDesired` for boot-time auto-heal after host updates, and groups `menuPatch` inside the localization settings section.
- **Renamed Gemini pricing labels, Gemini Helium, and safe official pricing-catalog sync ([#352](https://github.com/wycocoyu/agy-context-dashboard/pull/352), [#359](https://github.com/wycocoyu/agy-context-dashboard/pull/359), thanks [@cheng-zongkai](https://github.com/cheng-zongkai))**: Matches renamed Gemini codenames (`Neon` / `Carbon` / `Hydrogen` / `Argon`), adds `Gemini Helium`, and syncs the official anonymous HTTPS pricing catalog fail-closed.
- **Swarm board chrome localization & experimental native Simplified Chinese toggle ([#350](https://github.com/wycocoyu/agy-context-dashboard/issues/350), [#353](https://github.com/wycocoyu/agy-context-dashboard/issues/353), [#355](https://github.com/wycocoyu/agy-context-dashboard/pull/355), [#360](https://github.com/wycocoyu/agy-context-dashboard/issues/360), [#362](https://github.com/wycocoyu/agy-context-dashboard/pull/362), [#369](https://github.com/wycocoyu/agy-context-dashboard/pull/369))**: Adds independent Swarm chrome localization with hot-replaced bootstrap and an opt-in experimental toggle for Antigravity's built-in Simplified Chinese catalog.
- **Default-on quota forecast, linked reset-time tabs & release UI assertion fix ([#365](https://github.com/wycocoyu/agy-context-dashboard/pull/365), [#370](https://github.com/wycocoyu/agy-context-dashboard/pull/370), [#371](https://github.com/wycocoyu/agy-context-dashboard/pull/371))**: Enables `quotaForecast` by default, streamlines reset-time controls without `UTC+8` or duplicate countdowns, and updates the stale `check-context-composition-ui.mjs` assertion so the cross-platform release matrix passes.

## Install or update

- **Desktop App bundle**: Extract `antigrative-dashboard-1.0.38.zip` to a standalone folder outside `~/.gemini/config/plugins/` and run `python3 manage.py install` (`python manage.py install` or `./install.ps1` on Windows, or use **Check for updates** in the panel; see [README.en.md](README.en.md)).
- **IDE extension**: Download `antigrative-dashboard-ide-1.0.38.vsix` and choose **Install from VSIX…** in the IDE Extensions view.
- **CLI status line**: Run `python3 manage.py install-cli` (or `python3 manage.py install --with-cli`).
- **Context-menu localization (optional)**: Install from settings or run `python3 manage.py host-menu-patch --apply` (on macOS the terminal needs App Management permission; after host updates the sidecar attempts to re-apply automatically, taking effect after a full relaunch).
