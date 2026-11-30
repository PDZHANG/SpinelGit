# 基础工程验证记录

日期：2026-11-29（Asia/Shanghai）。这是项目初始化的验证范围，不代表 v0.1 全功能或原生发布已完成。

## Codex 执行环境（非用户宿主系统）

- 用户已确认宿主系统为 **Arch Linux**。以下 Ubuntu 信息仅属于此前执行测试的 Codex 环境。
- 测试执行环境：Ubuntu 24.04 x86_64，Git 2.43.0。
- Node 24.22.3，pnpm 11.25.0。
- Rust stable 1.100.1 已安装到执行环境的用户目录，未修改 shell 启动文件；不能据此断定 Arch 宿主已安装 Rust。
- 当前执行环境缺少 cc、pkg-config、WebKitGTK 与 rsvg 开发依赖，且 sudo 受 no-new-privileges 限制。

## 自动检查

| 项目                                               | 结果                                                           |
| -------------------------------------------------- | -------------------------------------------------------------- |
| `pnpm check`                                       | 通过                                                           |
| `pnpm test`                                        | 2 项 Diff 解析测试通过                                         |
| `pnpm build`                                       | 通过，生成前端生产资源                                         |
| `pnpm format:check`                                | 通过                                                           |
| Rust 核心集成测试（musl 自包含链接器）             | 7 项通过                                                       |
| Rust 核心 Clippy `-D warnings`（musl target）      | 通过，无警告                                                   |
| 两个 crate 的 `cargo fmt --check`                  | 通过                                                           |
| Shell 脚本 `bash -n`                               | 通过                                                           |
| `pnpm doctor:linux`                                | 正确报告缺少原生依赖，退出码 1                                 |
| `pnpm tauri info`                                  | 能读取配置和包信息，同时报告 WebKitGTK/rsvg 缺失               |
| `cargo check --manifest-path src-tauri/Cargo.toml` | 未通过环境前置条件，报 linker `cc` not found；尚未完成原生编译 |

Rust 核心实际执行命令：

```bash
CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER=rust-lld cargo test \
  --manifest-path crates/git-core/Cargo.toml --target x86_64-unknown-linux-musl
CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER=rust-lld cargo clippy \
  --manifest-path crates/git-core/Cargo.toml --target x86_64-unknown-linux-musl -- -D warnings
```

覆盖：NUL 状态解析、空格／中文／换行文件名、重命名与冲突协议、空仓库、字面路径与越界路径拒绝、HEAD／工作树 Diff、已有暂存区保持、多条历史解析、根提交、合并的第一父提交 Diff、detached HEAD、linked worktree、二进制、符号链接与预览输出上限。所有写入仅用于测试自行建立的临时仓库。

## 实际界面检查

在本机浏览器打开 `http://127.0.0.1:1420` 并观察实际渲染：

- 浅色工作区、暗色工作区与 History 视图均可显示。
- 筛选 `tokens`，文件列表与 CSS Diff 正确切换。
- 统一／双栏 Diff 可切换。
- 填写提交标题后可预览，结果明确说明没有创建真实提交。
- 设置弹窗、主题切换与原生 HTML dialog 关闭可用。
- 取消全部文件后刷新，保持 0 selected，不会自动重新全选。
- 900×640 最小原生窗口对应的浏览器尺寸检查：document/shell 均为 900×640，工具栏和 Diff 边界位于窗口内；取消临时尺寸覆盖后保留默认预览。
- 最终完整重新加载后工作区正常。批量格式化期间曾有瞬时 HMR 模块重载错误，重新加载后未出现新增错误。

## 未验证

Tauri 原生窗口启动、IPC 实机联调、原生目录对话框、Linux 安装包和内存／启动时间尚未验证。核心 crate 的成功测试不替代上述原生验收。

下一步：在有系统权限的本机终端执行 `bash scripts/install-linux-deps.sh`，运行 `pnpm doctor:linux`，再执行 `pnpm tauri dev` 完成 M1 原生联调。

## Arch 宿主环境修正

用户确认本机是 Arch Linux 后，安装脚本增加 pacman 支持；开发基线与验收目标改为 Arch，默认打包改为 AppImage。保留 Ubuntu 作为之前自动检查的执行环境记录。

在 dry-run 下使用临时 os-release fixture 验证 Arch、`ID_LIKE=arch` 的衍生系统、Ubuntu、显式 Arch 覆盖四条路径，命令生成均正确；无效参数会拒绝。脚本 `bash -n` 与格式检查通过。未在 Arch 宿主上实际执行 pacman 或原生构建。

