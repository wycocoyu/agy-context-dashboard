# 健康检查诊断（health-check diagnostics / doctor）需求说明

- 状态：需求已按源码勘察定稿，待 Team Leader 确认第 9 节开放问题后进入实现。
- 适用版本：`agy-context-dashboard v1.0.18`（`package.json:3`，`plugin.json:5`）。
- 撰写日期：2026-12-06。
- 证据约定：所有"事实来源"均标注本仓 `file:line`，实现前需逐条复核；repo wiki 在本会话为 AUTH_REQUIRED，未使用任何知识库结论。

---

## 1. 功能目标与使用者场景

### 1.1 目标

提供一个**只读、一次性、可脚本化**的诊断入口 `python manage.py doctor`，把现在散落在 `manage.py status`（`manage.py:792-849`）、`status-cli`（`cli/lifecycle.py:220-246`）、`integration-state.json` 健康文件（`compat/runtime-ui.mjs:256-266`）和 `docs/ROBUSTNESS.md:135` 人工诊断顺序里的知识，收敛为一套**结构化检查项 + pass/warn/fail 判定 + 修复建议**，让支持者和开发者在一台机器上 60 秒内回答："装了什么、哪里坏了、下一步跑哪条命令"。

现状的缺口（为什么要做）：

- `manage.py status` 已经输出安装态 JSON，但只覆盖桌面安装（`manage.py:810-827`），不含 Node/Python 运行时探测、端口归属验证、`.data`/数据目录可写性、语言持久化完整性、更新事务残留等；用户要自己拼诊断链。
- 诊断顺序目前写在文档里靠人执行（`docs/ROBUSTNESS.md:135`：`status` → 健康文件 `checkedAt` → 原生侧面板 → 本地日志）。
- `tools/check-*.mjs` 40+ 个脚本全部面向**仓库代码回归**（`package.json:11-17`），没有一个面向**用户机器现场诊断**。

### 1.2 使用者场景

| 角色 | 场景 | 期望看到 |
| --- | --- | --- |
| 终端用户（Windows/macOS/Linux） | 安装后控件/面板/状态栏不出来，向维护者求助 | 一条命令的红色 fail 行 + 可直接复制的修复命令 |
| 维护者/支持者 | 远程排障，让用户贴诊断结果 | `--json` 输出，字段稳定、不含邮箱/凭据/正文，可直接贴 issue |
| CI / 打包验证 | 三系统冒烟安装后确认环境自洽 | 退出码门控（0 通过 / 1 失败），与现有 `tools/check-*.mjs` 非零退出约定一致 |
| IDE 扩展用户 | 执行 `Antigravity Dashboard: Show IDE Status` 后想知道"为什么没挂上" | 复用现有 Output 渠道文本（`ide/extension.cjs:26-30`），Phase 2 决策见第 4、9 节 |

### 1.3 用户流程（首版）

1. 用户在项目目录（或解包的发行 ZIP 目录，`manage.py:44-46` 的 DIST_FILES 已含 `manage.py`、`compat`、`cli`、`ide`）运行 `python manage.py doctor`。
2. 终端逐组打印检查行与汇总；需要机器读取时改用 `--json`。
3. 用户按 fail 行的修复建议重跑；`doctor` 本身永远不改变系统状态（唯一例外见 3.5 与 D1）。

---

## 2. 检查项清单

### 2.0 约定

- 严重级别只描述"该检查 fail 时对使用的影响面"，与本次运行的实际 status 分开记录。
- status 取值：`pass` / `warn` / `fail` / `skip`（skip 必须带 `reason`）。
- 默认 scope = `core,desktop,cli,update`；`--scope all` 追加 `ide,release,dev`；`--scope a,b` 自选。
- 所有外部探测命令必须带超时（单项 ≤ 5 s，端口/渲染类 ≤ 10 s），复用 `default_probe_runtime` 的 `timeout=5` 风格（`compat/sidecar_runtime.py:96-125`）。
- 所有路径解析必须走 `compat/platform_paths.py:8-36` / `compat/platform.mjs:49-73` 的同一套语义，并尊重环境覆盖：`AG_PULSE_PROFILE`、`AG_PULSE_APP_ASAR`、`AG_PULSE_APP_RESOURCES`、`AG_PULSE_LOG`、`AG_PULSE_PORT`、`AG_PULSE_REMOTE_BRIDGE_PORT`、`ANTIGRAVITY_EXECUTABLE_DATA_DIR`、`ANTIGRAVITY_SIDECAR_WEB_PORT`、`ANTIGRAVITY_AGENTAPI_EXE`（`compat/platform_paths.py:30-33`、`compat/platform.mjs:60-72`、`sidecars/panel/main.mjs:45,407,434,458`）。这是测试可做无副作用夹具的前提。

### 2.1 A 组 运行时环境（scope: core，4 项）

| ID | 检查项 | 事实来源 | pass / warn / fail | 级别 | 修复建议 |
| --- | --- | --- | --- | --- | --- |
| A1 `runtime.os` | 操作系统受支持 | doctor 进程 `sys.platform`；判定基准 `compat/platform_paths.py:12-29`（仅 win32/darwin/linux） | pass：三平台之一；fail：其他 → **doctor 立即终止，退出码 2**（后续检查无法定义路径） | high | 无（说明支持范围） |
| A2 `runtime.python` | Python ≥ 3.10 且 spawn 可用 | 自身 `sys.version_info`；交叉基准 `docs/CLI.md:7`、`sidecars/panel/updater.mjs:28`（sidecar 内 python probe `>= (3,10)`）；`shutil.which('python3'/'python')`（Windows 用 `python`，同 `manage.py:58-59`） | pass：≥3.10 且 PATH 有可 spawn 解释器；warn：版本达标但 which 找不到（updater 的 `pulseUpdatePython` probe 会失败）；fail：<3.10 | high | 安装/切换到 Python 3.10+ |
| A3 `runtime.node-cli` | Node ≥ 20（CLI 适配器与 tools 用） | `shutil.which('node')` + `node --version`，判据复用 `cli/lifecycle.py:128-139`（`major < 20` 拒绝） | pass：≥20；warn：PATH 缺失但已安装 sidecar.json 配置了可用绝对路径 command（`--node` 场景，`docs/CLI.md:38`）；fail：缺失且无替代，或 <20 | high | 安装 Node 20+，或 `install-cli --node /abs/path/node` |
| A4 `runtime.node-sidecar` | sidecar 运行时 ≥ 22.13 且 `node:sqlite` 可用 | 读取已安装 `~/.gemini/config/plugins/antigravity-pulse/sidecars/panel/sidecar.json`（`cli/lifecycle.py:45-47` 同根路径；`read_sidecar_config` `compat/sidecar_runtime.py:128-137`）的 `command`/`env`；spawn probe 复用 `default_probe_runtime`（`compat/sidecar_runtime.py:14,16-21,96-125`） | pass：probe 退出 0；fail：probe 非 0 或配置缺失/损坏；skip：未安装桌面（B1 fail 时联动 skip） | high | 把 Node 22.13+ 装到 ASCII 路径后 `python manage.py install`（触发 `adapt_sidecar_file`，`compat/sidecar_runtime.py:396-419`；文案基准 `compat/sidecar_runtime.py:388-392`） |

