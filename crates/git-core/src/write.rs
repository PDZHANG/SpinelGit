use super::{Repository, Snapshot, git, validate_file};
use crate::process::{self, OperationContext};
use std::{
    fs::{self, OpenOptions},
    io::Write,
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
};

static NEXT_TRANSACTION: AtomicU64 = AtomicU64::new(0);

pub struct CommitRequest {
    pub paths: Vec<String>,
    pub summary: String,
    pub description: String,
    pub expected_state: String,
}
#[derive(Debug)]
pub struct CommitOutcome {
    pub id: String,
    pub summary: String,
    pub warning: Option<String>,
    pub confirmed: bool,
}

#[derive(Debug)]
pub struct PushTarget {
    pub branch: String,
    pub published: bool,
    pub ahead: u64,
    pub behind: u64,
}

pub(crate) struct FileLock(PathBuf, bool);
impl FileLock {
    pub(crate) fn acquire(path: PathBuf) -> Result<Self, String> {
        let mut file = OpenOptions::new().write(true).create_new(true).open(&path)
            .map_err(|error| format!("Repository is busy or cannot be locked ({}): {error}. Wait for the other Git operation.", path.display()))?;
        let guard = Self(path, true);
        writeln!(file, "SpinelGit pid={}", std::process::id())
            .map_err(|error| error.to_string())?;
        Ok(guard)
    }
}
impl Drop for FileLock {
    fn drop(&mut self) {
        if self.1 {
            let _ = fs::remove_file(&self.0);
        }
    }
}
struct Transaction {
    directory: PathBuf,
    keep: bool,
}
impl Drop for Transaction {
    fn drop(&mut self) {
        if !self.keep {
            let _ = fs::remove_dir_all(&self.directory);
        }
    }
}

