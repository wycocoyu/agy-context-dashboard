# Antigravity Dashboard v1.0.24

## v1.0.24 更新内容

- **上下文构成居中分段圆环饼图并默认展示饼图（[#231](https://github.com/wycocoyu/agy-context-dashboard/pull/231)、[#234](https://github.com/wycocoyu/agy-context-dashboard/pull/234)、[#236](https://github.com/wycocoyu/agy-context-dashboard/pull/236)）**：在侧边面板与底栏上下文浮卡中新增交互式居中分段圆环图，带柔和底轨与居中双行读数（常态显示已用百分比与剩余 Token，悬停或聚焦切换当前切片详情），自动折叠 `<2%` 的静态配置长尾项；并将上下文构成默认视图切换为**饼图**（选项顺序为 `饼图 / 条形 / 清单`，侧边面板另保留 `网格`）。
- **面板专属配色预设、轻量背景壁纸与「主题」文字入口（[#235](https://github.com/wycocoyu/agy-context-dashboard/pull/235)、[#237](https://github.com/wycocoyu/agy-context-dashboard/pull/237)）**：新增 6 套仅作用于侧边面板的配色预设（`跟随宿主`、`Tokyo Night`、`Catppuccin`、`Nord Frost`、`Warm Paper`、`Matcha Mist`）并自动推导高对比度文本色；内置 4 款零资源轻量背景（`极光柔雾`、`晨曦微光`、`星夜流云`、`细腻纸纹`）与隔离存储的本地自定义壁纸上传（支持 PNG/JPEG/WebP/GIF 文件头校验，上限 4 MB），提供蒙版浓度、模糊度与卡片不透明度微调；面板顶栏入口优化为本地化文字按钮「主题」（英文 `Theme` / 繁中 `主題`），底栏输入区保持干净无干扰。
- **本地手动多账号切换 · 实验功能版（默认关闭，[#229](https://github.com/wycocoyu/agy-context-dashboard/issues/229)）**：新增默认关闭的本地手动账号管理开关（关闭期间绝不读取系统钥匙串），内置 Google 服务条款与 Antigravity 附加条款说明，支持系统钥匙串 + AES-256-GCM 本地加密保险库、手动预览导入本机凭据、网格对齐额度条、旧授权/失效角标、未收录账号自动备份与登录回调校验。
- **「移交新会话 (Beta)」与内置 `agy-handoff` Skill 均改为默认关闭（[#238](https://github.com/wycocoyu/agy-context-dashboard/pull/238)）**：将「移交新会话 (Beta)」与「内置 `agy-handoff` Skill」统一设为按需开启（默认 `false`），默认隐藏底栏/面板移交按钮及 80% 上下文气泡提示，可在设置中随时独立开启；同步对齐两处「恢复默认」行为。
- **单轮耗时跨异步唤醒修正与设置页滚动位置保持（[#232](https://github.com/wycocoyu/agy-context-dashboard/issues/232)、[#233](https://github.com/wycocoyu/agy-context-dashboard/pull/233)、[#230](https://github.com/wycocoyu/agy-context-dashboard/pull/230)）**：修复单轮回复跨异步唤醒时耗时少算的问题，并修复在设置页及弹窗中切换选项或挂载位置时页面意外跳回顶部的问题。

## 安装与升级

- **桌面端扩展包**：将 `antigrative-dashboard-1.0.24.zip` 解压到 `~/.gemini/config/plugins/` 之外的独立目录，运行 `python3 manage.py install`（Windows 用 `python manage.py install` 或 `./install.ps1`；已安装用户也可直接在面板点击「检查更新」，详情见 [README.md](README.md)）。
- **IDE 扩展包**：下载 `antigrative-dashboard-ide-1.0.24.vsix`，在 IDE 扩展视图选择「从 VSIX 安装」。

---

## What changed in v1.0.24

- **Centered segmented donut chart & default Pie view for Context Composition ([#231](https://github.com/wycocoyu/agy-context-dashboard/pull/231), [#234](https://github.com/wycocoyu/agy-context-dashboard/pull/234), [#236](https://github.com/wycocoyu/agy-context-dashboard/pull/236))**: Added an interactive centered segmented donut view across both the sidebar panel and inline context popover with a soft track ring, 2-line center readout (idle used `%` and remaining tokens, live slice breakdown on hover/focus), and automatic `<2%` tail grouping for static config categories; switched the default Context Composition view to **Pie** (`Pie / Bar / List`, plus `Map` in the sidebar panel).
- **Panel-only theme presets, lightweight wallpaper backdrop & localized Theme button ([#235](https://github.com/wycocoyu/agy-context-dashboard/pull/235), [#237](https://github.com/wycocoyu/agy-context-dashboard/pull/237))**: Added 6 panel-only color palettes (`Follow host`, `Tokyo Night`, `Catppuccin`, `Nord Frost`, `Warm Paper`, `Matcha Mist`) with automatic high-contrast color derivation, 4 zero-weight built-in backgrounds (`Aurora`, `Dawn`, `Nebula`, `Paper grain`), isolated local custom wallpaper uploads (PNG/JPEG/WebP/GIF magic-byte verified, 4 MiB cap) with backdrop veil, blur, and card opacity controls, and a localized **Theme** header text button while leaving the composer bar untouched.
- **Experimental local manual multi-account switcher — opt-in Off by default ([#229](https://github.com/wycocoyu/agy-context-dashboard/issues/229))**: Added an opt-in local manual account switcher defaulting to **Off** (zero OS keychain reads while disabled), with Google Terms of Service & Antigravity Additional Terms links, OS keychain + AES-256-GCM local vault encryption, manual local credential preview/import, aligned quota progress bars, stale/expired token badges, multi-stash backup, and auth callback validation.
- **Default-off opt-in for Handoff to New Session (Beta) & bundled `agy-handoff` skill ([#238](https://github.com/wycocoyu/agy-context-dashboard/pull/238))**: Set both **Handoff to New Session (Beta)** and the bundled **`agy-handoff` skill** to default **Off** (`false`), hiding the inline/panel Handoff triggers and 80% context waterline tip until explicitly enabled in Settings, and aligned both Settings reset paths.
- **Per-turn duration wakeup fix & settings scroll preservation ([#232](https://github.com/wycocoyu/agy-context-dashboard/issues/232), [#233](https://github.com/wycocoyu/agy-context-dashboard/pull/233), [#230](https://github.com/wycocoyu/agy-context-dashboard/pull/230))**: Fixed per-turn execution duration undercounting across asynchronous wakeups, and preserved `scrollTop` when toggling options or remounting the Settings panel and modal.

## Install or update

- **Desktop App bundle**: Extract `antigrative-dashboard-1.0.24.zip` to a standalone folder outside `~/.gemini/config/plugins/` and run `python3 manage.py install` (`python manage.py install` or `./install.ps1` on Windows, or use **Check for updates** in the panel; see [README.en.md](README.en.md)).
- **IDE extension**: Download `antigrative-dashboard-ide-1.0.24.vsix` and choose **Install from VSIX…** in the IDE Extensions view.
