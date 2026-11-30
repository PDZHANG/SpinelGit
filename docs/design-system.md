# 设计系统与组件库

## 视觉方向

清爽、安静、信息密度适合开发工具。浅灰背景、白色内容面、紫色强调；深色模式使用独立语义配色。主内容使用中性系统字体，Diff 使用本机等宽字体，不依赖远程字体。

保留 GitHub Desktop 的核心信息架构：顶部仓库／分支／同步；左侧 Changes / History；左下提交；右侧 Diff。原生系统标题栏负责窗口操作。

应用标志采用紫色宝石轮廓与白色 Git 分支节点，避免只有立方体而缺少版本控制辨识度。`public/spinel.svg` 为统一源文件，应用栏与浏览器图标直接复用；Tauri 图标由同一 SVG 生成。Linux 菜单使用 `dev.spinel.git` 图标名，提供多尺寸 PNG 与 scalable SVG，保持菜单、Dock 和应用内标志一致。

## Tokens

源文件为 `src/styles/tokens.css`，基础组件样式独立在 `src/styles/ui.css`，由组件库入口导入；工作区布局位于 `src/styles/app.css`。使用 CSS 变量：

| 类型     | 示例                                                                        |
| -------- | --------------------------------------------------------------------------- |
| 面与文字 | `--canvas`, `--surface`, `--surface-muted`, `--text`, `--text-secondary`    |
| 状态     | `--accent`, `--accent-soft`, `--positive`, `--negative`                     |
| Diff     | `--positive-bg`, `--negative-bg`, `--hunk-bg`, `--keyword`, `--string`      |
| 尺寸     | 4/8/12/16/20/24 间距，5/8/12 圆角，304px 默认左栏                           |
| 字号     | `--font-size-xs/sm/md/lg` 为 11/12/13/14px，代码独立使用 `--font-size-code` |
| 层次     | `--border`, `--border-strong`, `--shadow-menu`, `--shadow-dialog`           |

新增组件优先使用语义 token。组件不得复制一套主题色。状态不只靠颜色：文件使用 M/A/D/R/U/!，Diff 显示 +/− 与行号。

文件名使用 14px，路径与辅助说明使用 12px，表单和主要操作使用 13px。Diff 代码使用 13px 等宽字与 22px 行高；11px 仅用于行号、徽标和状态说明。浅色与深色主题分别提高次要文字、行号和状态颜色的对比度，修改／重命名状态使用 `--warning` 与 `--warning-bg`。

默认应用栏 46px、仓库工具栏 58px、页签 40px、文件行 42px，内容面水平内边距 14px。Diff 路径与范围选择共用一行，保留完整路径提示；代码工具栏 40px。通过收紧容器间距提高密度，不通过缩小字体适配小窗口。

Changes 的右侧直接进入 Diff，移除装饰标题、口号和重复的 Review changes 标记；History 仅在选中提交后保留真实标题、作者和哈希。任务进度留在触发按钮内，使用统一 loading 转圈与 aria-busy；Fetch / Pull、Push、提交、分支和作者保存各自显示状态，其他按钮不显示无关动画。工具栏刷新位在任务期间替换为紧凑的取消图标，等待停止期间禁用；不插入横跨窗口的进度栏，开始／结束任务不改变工作区高度。错误、冲突和未确认结果继续使用必要提示。

左下提交区保留标题、描述、提交按钮和必要阻止原因，去掉装饰标题、头像字母、重复的分支与提交策略文字。底栏左侧只显示当前仓库的 Git 提交用户名，点击打开作者设置；未配置时显示一个 Set commit author 入口。提交语义与目标分支保留在提交按钮提示中。

History 提交列表为独立滚动区域，58px 固定行高、标题与作者单行省略并提供完整提示，只渲染可见行及少量缓冲行；角标表示已加载数量，有下一页时显示 +。滚动到底续载，同时提供加载／重试按钮；失败不清空已加载列表。方向键、Home / End 在列表内选择已加载提交。History 使用提交列表、文件列表和 Diff 三栏，三者独立滚动；提交列表占满左栏余下高度，文件搜索固定在中栏顶部，长列表不会被外层裁切。

Changes 使用双栏，History 使用三栏。分隔线具有 6px 拖动区域，调整相邻面板宽度；默认 History 的提交／文件栏为 280 / 250px。支持方向键 10px、Shift 加速至 50px、Home / End 调整至相邻面板边界，以及双击恢复该视图默认宽度。面板有最小可用宽度，缩小时自动适配，不覆盖大窗口偏好；Changes / History 的宽度分别持久保存。