### 2.2 B 组 桌面安装态（scope: desktop，4 项）

| ID | 检查项 | 事实来源 | pass / warn / fail | 级别 | 修复建议 |
| --- | --- | --- | --- | --- | --- |
| B1 `plugin.installed` | 插件目录与元数据有效 | `PLUGIN = ~/.gemini/config/plugins/antigravity-pulse`（`manage.py:38`）；`plugin.json` 的 `name == 'antigravity-pulse'`、`version` 匹配 `^\d+\.\d+\.\d+$`（同 `sidecars/panel/updater.mjs:110`） | pass：有效；fail：目录存在但元数据无效；skip（带 reason "desktop not installed"）：目录不存在 | high | `python manage.py install` |
| B2 `plugin.enabled` | 宿主配置启停态 | `~/.gemini/config/config.json` → `plugins['antigravity-pulse'].enabled`（`manage.py:39,794`） | pass：installed 且 enabled；warn：installed 但显式禁用；fail：config.json 存在但不可解析/形状非法（`manage.py:474-475` 同判据） | medium | `python manage.py enable`；config 损坏时备份后删除该文件由宿主重建 |
| B3 `plugin.integrity` | 混合源码标记与影子目录 | `MIXED_SOURCE_MARKERS = ('manage.py', '.git', 'install.ps1', 'install.sh')`（`manage.py:50`）；`_has_mixed_source_markers`、`_scan_plugin_conflicts`（`manage.py:795-796`）；保留名不算冲突（`manage.py:51-55`） | pass：干净；fail：任一 marker 命中或存在影子目录，evidence 复用 `pluginConflictHint` 文案逻辑（`manage.py:830-842`） | high | 按 hint：完全退出宿主、整体移出冲突目录、从外部源码目录重装 |
| B4 `plugin.host-archive` | 宿主 app.asar 定位与可恢复性 | `APP` 候选路径（`compat/platform_paths.py:15-27`）；`toolbarAdapterRecoverable = APP.exists() and original_for_current(...) is not None`（`manage.py:821`）；备份目录 `AntigravityPulseBackups`（`compat/platform_paths.py:36`） | pass：APP 存在；warn：APP 不存在（panel-only/CLI-only 用户可接受，`manage.py:476-478` 允许 panel_only 无 APP）；fail：APP 含补丁标记但无可验证备份（`manage.py:745-750` 同判据） | medium | 自定义路径安装传 `--app-path`；绝不手写覆盖未知归档（`manage.py:735`） |

### 2.3 C 组 sidecar 进程与本地端口（scope: desktop，5 项）

| ID | 检查项 | 事实来源 | pass / warn / fail | 级别 | 修复建议 |
| --- | --- | --- | --- | --- | --- |
| C1 `sidecar.owner` | 活跃 sidecar 记录与进程真实性 | `<dataDir>/active-sidecar.json` 记录 `{pid, startedAt, token}`（`compat/sidecar-owner.mjs:13,63`；`valid()` `compat/sidecar-owner.mjs:7`）；PID 存活判据 `process.kill(pid,0)`/EPERM（`compat/sidecar-owner.mjs:6`）；命令行含 `main.mjs` 校验复用 `_is_sidecar_process`（`manage.py:428-450`，Windows PowerShell / POSIX `ps -ww`） | pass：记录有效且进程为 sidecar；warn：无记录且宿主未运行（standalone 未启动属正常）；fail：记录存在但 PID 已死，或 PID 存活而命令行不匹配（被其他进程复用 PID） | high | 完全退出并重开宿主（所有权语义 `docs/ROBUSTNESS.md:52`）；或 `node sidecars/panel/main.mjs` 起 standalone |
| C2 `sidecar.port` | 监听端口归属与 PID 一致 | 平台端口归属：Linux `/proc` socket inode（`docs/ROBUSTNESS.md:35`）、macOS `/usr/sbin/lsof -nP -a -p <pids> -iTCP -sTCP:LISTEN -Fpn`（`ide/discovery.mjs:209`、`docs/ROBUSTNESS.md:35`）、Windows 单次隐藏 netstat/Get-CimInstance 精确 PID 匹配（`docs/ROBUSTNESS.md:42`、`manage.py:431-437`） | pass：C1 的 PID 恰持有其 HTTP 监听端口；warn：多 standalone 实例并存——**拒绝猜测**（`docs/ROBUSTNESS.md:35`），列 PID 不选主；fail：端口持有者 ≠ 记录 PID（对应 401 故障链，`docs/ROBUSTNESS.md:6`） | medium | 无任务运行时完全退出重开；保留"凭据须与端口同进程"说明 |
| C3 `sidecar.http` | 面板 HTTP 服务活性 | standalone：GET `http://127.0.0.1:${AG_PULSE_PORT ?? 17891}/api/integration`（`sidecars/panel/main.mjs:458,548`，仅 loopback）；host-managed：改用 `ANTIGRAVITY_SIDECAR_WEB_PORT` 端口（`sidecars/panel/main.mjs:407`）；宿主 SDK 另有 `/healthz` 心跳（3 次失联自动重启，`compat/host-i18n-dict.json:2317`），doctor 只读探测不干扰 | pass：200 + JSON 且 `checkedAt`（`compat/runtime-ui.mjs:259`）距今 < 30 s；warn：端口未监听且宿主未运行；fail：监听但非 JSON / `checkedAt` 超阈 / 连接被非本应用进程持有（与 C2 交叉） | high | 重启面板或宿主；standalone 预览 `node sidecars/panel/main.mjs`（`docs/DEVELOPMENT.md:40-43`） |
| C4 `sidecar.lock-residue` | 所有权临时文件残留 | `<dataDir>/active-sidecar.json.lock`、`active-sidecar.json.<token>.tmp`（`compat/sidecar-owner.mjs:37,77`）；自愈判据照抄：holder 死亡，或 mtime 距今 > 10 s（`compat/sidecar-owner.mjs:46`） | pass：无残留；warn：残留且按上列判据"会被下次 claim 自动回收"（只报告，**doctor 不删除**，`compat/sidecar-owner.mjs:138-139` 保留 marker 的语义） | low | 无需动作；仅当反复出现提示重启宿主 |
| C5 `port.remote-bridge` | Remote SSH 桥端口 | `settings.json` 的 `remoteBridgePort` / `remoteEndpoints`（`manage.py:824-825`；配置入口 `set-remote-bridge` `manage.py:888-895`）；桥端点 GET `/api/health`（`compat/remote-ssh.mjs:482-507`），并验证其 Host/Origin 白名单拒绝语义不被 doctor 探测触发误判（`sidecars/panel/tests/remote-ssh.test.mjs:111-122`） | pass：已配置且 loopback 监听、`/api/health` 返回 ok；skip：未配置；fail：已配置但无监听或应答方非桥进程 | medium | `python manage.py set-remote-bridge <port>` 重配或 `--off` 清理 |

### 2.4 D 组 数据目录与持久化（scope: core；D5 为 dev，5 项）

