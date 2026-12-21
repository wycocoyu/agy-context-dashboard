# Antigravity Dashboard v1.0.36

## v1.0.36 更新内容（含未公开发布的 v1.0.35 全部变更）

- **Gemini 新命名定价适配 + Helium 加入 + 官方价目表安全同步（[#352](https://github.com/wycocoyu/agy-context-dashboard/pull/352)，感谢社区贡献者 [@cheng-zongkai](https://github.com/cheng-zongkai)）**：估算成本定价兼容改名后的 Gemini 标签（`Neon` / `Carbon` / `Hydrogen` / `Argon` 不论是否带 `4` 均能识别），并新增 `Gemini Helium` 费率与匿名 HTTPS 官方价目表安全同步（fail-closed 校验、原子缓存、24 小时限频、零凭据/零遥测）。
- **用量分析合并无版本 Gemini 代号并识别 Helium（[#359](https://github.com/wycocoyu/agy-context-dashboard/pull/359)）**：无版本号的 Gemini 代号归并到对应 Gemini 4 规范行，避免同一模型被拆成多行。
- **Swarm 面板外框汉化与独立开关（[#350](https://github.com/wycocoyu/agy-context-dashboard/issues/350)、[#357](https://github.com/wycocoyu/agy-context-dashboard/pull/357)、[#360](https://github.com/wycocoyu/agy-context-dashboard/issues/360)、[#362](https://github.com/wycocoyu/agy-context-dashboard/pull/362)）**：Swarm 侧边栏固定外框支持简体中文，代理发言与名册等动态内容保持零翻译保护；新增独立「Swarm 面板汉化」开关，且升级后已打开的 Swarm 面板原地热更新汉化。
- **实验性原生简体中文界面开关（[#353](https://github.com/wycocoyu/agy-context-dashboard/issues/353)、[#355](https://github.com/wycocoyu/agy-context-dashboard/pull/355)、[#369](https://github.com/wycocoyu/agy-context-dashboard/pull/369)）**：新增默认关闭的实验开关，通过用户级宿主存储启用 Antigravity 内置简体中文语言包，不改程序包或二进制，写入原子化并带时间戳备份与一键恢复，并修复 Windows 路径分隔符兼容问题。
- **额度耗尽预测恢复并默认开启（[#363](https://github.com/wycocoyu/agy-context-dashboard/issues/363)、[#365](https://github.com/wycocoyu/agy-context-dashboard/pull/365)、[#371](https://github.com/wycocoyu/agy-context-dashboard/pull/371)）**：`quotaForecast` 回到稳定版并改为默认开启（可在设置中手动关闭），按窗口平均消耗或当日活跃时长推算耗尽时间并展示消耗节奏徽标，覆盖 12 种语言。
- **额度重置时间改为联动双 Tab 并去掉 `UTC+8` 与重复倒计时（[#364](https://github.com/wycocoyu/agy-context-dashboard/issues/364)、[#366](https://github.com/wycocoyu/agy-context-dashboard/pull/366)、[#370](https://github.com/wycocoyu/agy-context-dashboard/pull/370)）**：重置时间拆分为「倒计时 | 具体时间」与「自动时区 | 中国时区」（仅具体时间模式显示），中国时区继续按 `Asia/Shanghai` 换算但前端不再显示 `UTC+8`，同时修复具体时间模式下进度条下方残留倒计时副行的问题。

## 安装与升级

- **桌面端扩展包**：将 `antigrative-dashboard-1.0.36.zip` 解压到 `~/.gemini/config/plugins/` 之外的独立目录，运行 `python3 manage.py install`（Windows 用 `python manage.py install` 或 `./install.ps1`，已安装用户也可直接在面板点击「检查更新」，详情见 [README.md](README.md)）。
- **IDE 扩展包**：下载 `antigrative-dashboard-ide-1.0.36.vsix`，在 IDE 扩展视图选择「从 VSIX 安装」。
- **CLI 状态栏**：运行 `python3 manage.py install-cli`（或 `python3 manage.py install --with-cli`）。
- **右键菜单汉化（可选）**：安装后运行 `python3 manage.py host-menu-patch --apply`（macOS 需终端有 App 管理权限，宿主升级覆盖 asar 后重跑一次即可）。

---

## What changed in v1.0.36 (includes unpublished v1.0.35)

- **Renamed Gemini pricing labels, Gemini Helium, and safe official pricing-catalog sync ([#352](https://github.com/wycocoyu/agy-context-dashboard/pull/352), thanks [@cheng-zongkai](https://github.com/cheng-zongkai))**: Estimated-cost pricing matches renamed Gemini labels (`Neon` / `Carbon` / `Hydrogen` / `Argon` with or without `4`), adds `Gemini Helium`, and safely syncs the official anonymous HTTPS pricing catalog fail-closed with atomic caching and 24-hour refresh limits.
- **Usage analytics merge unversioned Gemini codenames and recognize Helium ([#359](https://github.com/wycocoyu/agy-context-dashboard/pull/359))**: Unversioned Gemini codenames merge into canonical Gemini 4 rows alongside Gemini Helium.
- **Swarm board chrome localization with independent toggle and hot-replaced bootstrap ([#350](https://github.com/wycocoyu/agy-context-dashboard/issues/350), [#357](https://github.com/wycocoyu/agy-context-dashboard/pull/357), [#360](https://github.com/wycocoyu/agy-context-dashboard/issues/360), [#362](https://github.com/wycocoyu/agy-context-dashboard/pull/362))**: Translates fixed Swarm sidebar chrome into Simplified Chinese while protecting dynamic content in a zero-translation surface, adds an independent `hostSwarmLocalization` toggle, and hot-updates already-open Swarm panels in place on upgrade.
- **Opt-in experimental toggle for the native Antigravity Simplified Chinese UI ([#353](https://github.com/wycocoyu/agy-context-dashboard/issues/353), [#355](https://github.com/wycocoyu/agy-context-dashboard/pull/355), [#369](https://github.com/wycocoyu/agy-context-dashboard/pull/369))**: Enables Antigravity's built-in Simplified Chinese catalog via user-level storage only (never modifying binaries), with atomic writes, timestamped backups, one-click restore, and Windows path-separator compatibility.
- **Quota exhaustion forecast restored and enabled by default ([#363](https://github.com/wycocoyu/agy-context-dashboard/issues/363), [#365](https://github.com/wycocoyu/agy-context-dashboard/pull/365), [#371](https://github.com/wycocoyu/agy-context-dashboard/pull/371))**: `quotaForecast` returns to stable surfaces and defaults to enabled (still toggleable in settings), projecting exhaustion and pace across all 12 locales.
- **Linked quota reset timezone tabs, clean timestamps without `UTC+8`, and duplicate countdown fix ([#364](https://github.com/wycocoyu/agy-context-dashboard/issues/364), [#366](https://github.com/wycocoyu/agy-context-dashboard/pull/366), [#370](https://github.com/wycocoyu/agy-context-dashboard/pull/370))**: Splits reset-time controls into `Countdown | Exact time` plus `Auto TZ | China TZ` (visible only in exact mode), keeps `Asia/Shanghai` conversion without rendering `UTC+8`, and removes the duplicate countdown subline below progress bars.

## Install or update

- **Desktop App bundle**: Extract `antigrative-dashboard-1.0.36.zip` to a standalone folder outside `~/.gemini/config/plugins/` and run `python3 manage.py install` (`python manage.py install` or `./install.ps1` on Windows, or use **Check for updates** in the panel; see [README.en.md](README.en.md)).
- **IDE extension**: Download `antigrative-dashboard-ide-1.0.36.vsix` and choose **Install from VSIX…** in the IDE Extensions view.
- **CLI status line**: Run `python3 manage.py install-cli` (or `python3 manage.py install --with-cli`).
- **Context-menu localization (optional)**: After installing, run `python3 manage.py host-menu-patch --apply` (on macOS the terminal needs App Management permission; re-run after every host update).
