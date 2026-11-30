# 系统架构

## 分层

```text
React App / repository components
        ↓
hooks + domain/GitGateway
        ├─ browser → DemoGateway（显式演示）
        └─ desktop → Tauri invoke
                         ↓
                  DTO + async command adapter
                         ↓ spawn_blocking
                   spinel-git-core
                         ↓ argument array
                      system Git
```

同一组组件用于浏览器预览与原生桌面。模式通过 Tauri 环境检测选择，不会在桌面 IPC 失败时偷偷切换演示数据。无本地 HTTP 服务、无 Node 运行时。

## 边界

| 层                    | 职责                                                           | 不承担                  |
| --------------------- | -------------------------------------------------------------- | ----------------------- |
| UI primitives         | 通用按钮、标签、Tabs、弹窗、菜单、空状态、表单控件             | 仓库状态和 IPC          |
| Repository components | 文件列表、Diff、提交区与历史展示                               | 拼装命令                |
| Hooks                 | 加载、错误、选择、刷新、忽略过期响应                           | Git 协议解析            |
| GitGateway            | TypeScript 数据契约与服务替换点                                | 组件视觉                |
| Tauri adapter         | IPC、序列化、目录选择、异步执行                                | Git 业务规则            |
| git-core              | 仓库验证、Git 子进程、状态／历史／Diff、临时索引提交与远程同步 | UI、Tauri、系统认证存储 |

## 已有 IPC

| 命令                  | 参数                                                       | 返回                           |
| --------------------- | ---------------------------------------------------------- | ------------------------------ |
| `repository_snapshot` | `path: string`，绝对目录                                   | `RepositorySnapshot`           |
| `history_page`        | `root, head: string, offset: u64`                          | `HistoryPage`                  |
| `file_diff`           | `root, path, commit?: string, scope?: all/staged/unstaged` | unified patch 或明确的预览提示 |
| `commit_files`        | `root, commit: string`                                     | `ChangedFile[]`                |

写入 IPC：

| 命令                 | 参数与用途                                                                         |
| -------------------- | ---------------------------------------------------------------------------------- |
| `create_commit`      | root、paths / summary / description / expectedState、operationId                   |
| `pull_remote`        | root、expectedState / target(remote, branch, reference)、operationId               |
| `fetch_remote`       | root、remote、operationId                                                          |
| `push_remote`        | root、remote、expectedHead、operationId                                            |
| `cancel_operation`   | operationId，通知同一个 OperationContext                                           |
| `configure_identity` | root、name、email，仅配置当前仓库                                                  |
| `switch_branch`      | root、reference / expectedHead / expectedState / carryChanges、operationId         |
| `create_branch`      | root、name / startPoint / expectedHead / expectedState / carryChanges、operationId |

数据契约定义在 `src/domain/git.ts`。Rust 核心返回领域类型，Tauri 适配器转换成 DTO；当前字段同名，未来增加字段时两端同步并补测试。

## Git 读取约定

- `git --no-pager --literal-pathspecs -C <root>`，参数数组传递，不使用 shell。
- `status --porcelain=v1 -z --untracked-files=all`；NUL 分隔正确处理空格、中文和换行文件名。重命名跳过对应旧路径字段。
- 分支使用 symbolic-ref，detached HEAD 显示短哈希；没有 HEAD 的空仓库是有效工作区。
- 分支元数据用 `for-each-ref` 的 NUL 字段协议读取完整 ref、OID、upstream、worktree 路径和符号引用；列出 local / remote，排除 origin/HEAD 等别名。空仓库显式列出当前未诞生分支，不伪造提交。
- 仓库快照不包含提交历史；进入 History 时单独请求 `history_page`。每批固定读取 60 条元数据，多取 1 条判断是否还有下一页，字段与记录使用 NUL 分隔；不为显示总数扫描全部历史。
- Changes 默认显示 **HEAD 到工作目录的整体差异**；scope=staged 使用 cached Diff，scope=unstaged 比较 index 与工作区。文件级提交始终包含所选文件当前全部改动，与选取的 Diff 查看范围无关。
- 历史按第一父提交比较，根提交使用空树语义。历史重命名暂以增加／删除呈现。
- 禁用 external diff 与 textconv；关闭可选锁与终端认证输入。
- 单次 Git 输出上限 2 MiB；stderr 并行排空，仅保留 8 KiB 诊断。超限终止子进程并报告。
- 未跟踪文件预览上限 512 KiB；检测二进制、非 UTF-8 和符号链接，符号链接预览不跟随到外部文件。

## 异步与状态

