# Antigravity Dashboard v1.0.32

## v1.0.32 更新内容

- **宿主右键菜单汉化，纳入设置统一管理（[#311](https://github.com/wycocoyu/agy-context-dashboard/issues/311)、[#318](https://github.com/wycocoyu/agy-context-dashboard/pull/318)、[#319](https://github.com/wycocoyu/agy-context-dashboard/pull/319)、[#320](https://github.com/wycocoyu/agy-context-dashboard/pull/320)）**：新增可选的 `python manage.py host-menu-patch`，重写宿主 `app.asar` 内的菜单模板构造函数，让会话右键原生菜单（重命名/置顶/派生会话/分屏/归档/删除及派生、置顶、复制子菜单族）按看板语言显示。注入的翻译器在每次打开菜单时实时读取插件偏好——宿主界面汉化开关同时管住 DOM 与原生菜单，**切换无需重启、无需重打补丁**。设置面板新增「右键菜单汉化」管理行：实时状态（未安装/已安装/有更新/他工具接管/不兼容/不可用）+ 应用与还原按钮，macOS 权限拦截时行内给出可复制的终端命令。补丁基于锚点检测而非版本锁定，不兼容宿主明确拒绝，备份含 SHA256 指纹校验，还原一键完成。
- **设置分段开关浅蓝高亮（[#321](https://github.com/wycocoyu/agy-context-dashboard/pull/321)、[#322](https://github.com/wycocoyu/agy-context-dashboard/pull/322)、[#323](https://github.com/wycocoyu/agy-context-dashboard/pull/323)、[#324](https://github.com/wycocoyu/agy-context-dashboard/pull/324)）**：内嵌设置弹窗与宿主设置页的所有分段开关（挂载位置/额度显示/缓存显示/速度卡样式/宿主界面汉化/明暗跟随等）激活态从近乎不可见的灰色改为浅蓝柔和底 + accent 原色字。主题引擎按明暗自动适配 tint 深浅与文字对比度，并跟随宿主主题色相。
- **账号管理独立工作区页签（[#313](https://github.com/wycocoyu/agy-context-dashboard/pull/313)）**：账号管理从通用偏好滚动区迁入独立设置页签，带挂载位置控制与高亮功能开关。
- **额度重置时间跟随系统时区（[#308](https://github.com/wycocoyu/agy-context-dashboard/pull/308)、[#310](https://github.com/wycocoyu/agy-context-dashboard/pull/310)、[#312](https://github.com/wycocoyu/agy-context-dashboard/pull/312)）**：精确重置时间从固定 UTC 改为系统时区渲染，账号行同步尊重倒计时/精确模式；新增三态显示区分精确、带时区精确与 UTC 术语，GMT 偏移标注可选北京时间覆盖。
- **宿主会话退化时额度芯片显式呈现（[#315](https://github.com/wycocoyu/agy-context-dashboard/pull/315)）**：宿主会话退化时额度芯片显示退化态而非静默消失，额度读数过期与功能关闭可区分。
- **看板中文名改为「agy 上下文看板」+ 移除药丸切换横幅（[#316](https://github.com/wycocoyu/agy-context-dashboard/pull/316)、[#317](https://github.com/wycocoyu/agy-context-dashboard/pull/317)）**：圆角药丸静默保持默认，不再出现切换提示横幅。

## 安装与升级

- **桌面端扩展包**：将 `antigrative-dashboard-1.0.32.zip` 解压到 `~/.gemini/config/plugins/` 之外的独立目录，运行 `python3 manage.py install`（Windows 用 `python manage.py install` 或 `./install.ps1`；已安装用户也可直接在面板点击「检查更新」，详情见 [README.md](README.md)）。
- **IDE 扩展包**：下载 `antigrative-dashboard-ide-1.0.32.vsix`，在 IDE 扩展视图选择「从 VSIX 安装」。
- **CLI 状态栏**：运行 `python3 manage.py install-cli`（或 `python3 manage.py install --with-cli`）。
- **右键菜单汉化（可选）**：安装后运行 `python3 manage.py host-menu-patch --apply`（macOS 需终端有 App 管理权限；宿主每次升级覆盖 asar 后重跑一次即可）。

---

## What changed in v1.0.32

- **Native host context-menu localization, managed from settings ([#311](https://github.com/wycocoyu/agy-context-dashboard/issues/311), [#318](https://github.com/wycocoyu/agy-context-dashboard/pull/318), [#319](https://github.com/wycocoyu/agy-context-dashboard/pull/319), [#320](https://github.com/wycocoyu/agy-context-dashboard/pull/320))**: New opt-in `python manage.py host-menu-patch` rewrites the menu-template constructor inside the host `app.asar` so the native right-click conversation menu renders in the dashboard language. The injected translator re-reads the plugin preference at menu-open time — the host UI localization switch governs DOM and native menus together with **no restart and no re-patch**. A new settings row reports live patch state with apply/restore actions over the CDP bridge and a copyable fallback command when macOS blocks the write. Anchor-based detection refuses incompatible hosts, fingerprinted backups enable one-command verified restore.
- **Soft accent highlight for active settings segments ([#321](https://github.com/wycocoyu/agy-context-dashboard/pull/321), [#322](https://github.com/wycocoyu/agy-context-dashboard/pull/322), [#323](https://github.com/wycocoyu/agy-context-dashboard/pull/323), [#324](https://github.com/wycocoyu/agy-context-dashboard/pull/324))**: Pressed segmented controls in both the inline settings dialog and the host settings workspace moved from near-invisible gray to a light accent tint with the true accent color as foreground, derived per theme by the theme engine and following the host accent hue.
- **Dedicated accounts workspace tab ([#313](https://github.com/wycocoyu/agy-context-dashboard/pull/313))**: Account management moves into its own settings tab with a placement control and highlighted feature toggle.
- **Quota reset times follow the system timezone ([#308](https://github.com/wycocoyu/agy-context-dashboard/pull/308), [#310](https://github.com/wycocoyu/agy-context-dashboard/pull/310), [#312](https://github.com/wycocoyu/agy-context-dashboard/pull/312))**: Exact reset times render in the system timezone instead of fixed UTC, account rows honor the countdown/exact mode, and a three-state display distinguishes plain exact, zoned exact and UTC terminology with GMT offset labels plus an optional Beijing-time override.
- **Degraded host sessions surface in the quota chip ([#315](https://github.com/wycocoyu/agy-context-dashboard/pull/315))**: The quota chip shows the degraded state instead of silently disappearing when the host session degrades.
- **Dashboard renamed to 上下文看板 in Chinese locales + pill banner removed ([#316](https://github.com/wycocoyu/agy-context-dashboard/pull/316), [#317](https://github.com/wycocoyu/agy-context-dashboard/pull/317))**: Rounded pill stays the silent default without the switch banner.

## Install or update

- **Desktop App bundle**: Extract `antigrative-dashboard-1.0.32.zip` to a standalone folder outside `~/.gemini/config/plugins/` and run `python3 manage.py install` (`python manage.py install` or `./install.ps1` on Windows, or use **Check for updates** in the panel; see [README.en.md](README.en.md)).
- **IDE extension**: Download `antigrative-dashboard-ide-1.0.32.vsix` and choose **Install from VSIX…** in the IDE Extensions view.
- **CLI status line**: Run `python3 manage.py install-cli` (or `python3 manage.py install --with-cli`).
- **Context-menu localization (optional)**: After installing, run `python3 manage.py host-menu-patch --apply` (on macOS the terminal needs App Management permission; re-run after every host update).
