# Antigravity Dashboard v1.0.33

## v1.0.33 更新内容

- **面板滚动布局：页签之外的连续扫读模式（[#330](https://github.com/wycocoyu/agy-context-dashboard/issues/330)、[#331](https://github.com/wycocoyu/agy-context-dashboard/pull/331)）**：五个视图在经典页签硬切之外新增 **Scroll 滚动布局**——纵向堆叠手风琴分区，点击分区头就地展开/收起（chevron 旋转 + `aria-expanded`），**多区可同时展开**，滚动串联扫读。收起分区不渲染重型列表（Requests/Sessions 零性能代价），每区开合状态与布局选择跨重载持久化。内部跳转链接（如额度概览 By model ›）在滚动模式下自动展开目标区并平滑滚动到位；页签模式行为逐点等价不变，仍为默认。
- **布局切换一键直达：提升至面板头部（[#334](https://github.com/wycocoyu/agy-context-dashboard/issues/334)、[#335](https://github.com/wycocoyu/agy-context-dashboard/pull/335)、[#336](https://github.com/wycocoyu/agy-context-dashboard/pull/336)）**：布局切换从外观弹层提升至面板头部控件行——按钮文案直接显示当前模式（布局·页签 / 布局·滚动，12 语言本地化），单击立即互换。两种布局下都常驻，滚动模式里永远有回程入口；外观弹层内的分段控件保留为同步的第二入口。
- **宿主汉化补全：菜单与动态串零缺口（[#338](https://github.com/wycocoyu/agy-context-dashboard/issues/338)、[#339](https://github.com/wycocoyu/agy-context-dashboard/pull/339)）**：共享宿主字典新增 27 条精确词条 + 5 组正则模式——覆盖 webview 右键系列（复制图片/链接地址、新标签页打开图片/链接、外部浏览器打开链接、打开方式、链接设置）、Snooze/Inbox 系列（稍后处理、立即唤醒、收件箱、已稍后、已解决、1/3 小时后、明天、下周、中断 Agent、从侧栏隐藏）与动态复合串（`Turn X of Y`、`Load older messages, showing X of Y`、`X/Y steps`）。活体实测：可覆盖串 DOM 覆盖率升至 78/89（残留皆为专有名词），45 个确定原生菜单项全部命中。
- **健康诊断 `manage.py doctor` 回归，Windows 探活修复（[#280](https://github.com/wycocoyu/agy-context-dashboard/issues/280)、[#332](https://github.com/wycocoyu/agy-context-dashboard/pull/332)）**：只读 36 项健康检查在回滚后重新落地。修复 Windows 根因：`os.kill(pid, 0)` 在 Windows 上是 `CTRL_C_EVENT` 而非空信号探活，每次探活实质向控制台进程组广播 ctrl+c——随机炸掉测试进程并把死 pid 误判存活。现改用只读 `OpenProcess` 查询 + `GetExitCodeProcess` STILL_ACTIVE 判定，零副作用；POSIX 专用测试在 Windows 正确跳过。

## 安装与升级

- **桌面端扩展包**：将 `antigrative-dashboard-1.0.33.zip` 解压到 `~/.gemini/config/plugins/` 之外的独立目录，运行 `python3 manage.py install`（Windows 用 `python manage.py install` 或 `./install.ps1`；已安装用户也可直接在面板点击「检查更新」，详情见 [README.md](README.md)）。
- **IDE 扩展包**：下载 `antigrative-dashboard-ide-1.0.33.vsix`，在 IDE 扩展视图选择「从 VSIX 安装」。
- **CLI 状态栏**：运行 `python3 manage.py install-cli`（或 `python3 manage.py install --with-cli`）。
- **右键菜单汉化（可选）**：安装后运行 `python3 manage.py host-menu-patch --apply`（macOS 需终端有 App 管理权限；宿主每次升级覆盖 asar 后重跑一次即可）。

---

## What changed in v1.0.33

- **Scrollable accordion panel layout beside classic tabs ([#330](https://github.com/wycocoyu/agy-context-dashboard/issues/330), [#331](https://github.com/wycocoyu/agy-context-dashboard/pull/331))**: The five panel views gain an alternative continuous-scroll accordion layout — vertically stacked sections expand/collapse in place with rotating chevrons and `aria-expanded`, multiple sections stay open at once, collapsed sections skip rendering heavy lists entirely, and per-section state plus the layout choice persist across reloads. Internal jump links auto-expand and smooth-scroll to their target in scroll mode; classic tabs remain the unchanged default.
- **One-click layout switch in the panel header ([#334](https://github.com/wycocoyu/agy-context-dashboard/issues/334), [#335](https://github.com/wycocoyu/agy-context-dashboard/pull/335), [#336](https://github.com/wycocoyu/agy-context-dashboard/pull/336))**: The layout switch moves out of the appearance popover into the header controls — the button reads the current mode (`Layout: Tabs` / `Layout: Scroll`, localized across all 12 languages) and a single click swaps modes. It stays visible in both layouts, so scroll mode always keeps its way back; the popover segmented control remains as a synchronized second entry.
- **Host Chinese localization closes menu and dynamic-string gaps ([#338](https://github.com/wycocoyu/agy-context-dashboard/issues/338), [#339](https://github.com/wycocoyu/agy-context-dashboard/pull/339))**: 27 exact entries plus 5 regex patterns join the shared host dictionary — covering the webview right-click family, the Snooze/Inbox series, and dynamic composite strings (`Turn X of Y`, `Load older messages, showing X of Y`, `X/Y steps`). Measured live: DOM coverage of coverable strings rises to 78/89 with only proper nouns remaining, and all 45 confirmed native menu labels resolve.
- **Health diagnostics re-land with Windows-compatible pid probing ([#280](https://github.com/wycocoyu/agy-context-dashboard/issues/280), [#332](https://github.com/wycocoyu/agy-context-dashboard/pull/332))**: The read-only 36-check `manage.py doctor` returns after its revert. The Windows root cause is fixed: `os.kill(pid, 0)` is `CTRL_C_EVENT` on Windows, not a null-signal probe — every liveness check broadcast ctrl+c into the console process group. Liveness now uses a read-only `OpenProcess` query with a STILL_ACTIVE exit-code check; POSIX-only tests skip on Windows.

## Install or update

- **Desktop App bundle**: Extract `antigrative-dashboard-1.0.33.zip` to a standalone folder outside `~/.gemini/config/plugins/` and run `python3 manage.py install` (`python manage.py install` or `./install.ps1` on Windows, or use **Check for updates** in the panel; see [README.en.md](README.en.md)).
- **IDE extension**: Download `antigrative-dashboard-ide-1.0.33.vsix` and choose **Install from VSIX…** in the IDE Extensions view.
- **CLI status line**: Run `python3 manage.py install-cli` (or `python3 manage.py install --with-cli`).
- **Context-menu localization (optional)**: After installing, run `python3 manage.py host-menu-patch --apply` (on macOS the terminal needs App Management permission; re-run after every host update).