Tauri command 使用 `spawn_blocking`，不阻塞桌面事件循环。前端 effect 忽略过期响应，避免快速切换文件或仓库时旧结果覆盖新视图。刷新由手动按钮、Ctrl R、任务完成、窗口重新获得焦点，以及文档从隐藏恢复可见触发。桌面优先订阅 Tauri 原生 onFocusChanged，浏览器／原生注册失败时使用 DOM window focus / blur，并排除表单控件间的焦点移动；不使用 resize 触发读取。焦点与可见性事件合并为 300ms 后的一次后台刷新，失焦／隐藏／卸载取消排队，手动读取或切换项目会清除旧队列。自动刷新只读取当前仓库，不 Fetch 远程，也不重复发起已有加载；Git 写任务期间保留待刷新标记，合并任务完成后的正常刷新，没有完成刷新时在空闲后补做。后台读取不设置阻塞式 loading，写任务开始后返回的后台结果不覆盖当前界面。Diff 依赖仓库 stateToken，而非快照对象引用；内容状态未变时刷新保留当前 Diff 与滚动位置。

选中文件、勾选集合、草稿属于界面状态。当前主题、仓库列表和上次仓库使用 WebView localStorage。提交草稿按仓库路径独立持久化，失败／取消保留，确认提交成功后清空；存储写入失败时仍有独立的会话内草稿缓存。未来偏好可迁移至应用配置目录的 JSON；无需数据库。不得在配置中记录 token 或私钥。

`spinel.repositories` 保存版本 1 的最近仓库列表，最多 100 项，记录经过快照确认的 canonical root 与名称；旧 `spinel.repository` 自动迁移为第一条记录，并继续保存上次项目。路径别名与重复条目按返回的根目录去重，同名项目使用完整路径区分。演示网关单独提供两个样例仓库，使用独立 demo 存储键，避免与真实目录混用。

仓库选择器只读取选中的项目，不扫描全部目录。切换期间禁用旧工作区交互，保留旧快照直到新快照成功；失败保留原工作区与草稿，显示失败路径和重试。请求代次在发起时更新，过期仓库／Diff／文件列表响应不能覆盖新项目。Git 写任务期间锁住选择器，入口同步检查活跃任务，防止 React 更新前的重复事件绕过保护。

`useRepositoryView` 按根目录保留各仓库的会话内页签、文件选择、勾选集合、筛选与 Diff 范围；读取新快照后只清除已不存在的勾选路径。UI 与草稿会话缓存各保留最多 100 个项目。移除只修改列表，移除当前项目则选择剩余项目或返回欢迎页，不删除目录、仓库、草稿或修改 Git 暂存区。存储损坏不会阻止打开目录，持久化失败会显示提示。

History 按三步加载：分页提交元数据 → 选中提交的文件列表 → 选中文件的 Diff。分页固定在开始浏览时的完整 HEAD OID，以 `--skip` 偏移继续，避免新提交使分页重复或漏项；仓库或 HEAD 改变后重置，过期异步响应丢弃。相同 HEAD 的普通刷新和页签切换复用已读元数据；失败保留已有页面，可重试同一偏移。

提交列表使用 58px 固定行高和少量 overscan，只渲染可见行；到达底部自动续载，也保留显式加载按钮及方向键 / Home / End 导航。已读取元数据占用与已浏览条数相关，DOM 数量与视口相关。`--skip` 深页仍需遍历之前的提交，并非持久 rev-walk 游标或恒定时间查询；百万级历史及长期浏览缓存上限仍需专项验证，不能将输出有上限描述成遍历成本有上限。

`ResizablePanels` 位于基础 UI 库，只处理横向尺寸、Pointer Capture 与键盘分隔线，不访问 Git / Tauri。Changes 双栏、History 提交／文件／Diff 三栏，各自固定搜索栏与独立滚动容器。`spinel.layout.changes` / `spinel.layout.history` 存储版本 1 的宽度偏好，拖动结束或键盘调整后写入；ResizeObserver 仅测量容器并压缩至最小可用宽度，不刷新仓库、不重读 Diff，也不覆盖大窗口偏好。宽度配置无效或存储不可用时仍可使用。

## 原生窗口与权限

首版保留 Linux 原生窗口装饰，交给窗口管理器处理拖动、缩放和系统按钮。默认尺寸 1280×840，最小 900×640。Tauri capability 仅启用 core 与目录选择所需 dialog open；不开放通用 shell 或文件系统插件。