用户随后报告宿主缺少 pnpm。Arch 安装脚本已补充缺失 Node.js / pnpm 的检测与安装，文档首次检查改用不依赖 pnpm 的 `bash scripts/doctor.sh`；doctor 增加 Node.js 版本检查与 Arch 工具安装提示。通过隔离 PATH 的 dry-run 验证缺少工具时追加软件包，已有工具时不追加；不代表已在宿主安装。

用户继续报告 Tauri 找不到 cargo。Arch 安装脚本补齐 Rust 初始化：复用现有 rustup 或安装缺少的 rustup 包，以普通用户安装项目 stable 工具链与组件。doctor 增加 cargo/rustc 可执行性检查。通过隔离 PATH 的 dry-run 检查缺少 Rust、已有 rustup、已有系统 Rust 三种分支；未在宿主实际执行安装。

## 开发服务冲突修复

用户报告 Vite 项目进程锁冲突。核对 PID 1864177 的命令行与工作目录，确认它是此前界面验证启动的 SpinelGit Vite 进程，已发送 SIGTERM 正常停止。新增 `pnpm desktop:reuse`，通过配置覆盖关闭重复的 beforeDevCommand；通常桌面开发仍直接使用 `pnpm tauri dev`。

已验证旧服务退出后能重新启动 Vite、通过 HTTP 读取工作区入口，并在验证后正常关闭新服务。保留 Cargo 构建缓存；无需绕过 Vite 进程锁。该检查不替代 Arch 原生编译验证。

## M2 · 真实改动与提交（2026-11-29）

本轮接通真实文件级提交、三个 Diff 范围、仓库作者设置、草稿持久化、任务取消、Fetch、普通 Push 与首次分支发布。窗口保持原有布局；增补 Diff 范围和远程选择、任务反馈、提交语义说明。

验证分层：

- Rust 核心：7 项读取测试与 13 项工作流测试通过。新增覆盖所选新文件的首个提交、保留未选部分暂存、删除与已暂存重命名、换行／中文路径、过期审核拒绝、外部索引锁保持、hook 和签名失败、超时／取消、HEAD 已变更的不确定结果、split-index 拒绝、空仓库已暂存 Diff，以及本地 bare 远程发布和非快进拒绝。
- React：6 项测试通过，其中 4 项为模拟真实网关的提交界面流程；断言只传所选路径与审核状态、成功清空草稿、失败和未确认结果保留草稿、重开后恢复、切换 Diff 范围、Push 使用显示的 HEAD 和 remote、取消调用。
- TypeScript、前端生产构建、Prettier、Rust fmt 与 Clippy（all-targets，-D warnings）通过。
- 浏览器实际查看新工具栏、Diff 范围选择和提交区；重新加载后演示草稿保留；演示 Push 明确不联系远程；控制台无错误。
- 用户已确认 Arch 原生窗口正常启动；本轮观察到共享目录原生 debug 二进制在写入命令接入后重新生成，并有对应 SpinelGit 进程运行。额外配置 Git 核心源码监视，后续核心变更可触发热重编译。
- 当前自动化只提供浏览器控制，没有原生窗口控制。浏览器演示不冒充真实 Git，React 网关测试不冒充原生点击。自举提交与推送使用 SpinelGit CLI，共用原生 IPC 的 Repository 实现。

首个实际提交使用用户选定的 AllenZhanga GitHub 隐私邮箱，只写入本仓库 Git 配置。执行 CLI 提交／推送后，通过本地 HEAD 与远程 `refs/heads/main` 核对，不以进程退出码单独宣称推送成功。

## 界面密度与可读性（2026-11-29）

针对留白过多、字号偏小的反馈，统一字号 token，增大文件名、表单与 Diff 字体，同时收紧顶部工具栏、页签、文件行、内容边距和提交区。Diff 范围选择并入路径栏，完整路径与重命名来源保留在提示中。

