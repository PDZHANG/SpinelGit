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
