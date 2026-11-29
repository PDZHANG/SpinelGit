use serde::{Deserialize, Serialize};
use spinel_git_core::{
    Branch, BranchOutcome, ChangedFile, Commit, CommitRequest, CreateBranchRequest, HistoryPage,
    OperationContext, PullRequest, PullTarget, PushTarget, Repository, Snapshot,
    SwitchBranchRequest,
};
use std::{collections::HashMap, sync::Mutex};
use tauri::State;

#[derive(Default)]
pub struct Tasks(Mutex<HashMap<String, OperationContext>>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileDto {
    path: String,
    status: String,
    staged: bool,
    original_path: Option<String>,
    index_status: String,
    worktree_status: String,
}
impl From<ChangedFile> for FileDto {
    fn from(file: ChangedFile) -> Self {
        Self {
            path: file.path,
            status: file.status.as_str().into(),
            staged: file.staged,
            original_path: file.original_path,
            index_status: file.index_status,
            worktree_status: file.worktree_status,
        }
    }
}
#[derive(Serialize)]
pub struct CommitDto {
    id: String,
    summary: String,
    author: String,
    timestamp: u64,
}
impl From<Commit> for CommitDto {
    fn from(commit: Commit) -> Self {
        Self {
            id: commit.id,
            summary: commit.summary,
            author: commit.author,
            timestamp: commit.timestamp,
        }
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteDto {
    name: String,
    push_url: String,
    push: Option<PushTargetDto>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotDto {
    root: String,
    name: String,
    branch: String,
    branches: Vec<BranchDto>,
    files: Vec<FileDto>,
    upstream: Option<String>,
    pull_target: Option<PullTargetDto>,
    pull_unavailable_reason: Option<String>,
    ahead: u64,
    behind: u64,
    head: Option<String>,
    state_token: String,
    operation_state: Option<String>,
    author_name: String,
    author_email: String,
    remotes: Vec<RemoteDto>,
}
impl From<Snapshot> for SnapshotDto {
    fn from(repo: Snapshot) -> Self {
        Self {
            root: repo.root,
            name: repo.name,
            branch: repo.branch,
            branches: repo.branches.into_iter().map(Into::into).collect(),
            files: repo.files.into_iter().map(Into::into).collect(),
            upstream: repo.upstream,
            pull_target: repo.pull_target.map(Into::into),
            pull_unavailable_reason: repo.pull_unavailable_reason,
            ahead: repo.ahead,
            behind: repo.behind,
            head: repo.head,
            state_token: repo.state_token,
            operation_state: repo.operation_state,
            author_name: repo.author_name,
            author_email: repo.author_email,
            remotes: repo
                .remotes
                .into_iter()
                .map(|remote| RemoteDto {
                    name: remote.name,
                    push_url: remote.push_url,
                    push: remote.push.map(Into::into),
                })
                .collect(),
        }
    }
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitInput {
    paths: Vec<String>,
    summary: String,
    description: String,
    expected_state: String,
}
#[derive(Serialize)]
pub struct CommitResult {
    id: String,
    summary: String,
    warning: Option<String>,
    confirmed: bool,
}

async fn task<T: Send + 'static>(
    tasks: State<'_, Tasks>,
    id: String,
    action: impl FnOnce(OperationContext) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    if id.is_empty()
        || id.len() > 96
        || !id
            .bytes()
            .all(|value| value.is_ascii_alphanumeric() || value == b'-')
    {
        return Err("Invalid operation ID".into());
    }
    let context = OperationContext::default();
    {
        let mut entries = tasks.inner().0.lock().map_err(|error| error.to_string())?;
        if entries.len() >= 8 || entries.contains_key(&id) {
            return Err("Another operation is already running.".into());
        }
        entries.insert(id.clone(), context.clone());
    }
    let result = tauri::async_runtime::spawn_blocking(move || action(context)).await;
    tasks
        .inner()
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .remove(&id);
    result.map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn repository_snapshot(path: String) -> Result<SnapshotDto, String> {
    tauri::async_runtime::spawn_blocking(move || {
        Repository::open(&path)?.snapshot().map(Into::into)
    })
    .await
    .map_err(|error| error.to_string())?
}
#[tauri::command]
pub async fn history_page(
    root: String,
    head: String,
    offset: u64,
) -> Result<HistoryPageDto, String> {
    tauri::async_runtime::spawn_blocking(move || {
        Repository::open(&root)?
            .history(&head, offset)
            .map(Into::into)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryPageDto {
    commits: Vec<CommitDto>,
    next_offset: Option<u64>,
}
impl From<HistoryPage> for HistoryPageDto {
    fn from(page: HistoryPage) -> Self {
        Self {
            commits: page.commits.into_iter().map(Into::into).collect(),
            next_offset: page.next_offset,
        }
    }
}

#[tauri::command]
pub async fn file_diff(
    root: String,
    path: String,
    commit: Option<String>,
    scope: Option<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        Repository::open(&root)?.diff_scoped(
            &path,
            commit.as_deref(),
            scope.as_deref().unwrap_or("all"),
        )
    })
    .await
    .map_err(|error| error.to_string())?
}
#[tauri::command]
pub async fn commit_files(root: String, commit: String) -> Result<Vec<FileDto>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        Repository::open(&root)?
            .commit_files(&commit)
            .map(|files| files.into_iter().map(Into::into).collect())
    })
    .await
    .map_err(|error| error.to_string())?
}
#[tauri::command]
pub async fn create_commit(
    root: String,
    request: CommitInput,
    operation_id: String,
    tasks: State<'_, Tasks>,
) -> Result<CommitResult, String> {
    task(tasks, operation_id, move |context| {
        let input = CommitRequest {
            paths: request.paths,
            summary: request.summary,
            description: request.description,
            expected_state: request.expected_state,
        };
        let result = Repository::open(&root)?.commit(&input, &context)?;
        Ok(CommitResult {
            id: result.id,
            summary: result.summary,
            warning: result.warning,
            confirmed: result.confirmed,
        })
    })
    .await
}
#[tauri::command]
pub async fn fetch_remote(
    root: String,
    remote: String,
    operation_id: String,
    tasks: State<'_, Tasks>,
) -> Result<(), String> {
    task(tasks, operation_id, move |context| {
        Repository::open(&root)?.fetch(&remote, &context)
    })
    .await
}
#[tauri::command]
pub async fn push_remote(
    root: String,
    remote: String,
    expected_head: String,
    operation_id: String,
    tasks: State<'_, Tasks>,
) -> Result<String, String> {
    task(tasks, operation_id, move |context| {
        Repository::open(&root)?.push(&remote, &expected_head, &context)
    })
    .await
}
#[tauri::command]
pub fn cancel_operation(operation_id: String, tasks: State<'_, Tasks>) -> Result<bool, String> {
    let entries = tasks.inner().0.lock().map_err(|error| error.to_string())?;
    if let Some(context) = entries.get(&operation_id) {
        context.cancel();
        Ok(true)
    } else {
        Ok(false)
    }
}
#[tauri::command]
pub async fn configure_identity(root: String, name: String, email: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        Repository::open(&root)?.configure_identity(&name, &email)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchDto {
    name: String,
    reference: String,
    kind: String,
    current: bool,
    head: Option<String>,
    upstream: Option<String>,
    worktree_path: Option<String>,
    local_name: Option<String>,
}
impl From<Branch> for BranchDto {
    fn from(branch: Branch) -> Self {
        Self {
            name: branch.name,
            reference: branch.reference,
            kind: branch.kind,
            current: branch.current,
            head: branch.head,
            upstream: branch.upstream,
            worktree_path: branch.worktree_path,
            local_name: branch.local_name,
        }
    }
}
#[derive(Serialize)]
pub struct BranchResult {
    branch: String,
    confirmed: bool,
    warning: Option<String>,
}
impl From<BranchOutcome> for BranchResult {
    fn from(value: BranchOutcome) -> Self {
        Self {
            branch: value.branch,
            confirmed: value.confirmed,
            warning: value.warning,
        }
    }
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SwitchBranchInput {
    reference: String,
    expected_head: String,
    expected_state: String,
    carry_changes: bool,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateBranchInput {
    name: String,
    start_point: String,
    expected_head: String,
    expected_state: String,
    carry_changes: bool,
}
#[tauri::command]
pub async fn switch_branch(
    root: String,
    request: SwitchBranchInput,
    operation_id: String,
    tasks: State<'_, Tasks>,
) -> Result<BranchResult, String> {
    task(tasks, operation_id, move |context| {
        Repository::open(&root)?
            .switch_branch(
                &SwitchBranchRequest {
                    reference: request.reference,
                    expected_head: request.expected_head,
                    expected_state: request.expected_state,
                    carry_changes: request.carry_changes,
                },
                &context,
            )
            .map(Into::into)
    })
    .await
}
#[tauri::command]
pub async fn create_branch(
    root: String,
    request: CreateBranchInput,
    operation_id: String,
    tasks: State<'_, Tasks>,
) -> Result<BranchResult, String> {
    task(tasks, operation_id, move |context| {
        Repository::open(&root)?
            .create_branch(
                &CreateBranchRequest {
                    name: request.name,
                    start_point: request.start_point,
                    expected_head: request.expected_head,
                    expected_state: request.expected_state,
                    carry_changes: request.carry_changes,
                },
                &context,
            )
            .map(Into::into)
    })
    .await
}

#[derive(Serialize, Deserialize)]
pub struct PullTargetDto {
    remote: String,
    branch: String,
    reference: String,
}
impl From<PullTarget> for PullTargetDto {
    fn from(target: PullTarget) -> Self {
        Self {
            remote: target.remote,
            branch: target.branch,
            reference: target.reference,
        }
    }
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullInput {
    expected_state: String,
    target: PullTargetDto,
}
#[derive(Serialize)]
pub struct PullResult {
    status: String,
    head: Option<String>,
    commits: u64,
    message: String,
    details: Option<String>,
    reason: Option<String>,
}
#[tauri::command]
pub async fn pull_remote(
    root: String,
    request: PullInput,
    operation_id: String,
    tasks: State<'_, Tasks>,
) -> Result<PullResult, String> {
    task(tasks, operation_id, move |context| {
        let result = Repository::open(&root)?.pull(
            &PullRequest {
                expected_state: request.expected_state,
                target: PullTarget {
                    remote: request.target.remote,
                    branch: request.target.branch,
                    reference: request.target.reference,
                },
            },
            &context,
        )?;
        Ok(PullResult {
            status: result.status,
            head: result.head,
            commits: result.commits,
            message: result.message,
            details: result.details,
            reason: result.reason,
        })
    })
    .await
}

#[derive(Serialize)]
pub struct PushTargetDto {
    branch: String,
    published: bool,
    ahead: u64,
    behind: u64,
}
impl From<PushTarget> for PushTargetDto {
    fn from(target: PushTarget) -> Self {
        Self {
            branch: target.branch,
            published: target.published,
            ahead: target.ahead,
            behind: target.behind,
        }
    }
}