- 1280×720 浏览器实测：应用栏 46px、仓库工具栏 54px、页签 40px、文件行 40px，Diff 为 13px 字号／22px 行高。相同窗口下首行代码从约 383px 上移至 257px，代码可见区域增加。
- 900×640 最小窗口：document 尺寸保持 900×640，无整页横向溢出；提交区与主要操作均位于窗口内，统一／双栏 Diff 保持 13px 字号并可横向滚动。
- 1600×1000 大窗口：文件行 42px、文件名 14px，Diff 仍为 13px／22px，不再用大屏媒体查询扩大空隙。
- 实际查看浅色改动视图、深色历史视图、双栏 Diff 和设置弹窗，浏览器控制台无错误；临时窗口尺寸与主题已恢复。
- TypeScript 检查、6 项前端测试、生产构建通过。此次未修改 Rust 核心，未重复执行核心测试；浏览器检查不代替原生窗口视觉验收。

## M3 · 分支查看、创建与切换（2026-11-29）

接通真实本地／远程分支元数据、指定基础创建并切换、远程跟踪、未提交改动携带确认和 worktree 占用保护。菜单保留紧凑字号与间距，支持不区分大小写搜索、方向键导航、Escape 与焦点恢复。新增任务沿用操作锁、超时／取消、持久错误和状态刷新。

- Rust：全部 33 项通过，其中新增 13 项真实临时仓库分支测试。覆盖 NUL 元数据与含换行／中文 worktree 路径、remote HEAD 别名、精确远程选择和上游、从指定基础创建、跨分支保留部分暂存、staged / unstaged / untracked（包括 ignored 文件）覆盖拒绝、失败不留下新分支、名称／重复名称／任意 ref 拒绝、审核后非当前分支移动、外部 index 锁、worktree 占用、空仓库、detached HEAD、冲突和进行中操作、post-checkout hook 失败与超时后的未确认结果。
- 前端：全部 11 项通过，其中新增 5 项分支流程测试。覆盖搜索与禁用项、取消确认时不调用写入、准确目标／基础和审核 token、成功保留提交草稿、名称校验、失败保留名称、重新审核要求再次确认携带、未确认结果不显示成功，以及在模态框内取消任务和阻止执行中关闭。
- TypeScript、生产构建、Prettier、两个 crate 的 Rust fmt、核心 all-targets Clippy（-D warnings）通过。
- 浏览器实际检查浅／深主题分支弹层、新建表单、重复名称提示、远程携带确认、键盘导航与焦点。900×640 下弹层边界在窗口内，document 无水平溢出；临时尺寸和主题已恢复。开发期间批量改动曾触发 Vite 缓存的空模块与 HMR effect 依赖提示，失效缓存并完整重新加载后未出现新增错误。
- 观察到原生 debug 二进制于本轮 IPC 接入后重新生成，并有新版本进程运行。当前环境没有原生窗口控制，因此不把浏览器演示或模拟网关测试描述为原生点击验收；真实 Git 写入在隔离临时仓库验证，没有切换用户项目的开发分支。

## M3 · 仅快进 Pull（2026-11-29）

接通当前分支上游解析、精确 fetch、ff-only 更新、结构化阻止与未确认结果，新增 Pull 数量、持久问题提示、Git 详情和 Changes / History 入口。原有草稿与文件选择在成功、冲突和失败后保留。

- Rust：47 项测试全部通过，其中新增 14 项 Pull 临时仓库测试，使用本地 bare 远程和两个工作副本。覆盖不同本地／远程分支名称、覆盖 rebase / mergeOptions / autostash 默认配置、已是最新且本地领先、分叉拒绝、部分暂存保持、未重叠未暂存改动保留、重叠及 untracked / ignored 文件保护、缺失跟踪 ref、额外 fetch 映射隔离、上游与审核状态改变、未解决冲突、进行中操作、外部锁、网络错误、fetch 期间并发编辑、fetch 取消和 HEAD 已快进后 hook 超时的未确认结果。每次操作核对临时 fetch 引用已清理。
- 前端：18 项测试全部通过，其中新增 7 项 Pull 流程测试。断言使用显示的上游与审核 token、成功刷新且保留草稿、分叉不报成功、冲突详情与 Changes 入口、保留文件选择、错误远程与缺失上游禁用、取消与未确认结果、网络失败后可重试及 up-to-date 反馈。
- TypeScript、生产构建、Prettier、两个 crate 的 Rust fmt 和核心 all-targets Clippy（-D warnings）通过。
- 浏览器实测工作区 Pull 按钮、数量、演示模式无网络写入提示，及浅／深主题、900×640 工具栏。独立临时视觉夹具渲染真实 PullFeedback 组件，检查分叉、本地冲突、折叠诊断与消息内滚动；长 remote 名称下 document 宽度仍为 900，操作区右边界为 888。夹具不会调用 Git，检查后移除；临时夹具热更新曾提示重复 createRoot，完整重新加载后交互正常，临时主题与尺寸已恢复。
- 本次 Codex 执行环境仍没有 `cc`；Tauri cargo check 在编译 phf_macros / web_atoms 时因 linker cc not found 停止。没有启动旧原生二进制冒充新 IPC 验证，也没有在用户项目上实际执行 Pull。用户 Arch 宿主的原生构建与点击验收单独进行。

