# Linux 开发指南

## 本机基线

用户本机是 **Arch Linux**，优先适配 pacman 与 Arch 的原生依赖。开发需要 Node.js + pnpm、Rust stable、C 工具链、pkg-config、GTK 3、WebKitGTK 4.1、librsvg 等原生依赖。此前 Git 2.43 的测试来自 Codex 的 Ubuntu 执行环境，不代表用户宿主机的 Git 版本。

首次配置：

```bash
bash scripts/install-linux-deps.sh
# 无需 pnpm 即可检查全部依赖，按提示补齐后再继续
bash scripts/doctor.sh
pnpm install
pnpm doctor:linux
pnpm tauri dev
```

依赖包列表以 [Tauri 官方 Linux prerequisites](https://v2.tauri.app/start/prerequisites/#linux) 为依据。脚本读取运行机器的 `/etc/os-release`（包括 `ID_LIKE`），识别 Arch / Debian / Ubuntu；未识别时通过 pacman / apt-get 回退判断。不会根据 Codex 的环境推断用户本机系统。

Arch 使用 `pacman -S --needed`，安装 `base-devel`、`pkgconf`、`git`、`curl`、`wget`、`file`、`webkit2gtk-4.1`、`gtk3`、`openssl`、`appmenu-gtk-module`、`libappindicator-gtk3`、`librsvg`、`xdotool`；缺少 `node` / `pnpm` 时追加安装 `nodejs` / `pnpm`，保留已有可用工具。Debian/Ubuntu 保留对应 apt 原生依赖，Node.js / pnpm 需另行配置。脚本不修改 Git 身份、认证或用户仓库，不自动执行全系统升级。

宿主环境缺少 pnpm 时不要先运行 `pnpm doctor:linux`；可直接使用 Bash 检查，再安装缺少的工具：

```bash
bash scripts/doctor.sh
# Arch 缺少 Node.js / pnpm 时
sudo pacman -S --needed nodejs pnpm
# 仅在缺少 Rust 时安装；已有系统 Rust 无需重复安装 rustup
sudo pacman -S --needed rustup
rustup toolchain install stable --profile minimal --component rustfmt --component clippy
```

Node.js 要求 >=22.12.0，doctor 会检查版本。已有 rustup 但 cargo 未加入 PATH 时，可执行 `source "$HOME/.cargo/env"`。`pnpm install` 应以普通用户运行。

Arch 安装脚本也会检查 Rust：缺少 cargo/rustc 且无现有 rustup 时，通过 pacman 安装 rustup；已有用户目录 rustup 时复用。工具链安装由普通用户执行，使用项目指定的 stable、minimal profile、rustfmt 和 clippy，不更改全局默认工具链。doctor 同时验证 cargo/rustc 能否真正运行，避免把没有工具链的 shim 当作安装完成。

遇到 Tauri 的 `cargo metadata ... No such file or directory`，先检查 `command -v cargo`。如果 cargo 存在于 `$HOME/.cargo/bin`，加载对应 env 后重试；若没有 Rust，按上面的 Arch 安装命令补齐。检查 `cargo --version` 成功后再启动桌面端。

可以先预览命令；特殊衍生发行版可显式指定依赖家族：

```bash
bash scripts/install-linux-deps.sh --dry-run
bash scripts/install-linux-deps.sh --distro arch --dry-run
# 确认需要显式指定时，去掉 --dry-run 执行安装
```

此前 Codex 的 Ubuntu 执行环境存在 no-new-privileges，sudo 无法安装系统包；这不表示用户的 Arch 宿主终端也有限制。系统依赖请在用户本机终端安装。Rust 也需以用户本机 `cargo --version` / `rustc --version` 的结果为准。

## 开发模式

两种启动方式二选一：

- 通常只运行 `pnpm tauri dev`。Tauri 的 `beforeDevCommand` 自动执行 `pnpm dev`，退出 Tauri 时一并管理其启动的前端进程。
- 如果本项目的 `pnpm dev` 已在另一个终端运行，保持它运行，执行 `pnpm desktop:reuse`。此命令通过配置覆盖跳过 `beforeDevCommand`，连接现有的 1420 服务；已有前端进程仍由原终端管理。

Vite 报 `Found another Vite dev process for this project` 时，表示重复启动了同一个项目。可以在已有前端终端按 Ctrl+C 后使用通常启动方式，或改用复用命令。无需使用 `--bypass-lock`，也不要删除 Cargo 编译缓存。界面验证结束后应关闭为验证启动的前端服务，避免占用用户桌面调试端口。

`pnpm dev` 是浏览器演示；没有本地 Git 权限，不能打开本机仓库。`pnpm tauri dev` 才是原生程序；目录选择由 dialog 插件提供，Git 请求由 Rust 处理。IPC 失败时不会自动切到演示数据。

原生端首次进入欢迎页，打开仓库后记住路径。已开放真实文件级提交、分支管理、Fetch、Push 和仅快进 Pull；缺少作者时在 Preferences 配置当前仓库身份。首版 UI 文字先用英文，中文路径受支持；完整本地化待后续确定。

## 检查

```bash
pnpm check
pnpm test
pnpm build
pnpm format:check
pnpm test:core
cargo fmt --manifest-path crates/git-core/Cargo.toml --check
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo check --manifest-path src-tauri/Cargo.toml
```

核心测试只操作自行创建的系统临时仓库。覆盖空仓库、Unicode／空格路径、字面路径、重命名协议、冲突协议、部分暂存保持、根提交、detached HEAD、linked worktree、二进制与符号链接。

如果仅缺少 C 链接器，可使用 Rust musl 自包含工具链运行无第三方依赖的 git-core 测试（这不等于验证 Tauri）：

```bash
rustup target add x86_64-unknown-linux-musl
CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER=rust-lld cargo test \
  --manifest-path crates/git-core/Cargo.toml --target x86_64-unknown-linux-musl
```

## 打包

`pnpm tauri build` 默认生成 AppImage。Arch 优先验证 release 可执行文件与 AppImage；原生 pacman 包另行规划。Debian 包可显式使用 `pnpm tauri build --bundles deb`。WebView 和系统 Git 是运行依赖；AppImage 不应被描述为在所有 Linux 发行版都无依赖运行。必须在目标系统安装测试后声明兼容范围。

生成本机使用的交付文件：

```bash
source "$HOME/.cargo/env" # 仅在 cargo 尚未加入 PATH 时需要
pnpm package:linux
```

输出位于项目 `releases/`：可直接运行的 `spinel-git`、AppImage、较小的原生 `.tar.gz`、构建信息和 SHA256SUMS。本机直接运行 `releases/spinel-git`，或解压压缩包后运行 `SpinelGit/spinel-git`，不需要 pnpm、Cargo 或开发服务器；它使用已安装的 Git、GTK 3 和 WebKitGTK 4.1。AppImage 已设置执行权限，可双击运行。文件为本机当前源码构建，包括尚未提交的功能；产物不提交到 Git，也不自动上传。

如果 Codex 在 Distrobox 容器中缺少 C 工具链，而 Arch 宿主依赖已经齐全，可使用现有的 `host-spawn` 在宿主构建，不必在容器里重装依赖：

```bash
host-spawn -no-pty -cwd /home/allen/Code/SpinelGit bash -lc \
  'source /home/allen/.cargo/env; CARGO_BUILD_JOBS=4 pnpm package:linux'
```

这需要环境已有宿主命令入口。已手动完成同版本 release 和 AppImage 构建时，可用 `bash scripts/package-linux.sh --skip-build` 仅整理交付文件；正常使用默认命令会先重新构建。

本机用户安装位于 `~/.local/opt/spinelgit/spinel-git`，构建信息保存在同目录。应用菜单入口为 `~/.local/share/applications/dev.spinel.git.desktop`，图标安装到用户 hicolor 主题的 32 / 64 / 128 / 256 / 512px 和 scalable 目录。菜单启动命令使用安装后的绝对路径，不依赖项目目录、shell PATH 或开发服务器。应用菜单搜索 **SpinelGit** 即可启动；后续更新替换二进制与图标、刷新缓存，并保留相同入口。

Wayland 下的 Dock 和 Alt+Tab 通过窗口应用 ID 关联菜单资源。Tauri 已启用 `app.enableGTKAppId`，使用 `dev.spinel.git`；不要只更换菜单图标或依赖 X11 的 `StartupWMClass`。替换安装后需要关闭旧窗口并重新启动，已存在窗口不会自动变更其应用 ID。参见 [Tauri GTK 应用 ID 配置](https://v2.tauri.app/reference/config/#enablegtkappid)。

`pnpm package:linux` 后执行 `pnpm install:linux`，可重现本机用户安装。安装脚本校验 SHA256 后原子替换程序、创建菜单项，并为图标使用 `dev.spinel.git-<内容哈希>` 文件名。在 SpinelOS 中，Dock 的解码图标缓存按路径和尺寸保存，不检查同一路径文件的修改；仅覆盖 PNG、更新 GTK 缓存或重启应用仍可能显示旧图。新图标名称配合 `sync-desktop` 刷新动作会使 Dock 和下一次 Alt+Tab 重新加载资源。

## 已知限制

- 用户已确认 Arch 本机正常启动；本轮写入流程由核心仓库测试与前端模拟网关测试覆盖，原生 UI 自动点击不可用。
- 克隆与新建仓库仍在计划中。最近仓库列表支持搜索、直接切换与重启恢复；初次添加后无需重复选择目录。History 支持按需 60 条分页和可见行渲染；深页使用固定 HEAD 的 `--skip`，仍有遍历成本，百万级历史与长期浏览缓存尚待测量。
- Git 输出大于 2 MiB 明确失败；未跟踪文件大于 512 KiB 不预览。
- Diff 首批 2000 行，可按需继续加载；没有文件列表虚拟化，超大仓库支持仍待测量。
- 非 UTF-8 文件／路径不做无损展示；二进制仅提示，尚无图片对比。
- 历史重命名以增删形式展示；工作区重命名已包含原路径，文件级提交也自动包含原路径删除。
- 稀疏与 split-index 仓库的选择性提交暂不支持，检测后明确拒绝写入。
- 凭据助手、签名或 hook 需要交互时可能失败或超时；可取消后在系统终端处理配置。
- 符号链接预览是实用性保护，未宣称可抵御恶意进程并发修改路径的沙箱隔离。

## SpinelGit CLI 自举

普通 Linux 工具链：

```bash
cargo build --manifest-path crates/git-core/Cargo.toml --bin spinel
crates/git-core/target/debug/spinel status /absolute/repository
crates/git-core/target/debug/spinel commit /absolute/repository --all --message-file /tmp/commit-message.txt
crates/git-core/target/debug/spinel push /absolute/repository origin
```

这个入口与桌面使用同一个 Git 核心，并非直接以 shell 命令替代应用的提交逻辑。无 C 链接器的测试环境可沿用上面的 musl target，二进制位于对应 target/debug 下。不要将编译产物提交进仓库。
