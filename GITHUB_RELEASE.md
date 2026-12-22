# Antigravity Dashboard v1.0.37

## v1.0.37 更新内容

- **内嵌 `Token · Cache` 悬浮卡片新增预估费用展示与独立开关（[#374](https://github.com/wycocoyu/agy-context-dashboard/pull/374)、[#377](https://github.com/wycocoyu/agy-context-dashboard/pull/377)）**：有计价请求时在内嵌 `Token · Cache` 悬浮卡片直接显示当前会话的预估费用（`$X.XX (估算)`，附非官方账单提示），并新增默认开启的 `estimatedCost` 设置开关，覆盖全部 12 种语言。
- **原生右键菜单补丁支持宿主升级后自动自愈，并补齐 Antigravity 2.42.0 词条（[#375](https://github.com/wycocoyu/agy-context-dashboard/issues/375)、[#376](https://github.com/wycocoyu/agy-context-dashboard/pull/376)）**：补齐 10 个 Antigravity 2.42.0 会话右键与子菜单漏翻词条（词库达 4,175 条）；记录 `hostMenuPatchDesired` 意图并在 sidecar 启动时自动重装被宿主更新覆盖的补丁（兼容老用户历史备份、绝不覆盖第三方工具、遇权限拦截透传手动命令），同时将「右键菜单汉化」归入汉化设置分组并增加告警态提示。

## 安装与升级

- **桌面端扩展包**：将 `antigrative-dashboard-1.0.37.zip` 解压到 `~/.gemini/config/plugins/` 之外的独立目录，运行 `python3 manage.py install`（Windows 用 `python manage.py install` 或 `./install.ps1`，已安装用户也可直接在面板点击「检查更新」，详情见 [README.md](README.md)）。
- **IDE 扩展包**：下载 `antigrative-dashboard-ide-1.0.37.vsix`，在 IDE 扩展视图选择「从 VSIX 安装」。
- **CLI 状态栏**：运行 `python3 manage.py install-cli`（或 `python3 manage.py install --with-cli`）。
- **右键菜单汉化（可选）**：安装后在设置页点击安装或运行 `python3 manage.py host-menu-patch --apply`（macOS 需终端有 App 管理权限，宿主更新后 sidecar 会尝试自动重装，完全重启 Antigravity 后生效）。

---

## What changed in v1.0.37

- **Estimated cost row and preference toggle in the inline `Token · Cache` card ([#374](https://github.com/wycocoyu/agy-context-dashboard/pull/374), [#377](https://github.com/wycocoyu/agy-context-dashboard/pull/377))**: Shows the session's estimated USD cost (`$X.XX (Estimated)`) directly inside the inline `Token · Cache` hover card when priced requests exist, paired with an `estimatedCost` On/Off toggle in settings (enabled by default across all 12 locales).
- **Auto-reapply native context-menu patch after host updates & Antigravity 2.42.0 labels ([#375](https://github.com/wycocoyu/agy-context-dashboard/issues/375), [#376](https://github.com/wycocoyu/agy-context-dashboard/pull/376))**: Adds 10 missing Antigravity 2.42.0 conversation context/submenu labels (4,175 entries total), persists `hostMenuPatchDesired` so sidecar boot automatically re-applies the patch after host updates overwrite `app.asar` (never touching foreign/unsupported builds and surfacing `eperm` manual commands), and moves the `menuPatch` row into the localization settings group with warning-state hints.

## Install or update

- **Desktop App bundle**: Extract `antigrative-dashboard-1.0.37.zip` to a standalone folder outside `~/.gemini/config/plugins/` and run `python3 manage.py install` (`python manage.py install` or `./install.ps1` on Windows, or use **Check for updates** in the panel; see [README.en.md](README.en.md)).
- **IDE extension**: Download `antigrative-dashboard-ide-1.0.37.vsix` and choose **Install from VSIX…** in the IDE Extensions view.
- **CLI status line**: Run `python3 manage.py install-cli` (or `python3 manage.py install --with-cli`).
- **Context-menu localization (optional)**: Install from settings or run `python3 manage.py host-menu-patch --apply` (on macOS the terminal needs App Management permission; after host updates the sidecar attempts to re-apply automatically, taking effect after a full relaunch).
