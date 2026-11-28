# SpinelGit working agreement

- 优先支持本机 Linux。技术栈为 Tauri 2 + React + TypeScript + Rust + 系统 Git。
- 用户本机是 Arch Linux，首要适配 Arch / pacman。Codex 执行环境可能是 Ubuntu，不能把执行环境发行版当成用户宿主系统。
- 开发前阅读 README、docs/architecture.md 与 docs/roadmap.md，功能完成后同步状态。
- UI 风格接近 GitHub Desktop：紧凑双栏、Changes / History、左下提交区、右侧 Diff。
- 优先复用 src/components/ui 和 src/styles/tokens.css。跨业务的基础组件不得依赖 Git 或 Tauri。
- 业务组件通过 domain/GitGateway 访问 Git，禁止从 React 直接拼装 Git 命令。
- Rust Git 逻辑放在 crates/git-core；Tauri 层只做 DTO、IPC 与原生生命周期适配。
- Git 命令使用参数数组和 literal pathspec；路径、状态使用 NUL 分隔协议。不得用 shell 拼接仓库内容。
- 演示数据仅由 demo gateway 提供，并始终在界面标明；不得用假成功替代真实写操作。
- 未经功能实现不得开放提交、分支写入或远程同步。后续写操作必须串行、可观察且保护用户暂存区。
- 合理验证：pnpm check、pnpm test、pnpm build、Rust 核心测试；涉及 UI 时进行实际渲染检查。
- 系统依赖不足时明确区分已测试的核心逻辑、浏览器界面和未验证的原生桌面集成。
- 不自动推送、发布安装包或更改全局 Git 配置。
