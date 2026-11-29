use spinel_git_core::{CommitRequest, OperationContext, Repository};
use std::{
    fs,
    path::PathBuf,
    process::Command,
    sync::atomic::{AtomicUsize, Ordering},
    time::{Duration, Instant},
};
static NEXT: AtomicUsize = AtomicUsize::new(0);
struct Fixture(PathBuf);
impl Fixture {
    fn new() -> Self {
        let directory = std::env::temp_dir().join(format!(
            "spinel-workflow-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&directory).unwrap();
        let fixture = Self(directory);
        fixture.git(&["init", "-b", "main"]);
        fixture.git(&["config", "user.name", "Spinel Test"]);
        fixture.git(&["config", "user.email", "test@example.invalid"]);
        fixture.git(&["config", "commit.gpgsign", "false"]);
        fixture.git(&[
            "config",
            "core.hooksPath",
            fixture.0.join(".git/hooks").to_str().unwrap(),
        ]);
        fixture
    }
    fn git(&self, args: &[&str]) -> String {
        let output = Command::new("git")
            .arg("-C")
            .arg(&self.0)
            .args(args)
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8(output.stdout).unwrap()
    }
    fn write(&self, path: &str, text: &str) {
        fs::write(self.0.join(path), text).unwrap();
    }
    fn repo(&self) -> Repository {
        Repository::open(self.0.to_str().unwrap()).unwrap()
    }
    fn request(&self, paths: &[&str]) -> CommitRequest {
        CommitRequest {
            paths: paths.iter().map(|value| (*value).into()).collect(),
            summary: "A selected commit".into(),
            description: "More detail.\nSecond line.".into(),
            expected_state: self.repo().snapshot().unwrap().state_token,
        }
    }
    fn seed(&self) {
        self.write("selected.txt", "base\n");
        self.write("unselected.txt", "base\n");
        self.git(&["add", "."]);
        self.git(&["commit", "-m", "Base"]);
    }
    #[cfg(unix)]
    fn hook(&self, name: &str, body: &str) {
        use std::os::unix::fs::PermissionsExt;
        let path = self.0.join(".git/hooks").join(name);
        fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
        fs::set_permissions(path, fs::Permissions::from_mode(0o755)).unwrap();
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn first_commit_includes_only_selected_new_file_and_keeps_other_staged_content() {
    let f = Fixture::new();
    f.write("new 中文 [file].txt", "selected\n");
    f.write("other.txt", "staged\n");
    f.git(&["add", "other.txt"]);
    let staged = f.git(&["ls-files", "--stage", "--", "other.txt"]);
    let outcome = f
        .repo()
        .commit(
            &f.request(&["new 中文 [file].txt"]),
            &OperationContext::default(),
        )
        .unwrap();
    assert!(outcome.confirmed);
    assert!(outcome.warning.is_none());
    assert_eq!(
        f.git(&["ls-tree", "--name-only", "-z", "HEAD"]),
        "new 中文 [file].txt\0"
    );
    assert_eq!(f.git(&["ls-files", "--stage", "--", "other.txt"]), staged);
    assert!(
        f.git(&["log", "-1", "--format=%B"])
            .contains("More detail.\nSecond line.")
    );
    assert_eq!(f.repo().snapshot().unwrap().files[0].path, "other.txt");
}

#[test]
fn selected_whole_file_commit_preserves_unselected_partial_index() {
    let f = Fixture::new();
    f.seed();
    f.write("selected.txt", "selected staged\n");
    f.write("unselected.txt", "other staged\n");
    f.git(&["add", "."]);
    f.write("selected.txt", "selected working\n");
    f.write("unselected.txt", "other working\n");
    let other_index = f.git(&["show", ":unselected.txt"]);
    let before = f.repo().snapshot().unwrap();
    assert!(
        before
            .files
            .iter()
            .all(|file| file.staged && file.worktree_status == "M")
    );
    assert!(
        f.repo()
            .diff_scoped("selected.txt", None, "staged")
            .unwrap()
            .contains("+selected staged")
    );
    assert!(
        f.repo()
            .diff_scoped("selected.txt", None, "unstaged")
            .unwrap()
            .contains("+selected working")
    );
    f.repo()
        .commit(&f.request(&["selected.txt"]), &OperationContext::default())
        .unwrap();
    assert_eq!(f.git(&["show", "HEAD:selected.txt"]), "selected working\n");
    assert_eq!(f.git(&["show", "HEAD:unselected.txt"]), "base\n");
    assert_eq!(f.git(&["show", ":unselected.txt"]), other_index);
    assert_eq!(
        fs::read_to_string(f.0.join("unselected.txt")).unwrap(),
        "other working\n"
    );
    assert_eq!(f.repo().snapshot().unwrap().files.len(), 1);
}

#[test]
fn stale_review_and_existing_index_lock_refuse_to_write() {
    let f = Fixture::new();
    f.seed();
    f.write("selected.txt", "one\n");
    let request = f.request(&["selected.txt"]);
    let before = fs::read(f.0.join(".git/index")).unwrap();
    let head = f.repo().head();
    f.write("selected.txt", "two changed\n");
    assert!(
        f.repo()
            .commit(&request, &OperationContext::default())
            .unwrap_err()
            .contains("changed since")
    );
    assert_eq!(fs::read(f.0.join(".git/index")).unwrap(), before);
    assert_eq!(f.repo().head(), head);
    fs::write(f.0.join(".git/index.lock"), "external lock").unwrap();
    assert!(
        f.repo()
            .commit(&f.request(&["selected.txt"]), &OperationContext::default())
            .is_err()
    );
    assert_eq!(
        fs::read_to_string(f.0.join(".git/index.lock")).unwrap(),
        "external lock"
    );
}

#[test]
fn commit_handles_deletion_staged_rename_and_literal_newline_path() {
    let f = Fixture::new();
    f.seed();
    f.git(&["mv", "selected.txt", "renamed 中文.txt"]);
    fs::remove_file(f.0.join("unselected.txt")).unwrap();
    f.write("[literal]\nfile.txt", "new\n");
    let snapshot = f.repo().snapshot().unwrap();
    assert_eq!(
        snapshot
            .files
            .iter()
            .find(|file| file.path == "renamed 中文.txt")
            .unwrap()
            .original_path
            .as_deref(),
        Some("selected.txt")
    );
    f.repo()
        .commit(
            &f.request(&["renamed 中文.txt", "unselected.txt", "[literal]\nfile.txt"]),
            &OperationContext::default(),
        )
        .unwrap();
    assert!(f.repo().snapshot().unwrap().files.is_empty());
    assert_eq!(f.git(&["show", "HEAD:renamed 中文.txt"]), "base\n");
    assert_eq!(f.git(&["show", "HEAD:[literal]\nfile.txt"]), "new\n");
}

#[cfg(unix)]
#[test]
fn failing_hook_leaves_index_and_head_unchanged_and_cleans_locks() {
    let f = Fixture::new();
    f.seed();
    f.write("selected.txt", "change\n");
    f.git(&["add", "selected.txt"]);
    let index = fs::read(f.0.join(".git/index")).unwrap();
    let head = f.repo().head();
    f.hook("pre-commit", "echo 'test hook rejected commit' >&2; exit 1");
    let error = f
        .repo()
        .commit(&f.request(&["selected.txt"]), &OperationContext::default())
        .unwrap_err();
    assert!(error.contains("hook rejected"));
    assert_eq!(f.repo().head(), head);
    assert_eq!(fs::read(f.0.join(".git/index")).unwrap(), index);
    assert!(!f.0.join(".git/index.lock").exists());
    assert!(!f.0.join(".git/spinel-operation.lock").exists());
}

#[cfg(unix)]
#[test]
fn timeout_and_cancellation_terminate_hooks_without_changing_repository() {
    let f = Fixture::new();
    f.seed();
    f.write("selected.txt", "change\n");
    let index = fs::read(f.0.join(".git/index")).unwrap();
    let head = f.repo().head();
    f.hook(
        "pre-commit",
        "touch .git/hook-started; sleep 10; touch .git/hook-finished",
    );
    let start = Instant::now();
    assert!(
        f.repo()
            .commit(
                &f.request(&["selected.txt"]),
                &OperationContext::with_timeout(Duration::from_millis(250))
            )
            .unwrap_err()
            .contains("timed out")
    );
    assert!(start.elapsed() < Duration::from_secs(5));
    fs::remove_file(f.0.join(".git/hook-started")).unwrap();
    let context = OperationContext::default();
    let cancel = context.clone();
    let marker = f.0.join(".git/hook-started");
    let thread = std::thread::spawn(move || {
        for _ in 0..200 {
            if marker.exists() {
                cancel.cancel();
                return;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        panic!("hook never started");
    });
    assert!(
        f.repo()
            .commit(&f.request(&["selected.txt"]), &context)
            .unwrap_err()
            .contains("cancelled")
    );
    thread.join().unwrap();
    assert_eq!(f.repo().head(), head);
    assert_eq!(fs::read(f.0.join(".git/index")).unwrap(), index);
    assert!(!f.0.join(".git/hook-finished").exists());
    assert!(!f.0.join(".git/index.lock").exists());
}

#[test]
fn in_progress_operations_and_missing_identity_are_blocked() {
    let f = Fixture::new();
    f.seed();
    f.write("selected.txt", "change\n");
    fs::write(f.0.join(".git/MERGE_HEAD"), f.repo().head().unwrap()).unwrap();
    assert!(
        f.repo()
            .commit(&f.request(&["selected.txt"]), &OperationContext::default())
            .unwrap_err()
            .contains("merge")
    );
    fs::remove_file(f.0.join(".git/MERGE_HEAD")).unwrap();
    f.git(&["config", "user.email", ""]);
    assert!(
        f.repo()
            .commit(&f.request(&["selected.txt"]), &OperationContext::default())
            .unwrap_err()
            .contains("author")
    );
}

#[test]
fn push_publishes_branch_and_sets_upstream_without_force() {
    let f = Fixture::new();
    f.seed();
    let remote = f.0.join(".git/remote.git");
    f.git(&["init", "--bare", remote.to_str().unwrap()]);
    f.git(&["remote", "add", "origin", remote.to_str().unwrap()]);
    let head = f.repo().head().unwrap();
    f.repo()
        .push("origin", &head, &OperationContext::default())
        .unwrap();
    assert_eq!(
        f.git(&[
            "--git-dir",
            remote.to_str().unwrap(),
            "rev-parse",
            "refs/heads/main"
        ])
        .trim(),
        head
    );
    assert_eq!(
        f.repo().snapshot().unwrap().upstream.as_deref(),
        Some("origin/main")
    );
    f.repo()
        .fetch("origin", &OperationContext::default())
        .unwrap();
    assert!(
        f.repo()
            .push("not-a-remote", &head, &OperationContext::default())
            .is_err()
    );
    assert!(
        f.repo()
            .push("origin", "old-head", &OperationContext::default())
            .is_err()
    );
}

#[test]
fn non_fast_forward_push_is_rejected() {
    let f = Fixture::new();
    f.seed();
    let remote = f.0.join(".git/remote.git");
    f.git(&["init", "--bare", remote.to_str().unwrap()]);
    f.git(&["remote", "add", "origin", remote.to_str().unwrap()]);
    let old = f.repo().head().unwrap();
    f.repo()
        .push("origin", &old, &OperationContext::default())
        .unwrap();
    f.write("selected.txt", "new remote content\n");
    f.git(&["add", "."]);
    f.git(&["commit", "-m", "Remote advanced"]);
    let advanced = f.repo().head().unwrap();
    f.repo()
        .push("origin", &advanced, &OperationContext::default())
        .unwrap();
    f.git(&["reset", "--hard", &old]);
    f.write("selected.txt", "different local content\n");
    f.git(&["add", "."]);
    f.git(&["commit", "-m", "Local diverged"]);
    let local = f.repo().head().unwrap();
    assert!(
        f.repo()
            .push("origin", &local, &OperationContext::default())
            .is_err()
    );
    assert_eq!(
        f.git(&[
            "--git-dir",
            remote.to_str().unwrap(),
            "rev-parse",
            "refs/heads/main"
        ])
        .trim(),
        advanced
    );
}

#[test]
fn split_index_is_rejected_without_losing_staged_content() {
    let f = Fixture::new();
    f.seed();
    f.write("selected.txt", "selected\n");
    f.write("unselected.txt", "keep staged\n");
    f.git(&["add", "unselected.txt"]);
    f.git(&["update-index", "--split-index"]);
    let before = fs::read(f.0.join(".git/index")).unwrap();
    let head = f.repo().head();
    let error = f
        .repo()
        .commit(&f.request(&["selected.txt"]), &OperationContext::default())
        .unwrap_err();
    assert!(error.contains("Split-index"));
    assert_eq!(fs::read(f.0.join(".git/index")).unwrap(), before);
    assert_eq!(f.repo().head(), head);
    assert_eq!(f.git(&["show", ":unselected.txt"]), "keep staged\n");
}

#[test]
fn unborn_staged_file_has_no_unstaged_patch_when_worktree_matches_index() {
    let f = Fixture::new();
    f.write("new.txt", "new file\n");
    f.git(&["add", "new.txt"]);
    assert!(
        f.repo()
            .diff_scoped("new.txt", None, "unstaged")
            .unwrap()
            .is_empty()
    );
    assert!(
        f.repo()
            .diff_scoped("new.txt", None, "staged")
            .unwrap()
            .contains("+new file")
    );
}

#[cfg(unix)]
#[test]
fn timeout_after_head_update_is_reported_as_uncertain_without_retry_or_index_replacement() {
    let f = Fixture::new();
    f.seed();
    f.write("selected.txt", "new content\n");
    let before = fs::read(f.0.join(".git/index")).unwrap();
    f.hook("post-commit", "sleep 10");
    let outcome = f
        .repo()
        .commit(
            &f.request(&["selected.txt"]),
            &OperationContext::with_timeout(Duration::from_millis(250)),
        )
        .unwrap();
    assert!(!outcome.confirmed);
    assert!(outcome.warning.unwrap().contains("Verify commit"));
    assert_eq!(f.repo().head().as_deref(), Some(outcome.id.as_str()));
    assert_eq!(fs::read(f.0.join(".git/index")).unwrap(), before);
    assert!(!f.0.join(".git/index.lock").exists());
}

#[cfg(unix)]
#[test]
fn signing_failure_preserves_original_index_and_head() {
    use std::os::unix::fs::PermissionsExt;
    let f = Fixture::new();
    f.seed();
    f.write("selected.txt", "signed change\n");
    let signer = f.0.join(".git/failing-signer");
    fs::write(
        &signer,
        "#!/bin/sh\necho 'test signing failure' >&2\nexit 1\n",
    )
    .unwrap();
    fs::set_permissions(&signer, fs::Permissions::from_mode(0o755)).unwrap();
    f.git(&["config", "commit.gpgsign", "true"]);
    f.git(&["config", "gpg.format", "openpgp"]);
    f.git(&["config", "gpg.program", signer.to_str().unwrap()]);
    let index = fs::read(f.0.join(".git/index")).unwrap();
    let head = f.repo().head();
    assert!(
        f.repo()
            .commit(&f.request(&["selected.txt"]), &OperationContext::default())
            .is_err()
    );
    assert_eq!(fs::read(f.0.join(".git/index")).unwrap(), index);
    assert_eq!(f.repo().head(), head);
}

#[test]
fn push_refuses_when_only_uncommitted_changes_exist_or_remote_is_up_to_date() {
    let f = Fixture::new();
    f.seed();
    let remote = f.0.join(".git/origin.git");
    f.git(&["init", "--bare", remote.to_str().unwrap()]);
    f.git(&["remote", "add", "origin", remote.to_str().unwrap()]);
    let head = f.repo().head().unwrap();
    f.repo()
        .push("origin", &head, &OperationContext::default())
        .unwrap();
    let snapshot = f.repo().snapshot().unwrap();
    let target = snapshot.remotes[0].push.as_ref().unwrap();
    assert!(target.published);
    assert_eq!((target.ahead, target.behind), (0, 0));
    assert!(
        f.repo()
            .push("origin", &head, &OperationContext::default())
            .unwrap_err()
            .contains("No new commits")
    );
    f.write("selected.txt", "uncommitted staged\n");
    f.git(&["add", "selected.txt"]);
    f.write("selected.txt", "uncommitted working\n");
    let index = fs::read(f.0.join(".git/index")).unwrap();
    assert!(
        f.repo()
            .push("origin", &head, &OperationContext::default())
            .unwrap_err()
            .contains("No new commits")
    );
    assert_eq!(fs::read(f.0.join(".git/index")).unwrap(), index);
    assert_eq!(f.repo().head().unwrap(), head);
}

#[test]
fn push_availability_is_specific_to_the_selected_remote() {
    let f = Fixture::new();
    f.seed();
    for name in ["origin", "backup"] {
        let remote = f.0.join(format!(".git/{name}.git"));
        f.git(&["init", "--bare", remote.to_str().unwrap()]);
        f.git(&["remote", "add", name, remote.to_str().unwrap()]);
        f.repo()
            .push(
                name,
                &f.repo().head().unwrap(),
                &OperationContext::default(),
            )
            .unwrap();
    }
    f.write("selected.txt", "new local commit\n");
    f.git(&["commit", "-am", "New work"]);
    let head = f.repo().head().unwrap();
    f.repo()
        .push("origin", &head, &OperationContext::default())
        .unwrap();
    let s = f.repo().snapshot().unwrap();
    assert_eq!(
        s.remotes
            .iter()
            .find(|r| r.name == "origin")
            .unwrap()
            .push
            .as_ref()
            .unwrap()
            .ahead,
        0
    );
    assert_eq!(
        s.remotes
            .iter()
            .find(|r| r.name == "backup")
            .unwrap()
            .push
            .as_ref()
            .unwrap()
            .ahead,
        1
    );
    assert!(
        f.repo()
            .push("origin", &head, &OperationContext::default())
            .is_err()
    );
    f.repo()
        .push("backup", &head, &OperationContext::default())
        .unwrap();
    assert_eq!(
        f.repo()
            .snapshot()
            .unwrap()
            .remotes
            .iter()
            .find(|r| r.name == "backup")
            .unwrap()
            .push
            .as_ref()
            .unwrap()
            .ahead,
        0
    );
}

#[test]
fn push_uses_the_configured_upstream_branch_instead_of_guessing_local_name() {
    let f = Fixture::new();
    f.seed();
    let remote = f.0.join(".git/origin.git");
    f.git(&["init", "--bare", remote.to_str().unwrap()]);
    f.git(&["remote", "add", "origin", remote.to_str().unwrap()]);
    f.repo()
        .push(
            "origin",
            &f.repo().head().unwrap(),
            &OperationContext::default(),
        )
        .unwrap();
    f.git(&["switch", "-c", "feature/local", "--track", "origin/main"]);
    f.write("selected.txt", "new work\n");
    f.git(&["commit", "-am", "New work"]);
    let head = f.repo().head().unwrap();
    let target = f.repo().snapshot().unwrap().remotes.remove(0).push.unwrap();
    assert_eq!(target.branch, "refs/heads/main");
    assert_eq!(target.ahead, 1);
    f.repo()
        .push("origin", &head, &OperationContext::default())
        .unwrap();
    assert_eq!(
        f.repo().snapshot().unwrap().upstream.as_deref(),
        Some("origin/main")
    );
    assert_eq!(
        f.git(&[
            "--git-dir",
            remote.to_str().unwrap(),
            "for-each-ref",
            "--format=%(refname)",
            "refs/heads/"
        ]),
        "refs/heads/main\n"
    );
}

#[test]
fn unborn_repository_has_no_push_target_until_the_first_commit() {
    let f = Fixture::new();
    let remote = f.0.join(".git/origin.git");
    f.git(&["init", "--bare", remote.to_str().unwrap()]);
    f.git(&["remote", "add", "origin", remote.to_str().unwrap()]);
    f.write("untracked.txt", "keep\n");
    assert!(f.repo().snapshot().unwrap().remotes[0].push.is_none());
    assert!(
        f.repo()
            .push("origin", "", &OperationContext::default())
            .is_err()
    );
    assert_eq!(
        fs::read_to_string(f.0.join("untracked.txt")).unwrap(),
        "keep\n"
    );
}
