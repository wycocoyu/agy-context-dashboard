# Agent 指南

本文件是 **AGY Context Dashboard** 面向 Agent 的精简入口。请保持它足够薄：用户文档留在 [README.md](README.md)，贡献流程留在 [CONTRIBUTING.md](CONTRIBUTING.md)，长篇实现说明留在 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)。如果本文件与 `package.json` 或上述文档发生冲突，先停下并指出冲突，不要自行猜测。

## 项目快照

AGY Context Dashboard 是 Google Antigravity（`agy`）的零第三方依赖插件。它展示 Token 吞吐速度、缓存命中率、上下文构成、账户额度、会话与请求历史、用量分析，以及可选的宿主界面汉化。

项目有三个彼此独立的用户侧运行界面：

1. 挂载在 Antigravity 输入框旁的桌面内嵌控件。
2. 由本地 sidecar 提供服务的独立侧边面板。
3. IDE 适配器以及可选的 CLI status line。

生命周期工具使用 Python 3.10+，本地 Node/CLI 工具使用 Node.js 20+。当前 CI 使用 Python 3.11 与 Node.js 24。

## 分支与自动化契约

| 分支 | 作用 | Agent 规则 |
| --- | --- | --- |
| `dev` | GitHub 默认分支与日常集成分支 | 从 `origin/dev` 创建主题分支，并把 PR 目标设为 `dev`。 |
| `main` | 稳定发版分支 | 只用于维护者从 `dev` 合并发版。普通功能、修复或文档 PR 不要提到 `main`。 |
| `beta` | 维护者拥有的实验线 | 当前指定用于仅限 beta 的实验，包括额度耗尽预测、移交新会话与内置 `agy-handoff` 技能。它不是发版分支、不是默认目标分支，也不是社区 PR 目标分支。只有维护者明确要求时，才能使用它或与 `dev` 同步。 |

普通分支上的自动化有意保持更窄：

- `Verify`（`.github/workflows/ci.yml`）只在目标为 `main` 的 push 或 PR 上运行，也可手动 `workflow_dispatch`。`dev` 或主题分支的推送和 PR 不会获得这套分支验证，因此本地验证证据很重要。手动触发时的 Windows 任务比普通 Ubuntu 任务覆盖更广，三平台浏览器与发版矩阵属于 tag 驱动的发版工作流。
- `Release`（`.github/workflows/release.yml`）由 tag 驱动。维护者把 `dev` 合入 `main` 后，在 `main` 上切 release tag。手动触发可以验证，但 publish 任务只在推送 `v*` tag 时运行。
- `Official host resources`（`.github/workflows/host-resources.yml`）是一个范围很窄的宿主机资源兼容例外，配置为在 `main` push、任意目标分支的 PR，以及 `Release` 工作流的 `workflow_call` 中运行。工作流是否启用属于运行时配置，依赖直接触发前先检查 Actions 状态。不要把它误当成完整 CI/CD 套件。
- `Verify` 与 `Official host resources` 的直接 push/PR 触发会忽略只改 `README.md`、`README.en.md`、`README.zh-CN.md` 和 `ide/README.md` 的变更。
- `Greetings` 与 `Feishu Notify` 是协作自动化，不是验证。

## 硬规则

1. 除非维护者明确指定其他目标分支，否则目标分支一律是 `dev`。
2. 不新增第三方 npm 或 pip 依赖。Playwright 只是可选验证工具，绝不能成为包依赖。
3. 绝不提交或打包 Antigravity 二进制、SDK 源码、宿主备份、账户凭据、会话正文或日志。
4. 不放宽 `tests/` 与 `sidecars/panel/tests/` 已断言的打包排除、白名单、内存或时间预算、数据最小化规则。
5. 保持渲染进程数据脱敏。前端界面只接收数值、状态、模型名和白名单内的元数据，不接收凭据或会话正文。
6. 不削弱宿主 CSP 或 Trusted Types。固定模板和 surface 适配器边界是安全模型的一部分。
7. 自动化测试不得操作用户真实安装的 App、账户数据或在线会话数据。Python 生命周期测试使用临时目录。显式实机手动检查属于另一类证据，必须保持显式选择启用。
8. 做外科手术式改动。实现聚焦修复时，不顺手重写无关 UI、文档或工作流文本。