品牌图标以 `public/spinel.svg` 为单一源文件，应用栏直接加载，Tauri 的 PNG / ICO / ICNS 从同一文件生成；Linux 用户安装提供 32 / 64 / 128 / 256 / 512px PNG 与 scalable SVG，并刷新 hicolor 图标缓存。

Linux 开启 `app.enableGTKAppId`，让窗口以 `dev.spinel.git` 注册 GTK 应用，与用户菜单的 `dev.spinel.git.desktop` 及图标名对应，供 Wayland 的 Dock / Alt+Tab 正确匹配；`StartupWMClass` 仅作为 X11 兼容信息。该设置同时使 GTK 应用 ID 在会话总线上唯一。构建脚本显式跟踪 icons 目录，避免仅更换图标时仍复用旧内嵌资源。

用户安装由 `scripts/install-linux.sh` 完成，校验 release 后原子替换二进制。菜单的 Icon 名称包含源 SVG 的内容哈希，提供新文件路径，避免桌面长期缓存旧位图；保留不带哈希的应用 ID 图标供兼容解析。SpinelOS 安装后调用其 `sync-desktop` 动作刷新应用目录及运行窗口图标，无需重启 shell。

自定义 command 只暴露明确的 Git 读取与受约束的写入能力，验证绝对仓库路径、相对文件路径、完整 ref 与 commit OID。前端 CSP 限制本地资源与 IPC。应用不加载远程页面。

## 写入事务与取消

1. 每个仓库使用 `spinel-operation.lock` 串行化 SpinelGit 写任务，提交另持有 Git 标准 `index.lock`，与其他 Git 客户端协调。
2. `stateToken` 结合 HEAD、分支、索引字节、状态与文件大小／修改时间，提交前及准备暂存后重新核对；不匹配就拒绝，要求刷新。
3. 在真实 Git 目录内建立事务目录，复制当前索引。选中文件用 NUL pathspec 暂存到副本，并以 `git commit --only` 创建提交；重命名自动带上旧路径。已暂存删除不会重复传给 git add。
4. 成功后副本索引仅所选路径变化，原子发布到真实 index；未选文件的暂存 blob 保留。失败前真实索引从未被替换。
5. 尊重 Git hooks 和签名配置。hook 可能自行更改工作区；SpinelGit 不自动回滚这些用户脚本产生的文件改动。
6. 每个子进程有输出上限与超时。Linux 启动独立进程组，取消／超时终止 Git、hook 与 SSH 子进程。读取默认 30 秒，写任务子命令默认 180 秒。
7. 若取消／错误期间 HEAD 已改变，返回明确的未确认结果，保留草稿、原始索引和事务恢复索引，避免自动重试或伪装成未提交。发布索引失败同样报告已存在的提交及恢复位置。
8. 原生 Tasks 注册 operationId 与共享取消标志；UI 以明确的任务 kind 将加载状态映射到触发按钮，在按钮内显示步骤与动画；顶部刷新位复用为取消入口，不另占整行进度栏，不伪造百分比进度。

`stateToken` 是常规并发编辑防护，基于元数据的工作树校验不等同于对抗恶意并发进程的内容沙箱。稀疏与 split-index 仓库首版明确拒绝写入，以免破坏不支持的索引格式。

## 远程操作

Fetch / Push 只接受仓库中配置的 remote。快照为每个 remote 返回独立 PushTarget（目标分支、是否已发布、ahead / behind），不混用当前上游计数。所选 remote 与上游匹配时推送到配置的 merge ref，否则使用当前本地分支同名 ref；计数基于本机已获取的 remote-tracking ref。界面禁用没有新提交或有待拉取提交的普通 Push；首次 Publish 必须已有 HEAD。Push 核心在持有操作锁后重新校验预期 HEAD 与该目标计数，无待推送提交时拒绝请求，使用明确的目标 refspec 并设置上游，绝不添加 force。远端在 Fetch 后发生的变动仍由 Git 的普通非强制推送检查保护。非快进、认证、网络与 hook 失败展示真实诊断。远程 URL 显示前移除 HTTP userinfo。Git 凭据、SSH agent 与签名工具由本机配置提供，应用不保存 token。

## 仅快进 Pull

`git-core/pull.rs` 提供 PullTarget、PullRequest 与结构化 PullOutcome。快照增加 pullTarget / pullUnavailableReason，避免通过分支显示名称猜远程或把远程选择器当成上游。