| ID | 检查项 | 事实来源 | pass / warn / fail | 级别 | 修复建议 |
| --- | --- | --- | --- | --- | --- |
| D1 `fs.data-dir` | sidecar 数据目录存在且可读写 | 路径：`ANTIGRAVITY_EXECUTABLE_DATA_DIR` 或 `~/.gemini/antigravity/sidecar_data/antigravity-pulse/panel/data`（`manage.py:421-425`、`compat/platform.mjs:71`）；写入探针：目录内 `<rand>.doctor-probe.tmp` → `os.replace` 原子替换（复用 `_atomic_write_json` 模式 `compat/sidecar_runtime.py:140-145`）→ 立即删除 | pass：存在（或可创建）且探针写删成功；fail：EACCES/只读/满盘（记录 errno 与 errno 文本，不自动 chmod/chown）；skip 不允许（本项恒执行） | high | 按 errno 提示修复目录属主/磁盘空间；若用环境变量重定向，确认 `ANTIGRAVITY_EXECUTABLE_DATA_DIR` 生效条件（仅当 HOME 未被重映射，`manage.py:422-424`） |
| D2 `fs.integration-state` | UI 桥健康文件 | `<dataDir>/integration-state.json`（`compat/runtime-ui.mjs:256-266`，同键内容 10 s 内跳写、ENOENT 退避 30 s，`sidecars/panel/tests/perf-guards.test.mjs:238`）；新鲜度阈值 15 s 沿用 `ide/extension.cjs:28`；诊断顺序语义 `docs/ROBUSTNESS.md:135` | pass：可解析且 `checkedAt` < 15 s 且 `state ∈ {mounted, waiting-for-composer}`；warn：可解析但过期（后台在跑、渲染桥未挂）或 `state ∈ {waiting, reconnecting, disabled}`；fail：JSON 损坏；skip：文件不存在且 C3 判定宿主未运行 | medium | 视 `state`/`reason` 指向：`debug-port-disabled` → G1 修复命令；`reconnecting` → 等待或重启宿主 |
| D3 `fs.settings` | 主设置文件完整性 | `<local>/AntigravityPulse/settings.json`（`compat/platform.mjs:60`、`compat/platform_paths.py:35`）；字段核查：`profile` 指向目录存在、`appResources` 指向文件存在、`remoteBridgePort` 若存在为合法端口 | pass：缺失（用默认，`manage.py:809` 容忍）或有效；warn：字段指向不存在路径；fail：存在但不可解析（会连带 `manage.py:794,809` 读空，安装态失真） | medium | 备份后删除该文件，重跑 `python manage.py install`；字段异常时用 `AG_PULSE_PROFILE` 临时指回 |
| D4 `fs.preferences` | 语言/主题持久化 | `<local>/AntigravityPulse/preferences.json`（`compat/preferences.mjs:226-227`；原子写与序列化保护语义 `docs/ROBUSTNESS.md:46`）；`language ∈ {en, zh-CN, zh-TW}`（`cli/lifecycle.py:98-99`） | pass：缺失（回退 en，`docs/CLI.md:38`）或可解析且枚举合法；warn：可解析但含未知键（版本漂移信号）；fail：JSON 损坏（语言/主题/条形布局偏好会静默丢失，`sidecars/panel/main.mjs:425` 保存会失败） | medium | 备份后删除该文件由插件原子重建 |
| D5 `fs.dev-data` | 仓库 `.data/` 工件目录（开发机） | 仓库根 `.data/`（`.gitignore:5`；发行排除 `manage.py:47` IGNORED 含 `.data`）；写探针同 D1 | pass：可写或不存在但父目录可建；warn：不存在（tools 校验脚本首跑会自动建）；fail：存在但不可写；skip：非 git 工作区（安装的发行包） | low | 修正目录权限；不要把手工数据放进 `.data` 期望进包 |

### 2.5 E 组 更新 / 发布状态（scope: update；E4 为 release，4 项）

| ID | 检查项 | 事实来源 | pass / warn / fail | 级别 | 修复建议 |
| --- | --- | --- | --- | --- | --- |
| E1 `update.transaction` | 更新事务残留 | `<PLUGIN>/.antigravity-pulse-update-transaction`、`.antigravity-pulse-update-backups`（保留名 `manage.py:51-55`）；mtime 距今 > 24 h 视为"上次更新中断" | pass：无残留；warn：残留且近期（更新进行中/刚完成）；fail：残留 > 24 h 且 B3 判定目标目录版本混杂 | medium | 重跑 `python manage.py install` 让事务收敛；**不得手动删 backups**（只有 SHA256 全等才允许恢复，`docs/ROBUSTNESS.md:27`） |
| E2 `update.lock` | 生命周期锁占用 | `<PLUGIN 父目录>/.antigravity-pulse-update.lock`（`compat/update-lock.py:39`）；探测方式：非阻塞 `fcntl.flock(LOCK_EX|LOCK_NB)` / `msvcrt.locking(LK_NBLCK)`（`compat/update-lock.py:50-55`），成功即立刻解锁；拒绝 link 锁（`compat/update-lock.py:41-42`） | pass：可获取（无其他生命周期操作）；warn：被占用（另一进程在装/卸，报告但不等待）；fail：锁路径本身是 symlink/junction | medium | 有占用时等待其结束后重跑；doctor 绝不删锁（`compat/update-lock.py:70` "Never unlink"） |
| E3 `update.version` | 已装版本 vs 源码版本 | 已装 `plugin.json` 版本 vs `source_version(SOURCE)`（`cli/lifecycle.py:65-76,228-241` 的 stale 逻辑同判据；升级提示语义 `docs/CLI.md:25`） | pass：一致；warn：不一致或已装副本无版本记录（stale）；skip：B1 未安装 | low | `python manage.py install`（桌面）；CLI 同步用 `install --with-cli` 或 `install-cli` |
| E4 `release.artifacts` | 发行 ZIP 与校验值 | `dist/antigrative-dashboard-<version>.zip` + 同名 `.zip.sha256`（生成逻辑 `manage.py:851-870`，含 sha256 文本格式 `{digest}  {name}`） | pass：两者存在且重算 SHA256 等于记录；warn：无产物（非发布机）；fail：digest 不符（产物被改动） | low | `python manage.py package` 重出包；发布链路走 `npm run release:prep`（`package.json:18`） |

### 2.6 F 组 CLI 状态栏（scope: cli，6 项）

事实基目录：`~/.gemini/antigravity-cli/`（`cli/lifecycle.py:45-47`），运行目录 `antigrative-dashboard/`，恢复记录 `.antigrative-dashboard-install.json`，宿主配置 `settings.json` 的 `statusLine`。

