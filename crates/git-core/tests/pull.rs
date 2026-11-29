use spinel_git_core::{OperationContext, PullOutcome, PullRequest, Repository};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
    sync::atomic::{AtomicUsize, Ordering},
    time::Duration,
};
static NEXT: AtomicUsize = AtomicUsize::new(0);
struct Fixture {
    root: PathBuf,
    source: PathBuf,
    local: PathBuf,
}
fn git(path: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .arg("-C")
        .arg(path)
        .args(args)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "{args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8(out.stdout).unwrap()
}
fn configure(path: &Path) {
    git(path, &["config", "user.name", "Pull Test"]);
    git(path, &["config", "user.email", "pull@example.invalid"]);
    git(path, &["config", "commit.gpgsign", "false"]);
    git(
        path,
        &[
            "config",
            "core.hooksPath",
            path.join(".git/hooks").to_str().unwrap(),
        ],
    );
}
impl Fixture {
    fn new() -> Self {
        let root = std::env::temp_dir().join(format!(
            "spinel-pull-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&root).unwrap();
        let source = root.join("source");
        let local = root.join("local");
        git(
            &root,
            &["init", "--bare", "--initial-branch=trunk", "remote.git"],
        );
        git(&root, &["init", "-b", "trunk", "source"]);
        configure(&source);
        fs::write(source.join("remote.txt"), "base\n").unwrap();
        fs::write(source.join("local.txt"), "base\n").unwrap();
        git(&source, &["add", "."]);
        git(&source, &["commit", "-m", "Base"]);
        git(
            &source,
            &[
                "remote",
                "add",
                "origin",
                root.join("remote.git").to_str().unwrap(),
            ],
        );
        git(&source, &["push", "-u", "origin", "trunk"]);
        git(
            &root,
            &["clone", root.join("remote.git").to_str().unwrap(), "local"],
        );
        configure(&local);
        Self {
            root,
            source,
            local,
        }
    }
    fn repo(&self) -> Repository {
        Repository::open(self.local.to_str().unwrap()).unwrap()
    }
    fn request(&self) -> PullRequest {
        let s = self.repo().snapshot().unwrap();
        PullRequest {
            expected_state: s.state_token,
            target: s.pull_target.unwrap(),
        }
    }
    fn update(&self, file: &str, content: &str) {
        fs::write(self.source.join(file), content).unwrap();
        git(&self.source, &["add", "."]);
        git(&self.source, &["commit", "-m", "Incoming update"]);
        git(&self.source, &["push", "origin", "trunk"]);
    }
    fn pull(
        &self,
        request: &PullRequest,
        context: &OperationContext,
    ) -> Result<PullOutcome, String> {
        let result = self.repo().pull(request, context);
        assert!(
            git(
                &self.local,
                &["for-each-ref", "--format=%(refname)", "refs/spinel/pull/"]
            )
            .is_empty()
        );
        result
    }
    #[cfg(unix)]
    fn script(&self, path: &Path, body: &str) {
        use std::os::unix::fs::PermissionsExt;
        fs::write(path, format!("#!/bin/sh\n{body}\n")).unwrap();
        fs::set_permissions(path, fs::Permissions::from_mode(0o755)).unwrap();
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

#[test]
fn pulls_configured_upstream_with_different_local_name_and_overrides_merge_defaults() {
    let f = Fixture::new();
    git(
        &f.local,
        &["switch", "-c", "feature/local", "--track", "origin/trunk"],
    );
    git(&f.local, &["config", "pull.rebase", "true"]);
    git(&f.local, &["config", "merge.ff", "false"]);
    git(&f.local, &["config", "merge.autoStash", "true"]);
    git(
        &f.local,
        &[
            "config",
            "branch.feature/local.mergeOptions",
            "--squash --no-ff --autostash",
        ],
    );
    let before = f.repo().head().unwrap();
    f.update("remote.txt", "incoming\n");
    let result = f.pull(&f.request(), &OperationContext::default()).unwrap();
    assert_eq!(result.status, "updated");
    assert_eq!(result.commits, 1);
    assert_eq!(result.head, f.repo().head());
    assert_ne!(result.head.as_deref(), Some(before.as_str()));
    assert_eq!(
        f.repo().head().unwrap(),
        git(&f.source, &["rev-parse", "HEAD"]).trim()
    );
    assert_eq!(f.repo().snapshot().unwrap().branch, "feature/local");
    assert!(!f.local.join(".git/MERGE_HEAD").exists());
    assert!(git(&f.local, &["stash", "list"]).is_empty());
    assert_eq!(f.repo().snapshot().unwrap().behind, 0);
}

#[test]
fn no_op_preserves_dirty_index_and_ahead_commits() {
    let f = Fixture::new();
    fs::write(f.local.join("local.txt"), "local commit\n").unwrap();
    git(&f.local, &["commit", "-am", "Local"]);
    fs::write(f.local.join("local.txt"), "staged\n").unwrap();
    git(&f.local, &["add", "local.txt"]);
    fs::write(f.local.join("local.txt"), "unstaged\n").unwrap();
    let head = f.repo().head();
    let index = fs::read(f.local.join(".git/index")).unwrap();
    assert_eq!(
        f.pull(&f.request(), &OperationContext::default())
            .unwrap()
            .status,
        "up-to-date"
    );
    assert_eq!(f.repo().head(), head);
    assert_eq!(fs::read(f.local.join(".git/index")).unwrap(), index);
}

#[test]
fn divergence_never_creates_merge_or_rebase_and_refreshes_tracking_counts() {
    let f = Fixture::new();
    fs::write(f.local.join("local.txt"), "local commit\n").unwrap();
    git(&f.local, &["commit", "-am", "Local"]);
    let head = f.repo().head();
    let index = fs::read(f.local.join(".git/index")).unwrap();
    f.update("remote.txt", "remote commit\n");
    let result = f.pull(&f.request(), &OperationContext::default()).unwrap();
    assert_eq!(result.reason.as_deref(), Some("diverged"));
    assert!(result.message.contains("1 local, 1 remote"));
    assert_eq!(f.repo().head(), head);
    assert_eq!(fs::read(f.local.join(".git/index")).unwrap(), index);
    assert!(!f.local.join(".git/MERGE_HEAD").exists());
    let state = f.repo().snapshot().unwrap();
    assert_eq!((state.ahead, state.behind), (1, 1));
}

#[test]
fn staged_and_partial_changes_are_kept_without_autostash() {
    let f = Fixture::new();
    git(&f.local, &["config", "merge.autoStash", "true"]);
    fs::write(f.local.join("local.txt"), "staged\n").unwrap();
    git(&f.local, &["add", "local.txt"]);
    fs::write(f.local.join("local.txt"), "unstaged\n").unwrap();
    let head = f.repo().head();
    let index = fs::read(f.local.join(".git/index")).unwrap();
    f.update("remote.txt", "remote\n");
    let result = f.pull(&f.request(), &OperationContext::default()).unwrap();
    assert_eq!(result.reason.as_deref(), Some("local-changes"));
    assert_eq!(f.repo().head(), head);
    assert_eq!(fs::read(f.local.join(".git/index")).unwrap(), index);
    assert!(git(&f.local, &["stash", "list"]).is_empty());
    assert_eq!(
        fs::read_to_string(f.local.join("local.txt")).unwrap(),
        "unstaged\n"
    );
}

#[test]
fn non_overlapping_unstaged_and_untracked_changes_survive_fast_forward() {
    let f = Fixture::new();
    fs::write(f.local.join("local.txt"), "my local work\n").unwrap();
    fs::write(f.local.join("new 中文\nfile.txt"), "untracked\n").unwrap();
    f.update("remote.txt", "remote\n");
    assert_eq!(
        f.pull(&f.request(), &OperationContext::default())
            .unwrap()
            .status,
        "updated"
    );
    assert_eq!(
        fs::read_to_string(f.local.join("local.txt")).unwrap(),
        "my local work\n"
    );
    assert_eq!(
        fs::read_to_string(f.local.join("new 中文\nfile.txt")).unwrap(),
        "untracked\n"
    );
    assert_eq!(git(&f.local, &["show", ":local.txt"]), "base\n");
}

#[test]
fn overlapping_unstaged_files_are_protected_with_clear_diagnostic() {
    let f = Fixture::new();
    fs::write(f.local.join("remote.txt"), "my local work\n").unwrap();
    let head = f.repo().head();
    f.update("remote.txt", "remote\n");
    let result = f.pull(&f.request(), &OperationContext::default()).unwrap();
    assert_eq!(result.reason.as_deref(), Some("local-changes"));
    assert!(result.details.unwrap().contains("remote.txt"));
    assert_eq!(f.repo().head(), head);
    assert_eq!(
        fs::read_to_string(f.local.join("remote.txt")).unwrap(),
        "my local work\n"
    );
    assert!(git(&f.local, &["stash", "list"]).is_empty());
}

#[test]
fn untracked_and_ignored_file_collisions_do_not_get_overwritten() {
    for ignored in [false, true] {
        let f = Fixture::new();
        if ignored {
            fs::write(f.local.join(".git/info/exclude"), "collision.txt\n").unwrap();
        }
        fs::write(f.local.join("collision.txt"), "keep my file\n").unwrap();
        let head = f.repo().head();
        f.update("collision.txt", "incoming\n");
        let result = f.pull(&f.request(), &OperationContext::default()).unwrap();
        assert_eq!(result.reason.as_deref(), Some("local-changes"));
        assert_eq!(f.repo().head(), head);
        assert_eq!(
            fs::read_to_string(f.local.join("collision.txt")).unwrap(),
            "keep my file\n"
        );
    }
}

#[test]
fn missing_tracking_ref_is_fetched_and_custom_fetch_mapping_cannot_update_local_heads() {
    let f = Fixture::new();
    git(&f.local, &["update-ref", "-d", "refs/remotes/origin/trunk"]);
    let target = f.request().target;
    assert_eq!(target.reference, "refs/remotes/origin/trunk");
    // Keep the safe upstream mapping plus an extra mapping that a plain fetch could update.
    git(&f.local, &["branch", "do-not-touch"]);
    let original = git(&f.local, &["rev-parse", "do-not-touch"]);
    git(
        &f.local,
        &[
            "config",
            "--add",
            "remote.origin.fetch",
            "+refs/heads/trunk:refs/heads/do-not-touch",
        ],
    );
    f.update("remote.txt", "remote\n");
    assert_eq!(
        f.pull(&f.request(), &OperationContext::default())
            .unwrap()
            .status,
        "updated"
    );
    assert_eq!(git(&f.local, &["rev-parse", "do-not-touch"]), original);
}

#[test]
fn missing_or_changed_upstream_detached_state_and_stale_review_refuse_pull() {
    let f = Fixture::new();
    let request = f.request();
    fs::write(f.local.join("local.txt"), "changed\n").unwrap();
    assert!(
        f.pull(&request, &OperationContext::default())
            .unwrap_err()
            .contains("local repository changed")
    );
    let request = f.request();
    git(
        &f.local,
        &["config", "branch.trunk.merge", "refs/heads/other"],
    );
    assert!(
        f.pull(&request, &OperationContext::default())
            .unwrap_err()
            .contains("upstream changed")
    );
    git(&f.local, &["config", "--unset", "branch.trunk.merge"]);
    assert!(f.repo().snapshot().unwrap().pull_target.is_none());
    git(&f.local, &["switch", "--detach"]);
    assert!(
        f.repo()
            .snapshot()
            .unwrap()
            .pull_unavailable_reason
            .unwrap()
            .contains("Switch to a local branch")
    );
}

#[test]
fn in_progress_operations_external_locks_and_fetch_failure_leave_head_unchanged() {
    let f = Fixture::new();
    let head = f.repo().head().unwrap();
    fs::write(f.local.join(".git/MERGE_HEAD"), &head).unwrap();
    assert!(
        f.pull(&f.request(), &OperationContext::default())
            .unwrap_err()
            .contains("in progress")
    );
    fs::remove_file(f.local.join(".git/MERGE_HEAD")).unwrap();
    f.update("remote.txt", "incoming\n");
    fs::write(f.local.join(".git/index.lock"), "external lock").unwrap();
    let result = f.pull(&f.request(), &OperationContext::default()).unwrap();
    assert_eq!(result.status, "blocked");
    assert_eq!(
        fs::read_to_string(f.local.join(".git/index.lock")).unwrap(),
        "external lock"
    );
    fs::remove_file(f.local.join(".git/index.lock")).unwrap();
    fs::write(f.local.join(".git/spinel-operation.lock"), "external task").unwrap();
    assert!(f.pull(&f.request(), &OperationContext::default()).is_err());
    fs::remove_file(f.local.join(".git/spinel-operation.lock")).unwrap();
    git(
        &f.local,
        &[
            "remote",
            "set-url",
            "origin",
            f.root.join("missing.git").to_str().unwrap(),
        ],
    );
    assert!(
        f.pull(&f.request(), &OperationContext::default())
            .unwrap_err()
            .contains("Could not fetch")
    );
    assert_eq!(f.repo().head().unwrap(), head);
}

#[cfg(unix)]
#[test]
fn edits_during_fetch_are_rechecked_before_fast_forward() {
    let f = Fixture::new();
    f.update("remote.txt", "incoming\n");
    let head = f.repo().head();
    let script = f.root.join("upload-pack");
    f.script(
        &script,
        &format!(
            "printf 'concurrent edit\\n' > '{}'\nexec git-upload-pack \"$@\"",
            f.local.join("local.txt").display()
        ),
    );
    git(
        &f.local,
        &[
            "config",
            "remote.origin.uploadpack",
            script.to_str().unwrap(),
        ],
    );
    assert!(
        f.pull(&f.request(), &OperationContext::default())
            .unwrap_err()
            .contains("local repository changed")
    );
    assert_eq!(f.repo().head(), head);
    assert_eq!(
        fs::read_to_string(f.local.join("local.txt")).unwrap(),
        "concurrent edit\n"
    );
}

#[cfg(unix)]
#[test]
fn cancellation_and_timeout_preserve_uncertain_results_after_head_moves() {
    let f = Fixture::new();
    f.update("remote.txt", "incoming\n");
    f.script(&f.local.join(".git/hooks/post-merge"), "sleep 5");
    let result = f
        .pull(
            &f.request(),
            &OperationContext::with_timeout(Duration::from_millis(500)),
        )
        .unwrap();
    assert_eq!(result.status, "unconfirmed");
    assert_eq!(
        f.repo().head().unwrap(),
        git(&f.source, &["rev-parse", "HEAD"]).trim()
    );
    let context = OperationContext::default();
    context.cancel();
    assert!(
        f.pull(&f.request(), &context)
            .unwrap_err()
            .contains("cancelled")
    );
}

#[test]
fn existing_unmerged_index_and_local_upstream_are_rejected() {
    let f = Fixture::new();
    let original_request = f.request();
    git(&f.local, &["config", "branch.trunk.remote", "."]);
    assert!(f.repo().snapshot().unwrap().pull_target.is_none());
    assert!(
        f.pull(&original_request, &OperationContext::default())
            .unwrap_err()
            .contains("upstream changed")
    );
    git(&f.local, &["config", "branch.trunk.remote", "origin"]);
    git(&f.local, &["switch", "-c", "conflict"]);
    fs::write(f.local.join("remote.txt"), "conflicting branch\n").unwrap();
    git(&f.local, &["commit", "-am", "Conflict"]);
    git(&f.local, &["switch", "trunk"]);
    fs::write(f.local.join("remote.txt"), "local branch\n").unwrap();
    git(&f.local, &["commit", "-am", "Local"]);
    let merge = Command::new("git")
        .arg("-C")
        .arg(&f.local)
        .args(["merge", "conflict"])
        .output()
        .unwrap();
    assert!(!merge.status.success());
    fs::remove_file(f.local.join(".git/MERGE_HEAD")).unwrap();
    let head = f.repo().head();
    assert!(
        f.pull(&f.request(), &OperationContext::default())
            .unwrap_err()
            .contains("Resolve existing file conflicts")
    );
    assert_eq!(f.repo().head(), head);
}

#[cfg(unix)]
#[test]
fn cancelling_fetch_stops_before_integrating_and_cleans_temporary_refs() {
    let f = Fixture::new();
    f.update("remote.txt", "incoming\n");
    let head = f.repo().head();
    let marker = f.root.join("fetch-started");
    let script = f.root.join("upload-pack");
    f.script(
        &script,
        &format!(
            "touch '{}'\nsleep 5\nexec git-upload-pack \"$@\"",
            marker.display()
        ),
    );
    git(
        &f.local,
        &[
            "config",
            "remote.origin.uploadpack",
            script.to_str().unwrap(),
        ],
    );
    let context = OperationContext::default();
    let cancellation = context.clone();
    let worker = std::thread::spawn(move || {
        let start = std::time::Instant::now();
        while !marker.exists() && start.elapsed() < Duration::from_secs(5) {
            std::thread::sleep(Duration::from_millis(10));
        }
        cancellation.cancel();
    });
    let error = f.pull(&f.request(), &context).unwrap_err();
    worker.join().unwrap();
    assert!(error.contains("cancelled"));
    assert_eq!(f.repo().head(), head);
    assert_eq!(
        fs::read_to_string(f.local.join("remote.txt")).unwrap(),
        "base\n"
    );
}
