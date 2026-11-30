<p align="center">
  <img src="public/spinel.svg" width="80" height="80" alt="SpinelGit 标志" />
</p>

# SpinelGit

**专注日常工作流的轻量 Linux Git 桌面客户端。**

[English](README.md) · 简体中文

SpinelGit 将 GitHub Desktop 风格的工作流带到 Linux：在紧凑的工作区内查看改动、创建提交、管理分支并同步远程仓库。基于 Tauri、React 和 Rust 构建，使用本机的系统 WebView 与 Git。

## 为什么选择 SpinelGit？

- **顺手的工作区。** 左侧 Changes / History，右侧清晰的 Diff，左下方随时可用的提交区，让日常操作集中在一个窗口。
- **轻量的桌面架构。** Tauri 使用系统 WebView，Rust 处理 Git 操作。安装后的应用无需 Node.js 或开发服务器即可运行。
- **沿用现有 Git 配置。** 直接打开本地仓库、使用已配置的远程，复用系统 Git 的凭据、SSH agent、hooks 和签名设置。
- **认真对待本地改动。** 勾选文件不会立即改变暂存区；切换分支前检查本地改动；拉取仅允许快进，遇到阻止条件时给出明确反馈。

## 主要功能

| 功能         | 说明                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------- |
| 切换项目     | 保存可搜索的本地仓库列表，从顶部直接切换，重启后恢复上次打开的项目。                        |
| 查看改动     | 筛选文件，查看已暂存、未暂存或全部改动，切换统一／双栏 Diff。                               |
| 创建提交     | 按文件选择，填写标题与描述，为每个仓库保留独立草稿；在 Preferences 中设置仓库作者。         |
| 浏览历史     | 提交、变更文件和 Diff 横向分栏、独立滚动，可拖动调整宽度；提交按需分页并只渲染可见行。      |
| 管理分支     | 搜索本地与远程分支，从指定基础创建分支，切换时检查本地改动和其他 worktree 占用。            |
| 同步远程     | 获取更新、仅快进拉取当前上游、推送新提交或发布分支；Fetch / Pull 共用一个随状态切换的按钮。 |
| 个性化工作区 | 支持浅色／深色主题，各仓库独立保留提交草稿与工作选择。                                      |

提交会包含**所选文件当前的全部改动**；未选文件已有的暂存或部分暂存内容会保留。勾选文件不会立即执行暂存。

遇到历史分叉或本地文件将被覆盖时，Pull 会停止并说明原因。有暂存改动时需要先提交；不重叠的未暂存改动可以保留在工作区。Git 诊断信息会保留，方便判断和处理问题。

## 在 Linux 上开始使用

优先支持 Arch Linux 及其衍生系统。环境脚本也支持 Debian / Ubuntu；运行兼容性取决于目标系统的原生库。

### 从源码运行

开发需要 Node.js **22.12 或更新版本**、pnpm、Rust stable 及 Linux 原生依赖。环境脚本会在 Arch 上安装缺失的工具，并在 Debian / Ubuntu 上安装原生依赖；其他缺失项可通过环境检查获取提示。

```bash
git clone https://github.com/PDZHANG/SpinelGit.git
cd SpinelGit
bash scripts/install-linux-deps.sh
bash scripts/doctor.sh
pnpm install
pnpm tauri dev
```

安装系统依赖时可能需要管理员权限，pnpm 与 Cargo 应以普通用户运行。如果已安装 Cargo 但命令不在 PATH 中，先运行 `source "$HOME/.cargo/env"`。

### 构建独立应用

安装好开发依赖后运行：

```bash
pnpm package:linux
```

产物位于 `releases/`，包括原生可执行文件、`.tar.gz` 压缩包、AppImage、构建信息和 SHA256 校验文件，均在本地生成。

- **原生应用：** 运行 `./releases/spinel-git`，或解压压缩包后运行 `SpinelGit/spinel-git`。使用系统的 Git、GTK 3 和 WebKitGTK 4.1。
- **AppImage：** 如有需要，先赋予文件执行权限，再通过文件管理器或终端启动。仍需安装系统 Git。

打包后的应用无需 pnpm、Cargo 或开发服务器。依赖详情与常见问题见 [Linux 开发指南](docs/development.md)。

打包后运行 `pnpm install:linux`，可安装到当前用户目录并添加应用菜单入口；更新时会替换程序并刷新桌面图标。

## 完成第一次提交

1. 点击 **Open repository**，选择已有的本地 Git 仓库。
2. 在 **Changes** 中查看 Diff，勾选要提交的文件。
3. 填写提交标题，可选填写描述，然后提交；如缺少作者信息，在 **Preferences** 中配置当前仓库身份。
4. 点击 **Fetch** 检查远程；发现待拉取提交后，同一个按钮会变成 **Pull**。处理完远程更新后，可用 **Push** 推送本地提交，新分支使用 **Publish branch**。

点击 **Current branch** 创建或切换分支，在 **History** 中查看最近提交。其他工具修改仓库后，切回 SpinelGit 会自动刷新本地状态，也可用 **Ctrl R** 手动刷新。拖动分隔线调整宽度，Changes 和 History 分别记住布局；双击分隔线恢复默认宽度。

每个项目通过 **Open repository** 添加一次后，即可在 **Current repository** 中按名称或路径搜索并直接切换。仓库列表与上次打开的项目在重启后保留；移除条目只会移除列表记录。切换时提交草稿相互独立，当前会话内也会恢复各项目的文件选择、筛选和 Diff 范围。

## 浏览器预览

```bash
pnpm dev
```

打开 <http://localhost:1420> 体验界面。浏览器预览明确标注 **Demo workspace**，使用演示数据；打开本地仓库与真实 Git 操作需要使用桌面应用。

## 参与开发

前端采用 React 与 TypeScript，桌面外壳采用 Tauri 2，Rust 核心调用系统 Git。通过共享 UI 组件和设计 tokens 保持各主题下的一致体验。

[开发指南](docs/development.md)、[系统架构](docs/architecture.md) 与 [设计系统](docs/design-system.md) 提供环境配置、验证方式和实现约定。