| ID | 检查项 | 事实来源 | pass / warn / fail | 级别 | 修复建议 |
| --- | --- | --- | --- | --- | --- |
| F1 `cli.runtime` | 适配器文件已安装 | `<base>/antigrative-dashboard/cli/statusline.mjs` is_file + `installation.json` 的 `name == 'antigrative-dashboard-cli'`（`cli/lifecycle.py:12,59,225-227`） | pass：已安装；fail：`statusline.mjs` 缺而恢复记录声称已装；skip：`uninstall` 语义的"未安装"（`cli/lifecycle.py:190-192`），status=skip 附 reason | high | `python manage.py install-cli` |
| F2 `cli.configured` | statusLine 仍归本适配器且启用 | `settings.json.statusLine` 与恢复记录匹配 `owns()`（`cli/lifecycle.py:142-145,224`）；`enabled` 判据 `cli/lifecycle.py:231-236` | pass：installed+configured+enabled；warn：installed 但 statusLine 已被用户换成别的（"保留后改选择"是设计行为，`cli/lifecycle.py:211`）；fail：恢复记录名/schema 不符（`cli/lifecycle.py:159-160,165`） | medium | 重装 `python manage.py install-cli`；记录损坏时按提示人工核对，不自动改 |
| F3 `cli.links` | 安装路径无符号链接/junction | `regular()` 判据：`is_symlink` 或 `resolve() != absolute()`（含 Windows junction，`cli/lifecycle.py:50-53`），检查 `base`、`settings`、`root`、`backup` | pass：全部真实路径；fail：任一路径为链接（生命周期会拒绝读写） | medium | 移除异常链接后重装；参照 F2 记录位置核对 |
| F4 `cli.stale` | CLI 副本版本落后 | `inspect_status()` 的 `version`/`sourceVersion`/`stale`（`cli/lifecycle.py:228-241`；提示语义 `docs/CLI.md:25`） | pass：一致；warn：`stale` 或版本缺失 | low | `python manage.py install-cli` 或 `install --with-cli` |
| F5 `cli.render` | 状态栏渲染 smoke test | spawn `node <root>/cli/statusline.mjs --preview --json --no-color`（`package.json:9` preview:cli、`docs/CLI.md:20`；`--json` 语义 `docs/CLI.md:52,66`），timeout 10 s；优先测**已安装副本**，未安装时测源码副本并标注 | pass：exit 0 且 stdout 为合法 JSON；fail：非零退出、超时或 JSON 解析失败；skip：A3/A4 判定无可用 Node | high | 按 stderr 定位；重装 `install-cli`；Windows 编码问题参考 PowerShell EncodedCommand 传输说明（`cli/lifecycle.py:107-121`） |
| F6 `cli.lock` | CLI 生命周期锁残留 | `<base>/.antigrative-dashboard.lock`（O_EXCL 文件锁，`cli/lifecycle.py:83-87`；崩溃后处置文案 `cli/lifecycle.py:87`） | pass：无；warn：存在（锁内无 PID，doctor 无法证明持有者，不删除不改 mtime） | low | 确认无并行 install/uninstall 进程后人工删除该文件 |

### 2.7 G 组 IDE / 桌面挂载点（scope: desktop；G3/G4 为 ide，4 项）

| ID | 检查项 | 事实来源 | pass / warn / fail | 级别 | 修复建议 |
| --- | --- | --- | --- | --- | --- |
| G1 `desktop.debug-port` | 桌面宿主 loopback 调试端口 | `_current_profile()`（env `AG_PULSE_PROFILE` > settings `profile` > 平台默认，`manage.py:410-418`）下 `DevToolsActivePort` 文件（`manage.py:804`）；宿主版本要求来自 `inspect_host_archive`（`manage.py:799,818`；2.33+ 需 `--remote-debugging-port=0 --remote-debugging-address=127.0.0.1`，`sidecars/panel/main.mjs:377-382`） | pass：文件存在；fail：宿主 ≥2.33 且缺失（evidence.message 复用 `debugPortHint` 文案，`manage.py:843-848`）；warn：缺失但 `hostRequiresDebugFlag` 为 false | high | `python manage.py install-launcher` 或 `python manage.py launch --relaunch` |
| G2 `launch.config` | 桌面启动入口已配置 | `inspect_desktop_launch`（`compat/launch-config.mjs`，经 `manage.py:819` 消费）记录 `managedLaunch`（`manage.py:754`） | pass：入口含 debug flags 或宿主不需要；warn：需要且未配置（`ui.health.launchConfigured=false` 场景，`sidecars/panel/tests/runtime-ui.test.mjs:343-345`）；fail：入口文件不可读/被改坏 | medium | `python manage.py install-launcher`；卸载对照 `uninstall-launcher`（`manage.py:901`） |
| G3 `ide.extension-state` | IDE 扩展挂载健康记录 | `<IDE globalStorage>/integration-state.json`，即 `<IDE profile>/User/globalStorage/you-should-know-me.antigrative-dashboard-ide/`（`ide/README.md:102-113`、`ide/extension.cjs:13,28`）；新鲜度 15 s、`state=='mounted'` 判据照抄 `ide/extension.cjs:28`；开关 `antigrativeDashboard.ide.enabled`（`ide/extension.cjs:16`） | pass：checkedAt < 15 s 且 mounted；warn：无记录或过期（IDE 未启动/未开调试端口）；fail：`antigrativeDashboard.ide.enabled` 为 true 但记录 state 为失败类值且持续过期 | medium | 完全退出 IDE，用带 `--remote-debugging-port=0 --remote-debugging-address=127.0.0.1` 的入口重开（`ide/README.md:48-64`） |
| G4 `ide.process-lineage` | IDE 进程谱系与端口配对 | 判定基准 `ide/discovery.mjs`：root 持有 debugPort（`ide/discovery.mjs:113-124`）、`ideServer`/`agyServer` 命令行特征（`ide/discovery.mjs:49-57`）、`--hub-port` 交叉验证（`ide/discovery.mjs:59-80,136-144`）；数据源命令 `Get-CimInstance Win32_Process` / `/bin/ps -ww -axo pid=,ppid=,uid=,args=` / `lsof`（`ide/discovery.mjs:155-212`） | pass：选出唯一 server 行；warn："Waiting for the IDE main language server"（`ide/discovery.mjs:146`）类未就绪；fail："Multiple Antigravity IDE instances own the renderer port"（`ide/discovery.mjs:124`）或端口不属 IDE（`ide/discovery.mjs:123`）；skip：非 ide scope 或 IDE 未运行 | medium | 关闭多余 IDE 实例或完全重启；不自动终止任何进程 |

> G4 在 Node 侧已有完整实现（`ide/discovery.mjs`）。doctor（Python）实现本项时二选一：直接按上述 `file:line` 的判据用 Python 重实现同等探测，或在 A3/A4 判定可用时 `node -e` 桥接调用。**判据语义必须与 `ide/tests/discovery.test.mjs` 现有断言一致**，由实现阶段定夺，不在需求内锁定。

### 2.8 H 组 跨平台差异（scope: core，4 项）