## Arch 宿主 Release 交付（2026-11-29）

用户明确要求可使用的软件包后，发现当前 Distrobox 环境已有 host-spawn，成功使用宿主的 cc、GTK 3.24.52、WebKitGTK 2.54.3 和 Rust 1.100.1 完成本机 Release 构建。此前缺 cc 仅为容器环境限制，不再阻止宿主打包。

- 宿主执行 `CARGO_BUILD_JOBS=4 pnpm tauri build --bundles appimage` 成功，优化编译约 3 分 47 秒，包含当前本地源码与最新 Pull IPC。
- 交付目录 `releases/`：约 3.9 MiB 的原生 ELF、1.7 MiB 原生 tar.gz、100.20 MiB AppImage，以及构建信息与 SHA256SUMS。原生 ELF 为已剥离的 x86-64 Linux 程序，ldd 在宿主解析全部依赖，没有 not found。
- AppImage 的 runtime version 检查通过；tar 文件目录与执行权限正确，三份交付文件 SHA256 校验全部通过。
- 宿主 Git 2.56.1 下重新运行全部 47 项核心测试，均通过；前端生产构建通过。新增打包脚本经过 bash -n 与实际交付整理验证，产物目录已忽略。
- 软件包仅交付到本地，没有上传 GitHub 或安装到系统目录。本轮验证为原生编译、链接依赖与包完整性，不冒充原生窗口自动点击验收；宿主构建的二进制没有宣称兼容所有较旧 Linux 发行版。

## 本机用户安装与菜单入口（2026-11-29）

用户要求安装后，已将上述原生版安装到 `/home/allen/.local/opt/spinelgit/spinel-git`，并保存 BUILD-INFO.txt。安装文件 SHA256 与交付的 release 一致，权限为 755；安装过程无需 root。

已创建用户菜单入口 `~/.local/share/applications/dev.spinel.git.desktop`，配置名称、中文说明、Development / RevisionControl 分类、关键词、绝对 Exec / TryExec 和 StartupWMClass；32 / 128 / 256px 图标位于用户 hicolor 目录。desktop-file-validate 通过，桌面数据库和图标缓存已刷新，宿主 GioUnix / Gio 查询确认应用可见、已注册且可执行路径正确。验证没有启动应用或执行仓库写入，也不代表原生窗口点击验收。

## 同步按钮与窗口刷新修复（2026-11-29）

Fetch / Pull 合并为一个随已知远程状态切换的按钮，移除独立的 0 / 0 计数。Push 根据所选 remote 的目标与待推送提交判断；已同步、落后和空仓库禁用，后端也拒绝无新提交的推送。首次发布已有提交的分支仍可用，配置了不同名称上游时推送到实际上游分支。

- 宿主核心测试共 51 项全部通过；新增 4 项真实临时仓库测试，覆盖已同步和仅未提交文件时拒绝 Push、多个 remote 独立计数、不同本地／上游名称的推送目标、没有首个提交的空仓库。核心 all-targets Clippy（-D warnings）通过。
- 前端共 24 项测试全部通过；新增 6 项覆盖 Push 禁用与所选 remote、Fetch → Pull → Fetch、focus / blur / resize 不刷新、隐藏恢复可见才刷新、内容未变保留 Diff，以及空仓库不能发布。重复窗口事件后草稿与勾选状态保持。
- 浏览器实际渲染完整工作区及临时同步状态夹具，验证 Push 启用／禁用、首次发布、空仓库、Fetch / Pull 切换，浅色和深色主题，以及 900×640 工具栏无操作按钮挤出。夹具仅改变本地展示状态，不调用真实 Git，检查后移除并恢复窗口尺寸。
- Arch / SpinelOS 宿主完成 TypeScript 检查、前端生产构建、Tauri Release 编译与 AppImage 打包。更新本地 `releases/` 的原生二进制、压缩包和 SHA256 校验文件，并原子替换本机用户安装的可执行文件；更新不终止已打开的应用，退出后从菜单重开使用新版。
- 原生窗口移动没有可用的自动化控制，因此实际拖动体验仍需用户重开新版确认；本轮验证覆盖相关事件回归、浏览器渲染与原生构建，没有将其描述为原生窗口点击验收。