impl Repository {
    pub(crate) fn git_path(&self, name: &str) -> Result<PathBuf, String> {
        Ok(PathBuf::from(
            git(
                &self.root,
                &["rev-parse", "--path-format=absolute", "--git-path", name],
            )?
            .trim_end_matches('\n'),
        ))
    }
    pub fn head(&self) -> Option<String> {
        git(&self.root, &["rev-parse", "--verify", "HEAD"])
            .ok()
            .map(|value| value.trim().into())
    }
    pub fn operation_state(&self) -> Result<Option<String>, String> {
        for (path, label) in [
            ("MERGE_HEAD", "merge"),
            ("CHERRY_PICK_HEAD", "cherry-pick"),
            ("REVERT_HEAD", "revert"),
            ("rebase-merge", "rebase"),
            ("rebase-apply", "rebase"),
            ("sequencer", "sequencer"),
        ] {
            if self.git_path(path)?.exists() {
                return Ok(Some(format!(
                    "A Git {label} is in progress. Finish or abort it before changing branches, pulling or committing."
                )));
            }
        }
        Ok(None)
    }
    pub fn identity(&self) -> (String, String) {
        let read = |key| {
            git(&self.root, &["config", "--get", key])
                .unwrap_or_default()
                .trim()
                .to_string()
        };
        (read("user.name"), read("user.email"))
    }
    pub fn configure_identity(&self, name: &str, email: &str) -> Result<(), String> {
        let _lock = FileLock::acquire(self.git_path("spinel-operation.lock")?)?;
        if name.trim().is_empty()
            || !email.contains('@')
            || [name, email]
                .iter()
                .any(|value| value.contains(['\n', '\r', '\0']))
        {
            return Err("Enter a name and a valid email address.".into());
        }
        git(&self.root, &["config", "--local", "user.name", name.trim()])?;
        git(
            &self.root,
            &["config", "--local", "user.email", email.trim()],
        )?;
        Ok(())
    }
    pub fn review_state(
        &self,
        files: &[super::ChangedFile],
        head: Option<&str>,
        branch: &str,
    ) -> Result<String, String> {
        use std::hash::{DefaultHasher, Hash, Hasher};
        let mut hash = DefaultHasher::new();
        head.hash(&mut hash);
        branch.hash(&mut hash);
        match fs::read(self.git_path("index")?) {
            Ok(bytes) => bytes.hash(&mut hash),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => (),
            Err(error) => return Err(error.to_string()),
        }
        for file in files {
            file.path.hash(&mut hash);
            file.original_path.hash(&mut hash);
            file.index_status.hash(&mut hash);
            file.worktree_status.hash(&mut hash);
            match fs::symlink_metadata(self.root.join(&file.path)) {
                Ok(metadata) => {
                    metadata.len().hash(&mut hash);
                    metadata.modified().ok().hash(&mut hash);
                    if metadata.file_type().is_symlink() {
                        fs::read_link(self.root.join(&file.path))
                            .ok()
                            .hash(&mut hash);
                    }
                }
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => (),
                Err(error) => return Err(error.to_string()),
            }
        }
        Ok(format!("review-v1-{:016x}", hash.finish()))
    }
    fn assert_review(&self, expected: &str) -> Result<Snapshot, String> {
        let snapshot = self.snapshot()?;
        if snapshot.state_token != expected {
            return Err("The repository changed since your review. Refresh, review the changes, and commit again. Your draft and staging area are preserved.".into());
        }
        Ok(snapshot)
    }
    pub fn commit(
        &self,
        request: &CommitRequest,
        context: &OperationContext,
    ) -> Result<CommitOutcome, String> {
        context.check()?;
        if request.summary.trim().is_empty()
            || request.summary.contains(['\n', '\r', '\0'])
            || request.description.contains('\0')
        {
            return Err("A single-line commit summary is required.".into());
        }
        if request.paths.is_empty() {
            return Err("Select at least one changed file.".into());
        }
        let _operation_lock = FileLock::acquire(self.git_path("spinel-operation.lock")?)?;
        let index_path = self.git_path("index")?;
        let index_lock_path = index_path.with_file_name("index.lock");
        let mut index_lock = FileLock::acquire(index_lock_path.clone())?;
        let snapshot = self.assert_review(&request.expected_state)?;
        if let Some(reason) = &snapshot.operation_state {
            return Err(reason.clone());
        }
        if snapshot
            .files
            .iter()
            .any(|file| file.status == super::FileStatus::Conflicted)
        {
            return Err("Resolve all conflicted files before committing.".into());
        }
        if snapshot.branch.starts_with("Detached ·") {
            return Err("Create or switch to a branch before committing.".into());
        }
        if snapshot.author_name.is_empty() || snapshot.author_email.is_empty() {
            return Err(
                "Set your repository author name and email in Preferences before committing."
                    .into(),
            );
        }
        if !git(&self.root, &["rev-parse", "--shared-index-path"])?
            .trim()
            .is_empty()
        {
            return Err("Split-index repositories are not supported for selected-file commits yet. Use Git in your terminal; the staging area was not changed.".into());
        }
        if git(&self.root, &["config", "--bool", "core.sparseCheckout"])
            .is_ok_and(|value| value.trim() == "true")
        {
            return Err("Selected-file commits in sparse checkouts are not supported yet.".into());
        }
        let mut paths = std::collections::BTreeSet::new();
        for path in &request.paths {
            validate_file(path)?;
            let file = snapshot
                .files
                .iter()
                .find(|file| &file.path == path)
                .ok_or("A selected file is no longer changed. Refresh before committing.")?;
            paths.insert(path.clone());
            if let Some(original) = &file.original_path {
                validate_file(original)?;
                paths.insert(original.clone());
            }
        }
        let git_dir = index_path.parent().ok_or("Index has no parent directory")?;
        let directory = git_dir.join(format!(
            "spinel-transaction-{}-{}",
            std::process::id(),
            NEXT_TRANSACTION.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&directory).map_err(|error| error.to_string())?;
        let mut transaction = Transaction {
            directory,
            keep: false,
        };
        let temporary_index = transaction.directory.join("index");
        if index_path.exists() {
            fs::copy(&index_path, &temporary_index).map_err(|error| error.to_string())?;
        } else {
            process::run(
                &self.root,
                &["read-tree", "--empty"],
                Some(&temporary_index),
                None,
                context,
            )?;
        }
        let message = transaction.directory.join("message");
        let text = if request.description.trim().is_empty() {
            request.summary.trim().to_string()
        } else {
            format!(
                "{}\n\n{}",
                request.summary.trim(),
                request.description.trim()
            )
        };
        fs::write(&message, text).map_err(|error| error.to_string())?;
        let mut pathspec = Vec::new();
        for path in paths {
            pathspec.extend_from_slice(path.as_bytes());
            pathspec.push(0);
        }
        // Already-staged deletions and old rename paths are absent from the index.
        // They belong in commit --only, but git add would reject their pathspecs.
        let tracked = process::run(
            &self.root,
            &["ls-files", "-z"],
            Some(&temporary_index),
            None,
            context,
        )?;
        let tracked: std::collections::HashSet<&str> = tracked.split('\0').collect();
        let mut add_paths = Vec::new();
        for path in pathspec
            .split(|byte| *byte == 0)
            .filter(|path| !path.is_empty())
        {
            let path = std::str::from_utf8(path).map_err(|error| error.to_string())?;
            if tracked.contains(path) || fs::symlink_metadata(self.root.join(path)).is_ok() {
                add_paths.extend_from_slice(path.as_bytes());
                add_paths.push(0);
            }
        }
        if !add_paths.is_empty() {
            process::run(
                &self.root,
                &["add", "-A", "--pathspec-from-file=-", "--pathspec-file-nul"],
                Some(&temporary_index),
                Some(&add_paths),
                context,
            )?;
        }
        self.assert_review(&request.expected_state)?;
        let before = snapshot.head.clone();
        let result = process::run(
            &self.root,
            &[
                "commit",
                "--only",
                "--file",
                message.to_str().ok_or("Non-UTF-8 temporary path")?,
                "--pathspec-from-file=-",
                "--pathspec-file-nul",
            ],
            Some(&temporary_index),
            Some(&pathspec),
            context,
        );
        let after = self.head();
        let changed = after.is_some() && after != before;
        if !changed {
            result?;
            return Err(
                "Git did not create a commit. Your draft and staging area are preserved.".into(),
            );
        }
        let id = after.ok_or("Commit was created but HEAD could not be read")?;
        if let Err(error) = result {
            transaction.keep = true;
            return Ok(CommitOutcome {
                id: id.clone(),
                summary: request.summary.trim().into(),
                confirmed: false,
                warning: Some(format!(
                    "HEAD changed during a failed or cancelled operation ({error}). Verify commit {id} in History before retrying. Original staging area was preserved; recovery index: {}",
                    temporary_index.display()
                )),
            });
        }
        let mut warning = None;
        // Git's partial-commit machinery updated only the selected paths in this index.
        // Publish it atomically while the original index lock is still held.
        let publish = (|| -> Result<(), String> {
            fs::copy(&temporary_index, &index_lock_path).map_err(|error| error.to_string())?;
            fs::File::open(&index_lock_path)
                .and_then(|file| file.sync_all())
                .map_err(|error| error.to_string())?;
            fs::rename(&index_lock_path, &index_path).map_err(|error| error.to_string())?;
            index_lock.1 = false;
            Ok(())
        })();
        if let Err(error) = publish {
            transaction.keep = true;
            warning = Some(format!(
                "Commit {id} exists, but updating the staging area failed: {error}. Recovery index: {}. Do not create the commit again.",
                temporary_index.display()
            ));
        }
        drop(index_lock);
        Ok(CommitOutcome {
            id,
            summary: request.summary.trim().into(),
            warning,
            confirmed: true,
        })
    }
    pub fn fetch(&self, remote: &str, context: &OperationContext) -> Result<(), String> {
        let _lock = FileLock::acquire(self.git_path("spinel-operation.lock")?)?;
        self.validate_remote(remote)?;
        process::run(
            &self.root,
            &["fetch", "--progress", "--", remote],
            None,
            None,
            context,
        )?;
        Ok(())
    }
    pub fn push(
        &self,
        remote: &str,
        expected_head: &str,
        context: &OperationContext,
    ) -> Result<String, String> {
        context.check()?;
        let _lock = FileLock::acquire(self.git_path("spinel-operation.lock")?)?;
        self.validate_remote(remote)?;
        let snapshot = self.snapshot()?;
        let head = snapshot
            .head
            .as_deref()
            .ok_or("Create your first commit before publishing a branch.")?;
        if head != expected_head {
            return Err("HEAD changed. Refresh before pushing.".into());
        }
        let target = snapshot
            .remotes
            .iter()
            .find(|entry| entry.name == remote)
            .and_then(|entry| entry.push.as_ref())
            .ok_or("Create a commit on a local branch before publishing.")?;
        if target.published && target.ahead == 0 {
            return Err(
                "No new commits to push. Uncommitted file changes must be committed first.".into(),
            );
        }
        if target.published && target.behind > 0 {
            return Err("The remote branch has incoming commits. Fetch and pull first; if histories have diverged, resolve them outside SpinelGit before pushing.".into());
        }
        let refspec = format!("HEAD:{}", target.branch);
        process::run(
            &self.root,
            &[
                "push",
                "--porcelain",
                "--set-upstream",
                "--",
                remote,
                &refspec,
            ],
            None,
            None,
            context,
        )?;
        Ok(expected_head.into())
    }
    pub(crate) fn push_target(
        &self,
        remote: &str,
        branch: &str,
        head: &str,
        upstream: Option<&crate::PullTarget>,
    ) -> Result<PushTarget, String> {
        let upstream = upstream.filter(|target| target.remote == remote);
        let destination = upstream
            .map(|target| target.branch.clone())
            .unwrap_or_else(|| format!("refs/heads/{branch}"));
        let tracking = upstream
            .map(|target| target.reference.clone())
            .unwrap_or_else(|| format!("refs/remotes/{remote}/{branch}"));
        let remote_head = git(
            &self.root,
            &["rev-parse", "--verify", &format!("{tracking}^{{commit}}")],
        )
        .ok();
        let Some(remote_head) = remote_head else {
            return Ok(PushTarget {
                branch: destination,
                published: false,
                ahead: 0,
                behind: 0,
            });
        };
        let counts = git(
            &self.root,
            &[
                "rev-list",
                "--left-right",
                "--count",
                &format!("{head}...{}", remote_head.trim()),
                "--",
            ],
        )?;
        let values: Vec<u64> = counts
            .split_whitespace()
            .map(str::parse)
            .collect::<Result<_, _>>()
            .map_err(|_| "Cannot compare push destination history.")?;
        let [ahead, behind] = values.as_slice() else {
            return Err("Cannot compare push destination history.".into());
        };
        Ok(PushTarget {
            branch: destination,
            published: true,
            ahead: *ahead,
            behind: *behind,
        })
    }
    fn validate_remote(&self, remote: &str) -> Result<(), String> {
        if !git(&self.root, &["remote"])?
            .lines()
            .any(|name| name == remote)
        {
            return Err("Choose a configured repository remote.".into());
        }
        Ok(())
    }
}
