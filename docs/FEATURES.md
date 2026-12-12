# Feature details

[English](#english) · [简体中文](#简体中文)

The README keeps one line per feature. This page has the full text. Version-specific verification notes live in [COMPATIBILITY.md](../COMPATIBILITY.md#teamwork-兼容验证v081).

README 每项只保留一行，完整说明见本页。与具体版本相关的验证记录见 [COMPATIBILITY.md](../COMPATIBILITY.md#teamwork-兼容验证v081)。

## English

- **Token usage, DSH-style.** Compact total tokens and an explicit **Cache hit rate:** hero pill (`缓存命中率：` / `快取命中率：`); hover for uncached input, cache reads, output, optional cache writes, and zero-cache miss surge counts (`cacheMissSurges`).
- **Split quota pace & 8-category context breakdown.** Hover the quota ring for five-hour/weekly balances, reset timers, elapsed-cycle pace markers, and sibling groups; hover Context for latest-request occupancy, host 8-category composition (`List`/`Bar`), compaction/checkpoint trends, and Host UI Chinese / language controls.
- **English, Simplified Chinese & Traditional Chinese.** English by default, with one-click switching across `English / 简体中文 / 繁體中文` (saved across restarts) plus opt-in live Host UI Simplified Chinese (`汉`).
- **Language survives restarts.** The inline widget and side panel share an atomic user preference file (`AntigravityPulse/preferences.json`), independent of the host's changing local port.
- **Hover delay and instant transition.** First hover waits 250ms to prevent accidental popups; clicks and keyboard focus open immediately. Moving between metrics stays instant while a card is open or for 350ms after leaving the controls. Leaving early or replacing the conversation/composer cancels a pending popup.
- **Stable menus.** Quota-group menus stay open across polling cycles while countdowns continue ticking.
- **Scrollable panel layout.** The side panel appearance popover offers a Scroll layout besides classic tabs: all five views become collapsible accordion sections in one continuous flow, several sections can stay open at once, collapsed sections skip rendering their heavy lists, and per-section open state plus the layout choice survive restarts.
- **Actual account data.** Remaining quota comes from the account API, not an estimate based on text length. Expired windows do not automatically become 100%.
- **Conversation-aware.** Switch chats without carrying the previous chat's throughput into a new one.
- **Subagent-aware.** Token/cache totals include the selected agent and its reachable descendants, with separate current-agent/subagent contributions. Speed and context describe the selected agent, while quotas remain account-wide. Background collection, request deduplication and saved totals keep nested tasks responsive. [Accounting and limits](USAGE.md#delegated-tasks-boost--teamwork--subagents).
- **Teamwork compatibility (v0.8.1).** Keep the strip through send/stop/cancel transitions and support deeply nested static agent badges. Conversation IDs come from the current input's DOM owner when available, including switches without a URL change. Hidden/inert or deeper editors are ignored; ambiguous visible inputs/badges are not guessed. Verification notes: [COMPATIBILITY.md](../COMPATIBILITY.md#teamwork-兼容验证v081).
- **Survives updates.** Plugin-owned runtime attachment reconnects after app updates, without modifying the application archive.
- **Persistent conversations.** TPS and cache statistics are saved separately for each conversation and account; reloads can recover saved statistics.
- **Compact-window support.** Full statistics reduce to four clickable icons (speed, cache, quota and context) when space is limited. Hover or click for details; language switching stays available in the context card. The strip hides only if the icons cannot fit safely and restores when space returns. Message controls hidden behind the composer do not cause scroll flicker.
- **Discoverable language settings.** English is the default. A compact bilingual first-use tip beside context opens the dashboard language dropdown at the bottom of its detail card. The panel, settings page and usage window share the same dropdown with twelve languages (`English / 简体中文 / 繁體中文 / Français / 日本語 / 한국어 / Deutsch / Español / Русский / Tiếng Việt / Português (Brasil) / Türkçe`). Preferences survive restarts. Choosing a language or closing the tip saves completion, so it does not return on restart. Closing the tip does not change the language; failed saves offer a retry. Subagent composers do not repeat the tip. Language changes do not change the UTC+8 usage accounting boundaries.
- **Theme adaptation.** Controls, cards and quota menus follow Antigravity's light/dark mode and custom background, card, text and accent colors, with readable text and OS fallback in standalone previews. Live changes require no restart or conversation reload.
- **Local collection.** The collector talks to loopback endpoints. It does not upload your metrics to a third-party service.


### Screenshots and highlights

Moved from the README.

<table>
<tr><th width="50%">v1.0.1 Non-modal Settings & Per-Item Color Picker</th><th width="50%">Light / Dark Theme & Custom Color Modes</th></tr>
<tr>
<td width="50%" valign="top"><img src="assets/settings-dialog.png?v=1.0.1" width="100%" alt="Non-modal Settings popover with light/dark mode, per-item colors, ordering, and visibility toggles"></td>
<td width="50%" valign="top"><img src="assets/theme-colors.png?v=1.0.1" width="100%" alt="Comparison of light default blue, light custom 4-item colors, and dark custom colors"></td>
</tr>
</table>

<table>
<tr><th width="50%">Daily and weekly activity</th><th width="50%">Usage by model (with Cache hit column)</th></tr>
<tr>
<td width="50%"><img src="assets/usage-overview.png?v=1.0.1" width="100%" alt="Token usage activity with daily and weekly contribution grids"></td>
<td width="50%"><img src="assets/usage-details.png?v=1.0.1" width="100%" alt="Model usage stacked chart, quota pool pills and model table with Cache hit column"></td>
</tr>
</table>

<img src="assets/density-modes.png?v=1.0.1" width="100%" alt="v1.0.1 three adaptive density tiers (Full, Compact-Text, Icons-Only) and persistent Minimal collapse">

**Keep working. Everything is in view across input strip and Side Panel.**

| See the speed | Know your quota & context | Global insights & zero noise |
| --- | --- | --- |
| Session decode TPS, E2E speed, TTFT (P50 / Latest), and model/tool times. | Split Gemini, Argon, and 3p Claude quota windows with elapsed-cycle pace markers alongside 8-category host context composition and trend lines. | Daily/Weekly and By model (with per-model Cache hit) first in Side Panel, plus Global Insights, Session Audit, USD cost estimates, and opt-in Host UI Chinese. |


## 简体中文

- **DSH 风格 Token 与缓存统计**：紧凑显示总 Token 与显式**缓存命中率**胶囊（`缓存命中率：` / `快取命中率：`）；悬停查看未缓存输入、缓存读取、输出、可选缓存写入及零缓存突增计数（`cacheMissSurges`）。
- **分池额度与 8 分类上下文拆解**：悬停额度环查看 5 小时/周余额、重置倒计时、周期时间基准线及兄弟额度组；悬停上下文查看最近请求占用、宿主 8 分类构成（`Bar` / `List` / `Map`）、压缩/检查点趋势以及宿主汉化与语言开关。
- **十二语言界面与宿主一键汉化**：默认英文，语言下拉框一键切换 `English / 简体中文 / 繁體中文 / Français / 日本語 / 한국어 / Deutsch / Español / Русский / Tiếng Việt / Português (Brasil) / Türkçe`（跨重启保留），并可按需实时开启宿主界面简体汉化（`汉`）。
- **语言设置跨重启保留**：内嵌条与侧边栏共用原子写入的 `AntigravityPulse/preferences.json` 用户配置文件，不依赖宿主每次启动变化的本地端口。
- **防误触悬停与快速切换**：首次悬停等待 250 毫秒，点击或键盘聚焦立即打开；卡片展开期间，以及鼠标离开控件后的 350 毫秒内，切换指标无需等待。提前移开鼠标、切换对话或替换输入区会取消尚未打开的弹窗。
- **菜单保持稳定**：打开额度组菜单时，轮询不会重建控件或关闭菜单，倒计时继续更新。
- **用真实数据**：余额读取账户接口，不根据生成字数推测，不将重置到期自动改成 100%。
- **切换对话**：统计跟随当前会话，新对话不沿用上一段对话的速率。
- **子代理用量汇总**：Token／缓存包含当前代理及其下级子代理，详情分别显示当前代理和子代理贡献。速率、上下文对应当前代理，额度仍为账号共享额度。后台汇总支持多层委派、请求去重和重启恢复。[统计口径及边界](USAGE.md#delegated-tasks-boost--teamwork--subagents)。
- **Teamwork 兼容（v0.8.1）**：发送、停止、取消状态切换时保留控件，支持深层嵌套和无 `title`／`span` 的静态代理徽章。优先读取当前输入框所属的 DOM 会话标识，URL 不变时也能切换统计；忽略隐藏、禁用及更深层输入框，存在歧义时不随意挂载。验证记录见 [COMPATIBILITY.md](../COMPATIBILITY.md#teamwork-兼容验证v081)。
- **更新后自动连接**：适配器保存在用户插件目录，默认安装不修改 App 归档。
- **对话统计持久化**：每个账号、每个对话分别保存 tok/s 与 cache，重新加载后可恢复。
- **适合紧凑窗口**：完整数值放不下时先保留速度、缓存、额度环与上下文四个图标，仍可悬停或点击查看详情；语言与宿主汉化开关保留在上下文卡里。连图标都放不下或确实碰撞宿主按钮时才隐藏，拉宽后恢复。消息按钮滚到输入框后面不会再导致控件消失。
- **可发现的首次语言引导**：默认英文，上下文旁提供紧凑的双语首次引导，点击展开卡片底部的语言下拉框；面板、设置页与用量窗口共用同一个十二语言下拉框。选择语言或关闭提示后写入完成状态，重启不再重复弹出；子代理输入框不重复显示，切换语言不影响 UTC+8 用量统计边界。
- **跟随主题配色**：控件、悬浮卡和额度菜单跟随 Antigravity 的深浅模式及自定义背景、卡片、文字和强调色，并保持文字可读；独立预览跟随系统，切换主题无需重启或重新加载对话。
- **不上传采集数据**：后台使用本机 loopback 接口，数值留在你的电脑。

### 截图与亮点

从 README 移入。

<table>
<tr><th width="50%">v1.0.1 非模态设置面板与四项自由换色</th><th width="50%">浅 / 深色主题与自定义指标配色对照</th></tr>
<tr>
<td width="50%" valign="top"><img src="assets/settings-dialog-zh.png?v=1.0.1" width="100%" alt="非模态设置弹层：支持浅/深色切换、四项独立调色、排序与显隐控制"></td>
<td width="50%" valign="top"><img src="assets/theme-colors-zh.png?v=1.0.1" width="100%" alt="浅色默认蓝色基调、浅色四项自定义配色与深色定制配色对照"></td>
</tr>
</table>

<table>
<tr><th width="50%">每日 / 每周活动</th><th width="50%">按模型统计用量（含缓存命中率列）</th></tr>
<tr>
<td width="50%"><img src="assets/usage-overview-zh.png?v=1.0.1" width="100%" alt="Token 用量活动概览，支持每日和每周贡献图"></td>
<td width="50%"><img src="assets/usage-details-zh.png?v=1.0.1" width="100%" alt="按模型统计柱状图、额度池汇总及含缓存命中率列的明细表"></td>
</tr>
</table>

<img src="assets/density-modes-zh.png?v=1.0.1" width="100%" alt="v1.0.1 三档自适应密度（Full / Compact-Text / Icons-Only）与 Minimal 极简折叠态对照">

**不用在多窗口间反复切屏，输入区与侧栏全掌握。**

| 看见速度 | 知道余额与上下文 | 洞察全局且少打扰 |
| --- | --- | --- |
| 会话解码 TPS、端到端（E2E）速率、首字（P50/最新）与模型 / 工具耗时。 | Gemini、Argon 与 3p Claude 的 5h/周余额、周期时间基准线、宿主 8 分类上下文构成与趋势图。 | 每日/每周活动与按模型用量（含缓存命中率）置顶，支持全局洞察、会话审计、USD 费用估算与可切宿主界面汉化。 |