## 应用图标统一（2026-11-29）

截图中的立方体与现有 SVG / PNG 一致，属于早期图案本身，未发现桌面入口缺图。替换为紫色宝石与白色 Git 分支节点，并让应用栏直接复用 `public/spinel.svg`，移除独立 CSS 立方体。

- Tauri CLI 从统一 SVG 生成 PNG / ICO / ICNS；检查 32 / 64 / 128 / 256 / 512px PNG 尺寸、8 位 RGBA 和透明背景格式。浏览器实际检查应用栏在浅／深主题下的渲染，并恢复原主题；前端 24 项测试通过。
- 原生 Release 与 AppImage 重新构建，交付文件重新生成 SHA256；本机用户安装同步更新可执行文件、五种尺寸 PNG 与 scalable SVG，刷新桌面和 hicolor 缓存。既有窗口不被强制关闭，重新启动应用后使用新的内嵌资源。
- 本轮仅修改品牌资产与显示复用，Git 核心沿用上一轮 51 项测试结果；不将浏览器渲染或图标文件检查描述为原生 Dock 点击验收。

## Wayland Dock / Alt+Tab 窗口关联（2026-11-29）

用户反馈菜单显示新图标而 Dock / Alt+Tab 仍是立方体后，进一步核对正在运行的安装程序与磁盘 SHA256 一致，编译时内嵌的 32px RGBA 也与新 PNG 完全一致。原先仅验证资源不足以证明窗口归属正确；配置未开启 GTK 应用 ID，而 `spinel-git` 图标名在宿主主题中不存在，`dev.spinel.git` 则能正确找到新 PNG。

- 开启 Tauri `app.enableGTKAppId`，将 GTK 窗口身份与 `dev.spinel.git.desktop` 对应；构建脚本增加 icons 目录依赖，确保只改图标时也重新生成内嵌资源。
- Arch / SpinelOS 宿主完成新的前端类型检查、生产构建、Tauri Release 和 AppImage；Prettier、Rust fmt 和 git diff --check 通过。仅调整原生配置与构建依赖，前端及 Git 核心沿用此前 24 / 51 项结果。
- 在独立会话总线、临时 XDG 目录和无屏幕 Broadway GTK 后端启动实际 Release 二进制，确认其注册 `dev.spinel.git` 并持续运行；测试结束只终止自行创建的进程，不关闭用户应用或操作仓库。隔离环境产生预期的 OpenGL / AT-SPI / portal 警告，应用身份检查通过。
- 重新整理交付文件并更新本机用户安装与图标缓存。该验证证明原生应用 ID 已生效，不等同于直接操作用户桌面检查 Dock / Alt+Tab；现有旧窗口需完全退出后重开。

## SpinelOS Dock 图像缓存失效（2026-11-29）

用户重启后的截图仍显示旧图后，进一步只读检查本机 SpinelOS shell 实现：`get_cached_surface` 使用 `路径@尺寸` 为键，不检查文件修改；应用目录自动刷新只比较条目数量。因此同名替换图标、更新 GTK 缓存及重启 SpinelGit 都不能保证 shell 重新加载图像，GTK 应用 ID 的修正没有覆盖这一层缓存。

- 新增 `scripts/install-linux.sh` 与 `pnpm install:linux`，校验 release SHA256、原子替换本机程序，菜单 Icon 使用源 SVG 内容哈希组成的新名称，并安装对应 PNG / SVG。保留标准 ID 图标以兼容其他解析方式。
- 在宿主执行安装，生成 `dev.spinel.git-ccfd88b002ddeac6` 图标名，并成功调用 SpinelOS 已有 `sync-desktop` 动作；该动作重新加载应用目录和运行窗口对应的 Dock 项。下一次 Alt+Tab 也会重新读取目录。没有修改或重启 SpinelOS shell，也没有混入另一个仓库的本地修改。
- 宿主 GTK 查询确认新图标路径包含新名称，像素资源与 Git 分支图标一致；Gio 确认菜单可见，解析后的 Exec 正确。临时用户目录中的安装验证覆盖空格、引号、美元和反斜杠路径，并核对安装二进制完整性；bash -n 与格式／空白检查通过。
- 原生 UI 截图／按键接口不可用，视觉结果由用户在本机确认：更新图标名并刷新后，Dock 和 Alt+Tab 两处均已显示新的 Git 分支图标。