| ID | 检查项 | 事实来源 | pass / warn / fail | 级别 | 修复建议 |
| --- | --- | --- | --- | --- | --- |
| H1 `platform.port-tools` | 端口/进程探测工具可用 | macOS `/usr/sbin/lsof` 固定路径（`ide/discovery.mjs:209`）；Linux `/proc` 可读（`docs/ROBUSTNESS.md:35`）；Windows `powershell.exe -NoProfile` 可用且非 ConstrainedLanguage（探测即 `manage.py:431-437` 的调用形态，timeout 3 s） | pass：所需工具可用；warn：工具缺失/超时 → **所有依赖它的检查（C2、G4 等）降级为 skip 并注明原因**，不得误判 fail | low | 说明缺哪个工具及受影响检查项 |
| H2 `platform.win-ascii` | Windows 非 ASCII 路径 / agy-node.cmd shim | 判据完全复用 `sidecar_runtime.py`：路径非 ASCII 探测（`compat/sidecar_runtime.py:38-41,334-336`）、shim 内容非 ASCII（`compat/sidecar_runtime.py:264-270`）、shim broken 探测（`compat/sidecar_runtime.py:338-340`）、已 patched 的 custom command 校验（`compat/sidecar_runtime.py:295-317`） | pass：无触发条件，或 sidecar.json 已指向可用绝对路径；fail：触发条件存在且已装 sidecar `command` 仍为裸 `node` 且 probe 失败；skip：非 win32 | high | 按 `compat/sidecar_runtime.py:388-392` 官方文案：装 Node 22.13+ 到 ASCII 路径（如 `C:\Program Files\nodejs\`）后重跑安装 |
| H3 `platform.headless` | WSL / SSH 无显示环境识别 | `isRemoteHeadlessHost`：`SSH_*` env、`WSL_DISTRO_NAME`/`WSL_INTEROP` 且无 DISPLAY（`compat/platform.mjs:40-47`） | 恒 pass/warn：判定结果写入 evidence；headless=true 时将 GUI 依赖检查（C3 host-managed 子分支、G1、G3）标 skip(reason=headless) | low | 无（提示远端场景能力边界，配合 remote-bridge C5 使用） |
| H4 `platform.logs` | 宿主日志候选路径可解析 | `logCandidates`（`compat/platform.mjs:64-68`：macOS 主路径 `~/Library/Logs/Antigravity/language_server.log`、profile 回退、Windows `~/.gemini/antigravity/logs` 兜底、`AG_PULSE_LOG` 覆盖；macOS 路径差异背景 `docs/ROBUSTNESS.md:44`）；仅探测存在+可读，**只统计行数窗口，不输出正文** | pass：≥1 候选可读；warn：全部缺失；skip：隐私模式要求下用户显式 `--no-logs` | low | 用 `AG_PULSE_LOG` 指到实际日志；不要把原始宿主日志直接公开（`docs/ROBUSTNESS.md:135`） |

### 2.9 汇总

- 检查项总数 **36**。
- 按严重级别：high **13**（A1-A4、B1、B3、C1、C3、D1、F1、F5、G1、H2），medium **14**（B2、B4、C2、C5、D2、D3、D4、E1、E2、F2、F3、G2、G3、G4），low **9**（C4、D5、E3、E4、F4、F6、H1、H3、H4）。
- 按 scope：默认（core+desktop+cli+update）执行 **32** 项；`--scope all` 追加 D5、E4、G3、G4 共 **4** 项。
- 任务要求的覆盖面核对：Node/Python 运行时（A1-A4）、sidecar 进程与端口（C1-C5）、`.data` 与数据目录读写（D1、D5）、配置与语言持久化（B2、D3、D4）、更新/发布状态（E1-E4）、CLI 状态栏（F1-F6）、IDE 挂载点（G1-G4）、跨平台差异（H1-H4）。

---

## 3. 对外契约

### 3.1 CLI 调用形态

```text
python manage.py doctor [--json] [--scope core,desktop,cli,update,ide,release,dev|all]
                        [--check <id> ...] [--strict] [--no-color]
                        [--timeout <seconds>] [--output <path>] [--quiet]
```

- 入口挂在 `manage.py` 现有 argparse 子命令体系（`manage.py:876-913`），Linux/macOS 文档口径用 `python3`（`docs/CLI.md:17`）。
- `--json`：stdout 输出单个 JSON 文档（见 3.4），人类文本全部抑制。
- `--scope`：逗号分隔；默认 `core,desktop,cli,update`；`all` = 全部。`--check` 按 ID 精确选择，可与 scope 叠加。
- `--strict`：warn 也计入非零退出。
- `--timeout`：总体预算，默认 60 s；单项上限见 2.0。超时行为：该检查记为 `warn`，`evidence.reason='timeout'`，不算 fail。
- `--output <path>`：把 JSON 写入用户指定路径；默认**不落盘**（写文件红线见 5）。
- `--no-color` / `NO_COLOR` / `TERM=dumb` 关色，与状态栏同一套约定（`docs/CLI.md:54`）。
- 退出码约定（在 manage.py 现有 0/1 约定（`manage.py:941-943`）基础上扩展出 2）：

| 退出码 | 含义 |
| --- | --- |
| 0 | 无 fail（允许 warn/skip；`--strict` 时无 warn 才为 0） |
| 1 | 至少一项 fail（检查跑完了，环境有问题） |
| 2 | doctor 自身无法运行：平台不受支持（A1）、参数错误、内部异常。此时 stdout 不保证完整 schema，stderr 输出一行 `Antigravity Dashboard: <error>`（沿用 `manage.py:942` 文案形态） |

- doctor 是纯只读进程：不 spawn 宿主、不启停 sidecar、不写注册任何计划任务（本会话同样适用"不得启停常驻进程"约束）。

### 3.2 人类可读输出

结构（终端示例，Windows 上命令为 `python`）：

```text
Antigravity Dashboard Doctor · v1.0.18 · darwin · 2026-12-06T02:15:04Z
[ OK ] A4  runtime.node-sidecar     installed sidecar runtime passes 22.13+node:sqlite probe (command=node)
[WARN] C2  sidecar.port             2 standalone instances detected; refusing to guess the owner (pids: 4112, 4390)
[FAIL] G1  desktop.debug-port       DevToolsActivePort missing under ~/Library/Application Support/Antigravity
       ↳ python manage.py install-launcher   # or: python manage.py launch --relaunch
