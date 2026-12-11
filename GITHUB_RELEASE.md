# Antigravity Dashboard v1.0.31

## v1.0.31 更新内容

- **修复宿主「invalid frontmatter format」报错（[#303](https://github.com/wycocoyu/agy-context-dashboard/issues/303)、[#304](https://github.com/wycocoyu/agy-context-dashboard/pull/304)）**：v1.0.30 为兼容 v1.0.20–v1.0.28 冻结更新器而在发布 ZIP 内注入的零字节 `skills/agy-handoff/SKILL.md` 占位文件，会被安装/更新拷贝到磁盘，宿主每次启动扫描定制都报「A customization failed to load」。当前更新器不再把占位文件萃取到磁盘（其执行的更新还会顺带清除存量），sidecar 启动时也会精确删除该零字节文件以治愈存量安装。升级桥保留——占位仍在 ZIP 内但不再落盘；受影响用户最多在清理生效前看到一次警告。**所有 ZIP 安装的 v1.0.30 用户建议尽快升级本版。**
- **发布包体积缩减约 77%（[#286](https://github.com/wycocoyu/agy-context-dashboard/issues/286)、[#295](https://github.com/wycocoyu/agy-context-dashboard/pull/295)）**：README 截图（`docs/assets/`）不再打进桌面发布 ZIP（8.1 MB → 1.9 MB，333 → 284 个文件），图片仍保留在仓库供 GitHub 渲染。面板「检查更新」下载量同步大降。
- **侧边面板指标卡与详情卡导航打磨（[#298](https://github.com/wycocoyu/agy-context-dashboard/pull/298)、[#299](https://github.com/wycocoyu/agy-context-dashboard/pull/299)、[#300](https://github.com/wycocoyu/agy-context-dashboard/pull/300)、[#301](https://github.com/wycocoyu/agy-context-dashboard/pull/301)、[#302](https://github.com/wycocoyu/agy-context-dashboard/pull/302)）**：选中的指标卡现为明显的蓝色强调底色与边框（不再难以辨认的灰色；Claude 额度保留赭石橙变体）；点击指标卡跳转时目标详情卡柔和蓝色高亮闪动（300ms 渐入、1200ms 淡出）；宽屏双列网格中行内卡片严格等高对齐，高度差距过大的额度卡保持自然高度，不再被拉伸出大段空白。
- **中文缓存模式标注补全「率」字（[#293](https://github.com/wycocoyu/agy-context-dashboard/issues/293)、[#294](https://github.com/wycocoyu/agy-context-dashboard/pull/294)）**：`总量+命中` → `总量+命中率`、`仅命中` → `仅命中率`（繁体同步），覆盖缓存悬停卡、内嵌设置、按钮 aria/title 与宿主设置页。
- **修复 PR Target Guard 持续 startup_failure（[#280](https://github.com/wycocoyu/agy-context-dashboard/issues/280)、[#297](https://github.com/wycocoyu/agy-context-dashboard/pull/297)）**：`pull_request_target` 触发器自 2026-12-02 起被 GitHub 在公开仓库默认禁用，改为普通 `pull_request` 触发后检查恢复；随本次发版合入 `main` 后彻底生效。

## 安装与升级

- **桌面端扩展包**：将 `antigrative-dashboard-1.0.31.zip` 解压到 `~/.gemini/config/plugins/` 之外的独立目录，运行 `python3 manage.py install`（Windows 用 `python manage.py install` 或 `./install.ps1`；已安装用户也可直接在面板点击「检查更新」，详情见 [README.md](README.md)）。
- **IDE 扩展包**：下载 `antigrative-dashboard-ide-1.0.31.vsix`，在 IDE 扩展视图选择「从 VSIX 安装」。
- **CLI 状态栏**：运行 `python3 manage.py install-cli`（或 `python3 manage.py install --with-cli`）。

---

## What changed in v1.0.31

- **Fix host `invalid frontmatter format` error ([#303](https://github.com/wycocoyu/agy-context-dashboard/issues/303), [#304](https://github.com/wycocoyu/agy-context-dashboard/pull/304))**: The zero-byte `skills/agy-handoff/SKILL.md` compatibility placeholder added in v1.0.30 for frozen v1.0.20–v1.0.28 updaters was copied onto disk by ZIP installs/updates, and the host customization scanner rejected the empty file on every launch. Current updaters no longer extract it (and their updates actively remove it), while the sidecar deletes exactly that zero-byte file at startup to heal affected installations. The upgrade bridge is preserved — the placeholder stays inside release ZIPs but never persists on disk; affected users may see the warning at most once before the cleanup runs. **All ZIP-installed v1.0.30 users should update promptly.**
- **Release ZIP slimmed by ~77% ([#286](https://github.com/wycocoyu/agy-context-dashboard/issues/286), [#295](https://github.com/wycocoyu/agy-context-dashboard/pull/295))**: README screenshot images under `docs/assets/` are no longer packaged into the desktop release ZIP (8.1 MB → 1.9 MB, 333 → 284 files); they remain in the repository for GitHub rendering. Panel **Check for updates** downloads shrink accordingly.
- **Side panel metric chips & detail card navigation polish ([#298](https://github.com/wycocoyu/agy-context-dashboard/pull/298), [#299](https://github.com/wycocoyu/agy-context-dashboard/pull/299), [#300](https://github.com/wycocoyu/agy-context-dashboard/pull/300), [#301](https://github.com/wycocoyu/agy-context-dashboard/pull/301), [#302](https://github.com/wycocoyu/agy-context-dashboard/pull/302))**: The selected metric chip now shows a clear accent-tinted background and border instead of near-invisible gray (terracotta variant preserved for Claude quota); clicking a chip flashes a soft accent highlight on the jumped detail card (300ms ramp-in, 1200ms fade); detail cards in the wide two-column grid share equal heights within their row, while the much shorter quota card keeps its natural height instead of stretching into an empty void beside the tall context card.
- **Chinese cache chip labels spell out hit rate ([#293](https://github.com/wycocoyu/agy-context-dashboard/issues/293), [#294](https://github.com/wycocoyu/agy-context-dashboard/pull/294))**: `总量+命中` → `总量+命中率` and `仅命中` → `仅命中率` (zh-TW likewise) across the cache hover card, inline settings, button aria/title and host settings.
- **PR target guard restored ([#280](https://github.com/wycocoyu/agy-context-dashboard/issues/280), [#297](https://github.com/wycocoyu/agy-context-dashboard/pull/297))**: Replaced the `pull_request_target` trigger — blocked platform-wide on public repositories since 2026-12-02 — with an ordinary `pull_request` trigger, eliminating persistent `startup_failure` noise; fully effective on `main` once this release merges.

## Install or update

- **Desktop App bundle**: Extract `antigrative-dashboard-1.0.31.zip` to a standalone folder outside `~/.gemini/config/plugins/` and run `python3 manage.py install` (`python manage.py install` or `./install.ps1` on Windows, or use **Check for updates** in the panel; see [README.en.md](README.en.md)).
- **IDE extension**: Download `antigrative-dashboard-ide-1.0.31.vsix` and choose **Install from VSIX…** in the IDE Extensions view.
- **CLI status line**: Run `python3 manage.py install-cli` (or `python3 manage.py install --with-cli`).
