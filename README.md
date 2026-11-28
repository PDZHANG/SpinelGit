# SpinelGit

一个轻量、Linux 优先的 Git 桌面客户端。采用 GitHub Desktop 式的工作流：顶部仓库与分支、左侧 Changes / History 和提交区、右侧 Diff。使用 Tauri 2、React、TypeScript、Rust 与系统 Git。

## 当前状态

**已实现真实仓库查看、文件级提交、分支管理，以及 Fetch / Push。用户已确认 Arch 本机可以启动原生应用。**

- Changes 支持全部、已暂存、未暂存三种 Diff，统一／双栏布局、文件筛选、重命名来源与无末尾换行提示；长 Diff 分批加载。
- 勾选文件不会立即修改 Git 暂存区。提交包含所选文件当前的全部改动；未选文件已有的暂存／部分暂存内容保留。
- 提交前校验 HEAD、分支、索引与工作区状态；缺少作者、冲突、进行中的 merge/rebase、稀疏或 split-index 仓库会明确拒绝写入。
- 仓库级作者设置、按仓库保存提交草稿、失败诊断、任务超时与取消。提交结果不确定时保留草稿并提示核查历史。
- 可选择已配置 remote，Fetch、普通 Push、首次发布分支并设置上游；不强制推送。凭据交给系统 Git。
- 分支菜单支持搜索、本地／远程分组、上游与其他工作树占用提示；可指定基础分支创建并切换，也可从远程分支建立本地跟踪分支。
- 有未提交改动时先确认携带；保护已暂存、未暂存与未跟踪文件，Git 拒绝覆盖时显示真实原因。失败保留草稿和表单，支持取消与重新审核。
- Rust 核心与 Tauri 解耦；`spinel` CLI 使用同一套服务，供自举提交和自动验证使用。
- 浏览器明确标注 **Demo workspace**，不产生提交或网络写入；真实能力通过原生端和共享核心提供。

## 快速开始

前端预览需要 Node.js >=22.12.0 与 pnpm。在 Arch 宿主终端缺少这些命令时，先安装：

```bash
sudo pacman -S --needed nodejs pnpm
```

环境检查不依赖 pnpm，可直接运行 `bash scripts/doctor.sh`。然后安装项目依赖并启动预览：

```bash
pnpm install
pnpm dev
```

打开 <http://localhost:1420>。预览数据与真实仓库完全隔离。

Linux 桌面开发还需要 Rust 和原生开发依赖：

```bash
# 自动识别 Arch Linux / Debian / Ubuntu；需要系统包安装权限
bash scripts/install-linux-deps.sh

# 检查所有宿主工具；缺少工具时会给出提示，不需要先安装 pnpm
bash scripts/doctor.sh
pnpm install
pnpm tauri dev
```

Arch 安装脚本同时处理缺失的 Node.js、pnpm 和 Rust：缺少 Rust 时安装 `rustup`，再以普通用户安装项目要求的 stable 工具链、rustfmt 和 clippy。已有用户目录 rustup 时优先复用；已有系统 Rust 时保留。其他系统首次安装 Rust 请使用 [rustup 官方说明](https://www.rust-lang.org/tools/install)。已有 rustup 但 cargo 未加入 PATH 时，可运行 `source "$HOME/.cargo/env"`。打开桌面端后选择本地 Git 仓库。提交所选文件前请查看 Diff。点击顶部 Current branch 查看、创建或切换分支；Pull 尚在后续计划中。

## 常用命令

桌面开发直接运行 `pnpm tauri dev`，它会自动启动 Vite；无需提前运行 `pnpm dev`。如果已经在另一个终端启动了本项目的 Vite（端口 1420），使用 `pnpm desktop:reuse` 复用现有服务。不要同时再启动第二个 Vite。

| 命令                 | 用途                                     |
| -------------------- | ---------------------------------------- |
| `pnpm dev`           | 浏览器演示，固定端口 1420                |
| `pnpm tauri dev`     | 本机桌面调试                             |
| `pnpm desktop:reuse` | 复用已启动的本项目 Vite 服务进行桌面调试 |
| `pnpm check`         | TypeScript 类型检查                      |
| `pnpm build`         | 前端生产构建                             |
| `pnpm test`          | Diff、提交与分支界面流程测试             |
| `pnpm test:core`     | 真实临时仓库的 Rust 集成测试             |
| `pnpm format:check`  | 前端与文档格式检查                       |
| `pnpm doctor:linux`  | 本机 Linux 依赖检查                      |
| `pnpm tauri build`   | Linux `.AppImage` 打包                   |

## 文档

- [产品方案与首版边界](docs/product.md)
- [系统架构与接口](docs/architecture.md)
- [界面规范与组件库](docs/design-system.md)
- [里程碑与验收计划](docs/roadmap.md)
- [Linux 开发、测试与已知限制](docs/development.md)
- [技术决策 ADR-001](docs/adr/001-foundation.md)
- [本轮验证记录](docs/validation.md)

## 目录

```text
src/
  components/ui/           通用 UI primitives
  components/repository/   仓库业务组件
  domain/                 跨层数据契约
  hooks/                  异步状态与生命周期
  services/               Tauri 网关与演示网关
  lib/                    纯逻辑与测试
  styles/                 tokens、组件与布局样式
crates/git-core/          不依赖 Tauri 的 Rust Git 核心
src-tauri/                原生窗口、IPC 读写适配、取消注册与 Linux 打包
docs/                     方案、架构、设计系统与计划
scripts/                  Linux 环境检查与依赖安装
```
