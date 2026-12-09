# Antigravity Dashboard v1.0.27

## v1.0.27 更新内容

- **只读健康诊断命令行（[#215](https://github.com/wycocoyu/agy-context-dashboard/pull/215)）**：新增 `python manage.py doctor`（同 `npm run doctor`），默认 32 项、`--scope all` 共 36 项，覆盖运行时、安装挂载、sidecar、文件系统、更新链路、CLI 与平台环境，每项给出结论、证据与可直接执行的修复命令。支持 `--json`（schema v1）、`--strict`、`--check`、`--quiet`、`--no-color`、`--no-logs`、`--output`、`--timeout`。全程只读，不写用户数据、不启停进程，输出不含邮箱、凭据与会话正文。
- **额度周期时间基准线与重置时间显示切换（[#266](https://github.com/wycocoyu/agy-context-dashboard/pull/266)、[#199](https://github.com/wycocoyu/agy-context-dashboard/issues/199)）**：在输入框悬浮卡、IDE 适配器与侧边仪表盘的 5h / 周额度条上新增 1.5px 时间基准线，标记本周期已过去的比例（跟随「剩余 / 已用」模式）。同三处新增「倒计时 / 具体时间」重置显示切换并记住选择。CLI 状态栏新增 `--reset-time countdown|exact`，由 `manage.py install-cli` / `install --with-cli` 转发。12 种语言词条同步补齐。
- **用量统计弹窗语言按钮不再压住刷新按钮（[#270](https://github.com/wycocoyu/agy-context-dashboard/pull/270)）**：重置 `#locale` 遗留的 `flex: 0 0 32px`，去掉多余的 `.locale-label` 包装，并把头部几何断言从 `[32, 32, 32]` 改为自适应宽度、无溢出、不重叠（含 430px 窄屏）。
- **「剩余 / 已用」选中态高亮（[#272](https://github.com/wycocoyu/agy-context-dashboard/pull/272)、[#271](https://github.com/wycocoyu/agy-context-dashboard/issues/271)）**：侧边仪表盘与输入框悬浮卡的选中态改为 `--pulse-accent` 蓝字、16% 蓝底、45% 蓝边框与 `font-weight: 600`，当前额度模式一眼可辨。

## 安装与升级

- **桌面端扩展包**：将 `antigrative-dashboard-1.0.27.zip` 解压到 `~/.gemini/config/plugins/` 之外的独立目录，运行 `python3 manage.py install`（Windows 用 `python manage.py install` 或 `./install.ps1`；已安装用户也可直接在面板点击「检查更新」，详情见 [README.md](README.md)）。
- **IDE 扩展包**：下载 `antigrative-dashboard-ide-1.0.27.vsix`，在 IDE 扩展视图选择「从 VSIX 安装」。
- **CLI 状态栏**：如需使用 `--reset-time`，请重新执行 `python3 manage.py install-cli`（或 `python3 manage.py install --with-cli`）。

---

## What changed in v1.0.27

- **Read-only health diagnostics CLI ([#215](https://github.com/wycocoyu/agy-context-dashboard/pull/215))**: Added `python manage.py doctor` (also `npm run doctor`) with 32 read-only checks by default and 36 with `--scope all` across the runtime, installation, sidecar, filesystem, update, CLI and platform layers, each printing a verdict, its evidence and a runnable fix command. Supports `--json` (schema v1), `--strict`, `--check`, `--quiet`, `--no-color`, `--no-logs`, `--output` and `--timeout`. It is read-only end to end: no user data is written, no process is started or stopped, and the output never contains emails, credentials or conversation text.
- **In-track cycle pace marker & reset-time display toggle ([#266](https://github.com/wycocoyu/agy-context-dashboard/pull/266), [#199](https://github.com/wycocoyu/agy-context-dashboard/issues/199))**: Added a 1.5px hairline on the 5h/weekly quota tracks marking how far the current cycle has elapsed (follows the Left/Used bar mode) in the inline hover card, IDE adapter and side panel, plus a `Countdown / Exact time` toggle for quota resets on the same surfaces that is remembered like the Left/Used mode. The CLI status line gained `--reset-time countdown|exact`, forwarded by `manage.py install-cli` / `install --with-cli`. i18n keys were added for all 12 languages.
- **Usage modal language picker no longer overlaps the refresh button ([#270](https://github.com/wycocoyu/agy-context-dashboard/pull/270))**: Reset the legacy `flex: 0 0 32px` basis on `#locale`, removed the redundant `.locale-label` wrapper, and replaced the `[32, 32, 32]` header geometry assertions with adaptive-width, no-overflow and no-overlap checks including a 430px narrow layout.
- **Active `[Left | Used]` quota mode toggle highlight ([#272](https://github.com/wycocoyu/agy-context-dashboard/pull/272), [#271](https://github.com/wycocoyu/agy-context-dashboard/issues/271))**: Styled the selected segmented toggle with `--pulse-accent` text, a 16% accent tint, a 45% accent border and `font-weight: 600` on both the side panel and the inline hover card so the current quota mode is visible at a glance.

## Install or update

- **Desktop App bundle**: Extract `antigrative-dashboard-1.0.27.zip` to a standalone folder outside `~/.gemini/config/plugins/` and run `python3 manage.py install` (`python manage.py install` or `./install.ps1` on Windows, or use **Check for updates** in the panel; see [README.en.md](README.en.md)).
- **IDE extension**: Download `antigrative-dashboard-ide-1.0.27.vsix` and choose **Install from VSIX…** in the IDE Extensions view.
- **CLI status line**: Re-run `python3 manage.py install-cli` (or `python3 manage.py install --with-cli`) to pick up `--reset-time`.