## 分层组件

基础库位于 `src/components/ui`，通过统一 barrel 导出，暂不拆成独立 npm 包。达到第二个使用场景再提取组件，避免为一个按钮建立过度通用的配置体系。

| 组件            | 职责与约定                                                                              |
| --------------- | --------------------------------------------------------------------------------------- |
| Button          | primary / secondary / ghost；支持原生 button 属性、禁用态与 loading 动画                |
| IconButton      | 必须提供 label，同时设置 aria-label 与 title                                            |
| Badge           | neutral / accent / success 语义提示                                                     |
| Tabs            | 泛型 value；ARIA tablist、tab、tabpanel 关联；方向键与 Home/End                         |
| Popover         | 原生 details/summary；点击外部和 Escape 关闭，保持自然 Tab 顺序                         |
| Dialog          | 原生 dialog；焦点约束、Escape、遮罩关闭、恢复触发位置                                   |
| ResizablePanels | 通用横向分栏、Pointer Capture 拖动、键盘分隔线、最小宽度与偏好恢复；不依赖 Git 或 Tauri |
| EmptyState      | 图标、标题、说明与可选操作                                                              |
| 表单控件        | 统一 Input / Checkbox / SearchField 样式与标注规范                                      |

业务组件位于 `components/repository`：FileList / FileStatusBadge、CommitComposer、DiffViewer 等。业务组件接收数据与回调，不直接调用 invoke。

RepositoryPicker 使用顶部 Current repository 弹层，展示名称、完整路径提示和当前项标记，支持按名称／路径搜索、方向键导航、Enter 选择和 Escape 关闭。列表独立滚动，移除按钮在悬停／聚焦时显示，明确只移除记录。失效条目带文字和图标，可选择重试；打开失败时保留原项目并显示失败路径。写任务期间锁住仓库切换，读取期间允许继续选择其他项目，加载指示明确指向目标。

BranchPicker 负责分支弹层、创建表单和携带改动确认；本地与远程分组使用相同菜单行，当前分支与 worktree 占用具有文字说明。长列表只在弹层内滚动；打开后聚焦搜索框，方向键导航可用分支，Escape 关闭并回到触发器。创建弹窗聚焦名称字段、实时校验；失败保留名称，可显式重新审核当前状态。异步任务进行时阻止直接关闭弹窗，保留独立的取消任务入口，等待 Git 停止后再退出。

同步工具栏只保留一个 Fetch / Pull 按钮、Push 和本地刷新：所选远程为当前上游且有待拉取提交时强调 Pull 并显示数量，否则显示 Fetch；真正 Pull 会重新获取。Push 按所选远程判断，只有待推送提交且没有待拉取提交时启用，禁用提示说明原因；首次发布显示 Publish branch，空仓库要求先提交。数量直接放在对应按钮内，不另列 0 / 0 计数。PullFeedback 持久显示分叉、本地改动或未确认结果，分别提供 History / Changes 入口、折叠 Git 诊断、刷新和关闭按钮；长诊断在消息区域滚动，不遮住工作区。演示模式明确说明不会联系远程。

切回窗口或隐藏后恢复可见时自动刷新当前仓库本地状态，短时间重复焦点事件合并为一次，尺寸调整本身不触发读取。自动刷新在后台完成，不增加状态栏、不禁用提交表单；写任务期间延后并合并完成刷新。若内容 stateToken 未变，保留已有 Diff、滚动位置、草稿和文件勾选，避免拖动或切换窗口时闪烁。

## 布局与状态

- 所有面板独立处理滚动，整个应用不产生额外纵向滚动条。
- 低于 1050px 缩小侧栏和次要提示，原生最小宽度 900px。
- 高度不超过 740px 时，仓库工具栏收紧为 54px、文件行为 40px，提交区仍可使用；文件名和代码字号保持不变。
- Diff 行保留空格、制表符与原始行号；支持横向滚动、统一和双栏模式。
- 鼠标、键盘均能访问操作；focus-visible 清晰；尊重 prefers-reduced-motion。
- 加载、错误、空白、不可用和未来功能分别呈现，禁止无说明的“成功”提示。

## 组件迭代

后续按实际使用提取 ToolbarSelect、RepositoryMenu、BranchMenu、FormField。引入重型 UI 框架或编辑器需先说明实际需求与体积影响。
