# ADR-001 · Linux 优先的轻量桌面基础

- 状态：已采用
- 日期：2026-11-29

## 背景

需要接近 GitHub Desktop 的界面与交互，同时优先降低运行时与安装包负担。项目从空仓库开始，首先支持本机 Linux。

## 决策

1. 使用 Tauri 2 + React + TypeScript + Vite。Rust 承担本地服务，使用系统 WebView，无 Node sidecar。
2. 调用系统 Git CLI；暂不采用 libgit2，也不内置 Git。已有配置与凭据机制可在后续同步功能中复用。
3. Git 核心独立为零第三方依赖 crate，Tauri 只做适配，允许在缺少 GTK 的环境测试真实 Git 行为。
4. 先建立只读工作区，再开放写操作。浏览器使用显式演示网关，不伪装本地能力。
5. 建立轻量内部组件库与 CSS tokens，暂不拆 monorepo 或发布 npm 包。
6. 首版偏好与最近仓库保持简单；当前用 WebView localStorage，之后按需求迁移应用配置 JSON。无需数据库。

## 权衡

Tauri 避免每个应用自带 Chromium，但 Linux 开发／运行依赖 WebKitGTK，平台渲染差异需要验证。Rust 增加本地逻辑维护成本，独立 crate 降低测试耦合。系统 Git 降低发行包复杂度，也意味着首次启动必须检测依赖和 GUI 环境 PATH。

React 保留成熟组件生态；轻量化重点放在运行时、数据量、后台任务和重型依赖。性能目标在原生 release 测量后确定，不引用通用演示的内存数字当作产品承诺。

## 参考

- [Tauri 架构](https://v2.tauri.app/concept/architecture/)
- [Linux 依赖](https://v2.tauri.app/start/prerequisites/#linux)
- [GitHub Desktop](https://github.com/desktop/desktop)
- [Git status 稳定输出协议](https://git-scm.com/docs/git-status)
