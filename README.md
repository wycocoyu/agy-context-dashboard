> ### 中文用户提示：划到下方即可直接查看完整简体中文说明、无需跳转到 `README.zh-CN.md`
>
> #### （[**点此直达本页中文部分 ↓**](#readme-zh-cn)） · **Contact / 问题联系**：weiyu9484@gmail.com

<div align="center">

[![English](https://img.shields.io/badge/Language-English-2563eb?style=for-the-badge)](#readme-en)
[![简体中文（本页下滑直达）](https://img.shields.io/badge/%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-%E6%9C%AC%E9%A1%B5%E4%B8%8B%E6%BB%91%E7%9B%B4%E8%BE%BE-ea580c?style=for-the-badge)](#readme-zh-cn)
[![简体中文（独立页）](https://img.shields.io/badge/%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-%E7%8B%AC%E7%AB%8B%E9%A1%B5%E9%9D%A2-475569?style=for-the-badge)](README.zh-CN.md)

</div>

<a id="readme-en"></a>

<div align="center">

<img src="docs/assets/hero.png?v=1.0.1" width="100%" alt="Antigravity Dashboard: speed, cache, quota and context controls beside the input.">

# AGY Context Dashboard (Antigravity Dashboard)

DSH-style Antigravity (`agy`) context composition, token throughput, cache hit rate, quota pace, and global insights dashboard.<br>
Keep a minimal pill strip beside the input. Hover for full details, or open the 5-tab dashboard for usage, request logs, session audit, and global insights.

[![Latest Release](https://img.shields.io/github/v/release/wycocoyu/agy-context-dashboard?style=flat-square&labelColor=252936&color=91adff)](https://github.com/wycocoyu/agy-context-dashboard/releases/latest)
[![Platforms](https://img.shields.io/badge/host-Windows%20%7C%20Linux%20%7C%20macOS-83d8b9?style=flat-square&labelColor=252936)](COMPATIBILITY.md)
[![Antigravity 2.21.1 / 2.33.0+ – 2.38.0](https://img.shields.io/badge/Antigravity-2.21.1%20%7C%202.33.0%2B%E2%80%932.38.0-c5a0ff?style=flat-square&labelColor=252936)](COMPATIBILITY.md)
[![Languages](https://img.shields.io/badge/languages-12%20%7C%20English%20%7C%20%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87%20%7C%20%E7%B9%81%E9%AB%94%E4%B8%AD%E6%96%87%20%7C%20Fran%C3%A7ais%20%7C%20%E6%97%A5%E6%9C%AC%E8%AA%9E%20%7C%20%ED%95%9C%EA%B5%AD%EC%96%B4%20%7C%20Deutsch%20%7C%20Espa%C3%B1ol%20%7C%20%D0%A0%D1%83%D1%81%D1%81%D0%BA%D0%B8%D0%B9%20%7C%20Ti%E1%BA%BFng%20Vi%E1%BB%87t%20%7C%20Portugu%C3%AAs%20%7C%20T%C3%BCrk%C3%A7e-f2b880?style=flat-square&labelColor=252936)](#docs)
[![MIT](https://img.shields.io/badge/license-MIT-d4d9e6?style=flat-square&labelColor=252936)](LICENSE)

[Preview](#preview) · [Install](#install) · [IDE](#standalone-ide) · [CLI](#antigravity-cli-status-line) · [Usage](#usage--management) · [Docs](#docs) · [Acknowledgements](#host-ui-chinese-and-acknowledgements) · [FAQ](#compatibility--faq) · [**简体中文 ↓**](#readme-zh-cn)

</div>

> [!NOTE]
> **Project Scope**: Focused exclusively on Antigravity (`agy`) context management—quota tracking, context composition, and `compact` / `Handoff` workflows—through policy-compliant Context Harness engineering without patching `app.asar`, rather than cosmetic skinning.

> [!TIP]
> **3-Language UI + 1-Click Host UI Chinese**: Supports `English / 简体中文 / 繁體中文`. Click `汉` in the panel header to translate the Antigravity Desktop UI live without patching `app.asar` (turning it off restores exact English). See [CHANGELOG.md](CHANGELOG.md) for all releases.

## Preview

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-dark-en.webp?v=1.0.3" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/hero-light-en.webp?v=1.0.3" />
  <img src="docs/assets/hero-light-en.webp?v=1.0.3" width="100%" alt="Antigravity Dashboard interactive motion demo: hover cards and Side Panel tab switching." />
</picture>

<sub>Rendered frame-by-frame from current widget & sidecar source with illustrative data.</sub>

</div>

<img src="docs/assets/responsive.png?v=1.0.1" width="100%" alt="Four-icon compact layout in a narrow main chat and separate statistics beside a subagent input.">

<table>
<tr><th width="50%">Speed & cache pill (explicit hit rate & quick toggle)</th><th width="50%">Split quota & 8-category context breakdown</th></tr>
<tr>
<td width="50%" valign="top"><img src="docs/assets/speed.png?v=1.0.1" width="100%" alt="Generation speed card: session decode, E2E speed, TTFT (P50 / Latest), peak decode"><br><img src="docs/assets/widget.png?v=1.0.1" width="100%" alt="Token usage and cache card with explicit Cache hit rate pill and inline bar toggle"></td>
<td width="50%" valign="top"><img src="docs/assets/quota.png?v=1.0.1" width="100%" alt="Dedicated quota card: five-hour and weekly balances, countdowns and exhaustion forecast"><br><img src="docs/assets/context.png?v=1.0.1" width="100%" alt="Context window card: host 8-category composition, compaction trend, strip mode, and Settings entry"></td>
</tr>
</table>

<table>
<tr><th width="50%">Side Panel · Session & multi-tab view</th><th width="50%">Side Panel · Global Insights view</th></tr>
<tr>
<td width="50%" valign="top"><img src="docs/assets/panel-session.png?v=1.0.1" width="100%" alt="Side Panel tabs and Session token usage with USD cost estimate"></td>
<td width="50%" valign="top"><img src="docs/assets/panel-insights.png?v=1.0.1" width="100%" alt="Global Insights tab: Prompt/Flow credits, total sessions, estimated cost, 7-day trend and activity heatmap"></td>
</tr>
</table>

<sub>Desktop widget and Side Panel screenshots rendered directly from current source with illustrative data (not IDE screenshots). Main and subagent stats are tracked separately; quotas are account-wide; the 44% context sample reflects the latest request-start estimate.</sub>

### Highlights

- **Token usage & cache**: Compact total tokens and an explicit **Cache hit rate** pill, with hover breakdowns for uncached input, cache reads, output, and cache writes plus per-request logs.
- **Real account quotas**: Reads actual account APIs for `Gemini`, `Argon` weekly, and shared `3p Claude` pools with reset timers and read-only multi-account snapshots.
- **Context drilldown & Handoff**: 8-category host context breakdown (`Bar` / `List` / `Map` 100-cell grid), dual `20K` customization budgets, and an 80% waterline **Handoff (Beta)** trigger that launches a fresh session via native RPC.
- **Subagents & Live Running Sessions**: Separate and rolled-up subagent/Swarm totals plus an auto-hiding Live Running Sessions chip with active steps and waiting blockers.
- **Adaptive & unobtrusive**: Flexible `inline / footer / topbar` placement with borderless pill style, 4-icon narrow fallback, persistent 3-language UI, and live theme adaptation.
- **Opt-in manual account switcher (Experimental)**: Disabled by default; when explicitly enabled, switches personal/work accounts locally via the OS keychain + `AES-256-GCM` encrypted vault with zero auto-rotation and zero outbound Google requests.
- **Local-only & private**: Talks only to loopback endpoints and persists whitelisted numeric summaries only—never prompts, replies, emails, or credentials. [Full feature details & more screenshots →](docs/FEATURES.md)

## Install

### 1-Line Agent Install (Recommended)

Paste this line into Antigravity to auto-detect your host (Desktop App / CLI / Standalone IDE) and install:

```text
Install and enable this Antigravity plugin for me (keep the cloned/extracted folder outside ~/.gemini/config/plugins): https://github.com/wycocoyu/agy-context-dashboard
```

For strict step-by-step confirmation and SHA256 checks, use the [full agent install prompt](docs/AGENT_INSTALL.md).

### Desktop App

Supported: **Windows, Linux, and macOS; Antigravity desktop App (`2.21.1` / `2.22.0` and `2.33.0+`–`2.38.0`); Python 3.10+**. One release ZIP works across all three systems with zero pip/npm dependencies ([full compatibility](COMPATIBILITY.md)).

Download `antigrative-dashboard-<version>.zip` from the [latest release](https://github.com/wycocoyu/agy-context-dashboard/releases/latest) and extract it, or clone into a **standalone folder outside `~/.gemini/config/plugins/`** (putting a copy inside `plugins/` causes duplicate-ID conflicts):

```powershell
git clone https://github.com/wycocoyu/agy-context-dashboard.git
cd agy-context-dashboard   # or cd antigrative-dashboard when extracted from the release ZIP
python manage.py install --with-launcher
```

On Linux / macOS use `python3` (or `sh install.sh`), never with `sudo`; PowerShell users can also run `./install.ps1`. The runtime is deployed to `~/.gemini/config/plugins/antigravity-pulse`.

> The inline model-row slot has no public plugin mounting API, so the sidecar attaches through the local renderer debugging endpoint without modifying `resources/app.asar`. The native Side Panel always works as a fallback.

**Antigravity Desktop 2.33.0+ debugging port**: Starting in 2.33.0, regular launches and in-app update restarts drop `--remote-debugging-port`. Without touching `app.asar`, `--with-launcher` creates an opt-in debug launcher and **Auto-relaunch** (`autoRelaunchDebug`) is enabled by default (toggleable in the panel); you can also run `python3 manage.py launch --relaunch` or click **1-click Relaunch with Debug Port** in the Side Panel. Recovery details: [docs/ROBUSTNESS.md](docs/ROBUSTNESS.md).

<details>
<summary>Debug launcher paths and launcher commands</summary>

- **macOS**: `~/Applications/Antigravity (Debug).app` (can be pinned to the Dock)
- **Windows**: `%LOCALAPPDATA%\AntigravityPulse\Launch Antigravity (Debug).cmd`
- **Linux**: `~/.local/share/applications/antigravity-pulse-debug.desktop`
- Create or remove anytime: `python3 manage.py install-launcher` / `uninstall-launcher` (removes only plugin-owned launchers); launch directly: `python3 manage.py launch [--relaunch]`.

</details>

### Standalone IDE

Download `antigrative-dashboard-ide-<version>.vsix` from the [latest release](https://github.com/wycocoyu/agy-context-dashboard/releases/latest) and use **Install from VSIX…** in Extensions (no desktop App needed). Fully quit the IDE and launch with `--remote-debugging-port=0 --remote-debugging-address=127.0.0.1`. Windows IDE `2.5.5` / `2.6.0` are verified automatically and macOS `2.8+` / `2.9+` paths are auto-discovered (VS Code, JetBrains, Zed, and Xcode are not supported). See [ide/README.md](ide/README.md).

### Antigravity CLI Status Line

Independent adapter for the official `statusLine` interface showing context occupancy, cache reads, and grouped quotas (requires Node.js 20+). Preview: `node cli/statusline.mjs --preview`; install: `python3 manage.py install-cli` (`python` on Windows). Tested versions, models, and tok/s limits: [docs/CLI.md](docs/CLI.md).

## Usage & Management

Open the dashboard from Antigravity's main Settings sidebar (**`agy dashboard`**) or the right pane (**+ → Extensions → Antigravity Dashboard**) for all five views (Activity, By model, Requests, Sessions, Insights) and the live `汉` Host UI Chinese toggle.

Run from the project folder (`python3` on Linux / macOS):

| Action | Command | What happens |
| --- | --- | --- |
| Install or update | `python manage.py install` | Deploy or update runtime, keeping settings and history (`--panel-only` for panel only) |
| Disable / enable | `python manage.py disable` / `enable` | Hide or restore the strip on next poll without restarting the App |
| Inspect | `python manage.py status` | Check installation, enabled state, `debugPortAvailable`, and conflict diagnostics |
| Health diagnostics | `python manage.py doctor` | Read-only checks across runtime, installation, sidecar, files, updates, CLI and platform, each with evidence and a fix command |
| Uninstall | `python manage.py uninstall` | Remove plugin and owned launcher, keeping saved stats and backups (`./uninstall.ps1` supported) |

First install, plugin updates, and uninstall require a full App restart. Manual in-app update check: **Context details → bottom-right Check for updates** (verifies release archive & SHA-256; see [docs/UPDATES.md](docs/UPDATES.md)).

### Health diagnostics (doctor)

`python manage.py doctor` walks the runtime, installation, sidecar, filesystem, update, CLI and platform layers and prints one line per check with its evidence and a runnable fix command. It is read-only end to end: no user data is written, no process is started or stopped, lifecycle locks and backups are only probed non-blockingly (never deleted), only 127.0.0.1 endpoints are contacted, and the output never contains emails, credentials or conversation text.

```sh
python manage.py doctor                 # human readable, 32 checks by default
python manage.py doctor --scope all     # add the ide/release/dev scopes, 36 checks
python manage.py doctor --json          # one schema v1 document for scripts and reports
python manage.py doctor --strict        # let warn rows count as a failure
python manage.py doctor --check fs.integration-state,sidecar.http
python manage.py doctor --output report.json --timeout 20
```

`--scope` accepts a comma-separated mix of `core,desktop,cli,update,ide,release,dev` or `all`. `--quiet` prints only fail/warn rows plus the summary, `--no-color` (or `NO_COLOR` / `TERM=dumb`) turns off ANSI colors, and `--no-logs` skips the host log readability check. Exit codes: `0` with no failures, `1` when a check fails (with `--strict`, also on warnings), `2` for an unsupported platform, a bad argument, an internal error, or an output write failure. `npm run doctor` runs the same command. A missing tool (such as `lsof` / `netstat`) is recorded as `skip` with a reason instead of a false failure, and an ambiguous multi-instance setup is refused rather than guessed. Field definitions and acceptance criteria: [docs/health-check-diagnostics-requirements.md](docs/health-check-diagnostics-requirements.md).

<details>
<summary>Remote SSH Window Support (zero-setup by default; expand for optional tunneling)</summary>

Remote SSH windows read sanitized telemetry directly via the renderer's Connect-RPC client with zero remote setup (gracefully falling back to shared quota). Optional loopback forwarding:

1. **Remote Linux host**: `python3 manage.py install --panel-only --remote-bridge-port 17891`
2. **Local `~/.ssh/config`**: Add `LocalForward 127.0.0.1:17891 127.0.0.1:17891`
3. **Local desktop**: `python3 manage.py set-remote-endpoint user@your-host 17891`

</details>

### Local Manual Account Switcher (Experimental)

For developers who separate a **personal account and a work account on the same machine**, **`agy dashboard → Settings`** includes an optional **Accounts (Local Manual Switch) `Experimental`** card at the top:

1. **How to Use (Off by Default, Explicit Opt-In)**:
   - **Turn on explicitly**: The switcher ships **Off by default** (while off, the multi-account module is never loaded—zero OS keychain reads, zero `~/.gemini` or CLI path probing, and zero multi-account quota snapshot writes). Review the linked official Google Terms on the card first, then toggle the top-right switch to **On** (switching back to **Off** immediately disposes the in-memory instance and halts all multi-account snapshot reads/writes).
   - **Collect / Add / Import accounts**: Click **Collect current** to enroll the active sign-in; click **+ Add account** to delegate sign-in to your local official `agy acp --login` CLI and paste the callback URL or code; or click **Import local** to manually preview and import a selected local credential JSON file into the encrypted vault (never auto-scans, never auto-imports, and never modifies source files or your active OS login).
   - **Manual switch & quota display**: Click **Switch** on a saved account and then **Relaunch Antigravity** to apply. Only the **currently active account** reads live `Ultra / Pro / Free` tier badges and `5h / weekly` progress bars from the local Antigravity Language Server; inactive accounts display read-only local snapshots from their last active session (or *"Switch to this account to check quota"* until used). If an older backup is flagged `Old token` or opens the sign-in screen, click **Re-auth** once; **Remove** deletes only the plugin's local copy and never signs out your OS session.
2. **Policy Alignment & Official Google Terms**:
   - Official policy pages: [**Google Terms of Service**](https://policies.google.com/terms?hl=en) ([**中文条款**](https://policies.google.com/terms?hl=zh-CN)) · [**Google Antigravity Additional Terms of Service (Section 6)**](https://antigravity.google/terms/)
   - Hard technical boundaries enforced in code: **(1) Off by default (true shutoff)**—while disabled, the sidecar does not load the account module, never touches the OS keychain or `quota-snapshots-v1.json`, and never probes local directories; **(2) Zero outbound Google requests**—no bundled OAuth client and zero requests to Google OAuth / Cloud Code endpoints (all sign-ins and token refreshes are performed natively by official `agy` / Antigravity Desktop); **(3) Manual single-active switching only**—zero auto-rotation on quota exhaustion or errors, and no multi-account pooling or sharing; **(4) Zero binary patching & local encryption**—never modifies `resources/app.asar`, storing backups locally with an OS-keychain-backed random key + `AES-256-GCM` (`0600`).
3. **Experimental Risk & Disclaimer**:
   - This module is **Experimental** and may stop working if future Antigravity updates change OS keychain layouts (click **Re-auth** or toggle the feature **Off** if affected).
   - Users must comply with the [Google Terms of Service](https://policies.google.com/terms?hl=en) and [Google Antigravity Additional Terms of Service](https://antigravity.google/terms/) (account sharing, quota pooling, automated rotation, and unauthorized credential extraction are strictly prohibited). Enabling and using this experimental feature is entirely at your own discretion and risk; the authors and contributors assume no liability for any Antigravity access restrictions, sign-in invalidation, or compliance consequences resulting from misuse or Terms violations.

## Docs

Only whitelisted numeric statistics and model/status summaries are stored (never prompts, replies, emails, or credentials):

| Topic | Summary | Doc |
| --- | --- | --- |
| Feature details & gallery | Hover timing, theme/density comparisons, and full feature notes | [docs/FEATURES.md](docs/FEATURES.md) |
| Full agent install prompt | Strict step-by-step confirmation and SHA256 verification prompt | [docs/AGENT_INSTALL.md](docs/AGENT_INSTALL.md) |
| Throughput & timing | Session/latest TPS, E2E, TTFT, and short-window filtering | [docs/TPS.md](docs/TPS.md) |
| Context window | 8-category host composition, compaction trends, and capacity sources | [docs/CONTEXT_LIMITS.md](docs/CONTEXT_LIMITS.md) |
| Long conversations | Offset pagination, payload skipping, and 192 MiB heap budget | [docs/LONG_CONVERSATIONS.md](docs/LONG_CONVERSATIONS.md) |
| Usage & persistence | `history-v1` / `usage-v1` ledger paths and cleanup | [docs/USAGE.md](docs/USAGE.md) |
| Reliability & updates | Debug-port self-healing, update verification, and recovery matrix | [docs/ROBUSTNESS.md](docs/ROBUSTNESS.md) · [docs/UPDATES.md](docs/UPDATES.md) |
| CLI & standalone IDE | Full guides for the CLI status line and IDE VSIX | [docs/CLI.md](docs/CLI.md) · [ide/README.md](ide/README.md) |

## Host UI Chinese and Acknowledgements

The panel `汉` toggle and Context Card **Host UI Chinese** switch translate the Antigravity Desktop UI live via CDP + `WeakMap` original-text caching without patching `app.asar` (turning it off restores exact English). The dictionary ([`compat/host-i18n-dict.json`](compat/host-i18n-dict.json)) adapts audited entries from three **MIT-licensed** projects: [`yiheng8023/antigravity-chinese`](https://github.com/yiheng8023/antigravity-chinese), [`antigravity-cn-community/Antigravity-Chinese-Localization`](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization), and [`ruxiayu/antigravity-zh-cn`](https://github.com/ruxiayu/antigravity-zh-cn).

## Compatibility & FAQ

- **Strip did not appear after install?**: Fully quit and reopen the App, then run `python3 manage.py status` to check `debugPortAvailable` and `debugPortHint`. For `missing-debug-port`, follow the [Desktop App debug-port note](#desktop-app); inspect `~/.gemini/antigravity/sidecar_data/antigravity-pulse/panel/logs/sidecar.log` (sanitize before sharing).
- **What happens after an Antigravity update?**: The adapter lives in the user plugin directory and survives app updates; on 2.33.0+, default-on `autoRelaunchDebug` recovers the debug port automatically. Never overwrite a newer App with an old archive.
- **Why is TPS missing in a new conversation?**: Intentionally hidden until a response finishes so it never shows the previous chat's speed.
- **Why do Gemini, Argon, and Claude have different quotas?**: The backend reports independent `Gemini`, weekly `Argon`, and shared `3p` (`Claude`) pools; switch pools anytime inside the quota card.

## Development & Releases

```powershell
npm test && python -m unittest discover -s tests -v && python manage.py package
```

Allowlist packaging writes ZIP and SHA256 outputs to `dist/` (excluding credentials, logs, and app archives). [Development guide →](docs/DEVELOPMENT.md) · [Contributing →](CONTRIBUTING.md) · [Changelog →](CHANGELOG.md)

## License & Disclaimer

Source code is licensed under [MIT](LICENSE); Antigravity binaries, SDKs, and backups are not distributed. This project is an independent, unofficial open-source extension unaffiliated with Google or Antigravity. While default installation never patches `resources/app.asar`, it interacts with the client through local loopback (`127.0.0.1`) debugging and read-only local telemetry, and the optional **Local Manual Account Switcher (Experimental)** is disabled by default and accesses the local OS keychain only when explicitly turned on by the user. Please review and comply with the [Google Terms of Service](https://policies.google.com/terms?hl=en) and [Google Antigravity Additional Terms of Service](https://antigravity.google/terms/); users assume all Terms of Service and compliance responsibilities (and may keep the account switcher turned off or restrict usage to the native Side Panel view).

## Star History

<a href="https://www.star-history.com/#wycocoyu/agy-context-dashboard&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=wycocoyu/agy-context-dashboard&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=wycocoyu/agy-context-dashboard&type=date&legend=top-left" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=wycocoyu/agy-context-dashboard&type=date&legend=top-left" />
 </picture>
</a>

---

> **Fork & Independent Design Notice**: This repository (**`wycocoyu/agy-context-dashboard`**) is a fork of [`ATtacK030130/antigrative-dashboard`](https://github.com/ATtacK030130/antigrative-dashboard). Starting from the `v0.8.12` baseline under the original [MIT License](LICENSE), it has diverged in design and is developed independently, while preserving original copyright attribution and compatibility with existing user settings, `history-v1`, `usage-v1`, and IDE storage paths.

---

<a id="readme-zh-cn"></a>

<div align="center">

[![Back to English ↑](https://img.shields.io/badge/English-%E8%BF%94%E5%9B%9E%E8%8B%B1%E6%96%87%E7%89%88%20%E2%86%91-2563eb?style=for-the-badge)](#readme-en)
[![简体中文（当前位置）](https://img.shields.io/badge/%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-%E5%BD%93%E5%89%8D%E4%BD%8D%E7%BD%AE-ea580c?style=for-the-badge)](#readme-zh-cn)
[![简体中文（独立页）](https://img.shields.io/badge/%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-%E7%8B%AC%E7%AB%8B%E9%A1%B5%E9%9D%A2-475569?style=for-the-badge)](README.zh-CN.md)

</div>

<div align="center">

<img src="docs/assets/hero-zh.png?v=1.0.1" width="100%" alt="Antigravity Dashboard：生成速度、Token 缓存、剩余额度与上下文控件，就在输入框旁。">

# AGY Context Dashboard (Antigravity Dashboard) · 简体中文

参考 DSH 设计的 Antigravity (`agy`) 上下文构成、Token 速率、缓存命中率、共享额度与全局洞察仪表盘。<br>
输入框旁常驻极简胶囊条，悬停展开详情，侧边栏五视图一站式管理用量、请求日志、会话审计与全局洞察。

[![Latest Release](https://img.shields.io/github/v/release/wycocoyu/agy-context-dashboard?style=flat-square&labelColor=252936&color=91adff)](https://github.com/wycocoyu/agy-context-dashboard/releases/latest)
[![Platforms](https://img.shields.io/badge/host-Windows%20%7C%20Linux%20%7C%20macOS-83d8b9?style=flat-square&labelColor=252936)](COMPATIBILITY.md)
[![Antigravity 2.21.1 / 2.33.0+ – 2.38.0](https://img.shields.io/badge/Antigravity-2.21.1%20%7C%202.33.0%2B%E2%80%932.38.0-c5a0ff?style=flat-square&labelColor=252936)](COMPATIBILITY.md)
[![Languages](https://img.shields.io/badge/languages-12%20%7C%20English%20%7C%20%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87%20%7C%20%E7%B9%81%E9%AB%94%E4%B8%AD%E6%96%87%20%7C%20Fran%C3%A7ais%20%7C%20%E6%97%A5%E6%9C%AC%E8%AA%9E%20%7C%20%ED%95%9C%EA%B5%AD%EC%96%B4%20%7C%20Deutsch%20%7C%20Espa%C3%B1ol%20%7C%20%D0%A0%D1%83%D1%81%D1%81%D0%BA%D0%B8%D0%B9%20%7C%20Ti%E1%BA%BFng%20Vi%E1%BB%87t%20%7C%20Portugu%C3%AAs%20%7C%20T%C3%BCrk%C3%A7e-f2b880?style=flat-square&labelColor=252936)](#技术文档)
[![MIT](https://img.shields.io/badge/license-MIT-d4d9e6?style=flat-square&labelColor=252936)](LICENSE)

[看看效果](#看看效果) · [安装](#安装) · [IDE](#独立-ide) · [CLI](#antigravity-cli-状态栏) · [使用与管理](#使用与管理) · [技术文档](#技术文档) · [开源致谢](#宿主界面汉化与开源致谢) · [FAQ](#兼容性与常见问题) · [**English ↑**](#readme-en)

</div>

> [!NOTE]
> **项目定位**：专注 Antigravity（`agy`）的上下文管理，核心围绕额度监控、上下文构成与 `compact` / `Handoff` 工作流，坚持不篡改宿主 `app.asar` 的合规 Context Harness 工程化优化，不把精力放在纯外观换肤上。

> [!TIP]
> **十二语言界面 + 一键宿主汉化**：语言下拉框支持 `English / 简体中文 / 繁體中文 / Français / 日本語 / 한국어 / Deutsch / Español / Русский / Tiếng Việt / Português (Brasil) / Türkçe`；侧栏顶部 `汉` 按钮可无侵入实时汉化 Antigravity 桌面宿主，不改 `app.asar`，关闭即还原。完整更新日志见 [CHANGELOG.md](CHANGELOG.md)。

## 看看效果

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-dark-zh.webp?v=1.0.3" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/hero-light-zh.webp?v=1.0.3" />
  <img src="docs/assets/hero-light-zh.webp?v=1.0.3" width="100%" alt="Antigravity Dashboard 交互动效演示：悬停展开四类详情卡与侧栏标签切换。" />
</picture>

<sub>离线渲染舞台直接运行本仓库前端源码逐帧录制，示例数据均为虚构。</sub>

</div>

<img src="docs/assets/responsive-zh.png?v=1.0.1" width="100%" alt="主对话窄窗口四图标布局，以及子代理输入框旁的独立统计。">

<table>
<tr><th width="50%">生成速度与 Token 缓存（显式命中率与就地开关）</th><th width="50%">独立额度与 8 分类上下文构成</th></tr>
<tr>
<td width="50%" valign="top"><img src="docs/assets/speed-zh.png?v=1.0.1" width="100%" alt="生成速度详情卡：会话解码、端到端速率、TTFT 与解码峰值"><br><img src="docs/assets/widget-zh.png?v=1.0.1" width="100%" alt="Token 用量与缓存详情卡：带显式缓存命中率标识与状态栏命中率就地开关"></td>
<td width="50%" valign="top"><img src="docs/assets/quota-zh.png?v=1.0.1" width="100%" alt="独立剩余额度卡：Gemini、Claude、Argon 5h 与周额度倒计时及耗尽预测"><br><img src="docs/assets/context-zh.png?v=1.0.1" width="100%" alt="上下文窗口详情卡：宿主 8 分类构成、压缩次数、趋势折线、布局切换与设置入口"></td>
</tr>
</table>

<table>
<tr><th width="50%">侧边栏 · 当前会话与多视图</th><th width="50%">侧边栏 · 全局洞察（跨会话总览）</th></tr>
<tr>
<td width="50%" valign="top"><img src="docs/assets/panel-session-zh.png?v=1.0.1" width="100%" alt="侧边栏标签页与当前会话 Token 用量、预估费用及缓存命中率"></td>
<td width="50%" valign="top"><img src="docs/assets/panel-insights-zh.png?v=1.0.1" width="100%" alt="全局洞察视图：Credits 额度、总消耗、预估费用、近 7 天柱状图与热力图"></td>
</tr>
</table>

<sub>桌面控件与侧边栏均由当前源码渲染示意（非 IDE 截图）；主对话与子代理统计独立展示，额度为账号共享，44% 上下文取最近请求开始估计值。</sub>

### 核心亮点

- **用量与缓存**：紧凑显示总 Token 与**缓存命中率**胶囊，悬停查看未缓存输入、缓存读取、输出与写入明细，支持按请求级日志排查。
- **真实账户额度**：直接读取账户接口展示 `Gemini`、`Argon` 周额度与 `3p Claude` 独立余额、倒计时及多账号只读快照，不靠字数猜测。
- **上下文洞察与 Handoff**：支持宿主 8 分类构成钻取（`Bar` / `List` / `Map` 百格点阵）、双 `20K` 配置预算监控，以及 80% 水位 `Handoff (Beta)` 原生 RPC 一键交接新会话。
- **多代理与全局运行态**：支持子代理 / Swarm 独立与汇总统计、自动隐显的全局运行中会话（Live Running Sessions）气泡与阻塞提示。
- **高适配与低打扰**：支持 `inline / footer / topbar` 三位置与无边框胶囊条，窄窗自动缩为四图标，三语界面与主题配色跨重启保留。
- **可选账号手动切换（实验功能版）**：默认关闭（Opt-in），主动开启后支持本机个人/工作账号通过系统钥匙串 + `AES-256-GCM` 加密保险库手动切换，零自动轮询、零对 Google 额外发网。
- **纯本地不外传**：仅与本机 loopback 接口通信，仅落盘白名单数值摘要，不上传对话正文或凭据。[完整特性与更多截图 →](docs/FEATURES.md)

## 安装

### 一句话让 Antigravity 自动安装（推荐）

把下面这句话发给 Antigravity，自动识别当前宿主（桌面 App / CLI / 独立 IDE）并完成安装：

```text
帮我安装并启用这个 Antigravity 插件（源码或解压目录请放在 ~/.gemini/config/plugins 之外的独立目录）：https://github.com/wycocoyu/agy-context-dashboard
```

如需严格分步校验与 SHA256 核验，请使用[完整 Agent 安装提示词](docs/AGENT_INSTALL.md)。

### 桌面 App

适用于 **Windows / Linux / macOS 的 Antigravity 桌面 App（兼容 `2.21.1` / `2.22.0` 及 `2.33.0+`–`2.38.0`）+ Python 3.10+**，三系统共用同一个 Release ZIP，无第三方 pip / npm 依赖（[完整兼容性](COMPATIBILITY.md)）。

从 [最新 Release](https://github.com/wycocoyu/agy-context-dashboard/releases/latest) 下载 `antigrative-dashboard-<version>.zip` 解压，或克隆仓库到**独立目录**（如 `~/src/`，**切勿放入 `~/.gemini/config/plugins/`**，以免触发同名插件冲突）：

```powershell
git clone https://github.com/wycocoyu/agy-context-dashboard.git
cd agy-context-dashboard   # 若使用 Release ZIP 解压，目录名为 antigrative-dashboard
python manage.py install --with-launcher
```

Linux / macOS 将 `python` 换为 `python3`（或运行 `sh install.sh`），无需 `sudo`；PowerShell 也可运行 `./install.ps1`。插件会部署至 `~/.gemini/config/plugins/antigravity-pulse`。

> 模型选择旁的内嵌条无公开挂载 API，由标准 sidecar 通过本地渲染调试端口动态挂载，默认安装不修改 `resources/app.asar`；原生侧边栏始终作为备用入口。

**Antigravity Desktop 2.33.0+ 调试端口**：宿主 2.33.0 起默认关闭调试端口，常规图标启动或应用内更新重启会丢失启动参数。插件不改 `app.asar`，安装时开启 `--with-launcher` 即可生成调试启动器，并默认开启**自动重开**（`autoRelaunchDebug`，侧栏可随时关闭）；也可直接运行 `python3 manage.py launch --relaunch` 或在侧栏点**一键以调试模式重开**。恢复细节见 [docs/ROBUSTNESS.md](docs/ROBUSTNESS.md)。

<details>
<summary>展开查看三平台调试启动器路径与启停命令</summary>

- **macOS**：`~/Applications/Antigravity (Debug).app`（可拖入 Dock）
- **Windows**：`%LOCALAPPDATA%\AntigravityPulse\Launch Antigravity (Debug).cmd`
- **Linux**：`~/.local/share/applications/antigravity-pulse-debug.desktop`
- 单独生成 / 移除启动器：`python3 manage.py install-launcher` / `uninstall-launcher`（仅移除本插件生成的启动器）；直接启动：`python3 manage.py launch [--relaunch]`。

</details>

### 独立 IDE

从 [最新 Release](https://github.com/wycocoyu/agy-context-dashboard/releases/latest) 下载 `antigrative-dashboard-ide-<version>.vsix`，在 IDE 扩展页选择「从 VSIX 安装」（无需桌面 App）。完全退出 IDE 后使用 `--remote-debugging-port=0 --remote-debugging-address=127.0.0.1` 启动。Windows IDE `2.5.5` / `2.6.0` 已自动化验证，macOS 支持 `2.8+` / `2.9+` 自动发现（暂不支持 VS Code / JetBrains / Zed / Xcode）。详见 [ide/README.md](ide/README.md)。

### Antigravity CLI 状态栏

独立适配官方 `statusLine` 接口，显示上下文占用、缓存读取与分组额度（需 Node.js 20+）。预览：`node cli/statusline.mjs --preview --language zh-CN`；安装：`python3 manage.py install-cli`（Windows 用 `python`）。已测版本、模型及无 tok/s 说明见 [docs/CLI.md](docs/CLI.md)。

## 使用与管理

可通过 Antigravity 主设置侧栏的 **`agy 仪表盘`**，或展开右侧辅助栏点击 **＋ → Extensions → Antigravity Dashboard** 打开常驻面板（含活动 / 按模型 / 请求日志 / 会话 / 全局洞察五视图与头部 `汉` 宿主汉化开关）。

在源码目录执行（Linux / macOS 使用 `python3`）：

| 操作 | 命令 | 说明 |
| --- | --- | --- |
| 安装 / 更新 | `python manage.py install` | 部署或更新运行时，保留配置与历史统计（加 `--panel-only` 仅装侧栏） |
| 停用 / 启用 | `python manage.py disable` / `enable` | 下次轮询隐藏或恢复控件，无需重启 App |
| 状态诊断 | `python manage.py status` | 检查安装、启用状态、`debugPortAvailable` 与冲突诊断 |
| 健康检查诊断 | `python manage.py doctor` | 只读排查安装、运行时、文件与更新链路，逐项给出结论、证据与修复命令 |
| 卸载 | `python manage.py uninstall` | 移除插件及本插件启动器，保留历史统计与备份（支持 `./uninstall.ps1`） |

首次安装、更新插件或卸载需完整重启 App。手动检查更新：点击**上下文详情 → 右下角「检查更新」**（校验官方包与 SHA-256，详见 [docs/UPDATES.md](docs/UPDATES.md)）。

### 健康检查诊断（doctor）

`python manage.py doctor` 逐项排查运行时、安装挂载、sidecar、文件系统、更新链路、CLI 与平台环境，每行给出结论、证据和可直接执行的修复命令。整个过程只读：不写用户数据，不启停进程，不删锁与备份（生命周期锁只做非阻塞探测），只访问 127.0.0.1 回环端口，输出不含邮箱、凭据与会话正文。

```sh
python manage.py doctor                 # 人类可读，默认 32 项
python manage.py doctor --scope all     # 追加 ide/release/dev 作用域，共 36 项
python manage.py doctor --json          # schema v1 单文档，供脚本与上报使用
python manage.py doctor --strict        # 让 warn 也计入失败
python manage.py doctor --check fs.integration-state,sidecar.http
python manage.py doctor --output report.json --timeout 20
```

`--scope` 接受 `core,desktop,cli,update,ide,release,dev` 的逗号组合或 `all`；`--quiet` 只打印 fail/warn 行与汇总；`--no-color`（或 `NO_COLOR`、`TERM=dumb`）关闭颜色；`--no-logs` 跳过宿主日志可读性检查。退出码：`0` 无失败、`1` 存在 fail（`--strict` 时含 warn）、`2` 平台不支持、参数错误、内部异常或输出写入失败。`npm run doctor` 是同一条命令。工具缺失（如 `lsof`/`netstat` 不可用）记为 `skip` 并附原因，不会误判为失败；多实例并存时拒绝猜测归属。字段与验收口径见 [docs/health-check-diagnostics-requirements.md](docs/health-check-diagnostics-requirements.md)。

<details>
<summary>Remote SSH 远程窗口支持（默认零配置，展开查看可选隧道转发）</summary>

Remote SSH 窗口默认通过渲染层 Connect-RPC 零配置直连遥测（不可达时自动降级保留共享额度）；如需显式回环隧道转发：

1. **远程 Linux 端**：`python3 manage.py install --panel-only --remote-bridge-port 17891`
2. **本机 `~/.ssh/config`**：添加 `LocalForward 127.0.0.1:17891 127.0.0.1:17891`
3. **本机客户端**：`python3 manage.py set-remote-endpoint user@your-host 17891`

</details>

### 账号管理（本地手动切换 · 实验功能版）

为满足同一台设备上的**个人账号与工作账号本地手动隔离**需求，左侧 **`agy 仪表盘 → 偏好设置`** 顶部提供了可选的「账号管理（本地手动切换）`实验功能版`」模块：

1. **如何使用（默认关闭，需手动开启）**：
   - **手动开启**：该模块出厂**默认关闭**（关闭期间底层不加载账号模块、绝不读取系统钥匙串、不检索 `~/.gemini` 或本机 CLI 路径、也不落盘多账号额度快照）。请先点击卡片上的官方条款链接查阅政策，确认合规后再将右上角开关切至 **「开启」**（切回「关闭」时立即销毁内存实例并停止一切多账号快照读写）。
   - **收录 / 添加 / 导入账号**：点击 **「收录当前账号」** 保存当前登录；点击 **「+ 添加账号」** 调用本机官方 `agy acp --login` 在浏览器完成 Google 登录并粘贴回调地址或授权码；点击 **「导入本机」** 仅在您手动点击扫描或选择单个本地凭据 JSON 文件预览后，将选中条目加密导入本地保险库（绝不自动扫描或静默导入，也不改动原文件与当前系统登录）。
   - **手动切换与额度查看**：点击目标账号的 **「切换」** 后点 **「一键重启 Antigravity」** 生效。仅**当前在用账号**从本机 Antigravity 语言服务实时展示 `Ultra / Pro / Free` 档位与 `5h / 每周` 剩余额度进度条；非在用账号仅展示上次使用时的本地只读快照（未授权并切换使用过的账号需切换生效后才可查额度）。若旧备份凭据提示 `旧授权` 或跳回登录页，点击 **「重新授权」** 即可刷新；点击 **「移除」** 仅删除插件本地记录，不会退出当前系统登录。
2. **合规设计与 Google 官方政策参考**：
   - 官方政策页面：[**Google 服务条款（中文）**](https://policies.google.com/terms?hl=zh-CN) · [**Google Antigravity 附加服务条款（Section 6）**](https://antigravity.google/terms/)
   - 代码级硬边界：**① 默认关闭（不加载模块、零本地检索）**，关闭态不加载多账号模块、不读写钥匙串与 `quota-snapshots-v1.json`、不扫描任何本地目录；**② 零外部网络请求**，插件不内置 OAuth 客户端、不向 Google OAuth / Cloud Code 发任何请求，登录与令牌续期全程由官方 `agy` CLI 与桌面宿主完成；**③ 纯手动单活切换**，绝不在额度耗尽或报错时自动轮转切号，不支持多人拼车或额度聚合；**④ 零宿主篡改与本地加密**，不修改 `resources/app.asar` 或宿主二进制，凭据副本采用系统钥匙串随机主密钥 + `AES-256-GCM`（`0600` 权限）仅保存在本机。
3. **实验功能风险与免责声明**：
   - 本功能属于**实验功能版**，若后续 Antigravity 官方调整钥匙串结构导致切号失效，请点击「重新授权」或直接将开关切回「关闭」。
   - 请严格遵守 [Google 服务条款（中文）](https://policies.google.com/terms?hl=zh-CN) 与 [Google Antigravity 附加服务条款](https://antigravity.google/terms/)（严禁多人共享账号、额度拼车、自动化滥用或非授权提取凭据）。开启与使用本功能完全属于用户自愿行为，因不当使用或违反官方服务条款导致的 Antigravity 访问受限、登录失效及一切后果均由使用者自行承担，本项目及维护者不承担任何连带责任。

## 技术文档

仅落盘白名单数值与统计摘要（绝不存储对话正文、邮箱或密钥）：

| 主题 | 说明 | 文档 |
| --- | --- | --- |
| 完整特性与截图 | 悬停时序、主题/密度对照、全部细节说明 | [docs/FEATURES.md](docs/FEATURES.md) |
| Agent 安装提示词 | 严格分步确认与 SHA256 校验版完整提示词 | [docs/AGENT_INSTALL.md](docs/AGENT_INSTALL.md) |
| 速率与计时质量 | 会话/最近 TPS、E2E、TTFT 与短窗口过滤 | [docs/TPS.md](docs/TPS.md) |
| 上下文窗口 | 宿主 8 分类构成、压缩趋势与容量来源 | [docs/CONTEXT_LIMITS.md](docs/CONTEXT_LIMITS.md) |
| 长对话采集 | 偏移分页流式跳过正文与 192 MiB 堆预算控制 | [docs/LONG_CONVERSATIONS.md](docs/LONG_CONVERSATIONS.md) |
| 用量与持久化 | `history-v1` / `usage-v1` 账本路径与清理说明 | [docs/USAGE.md](docs/USAGE.md) |
| 稳定性与更新 | 调试端口自愈、更新校验回滚与恢复矩阵 | [docs/ROBUSTNESS.md](docs/ROBUSTNESS.md) · [docs/UPDATES.md](docs/UPDATES.md) |
| CLI 与独立 IDE | CLI 状态栏与独立 IDE VSIX 完整手册 | [docs/CLI.md](docs/CLI.md) · [ide/README.md](ide/README.md) |

## 宿主界面汉化与开源致谢

侧栏顶部 `汉` 按钮与上下文详情底部的「宿主界面汉化」开关基于 CDP + `WeakMap` 原文缓存实现无侵入实时汉化（关闭即无损还原）。词典 [`compat/host-i18n-dict.json`](compat/host-i18n-dict.json) 整合融合自以下 **MIT** 开源项目，在此致谢：[`yiheng8023/antigravity-chinese`](https://github.com/yiheng8023/antigravity-chinese)、[`antigravity-cn-community/Antigravity-Chinese-Localization`](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) 与 [`ruxiayu/antigravity-zh-cn`](https://github.com/ruxiayu/antigravity-zh-cn)。

## 兼容性与常见问题

- **安装后没出现？**：确认已完全退出主进程再重启，执行 `python3 manage.py status` 检查 `debugPortAvailable` 与 `debugPortHint`。提示 `missing-debug-port` 按[桌面 App 调试端口](#桌面-app)处理，必要时排查 `~/.gemini/antigravity/sidecar_data/antigravity-pulse/panel/logs/sidecar.log`（公开日志前请先脱敏）。
- **升级 Antigravity 后怎么办？**：适配器位于用户插件目录，App 更新不会覆盖；2.33.0+ 启用默认 `autoRelaunchDebug` 会自动带参重拉。切勿用旧版归档覆盖新版 App。
- **为什么新对话没有 tok/s？**：尚无请求样本时刻意隐藏，避免误显上一段对话速率，完成首次响应后出现。
- **为什么 Gemini、Argon 与 Claude 余额不同？**：服务端按组独立返回第一方 `Gemini`、单独 `Argon` 周额度及共享 `3p`（显示为 `Claude`），可在额度卡内切换查看。

## 开发与发行

```powershell
npm test && python -m unittest discover -s tests -v && python manage.py package
```

白名单打包输出至 `dist/`（含 ZIP 与 SHA256，不含凭据、日志或 App 归档）。[开发说明 →](docs/DEVELOPMENT.md) · [贡献指南 →](CONTRIBUTING.md) · [版本记录 →](CHANGELOG.md)

## 许可与免责声明

源码基于 [MIT](LICENSE) 许可开源，不分发 Antigravity 二进制、SDK 或 App 备份。本项目为独立非官方开源扩展，与 Google 或 Antigravity 官方无隶属或背书关系；尽管默认安装不修改 `resources/app.asar`，插件仍通过本地回环（`127.0.0.1`）调试端口与只读遥测与客户端交互，且可选的「账号管理（本地手动切换 · 实验功能版）」默认关闭、仅在用户手动开启后读写本机系统钥匙串。使用前请查阅并遵守 [Google 服务条款（中文）](https://policies.google.com/terms?hl=zh-CN) 与 [Google Antigravity 附加服务条款](https://antigravity.google/terms/)，自行评估合规与服务条款风险（或保持账号管理关闭、仅启用原生侧边栏视图），一切使用风险与合规责任由使用者自行承担。

## Star History（Star 历史趋势）

<a href="https://www.star-history.com/#wycocoyu/agy-context-dashboard&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=wycocoyu/agy-context-dashboard&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=wycocoyu/agy-context-dashboard&type=date&legend=top-left" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=wycocoyu/agy-context-dashboard&type=date&legend=top-left" />
 </picture>
</a>

---

> **Fork 与独立演进说明**：本仓库 **`wycocoyu/agy-context-dashboard`** Fork 自原作者仓库 [`ATtacK030130/antigrative-dashboard`](https://github.com/ATtacK030130/antigrative-dashboard)，目前已在原 [MIT 协议](LICENSE) 下从 `v0.8.12` 基线起独立演进，同时完整保留原版权署名及现有用户配置、`history-v1`、`usage-v1` 与 IDE 存储路径兼容性。