## 提交区精简与 History 按需分页（2026-11-29）

去掉左下提交区的装饰标题、字母头像、重复分支和常驻策略说明；底栏左侧只显示当前仓库 Git 提交用户名，点击进入设置。未配置时只有一个作者设置入口，提交仍受身份检查保护；其他阻止原因保留。

- 仓库快照移除历史读取，新增核心 `history` 与 Tauri `history_page`。进入 History 才读取 60 条，额外探测 1 条决定续页；固定完整 HEAD OID 后按偏移加载，支持包含 merge 的提交图。提交文件与 Diff 分别随选中项读取，避免为每个列表项预取详情。
- 前端共 30 项测试通过，新增 6 项覆盖作者简化／设置、Changes 不请求历史、分页与详情按需、页签缓存及同 HEAD 刷新复用、失败重试保留旧页、HEAD 改变后丢弃旧请求、空仓库，以及一万条已加载提交下 DOM 仅渲染少量可见项和键盘导航。新断言中曾使用错误的对话框名称与隐式文本间距，修正为实际标题并补充明确的列表项可访问名称后全部通过。
- 核心共 55 项测试通过，新增 4 项覆盖多页完整性、浏览中 HEAD 移动、merge 两侧历史、空／非法／结束偏移及一万条合成提交；核心 Clippy（-D warnings）、TypeScript、Prettier 和 Rust fmt 通过。
- Arch / SpinelOS 宿主 Git 2.56.1 的单次核心测试样本：一万条无文件变更的合成提交，首批 60 条约 10.44ms，偏移 9,900 的一页约 40.68ms。此为临时仓库、文件系统缓存热、debug 核心直接调用的样本，不代表原生完整界面耗时、冷启动或百万提交仓库性能。Git `--skip` 仍遍历前序提交，深页不是恒定时间；已浏览元数据缓存也随条数增长。
- 浏览器实际检查 Changes 精简区、History 选择／方向键、浅深主题和 900×640。额外使用只改演示数据的临时夹具放入一万条记录，进入 History 显示 60+，到达底部后变为 120+；DOM 实际仅有 13 个提交行，页面无横向溢出。夹具不调用 Git，结束后移除；主题与尺寸恢复。
- 原生 Release 与 AppImage 编译通过，包含新的历史 IPC。实际 Git 读取由核心临时仓库测试验证，界面由浏览器与模拟网关验证；原生窗口自动点击接口仍不可用。

## 多仓库列表与项目切换（2026-11-29）

此前顶部仓库菜单只显示当前项目，持久化也只有上次路径；现新增搜索式 RepositoryPicker 与最多 100 项的最近列表，名称／路径同时展示，按成功快照的 canonical root 去重并迁移旧路径记录。首次添加后可直接选择，重启恢复列表及上次项目；移除只移除记录，不删除仓库或草稿。

- `useRepository` 改为按请求代次加载，打开失败保留当前工作区，区分失败目标重试和当前项目刷新；失效条目可重试，当前项目失效时阻止写入。移除当前项目会选择剩余项目或回到欢迎页，后续刷新不会重新打开已移除项目。写任务期间选择器、错误重试及实际入口均锁住；正在切换时阻止保存作者，切换不调用任何 Git 写操作。
- 按根目录保存会话内草稿、文件选择、勾选集合、筛选、页签和 Diff 范围。Diff 与历史文件结果使用请求身份，参数变化时立即隐藏旧结果，并丢弃过期响应。草稿即使在持久化写入失败时也保持项目隔离，显示明确的保存失败提示。
- 前端共 43 项测试通过，新增 10 项跨仓库流程与 3 项存储单元测试：旧数据迁移、同名项目／路径搜索、重启恢复、canonical 别名去重、A/B 草稿和工作选择恢复、提交使用 B 的 root / paths / stateToken、路径失效后的保留与重试、启动失效恢复、快速切换和旧 Diff 响应、写任务锁定、仅移除记录、清空列表不重新打开，以及存储失败下的会话内保留。新断言曾误用原生 AX 的复选角色和精确错误文本，调整为实际 DOM 按钮角色与包含式错误匹配后通过。
- 浏览器实际检查两个演示项目切换、独立草稿及勾选恢复、按路径／名称过滤、方向键与 Enter、重载后恢复上次项目，以及浅／深主题和 900×640 弹层。两份临时演示草稿已清空，主题、尺寸与默认项目恢复；演示与真实仓库使用独立存储键，未访问或修改用户的其他仓库。
- TypeScript、前端生产构建、Prettier 与空白检查通过；Rust Git 核心未改动，沿用上一轮 55 项核心测试结果。原生 Tauri Release / AppImage 构建验证前端接入，原生窗口点击能力仍不可用，不将浏览器流程描述为原生点击验收。