## 命令

`package.json` 是这些命令的唯一事实源。如果 scripts 变化，必须在同一个 PR 中更新这张表。

| 命令 | 覆盖内容 |
| --- | --- |
| `npm test` | 先检查语言包嵌入是否同步，再运行 `sidecars/panel/tests/*.test.mjs` 与 `cli/tests/*.test.mjs` 的 Node 测试。 |
| `npm run test:lifecycle` | 运行 `tests/` 下的 Python 生命周期、打包、更新、平台、IDE 辅助工具与发版测试。 |
| `npm run test:ui` | 运行 17 个共享浏览器 UI 回归检查，覆盖主题、本地化、布局、悬停、子代理、采集状态、冷启动、控件生命周期、语言持久化、Token 用量、更新、上下文构成与宿主设置。 |
| `npm run test:ide` | 运行 IDE Node 测试，外加 IDE UI 与 webview-surface 检查。 |
| `npm run test:usage-ui` | 运行桌面与 IDE 的用量面板浏览器检查，以及用量性能和任务用量检查。 |
| `npm run test:panel-ui` | 运行侧边面板浏览器检查，覆盖面板布局、滚动布局手风琴、额度组、上下文洞察、多代理展示和状态条自定义。 |
| `npm run test:update-process` | 运行普通、junction、physical-target 与 runtime-data 场景的更新流程检查。 |
| `npm run package` | 通过 `python manage.py package` 构建桌面/CLI 发版 ZIP。 |
| `npm run release:prep` | 运行 `python tools/prepare-release.py`。维护者通常按 `CONTRIBUTING.md` 的说明显式传入版本号。 |
| `npm run preview:cli` | 不安装 CLI，直接预览 CLI status line。 |
| `npm run preview:motion` | 打开 density/motion 浏览器预览。 |

`npm run test:lifecycle` 按 `package.json` 调用 `python`。如果机器只提供 `python3`，直接等价命令是 `python3 -m unittest discover -s tests -v`。请明确报告这个环境差异，不要把缺少 `python` 可执行文件静默当成产品代码测试失败。

浏览器回归检查会动态导入 Playwright。可以通过 `PLAYWRIGHT_MODULE` 提供，也可以像 CI 一样临时安装但不保存依赖。缺少可选浏览器工具意味着对应检查没有运行，必须如实报告，不能把静态测试当作 UI 验证。

## 前端 UI 架构

### 共享展示基础

- `compat/i18n.cjs` 是共享的可序列化翻译与展示工厂函数。生成的语言包内容来自 `compat/locales/*.json`，通过 `node tools/sync-locales.mjs` 写入。编辑 JSON 源文件后要重新生成，并保持 `npm test` 通过。
- `compat/theme.cjs` 负责共享主题令牌与对比度行为。`compat/usage-ui.cjs` 负责可复用的用量仪表盘渲染。
- `sidecars/panel/format.mjs` 存放面板使用的共享格式化与纯展示辅助函数。

### 桌面内嵌控件

- `compat/inline-widget.cjs` 是在宿主主世界运行的自包含经典脚本，使用 Shadow DOM 把插件样式和宿主 App 隔离。
- `compat/runtime-ui.mjs` 发现宿主渲染进程，建立受限桥接，注入控件，并处理重连。
- `compat/ipc-host.cjs` 是宿主到本地 sidecar 的窄桥接。不要随意扩大它的 API 面。
- 宿主相关的输入框发现和标记注入安全逻辑归 surface 适配器，不要散落在共享控件里。IDE 实现位于 `ide/surface.cjs`。
- 内嵌 UI 按高密度设计：输入框旁是紧凑胶囊状态条，细节放悬浮卡片，模态界面管理键盘与焦点，窄布局下逐级降级而不是横向溢出。