Summary: 27 pass · 5 warn · 1 fail · 3 skip → exit 1
```

- 每行 = 状态徽标 + 检查 ID + 一句话事实；fail/warn 行下跟一条 `↳` 修复行（有命令给命令，无命令给动作描述）。
- 状态徽标色：`pass` 绿、`warn` 黄、`fail` 红（沿用状态栏阈值色语义，`docs/CLI.md:108`），只设前景色以兼容深浅终端。
- 输出编码安全：Windows 重定向控制台可能非 UTF-8，路径打印按 `display_path` 的 `backslashreplace` 处理（`cli/lifecycle.py:15-18`）。
- `--quiet` 只输出 fail/warn 行和 Summary。

### 3.3 人类输出的信息边界

- 允许：路径、端口号、PID、版本号、ISO 时间、枚举状态、errno/错误码、检查自有 message。
- 禁止：邮箱、账号凭据、token、会话正文、标题、原始宿主日志内容（与持久化边界同源：`docs/ROBUSTNESS.md:123-127`；`tools/check-live-runtime.mjs` 首行注释的"只读诊断、不打印凭据"口径）。

### 3.4 机器可读 JSON 输出（schema v1）

顶层字段：

| 字段 | 类型 | 约束 |
| --- | --- | --- |
| `schema` | integer | 恒为 `1`；字段只增不改义，破坏性变更才 bump |
| `generatedAt` | string | ISO-8601 UTC |
| `platform` | string | `win32` / `darwin` / `linux` |
| `appVersion` | string | 来自源码 `plugin.json`（`plugin.json:5`） |
| `strict` | boolean | 本次是否 `--strict` |
| `summary` | object | `{ "overall": "pass|warn|fail", "counts": { "pass": n, "warn": n, "fail": n, "skip": n }, "exitCode": 0|1 }` |
| `checks` | array | 见下；**scope 内 36 项必须全部出现**，未执行的以 `status='skip'` + `evidence.reason` 出现，不允许静默缺项 |

`checks[]` 元素：

| 字段 | 类型 | 约束 |
| --- | --- | --- |
| `id` | string | 稳定 ID（本文 2.x 表格），kebab/dot 命名，永不重排语义 |
| `group` | string | `runtime/desktop/install/sidecar/fs/update/cli/ide/platform` 对应 A-H |
| `scope` | string | 所属 scope |
| `title` | string | 一句话说明 |
| `status` | string | `pass` / `warn` / `fail` / `skip` |
| `severity` | string | `high` / `medium` / `low`（该检查的影响级别，静态） |
| `evidence` | object | 扁平键值，值仅限 string/number/boolean/null；路径为绝对路径字符串；敏感值先脱敏（如出现 email 形态一律打码为 `***@***`） |
| `message` | string | 面向人的一句话（英文，与代码注释一致；UI 侧翻译归 Phase 2） |
| `remediation` | array | `[{ "text": string, "command": string|null }]`，pass 时为空数组 |

示例（截断为 4 项，实际包含全部 scope 内检查）：

```json
{
  "schema": 1,
  "generatedAt": "2026-12-06T02:15:04Z",
  "platform": "darwin",
  "appVersion": "1.0.18",
  "strict": false,
  "summary": { "overall": "fail", "counts": { "pass": 27, "warn": 5, "fail": 1, "skip": 3 }, "exitCode": 1 },
  "checks": [
    {
      "id": "sidecar.owner",
      "group": "sidecar",
      "scope": "desktop",
      "title": "Active sidecar ownership record points to a live panel process",
      "status": "pass",
      "severity": "high",
      "evidence": {
        "marker": "/Users/me/.gemini/antigravity/sidecar_data/antigravity-pulse/panel/data/active-sidecar.json",
        "pid": 4112,
        "startedAt": 1764986104,
        "processMatches": true
      },
      "message": "ownership record valid and pid runs main.mjs",
      "remediation": []
    },
    {
      "id": "desktop.debug-port",
      "group": "ide",
      "scope": "desktop",
      "title": "Desktop loopback debug port file exists",
      "status": "fail",
      "severity": "high",
      "evidence": {
        "profile": "/Users/me/Library/Application Support/Antigravity",
        "devToolsActivePort": false,
        "hostVersion": "2.33.0",
        "hostRequiresDebugFlag": true
      },
      "message": "Antigravity 2.33+ requires --remote-debugging-port=0 --remote-debugging-address=127.0.0.1 for the inline toolbar",
      "remediation": [
        { "text": "Install a launcher shortcut with debug flags", "command": "python3 manage.py install-launcher" },
        { "text": "Or relaunch desktop now", "command": "python3 manage.py launch --relaunch" }
      ]
    },
    {
      "id": "platform.win-ascii",
      "group": "platform",
      "scope": "core",
      "title": "Windows non-ASCII path / broken agy-node.cmd adaptation",
      "status": "skip",
      "severity": "high",
      "evidence": { "reason": "platform-not-win32" },
      "message": "check applies to win32 only",
      "remediation": []
    },
    {
      "id": "ide.extension-state",
      "group": "ide",
      "scope": "ide",
      "title": "IDE adapter integration-state is fresh and mounted",
      "status": "skip",
      "severity": "medium",
      "evidence": { "reason": "scope-not-selected" },
      "message": "run with --scope all to include IDE checks",
      "remediation": []
    }
  ]
}
```

### 3.5 兼容性契约

- doctor 读取（不写）既有文件：`status` payload 各字段语义（`manage.py:810-827`）、`inspect_status` 输出（`cli/lifecycle.py:230-242`）、`integration-state.json` 形状（`compat/runtime-ui.mjs:259`）、`active-sidecar.json` 形状（`compat/sidecar-owner.mjs:63`）。任何一方 schema 演进时 doctor 只加字段、宽容读取（读到未知键不 fail）。
- 唯一允许的写操作：D1/D5 的探针临时文件（建 → rename → 删，同目录内，模式参照 `_atomic_write_json` `compat/sidecar_runtime.py:140-145`）与用户显式 `--output`。除此之外 doctor 运行前后目标机器文件状态必须逐字节等价（验收 AC-07 断言）。

---

## 4. UI 挂载位置与展示边界（含 frontend design direction brief）

### 4.1 已确认方向（Phase 1）

**首版不做任何 UI 改动，doctor 只有 CLI 终端形态。** 依据：

1. 面板现有 `#health-note` / `#integration-note`（`sidecars/panel/index.html:363-364`、`sidecars/panel/app.js:2789-2796`）语义是**运行时采集健康**（额度更新于几点、桥是否挂上），与 doctor 的**安装/环境健康**是两种时间尺度和受众；混排会破坏 `docs/ROBUSTNESS.md:135` 已固化的诊断顺序表述。
2. IDE 侧已有文本挂载点：Output 渠道 `Antigravity Dashboard IDE` + `antigrativeDashboard.ide.openHealth` 命令，且"仅近 15 s 健康记录算当前状态"的展示纪律已实现（`ide/extension.cjs:26-30`）。
3. 内嵌工具条（inline widget）有严格的空间收缩与宿主控件碰撞保护（`docs/ROBUSTNESS.md:54-66`），任何诊断类内容不得侵占该区域。

### 4.2 展示边界（对 Phase 2 及以后持续生效的硬约束）

- doctor 结果只允许出现在三类位置：终端 stdout/stderr、IDE Output 渠道（纯文本）、（若批准）面板内**只读折叠区**。任何情况下不进 inline toolbar、不新增 webview 页面。
- 若做面板诊断区：必须复用现有面板样式体系与语义色（`.health-note.warning` 的 `var(--pulse-warning)`，`sidecars/panel/styles.css:270`），文案走 `compat/i18n.cjs` 的 en/zh(-TW) 词表模式（`compat/i18n.cjs:56,135`），状态容器使用 `role="status"`；内容仅为 summary + fail/warn 行 + 每行一个复制命令按钮，**不提供任何"执行修复"按钮**（与只读非目标一致）。
- 若做 IDE 增强：把 `openHealth` 从单行状态扩展为输出一份人类摘要（等价终端文本），不引入新命令、不改 `antigrativeDashboard.ide.enabled` 语义。
- 可见状态要求：running（面板区按钮禁用+文案"Diagnosing…"）、stale（面板区仅展示上次结果时顶部注明生成时间且 > 15 min 显示为过期）、unavailable（sidecar 未运行时面板区不渲染，遵循现有"缺数据不猜"纪律，`docs/ROBUSTNESS.md:33`）。
- 键盘/可访问性：面板区可 Tab 聚焦"复制命令"，Esc 收起；不劫持宿主焦点（沿用"点击不得把焦点还给宿主编辑器"的既有教训，`docs/ROBUSTNESS.md:49`）。

