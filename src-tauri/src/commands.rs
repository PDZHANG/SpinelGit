use serde::{Deserialize, Serialize};
use spinel_git_core::{ChangedFile, Commit, CommitRequest, OperationContext, Repository, Snapshot};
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
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotDto {
    root: String,
    name: String,
    branch: String,
    branches: Vec<String>,
    files: Vec<FileDto>,
    commits: Vec<CommitDto>,
    upstream: Option<String>,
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
            branches: repo.branches,
            files: repo.files.into_iter().map(Into::into).collect(),
            commits: repo.commits.into_iter().map(Into::into).collect(),
            upstream: repo.upstream,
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