1. 校验当前本地分支、HEAD、stateToken、单一上游 remote / merge ref，以及当前操作与冲突。只允许配置的远程和 `refs/remotes/` 跟踪引用；不支持 `.` 本地上游、多上游或别名。缺失跟踪 ref 可重新获取，缺少上游则要求发布或配置。
2. 持有现有 SpinelGit 操作锁，从精确远程分支 fetch 到临时 `refs/spinel/pull/` 引用；禁用 tags、prune、递归子模块与 FETCH_HEAD 写入。空 refmap 忽略额外 fetch 映射，避免修改其他本地分支；临时引用在正常返回、失败和取消后清理。
3. 网络操作后重新校验本地状态与上游配置，以预期旧 OID 比较更新 remote-tracking ref。计算本地与获取目标的 ahead / behind：分叉返回明确阻止结果，已包含远程提交时返回 up-to-date，均不生成 merge / rebase。
4. 有暂存改动时停止，保留部分暂存及工作树，要求先提交。允许未重叠的未暂存与未跟踪文件留在工作区；由 Git 的标准锁和覆盖检查作最终保护。对已忽略但未跟踪的文件也禁止覆盖。
5. 对固定的已获取 commit OID 执行 `merge --ff-only --no-autostash --no-edit --no-stat --no-overwrite-ignore`。清空该分支 mergeOptions、关闭 merge.autoStash 与子模块递归，避免用户配置触发 squash、自动 stash 或额外合并提交；不改动持久配置。
6. 完成后核对分支和 HEAD。成功、已是最新、分叉、覆盖冲突和未确认结果分别返回；网络／凭据／过期状态错误保留真实诊断。取消、超时、hook 后已变更 HEAD 或异常完成均要求检查 Changes / History，不自动回滚或重试。用户 hook 的副作用不承诺可撤销。

UI 在顶部用一个按钮承载 Fetch / Pull：所选 remote 为当前上游且有已知待拉取提交时显示 Pull 和数量，否则显示 Fetch。选择非上游 remote 只获取该远程；缺少上游时仍可 Fetch，先发布或配置上游后才能 Pull。操作沿用任务状态与取消机制，始终刷新快照，保留提交草稿和文件选择。分叉／覆盖冲突使用持久 PullFeedback，提供针对性的查看入口和可展开诊断；不通过短暂 toast 冒充成功。真正的 Pull 总会重新 fetch，界面计数不是能否快进的最终依据。

## 分支操作

分支管理在 `git-core/branch.rs`，UI 使用独立 BranchPicker，沿用 GitGateway、异步任务、每工作树的 SpinelGit 操作锁与取消机制。DTO 同步 Branch 元数据与请求／结果类型。

- 切换与创建校验审核 stateToken、目标／基础分支 OID、进行中的 Git 操作与冲突；不接受任意 revision 表达式。名称通过 Git check-ref-format 校验，并拒绝选项、HEAD 和会展开的先前分支表达式。
- 本地切换使用明确名称和 `--no-guess`；远程切换使用明确完整 ref，创建同名本地跟踪分支，已有本地同名分支时拒绝覆盖。已被其他 worktree 占用的分支明确阻止。
- 新建并切换使用 `git switch -c --no-track` 和经过审核的完整 OID，支持当前 detached HEAD；目标不可检出时不留下新分支。不继承基础分支上游，新分支通过现有 Publish branch 发布。
- 有未提交文件时 UI 先确认携带全部 staged / unstaged 改动，后端再次要求 carryChanges；不 force、不自动 stash、不递归更新子模块；显式 `--no-overwrite-ignore` 也保护被忽略但尚未跟踪的本地文件。Git 自身持有 index/ref 锁并拒绝覆盖本地文件。暂存内容随正常 Git 切换语义保留，而不是将旧索引强行复制到新 HEAD。
- 分支表单保存打开时的审核快照；失败后保留名称和提交草稿。Review latest state 显式采纳刷新后的目标，并重新要求携带确认。成功和失败均刷新状态、历史与 Diff，成功切回 Changes。
- 命令返回后核查分支和 HEAD。hook 失败／超时／取消期间已发生切换时返回未确认结果，提示核对现场，不自动回滚或重试；用户 hook 的副作用不能伪装成已撤销。
- 空仓库先创建首个提交再新建分支；浏览器只展示表单与确认交互，真实分支写入仅在桌面端启用。

## 同一服务的 CLI

`crates/git-core/src/bin/spinel.rs` 提供 status / diff / identity / commit / fetch / push。它直接调用桌面 IPC 使用的 Repository 方法，避免为自动化另写一套提交实现。headless commit 必须显式 `--all --message-file`，实际提交前同样获取并校验 review state。该入口用于本项目自举和无原生 UI 自动化能力的环境，不把 CLI 验证描述成原生窗口点击验证。