### 4.3 未决交互决策（进第 9 节 Q2）

Phase 2 选"面板只读诊断区"还是仅"IDE Output 渠道增强"。推荐后者起步：零布局风险、零 i18n 新键、挂载点已存在；面板区等 doctor 契约冻结一个版本后再开。

---

## 5. 非目标（out of scope）

1. **不自动修复**：doctor 只诊断与建议；`--fix` 类执行模式不在本需求内（未来需单独立项+白名单审批）。
2. **不访问外网**：全部探测限于 loopback HTTP 与本机文件/进程；不查账号 API、不查额度、不做版本在线检查（与状态栏"不联网"边界一致，`docs/CLI.md:68`）。
3. **不启停任何进程**：不 kill、不重启 sidecar/宿主/IDE（`manage.py` 的 `restart_active_sidecar` 属安装链路，doctor 不得复用其 kill 路径，`manage.py:453-466`）。
4. **不删除/不写入生命周期锁与备份**：锁文件"never unlink"语义保持（`compat/update-lock.py:70`、`compat/sidecar-owner.mjs:138-139`）；`AntigravityPulseBackups` 只读核对（`compat/platform_paths.py:36`）。
5. **不改宿主与归档**：不碰 app.asar、不写补丁（默认安装本就不写归档，`docs/ROBUSTNESS.md:14`）。
6. **不输出敏感内容**：邮箱、凭据、token、会话正文、标题、原始宿主日志一律不进输出（边界见 3.3/3.4）。
7. **无守护/监听模式**：Phase 1 不做 watch、定时任务、历史留存；单次运行单份输出。
8. **零第三方依赖**：不新增 npm/pip 包（`docs/DEVELOPMENT.md:34` 现行约定）。
9. **不覆盖其他编辑器**：VS Code/JetBrains/Zed/Xcode 等宿主适配器本就未实现（`ide/README.md:4-6`），doctor 也不为它们增加检查。
10. **不承诺 GUI 登录态验收**：doctor 通过 ≠ 已登录 GUI 全功能正常，两者验证范围分开记录（同 CI 边界哲学，`docs/ROBUSTNESS.md:36,103`）。
11. **本需求不改 package.json/tests/源码**：所有落点建议仅供实现阶段执行。

---

## 6. 验收标准（测试阶段可照抄为断言）

约定：以下 `doctor(...)` 指在临时夹具环境（tmp HOME + `AG_PULSE_PROFILE` / `ANTIGRAVITY_EXECUTABLE_DATA_DIR` / `AG_PULSE_PORT` 覆盖）中执行 `python manage.py doctor`（Windows 为 `python`）。断言基线：Python unittest 放 `tests/test_doctor.py`（由 `npm run test:lifecycle` 自动发现，`package.json:10`）。

**契约类**

- AC-01 正常完成：任一 scope 组合运行后，退出码 ∈ {0,1}；`--json` 时 stdout 恰为一个可 `json.loads` 的文档，无前后缀文本。
- AC-02 schema 完整：默认 scope 下 `len(checks) == 32`；`--scope all` 时 `== 36`；每项含 `id/group/scope/title/status/severity/evidence/message/remediation` 全部 9 字段；`status ∈ {pass,warn,fail,skip}`；`severity ∈ {high,medium,low}`；`schema == 1`。
- AC-03 ID 全集：`checks[].id` 集合恰等于 2.1-2.8 定义的 36 个 ID，无缺项无额外项；skip 项必有 `evidence.reason`。
- AC-04 汇总一致：`summary.counts` 四项之和等于 `len(checks)`；存在 fail → `summary.overall == 'fail'` 且退出码 == 1；无 fail 有 warn 且非 strict → 退出码 == 0；`--strict` 且无 fail 有 warn → 退出码 == 1；无 fail 无 warn → 退出码 == 0。
- AC-05 退出码 2：伪造 `sys.platform` 不在 {win32,darwin,linux}（注入点见 AC-14）时退出码 == 2 且 stdout 不产出 schema v1 完整文档；stderr 含前缀 `Antigravity Dashboard:`。
- AC-06 修复建议可复制：每条 `remediation[].command`（非 null 时）必须匹配既有子命令白名单（`install|enable|install-cli|install --with-cli|install-launcher|launch --relaunch|set-remote-bridge <port>|package` 及 `node sidecars/panel/main.mjs` 预览形态）；不得包含 doctor 自身不存在的命令。

**只读与安全类**

- AC-07 逐字节只读：运行 doctor 前后，对夹具 HOME 全树做 `(path, mtime_ns, sha256)` 快照 diff，必须为空；例外仅 D1/D5 探针文件（运行中存在、退出后不存在）与显式 `--output` 目标。
- AC-08 敏感信息：对 stdout/stderr 全文跑正则 `[\w.+-]+@[\w-]+\.[\w.]+`（email 形态）与 `token=`、`Bearer `，命中数必须为 0；`evidence` 内所有字符串值不含夹具预置的假凭据/假邮箱字面量。
- AC-09 仅 loopback：JSON 的 `evidence` 中出现的 URL 一律以 `http://127.0.0.1:` 开头；实现不得持有非 loopback 连接（测试用 connect 拦截桩断言 host 集合 ⊆ {127.0.0.1, ::1}）。
- AC-10 超时降级：把 C3 的 HTTP 桩为挂起（sleep > `--timeout` 单项预算），该项 `status=='warn'` 且 `evidence.reason=='timeout'`，整体退出码不因该单项超时变 1；总运行时长 ≤ `--timeout` 值 + 5 s。

**行为类（每项 fixture 化，仿照 `tests/test_sidecar_runtime.py:53-79` 的 probe/exists 注入风格）**

- AC-11 A 组判定：node `v20.19.0` fixture → A3 pass、A4 fail（<22.13）；node `v22.13.0` 且 `node:sqlite` probe 0 → A4 pass；`node v18` → A3 fail；无 node 但 sidecar.json 有可用绝对路径 command → A3 warn。
- AC-12 C 组判定：`active-sidecar.json` 指向存活且 cmdline 含 `main.mjs` 的桩 PID → C1 pass；PID 存活但 cmdline 不含 `main.mjs` → C1 fail；两个 PID 均监听同一端口 → C2 warn 且 `evidence.pids` 列出两者；`/api/integration` 返回 `checkedAt` = now-60s → C3 fail。
- AC-13 F 组判定：完整"install-cli 后"夹具 → F1-F4 pass 且 F5 pass（`--preview --json` 桩返回 `{}` 亦须 status=pass 判定逻辑存在）；`statusLine` 换成他人命令 → F2 warn；`settings.json` 的 `statusLine` 与恢复记录 schema 不符 → F2 fail；F6 锁文件存在 → warn。
- AC-14 注入点：doctor 实现必须允许注入 `platform`、`home`、`env`、`run`(spawn)、`probe`、`exists`，与 `resolve_sidecar_runtime(...)` 签名风格一致（`compat/sidecar_runtime.py:275-293`）；AC-05/AC-10/AC-11~13 全部经由注入实现，不 mock 全局 `os` 模块。
- AC-15 Windows 专项：`platform='win32'` 夹具下，home 含中文（非 ASCII）且 sidecar `command=='node'`、shim probe 失败 → H2 fail 且 remediation 文本含 `ASCII path`；同夹具 command 已是 ASCII 绝对路径且 probe 0 → H2 pass。
- AC-16 平台工具降级：夹具中 `lsof` 不存在（`exists=False`）→ H1 warn 且 C2 `status=='skip'`、`evidence.reason` 引用 `platform.port-tools`。
- AC-17 编码回退：模拟 `stdout.encoding='cp1252'` 且路径含非 ASCII → 人类输出不抛 UnicodeEncodeError（`display_path` 判据，`cli/lifecycle.py:15-18`）。