## 工作区精简与按钮内任务状态（2026-11-30）

移除 Changes 右侧的装饰标题、口号和重复 Review changes 标记，Diff 直接使用内容区域；History 仅显示选中提交的实际摘要、作者、日期和短哈希。删除整行 operation-banner，执行状态统一落在触发按钮内，取消图标复用工具栏刷新位置，错误、分叉与未确认结果仍保留。

- `useGitOperation` 增加明确任务 kind，Fetch / Pull、Push、提交、分支与作者保存分别使用共享 Button loading 状态和 aria-busy；提交区不会因远程同步而误显示 Working。去掉工具栏整体 inert，改为逐项禁用，保证取消入口可用；取消确认前仍等待真实任务结束。
- 前端 45 项测试通过，在原有提交／Pull／分支取消及仓库切换保护之外，新增 Fetch / Push 进度、取消、按钮恢复、错误保留和草稿保持的模拟网关测试。TypeScript、前端生产构建、Prettier 和 git diff --check 通过；Git 核心未修改，沿用既有 55 项核心测试结果。
- 浏览器实际检查 Changes / History、浅深主题；临时夹具使用真实 App 与模拟网关复现空工作区 Fetch、取消及完成，主工作区三阶段的 top / height 均为 130 / 594px（包含夹具顶部 30px 说明），没有整行任务栏或纵向挤动。夹具不调用 Git／Tauri，检查后删除，主题恢复。
- Arch / SpinelOS 宿主完成原生 Release / AppImage 构建并通过用户安装脚本更新本机程序；校验发布文件 SHA256 与安装二进制一致。原生窗口自动点击能力不可用，按钮交互由浏览器和模拟网关验证。

## History 三栏与可调整宽度（2026-11-30）

原布局将提交列表和提交文件上下堆叠在 `overflow: hidden` 的侧栏，文件列表缺少独立滚动高度，导致长列表底部被裁切。History 改为提交／文件／Diff 横向三栏，提交和文件列表分别占满可用高度并独立滚动，文件搜索固定在顶部；Changes 的文件列表也改为独立滚动。

- 新增不依赖 Git / Tauri 的 `ResizablePanels` 基础组件，使用 Pointer Capture 拖动相邻栏，支持方向键、Shift 加速、Home / End 与双击恢复默认。Changes 双栏与 History 三栏分别保存宽度；最小宽度、缩小窗口适配、无效配置和存储失败均有处理。只在拖动结束或键盘调整后持久化，尺寸变化不发起仓库、历史或 Diff 请求。
- 前端 50 项测试通过：新增 4 项基础组件测试覆盖键盘和相邻边界、宽度恢复／重置、窄窗口适配而保留偏好、损坏存储／写入失败，以及 Pointer Capture 拖动和释放；新增 1 项应用流程覆盖 120 个文件独立分栏、最后一项正确 Diff、调整宽度不重读 Git 数据，以及切回 Changes 保留草稿。TypeScript、Prettier 与空白检查通过。
- 浏览器使用真实 App 和仅供演示的临时数据夹具，实际查看 180 个历史文件并滚动到末项、点击显示正确 Diff：文件视口 516px、内容 7206px、底部 scrollTop 6690px，最后一项完整可见。实际拖动两条分隔线后宽度从 280 / 250 改为 310 / 320px，重新加载后恢复；900×640 的深色三栏窗口 main 的 clientWidth 与 scrollWidth 均为 900px，无横向溢出。检查完成恢复主题、默认宽度与视口，临时夹具已删除，未调用真实 Git。
- Arch / SpinelOS 宿主完成前端生产构建、Tauri Release / AppImage 与本机用户安装，发布文件 SHA256 和安装二进制一致。Git 核心未改变，沿用既有 55 项核心测试结果；没有将浏览器拖动验证描述为原生窗口点击验证。
