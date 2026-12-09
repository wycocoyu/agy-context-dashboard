> **Contact / 问题联系**：weiyu9484@gmail.com ｜ **中文用户**：无需单独找中文页，访问 [**双语首页（划到下方即中文）**](README.md#readme-zh-cn) 或 [**简体中文独立页**](README.zh-CN.md)

<div align="center">

[![English](https://img.shields.io/badge/Language-English-2563eb?style=for-the-badge)](README.en.md)
[![简体中文](https://img.shields.io/badge/%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-%E7%AB%8B%E5%8D%B3%E5%88%87%E6%8D%A2-ea580c?style=for-the-badge)](README.zh-CN.md)
[![Bilingual README](https://img.shields.io/badge/README-English%20%2B%20%E4%B8%AD%E6%96%87-475569?style=for-the-badge)](README.md)

</div>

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

[Preview](#preview) · [Install](#install) · [IDE](#standalone-ide) · [CLI](#antigravity-cli-status-line) · [Usage](#usage--management) · [Docs](#docs) · [Acknowledgements](#host-ui-chinese-and-acknowledgements) · [FAQ](#compatibility--faq) · [**简体中文**](README.zh-CN.md)

</div>

> [!NOTE]
> **Project Scope**: Focused exclusively on Antigravity (`agy`) context management—quota tracking, context composition, and `compact` / `Handoff` workflows—through policy-compliant Context Harness engineering without patching `app.asar`, rather than cosmetic skinning.

> [!TIP]
> **12-Language UI + 1-Click Host UI Chinese**: The language dropdown supports `English / 简体中文 / 繁體中文 / Français / 日本語 / 한국어 / Deutsch / Español / Русский / Tiếng Việt / Português (Brasil) / Türkçe`. Click `汉` in the panel header to translate the Antigravity Desktop UI live without patching `app.asar` (turning it off restores exact English). See [CHANGELOG.md](CHANGELOG.md) for all releases.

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