**集成与回归类**

- AC-18 `npm run test:lifecycle` 在加入 `tests/test_doctor.py` 后整体通过，且既有 `tests/` 用例零修改零失败；`python -m unittest discover -s tests -v` 输出包含 test_doctor 用例名。
- AC-19 现有 status 语义不回退：实现 doctor 后，`python manage.py status` 的输出 JSON 键集合与实现前一致（golden 对比），doctor 不得重构 status 输出形状；若复用代码，只允许 `status` 调共享 helper，不允许共享 helper 反向改 `status` 字段。
- AC-20 三平台 CI：`.github/workflows/ci.yml` 矩阵（Windows/Linux/macOS，`docs/DEVELOPMENT.md:19`）下 AC-01~AC-17 全绿；因 runner 无 Antigravity 宿主，C1/C3/G1 允许在该环境为 warn/skip，但必须**存在对应字段且 reason 合法**，不得 error。
- AC-21 零依赖：`git grep` 断言实现文件 import 仅限标准库（python `json/os/pathlib/re/subprocess/sys/shutil/stat/tempfile/socket/urllib` 等）；`package.json` dependencies 不存在（本仓现无该字段），且新增 script 仅 `doctor`（可选 `doctor:json`）。

---

## 7. 实现落点建议（最终设计归实现工程师）

1. **入口**：`manage.py` 新增 `doctor` 子命令（`sub.add_parser('doctor', ...)`，加在 `status` 附近，`manage.py:897` 的形态），在 `main()` 分发处（`manage.py:915-940`）转调实现，错误路径保持 `return 1` 语义、由 doctor 自己产生 2。
2. **主体实现**：新文件 `compat/doctor.py`。理由：doctor 是跨 desktop/cli/ide 的共享适配层逻辑，与 `compat/launch_config.py`、`compat/platform_paths.py`、`compat/sidecar_runtime.py` 同一族（snake_case、依赖零、签名接受 `platform/home/env/probe/exists` 注入）。manage.py 内只留 argparse 接线与打印。
3. **复用而非重写**（实现前先核对此清单）：
   - 安装态与 hint 文案 → `status()` payload（`manage.py:810-848`）。
   - CLI 态 → `cli/lifecycle.py::inspect_status`（`cli/lifecycle.py:220-246`）。
   - Node/SQLite probe → `compat/sidecar_runtime.py::default_probe_runtime / read_sidecar_config / resolve_sidecar_runtime`（`compat/sidecar_runtime.py:96-137,275-393`）。
   - 路径 → `compat/platform_paths.py::platform_paths`；sidecar 路径语义对照 `compat/platform.mjs::platformPaths`。
   - 进程真实性 → `manage.py::_is_sidecar_process`（`manage.py:428-450`）。
   - 锁探测 → `compat/update-lock.py::linked / lifecycle_lock` 的非阻塞获取释放模式（`compat/update-lock.py:37-57`）。
   - 端口归属探测命令模板 → `ide/discovery.mjs:155-212` 与 `docs/ROBUSTNESS.md:35,42`（Linux `/proc`、macOS lsof `-Fpn`、Windows 单次 netstat/CimInstance）。
4. **测试落点**：`tests/test_doctor.py`（unittest，仿 `tests/test_sidecar_runtime.py` 注入风格）；不加 Node 测试（本功能无 Node 侧逻辑，除可选 `node -e` 桥）。
5. **package.json 接线**：新增 `"doctor": "python manage.py doctor"`（Windows 口径；Linux/macOS 用户在文档里用 `python3`，与 `test:lifecycle` 现状一致，`package.json:10`）。不改动任何现有 script；测试无需新 script（discover 自动纳入）。
6. **文档**：README / USAGE / ROBUSTNESS 的更新由实现阶段附带提交，本文档不预定其措辞。

---

## 8. 分阶段交付建议

| 阶段 | 范围 | 退出条件 |
| --- | --- | --- |
| Phase 1（最小可用版） | 32 项默认 scope 检查 + 人类/JSON 双输出 + 退出码 + `tests/test_doctor.py` + `doctor` script | AC-01~AC-10、AC-14~AC-21 全绿；AC-11~AC-13 对应检查实现完成 |
| Phase 2 | `--scope all` 的 D5/E4/G3/G4 + IDE `openHealth` 文本增强（若 Q2 按推荐裁定） | AC-03 达到 36 项全集；IDE 侧手工验收一次 |
| Phase 3（可选，需另行拍板） | 面板只读诊断区；`--fix` 白名单执行模式 | 各自单独立项，不阻塞前两阶段 |

## 9. 假设与开放问题（随交接给 Team Leader / 用户拍板）

已标注假设：C3 的 `checkedAt` 30 s 阈值为本文拟定（15 s 判据取自 IDE 侧 `ide/extension.cjs:28`，面板侧 10 s 节流取自 `compat/runtime-ui.mjs:263`，取宽松组合）；G4 的 Python/Node 实现路线留给实现阶段（见 2.7 注）。

| # | 问题 | 推荐默认 | 不这样定的影响 |
| --- | --- | --- | --- |
| Q1 | 退出码：warn 是否算失败 | warn→0，提供 `--strict` | 默认 strict 会让 CI 冒烟在"合法禁用插件"（B2 warn）处频繁红 |
| Q2 | Phase 2 UI 落点 | 先只做 IDE Output 渠道增强，面板诊断区缓一步 | 直接上面板区 = 新增 i18n 键、布局与只读区交互设计成本，且与采集健康展示有混淆风险 |
| Q3 | doctor 是否默认留存上次结果文件（面板区数据源） | 默认不写，仅 `--output` | 默认落盘引入陈旧数据与隐私留存问题 |
| Q4 | C3 新鲜度阈值 | 30 s | 调短（如 12 s）会把 sidecar 冷启动窗口误报 fail |
| Q5 | `--scope` 默认集是否含 `ide` | 不含（ide 检查按需） | 默认含会使 Windows 检查多跑两次 8 s 级进程扫描（`ide/discovery.mjs:162,187` 的 timeout 上限），拖慢普通诊断 |