### 独立侧边面板

- `sidecars/panel/main.mjs` 是本地 sidecar 和数据所有者，负责采集指标、暴露回环 API，并提供面板服务。
- `sidecars/panel/index.html`、`sidecars/panel/app.js` 与 `sidecars/panel/styles.css` 是可编辑的面板源码。
- `sidecars/panel/panel-source.mjs` 把这些可编辑源码打包成自包含经典脚本，因为自定义 scheme 的 sidecar 不能依赖 ES module 加载。要保留它显式的依赖边界。
- 面板分为 Session、Sessions、Requests、Insights 和 By model 视图。它复用同一套国际化、主题、格式化和用量渲染基础，而不是维护第二套设计系统。
- 运行 `node sidecars/panel/main.mjs` 可以打开 `http://127.0.0.1:17891` 的实时本地面板。这个预览要求 Antigravity App 已启动，它属于手动检查，不是确定性测试证据。

### IDE 适配器

- `ide/extension.cjs` 启动和停止 IDE 采集进程。`ide/main.mjs` 负责 IDE 侧采集。
- `ide/surface.cjs` 是专用 DOM 适配器。它用 DOM 操作构造固定模板来满足 Trusted Types/CSP 安全要求，绝不信任模型或宿主 HTML。
- IDE 2.6 风格、经过验证的 webview 框架复用共享输入框发现路径。旧版原生输入框处理保留在适配器内部。
- `ide/package.py` 构建 VSIX。新增运行时代码文件时，要同步维护它显式的模块清单。

### CLI status line

- `cli/statusline.mjs` 是官方 CLI `statusLine` 适配器的入口。
- `cli/render.mjs` 与 `cli/metrics.mjs` 把终端渲染和浏览器 UI 代码分开。不要把 DOM 代码耦合进 CLI 路径。

## 目录地图

| 路径 | 用途与入口 |
| --- | --- |
| `compat/` | 桌面兼容、渲染进程注入、内嵌控件、IPC 桥接、国际化/主题/偏好、更新与运行时辅助。先看 `compat/runtime-ui.mjs` 和 `compat/inline-widget.cjs`。 |
| `sidecars/panel/` | 本地指标 sidecar、独立面板 UI、用量/历史/洞察采集。先看 `sidecars/panel/main.mjs` 和 `sidecars/panel/app.js`。 |
| `ide/` | 独立 Antigravity IDE 适配器、采集器、surface 适配器、测试和 VSIX 打包。先看 `ide/extension.cjs` 和 `ide/main.mjs`。 |
| `cli/` | 官方 CLI status line 适配器。入口是 `cli/statusline.mjs`。 |
| `tools/` | 确定性 UI/资源/更新检查、语言包同步、README 素材生成和发版辅助工具。 |
| `tests/` | Python unittest，覆盖生命周期、打包、平台、更新、IDE 辅助工具和发版行为。 |
| `docs/` | 长篇行为说明、兼容性、隐私、用法、健壮性和手动验证笔记。 |
| `skills/` | 可选的内置面向 Agent 的技能。受功能开关控制的技能行为按产品代码对待，不按纯文档对待。 |

## 验证要求

- 运行覆盖改动面的最小确定性套件，然后报告精确命令和退出码。
- 共享逻辑或数据记账改动，运行 `npm test`。
- 安装、更新、打包或发版文件改动，运行 `npm run test:lifecycle`。如果打包行为受影响，再运行 `npm run package`。
- 内嵌控件、侧边面板、用量界面或 IDE UI 改动，运行表格中对应的 UI 命令。浏览器检查使用合成夹具，不能证明已登录真实 App 的手动场景。
- 实机手动验证使用正在运行的 Antigravity App，并遵循 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)。手动证据要和确定性测试证据明确分开。
- 不能只凭 lint、类型检查或部分测试宣称完成。必须说明哪些验证没有运行。
