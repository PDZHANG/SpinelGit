use spinel_git_core::{CreateBranchRequest, OperationContext, Repository, SwitchBranchRequest};
use std::{
    fs,
    path::PathBuf,
    process::Command,
    sync::atomic::{AtomicUsize, Ordering},
};
static NEXT: AtomicUsize = AtomicUsize::new(0);
struct Repo(PathBuf);
impl Repo {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!(
            "spinel-branches-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&path).unwrap();
        let f = Self(path);
        f.git(&["init", "-b", "main"]);
        f.git(&["config", "user.name", "Branch Tests"]);
        f.git(&["config", "user.email", "branch@example.invalid"]);
        f.git(&["config", "commit.gpgsign", "false"]);
        f.git(&[
            "config",
            "core.hooksPath",
            f.0.join(".git/hooks").to_str().unwrap(),
        ]);
        f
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
            "{:?}: {}",
            args,
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8(output.stdout).unwrap()
    }
    fn repo(&self) -> Repository {
        Repository::open(self.0.to_str().unwrap()).unwrap()
    }
    fn write(&self, file: &str, value: &str) {
        fs::write(self.0.join(file), value).unwrap();
    }
    fn seed(&self) {
        self.write("file.txt", "base\n");
        self.write("other.txt", "base\n");
        self.git(&["add", "."]);
        self.git(&["commit", "-m", "Base"]);
    }
    fn create(&self, name: &str, carry: bool) -> CreateBranchRequest {
        let s = self.repo().snapshot().unwrap();
        CreateBranchRequest {
            name: name.into(),
            start_point: "HEAD".into(),
            expected_head: s.head.unwrap_or_default(),
            expected_state: s.state_token,
            carry_changes: carry,
        }
    }
    fn switch(&self, reference: &str, carry: bool) -> SwitchBranchRequest {
        let s = self.repo().snapshot().unwrap();
        let target = s
            .branches
            .iter()
            .find(|b| b.reference == reference)
            .unwrap();
        SwitchBranchRequest {
            reference: reference.into(),
            expected_head: target.head.clone().unwrap_or_default(),
            expected_state: s.state_token,
            carry_changes: carry,
        }
    }
    fn context() -> OperationContext {
        OperationContext::default()
    }
    #[cfg(unix)]
    fn hook(&self, body: &str) {
        use std::os::unix::fs::PermissionsExt;
        let p = self.0.join(".git/hooks/post-checkout");
        fs::write(&p, format!("#!/bin/sh\n{body}\n")).unwrap();
        fs::set_permissions(p, fs::Permissions::from_mode(0o755)).unwrap();
    }
}
impl Drop for Repo {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn lists_local_remote_current_upstream_and_ignores_remote_head_alias() {
    let f = Repo::new();
    f.seed();
    f.git(&["branch", "feature/中文"]);
    f.git(&["remote", "add", "origin", "/unused"]);
    let head = f.repo().head().unwrap();
    f.git(&["update-ref", "refs/remotes/origin/main", &head]);
    f.git(&[
        "symbolic-ref",
        "refs/remotes/origin/HEAD",
        "refs/remotes/origin/main",
    ]);
    f.git(&["branch", "--set-upstream-to=origin/main", "main"]);
    let branches = f.repo().branches().unwrap();
    assert_eq!(branches.len(), 3);
    let main = branches.iter().find(|b| b.name == "main").unwrap();
    assert!(main.current);
    assert_eq!(main.upstream.as_deref(), Some("origin/main"));
    let remote = branches.iter().find(|b| b.name == "origin/main").unwrap();
    assert_eq!(remote.kind, "remote");
    assert_eq!(remote.local_name.as_deref(), Some("main"));
    assert!(!remote.current);
}

#[test]
fn create_requires_dirty_ack_and_preserves_partial_staging_and_untracked_files() {
    let f = Repo::new();
    f.seed();
    f.write("file.txt", "staged\n");
    f.git(&["add", "file.txt"]);
    f.write("file.txt", "unstaged\n");
    f.write("new 中文\nfile.txt", "untracked\n");
    let index = f.git(&["ls-files", "--stage", "-z"]);
    assert!(
        f.repo()
            .create_branch(&f.create("feature/中文", false), &Repo::context())
            .unwrap_err()
            .contains("Confirm")
    );
    let outcome = f
        .repo()
        .create_branch(&f.create("feature/中文", true), &Repo::context())
        .unwrap();
    assert!(outcome.confirmed);
    assert_eq!(f.repo().snapshot().unwrap().branch, "feature/中文");
    assert_eq!(f.git(&["ls-files", "--stage", "-z"]), index);
    assert_eq!(
        fs::read_to_string(f.0.join("file.txt")).unwrap(),
        "unstaged\n"
    );
    assert_eq!(
        fs::read_to_string(f.0.join("new 中文\nfile.txt")).unwrap(),
        "untracked\n"
    );
    assert!(f.repo().snapshot().unwrap().upstream.is_none());
}

#[test]
fn switches_local_and_creates_from_an_explicit_base() {
    let f = Repo::new();
    f.seed();
    let base = f.repo().head().unwrap();
    f.git(&["switch", "-c", "feature"]);
    f.write("file.txt", "feature\n");
    f.git(&["commit", "-am", "Feature"]);
    let feature = f.repo().head().unwrap();
    assert!(
        f.repo()
            .switch_branch(&f.switch("refs/heads/main", false), &Repo::context())
            .unwrap()
            .confirmed
    );
    assert_eq!(f.repo().head().unwrap(), base);
    assert_eq!(fs::read_to_string(f.0.join("file.txt")).unwrap(), "base\n");
    let mut request = f.create("from-feature", false);
    request.start_point = "refs/heads/feature".into();
    request.expected_head = feature.clone();
    assert!(
        f.repo()
            .create_branch(&request, &Repo::context())
            .unwrap()
            .confirmed
    );
    assert_eq!(f.repo().head().unwrap(), feature);
    assert!(f.repo().snapshot().unwrap().upstream.is_none());
}

#[test]
fn exact_remote_selection_creates_tracking_branch_and_never_overwrites_existing_local() {
    let f = Repo::new();
    f.seed();
    let head = f.repo().head().unwrap();
    for remote in ["origin", "backup"] {
        f.git(&["remote", "add", remote, "/unused"]);
        f.git(&["update-ref", &format!("refs/remotes/{remote}/topic"), &head]);
    }
    let result = f
        .repo()
        .switch_branch(
            &f.switch("refs/remotes/backup/topic", false),
            &Repo::context(),
        )
        .unwrap();
    assert!(result.confirmed);
    assert_eq!(result.branch, "topic");
    assert_eq!(
        f.repo().snapshot().unwrap().upstream.as_deref(),
        Some("backup/topic")
    );
    assert!(
        f.repo()
            .switch_branch(
                &f.switch("refs/remotes/origin/topic", false),
                &Repo::context()
            )
            .unwrap_err()
            .contains("already exists")
    );
    assert_eq!(
        f.repo().snapshot().unwrap().upstream.as_deref(),
        Some("backup/topic")
    );
}

#[test]
fn checkout_refuses_overwrite_and_failed_creation_leaves_no_branch() {
    let f = Repo::new();
    f.seed();
    f.git(&["switch", "-c", "feature"]);
    f.write("file.txt", "feature\n");
    f.write("collision.txt", "tracked\n");
    f.git(&["add", "."]);
    f.git(&["commit", "-m", "Feature"]);
    let feature = f.repo().head().unwrap();
    f.git(&["switch", "main"]);
    f.write("file.txt", "my staged\n");
    f.git(&["add", "file.txt"]);
    f.write("file.txt", "my unstaged\n");
    f.write("collision.txt", "untracked\n");
    let index = f.git(&["ls-files", "--stage", "-z"]);
    let head = f.repo().head().unwrap();
    assert!(
        f.repo()
            .switch_branch(&f.switch("refs/heads/feature", true), &Repo::context())
            .is_err()
    );
    let mut create = f.create("must-not-exist", true);
    create.start_point = "refs/heads/feature".into();
    create.expected_head = feature;
    assert!(f.repo().create_branch(&create, &Repo::context()).is_err());
    assert_eq!(f.repo().head().unwrap(), head);
    assert_eq!(f.repo().snapshot().unwrap().branch, "main");
    assert!(
        !f.repo()
            .branches()
            .unwrap()
            .iter()
            .any(|b| b.name == "must-not-exist")
    );
    assert_eq!(f.git(&["ls-files", "--stage", "-z"]), index);
    assert_eq!(
        fs::read_to_string(f.0.join("file.txt")).unwrap(),
        "my unstaged\n"
    );
    assert_eq!(
        fs::read_to_string(f.0.join("collision.txt")).unwrap(),
        "untracked\n"
    );
}

#[test]
fn validates_names_duplicates_refs_and_stale_state_without_mutation() {
    let f = Repo::new();
    f.seed();
    f.git(&["branch", "feature"]);
    for name in [
        "main", "--force", "HEAD", "bad name", "a..b", "@{-1}", "a.lock", "a\nb", "a\0b",
    ] {
        assert!(
            f.repo()
                .create_branch(&f.create(name, false), &Repo::context())
                .is_err(),
            "{name:?}"
        );
    }
    let stale = f.switch("refs/heads/feature", false);
    f.write("other.txt", "changed\n");
    assert!(
        f.repo()
            .switch_branch(&stale, &Repo::context())
            .unwrap_err()
            .contains("repository changed")
    );
    let mut target = f.switch("refs/heads/feature", true);
    target.expected_head = "0".repeat(40);
    assert!(
        f.repo()
            .switch_branch(&target, &Repo::context())
            .unwrap_err()
            .contains("destination branch changed")
    );
    target.reference = "--force".into();
    assert!(f.repo().switch_branch(&target, &Repo::context()).is_err());
    let mut create = f.create("bad-base", true);
    create.start_point = "HEAD~1".into();
    assert!(f.repo().create_branch(&create, &Repo::context()).is_err());
    assert_eq!(f.repo().snapshot().unwrap().branch, "main");
    assert_eq!(f.repo().branches().unwrap().len(), 2);
}

#[test]
fn git_locks_and_worktree_occupancy_are_respected_including_newline_paths() {
    let f = Repo::new();
    f.seed();
    f.git(&["branch", "locked"]);
    let request = f.switch("refs/heads/locked", false);
    f.write(".git/index.lock", "external lock");
    assert!(f.repo().switch_branch(&request, &Repo::context()).is_err());
    assert_eq!(
        fs::read_to_string(f.0.join(".git/index.lock")).unwrap(),
        "external lock"
    );
    fs::remove_file(f.0.join(".git/index.lock")).unwrap();
    f.write(".git/spinel-operation.lock", "other operation");
    assert!(f.repo().switch_branch(&request, &Repo::context()).is_err());
    fs::remove_file(f.0.join(".git/spinel-operation.lock")).unwrap();
    let worktree = f.0.join("work tree\n中文");
    f.git(&["worktree", "add", worktree.to_str().unwrap(), "locked"]);
    let branches = f.repo().branches().unwrap();
    let occupied = branches.iter().find(|b| b.name == "locked").unwrap();
    assert_eq!(occupied.worktree_path.as_deref(), worktree.to_str());
    let request = f.switch("refs/heads/locked", true);
    assert!(
        f.repo()
            .switch_branch(&request, &Repo::context())
            .unwrap_err()
            .contains("another worktree")
    );
    assert_eq!(f.repo().snapshot().unwrap().branch, "main");
}

#[test]
fn unborn_and_detached_head_have_explicit_creation_semantics() {
    let f = Repo::new();
    let initial = f.repo().branches().unwrap();
    assert_eq!(initial.len(), 1);
    assert!(initial[0].current);
    assert!(initial[0].head.is_none());
    assert!(
        f.repo()
            .create_branch(&f.create("not-yet", false), &Repo::context())
            .is_err()
    );
    f.seed();
    let head = f.repo().head().unwrap();
    f.git(&["switch", "--detach", &head]);
    assert!(!f.repo().branches().unwrap().iter().any(|b| b.current));
    assert!(
        f.repo()
            .create_branch(&f.create("keep-detached", false), &Repo::context())
            .unwrap()
            .confirmed
    );
    assert_eq!(f.repo().head().unwrap(), head);
    assert_eq!(f.repo().snapshot().unwrap().branch, "keep-detached");
}

#[test]
fn merge_state_and_conflicts_block_branch_operations() {
    let f = Repo::new();
    f.seed();
    f.git(&["branch", "feature"]);
    let head = f.repo().head().unwrap();
    f.write(".git/MERGE_HEAD", &head);
    assert!(
        f.repo()
            .switch_branch(&f.switch("refs/heads/feature", false), &Repo::context())
            .unwrap_err()
            .contains("in progress")
    );
    assert!(
        f.repo()
            .create_branch(&f.create("blocked", false), &Repo::context())
            .is_err()
    );
    fs::remove_file(f.0.join(".git/MERGE_HEAD")).unwrap();
    // Build an actual unmerged index, with no MERGE_HEAD file to rely on.
    f.git(&["switch", "feature"]);
    f.write("file.txt", "feature\n");
    f.git(&["commit", "-am", "Feature"]);
    f.git(&["switch", "main"]);
    f.write("file.txt", "main\n");
    f.git(&["commit", "-am", "Main"]);
    let output = Command::new("git")
        .arg("-C")
        .arg(&f.0)
        .args(["merge", "feature"])
        .output()
        .unwrap();
    assert!(!output.status.success());
    fs::remove_file(f.0.join(".git/MERGE_HEAD")).unwrap();
    assert!(
        f.repo()
            .create_branch(&f.create("conflicted", true), &Repo::context())
            .unwrap_err()
            .contains("conflicts")
    );
}

#[cfg(unix)]
#[test]
fn failed_or_cancelled_post_checkout_reports_changed_head_as_uncertain() {
    let f = Repo::new();
    f.seed();
    f.hook("exit 1");
    let outcome = f
        .repo()
        .create_branch(&f.create("hook-failed", false), &Repo::context())
        .unwrap();
    assert!(!outcome.confirmed);
    assert_eq!(outcome.branch, "hook-failed");
    assert!(outcome.warning.unwrap().contains("verification"));
    f.hook("sleep 5");
    let context = OperationContext::with_timeout(std::time::Duration::from_millis(250));
    let outcome = f
        .repo()
        .create_branch(&f.create("timed-out", false), &context)
        .unwrap();
    assert!(!outcome.confirmed);
    assert_eq!(outcome.branch, "timed-out");
    let context = Repo::context();
    context.cancel();
    assert!(
        f.repo()
            .create_branch(&f.create("cancelled-before-start", false), &context)
            .is_err()
    );
    assert!(
        !f.repo()
            .branches()
            .unwrap()
            .iter()
            .any(|b| b.name == "cancelled-before-start")
    );
}

#[test]
fn switching_with_non_overlapping_changes_preserves_partial_staging() {
    let f = Repo::new();
    f.seed();
    f.git(&["switch", "-c", "feature"]);
    f.write("other.txt", "feature\n");
    f.git(&["commit", "-am", "Other file"]);
    let target = f.repo().head().unwrap();
    f.git(&["switch", "main"]);
    f.write("file.txt", "staged\n");
    f.git(&["add", "file.txt"]);
    f.write("file.txt", "unstaged\n");
    f.write("untracked.txt", "keep\n");
    assert!(
        f.repo()
            .switch_branch(&f.switch("refs/heads/feature", true), &Repo::context())
            .unwrap()
            .confirmed
    );
    assert_eq!(f.repo().head().unwrap(), target);
    assert_eq!(f.git(&["show", ":file.txt"]), "staged\n");
    assert_eq!(
        fs::read_to_string(f.0.join("file.txt")).unwrap(),
        "unstaged\n"
    );
    assert_eq!(
        fs::read_to_string(f.0.join("other.txt")).unwrap(),
        "feature\n"
    );
    assert_eq!(
        fs::read_to_string(f.0.join("untracked.txt")).unwrap(),
        "keep\n"
    );
}

#[test]
fn moved_non_current_refs_invalidate_reviewed_destinations_and_bases() {
    let f = Repo::new();
    f.seed();
    let base = f.repo().head().unwrap();
    f.git(&["switch", "-c", "feature"]);
    f.write("file.txt", "feature\n");
    f.git(&["commit", "-am", "Feature"]);
    let feature = f.repo().head().unwrap();
    f.git(&["switch", "main"]);
    let switch = f.switch("refs/heads/feature", false);
    let mut create = f.create("from-reviewed-feature", false);
    create.start_point = "refs/heads/feature".into();
    create.expected_head = feature;
    f.git(&["update-ref", "refs/heads/feature", &base]);
    assert_eq!(
        f.repo().snapshot().unwrap().state_token,
        switch.expected_state
    );
    assert!(
        f.repo()
            .switch_branch(&switch, &Repo::context())
            .unwrap_err()
            .contains("destination branch changed")
    );
    assert!(
        f.repo()
            .create_branch(&create, &Repo::context())
            .unwrap_err()
            .contains("base branch changed")
    );
    assert_eq!(f.repo().snapshot().unwrap().branch, "main");
    assert!(
        !f.repo()
            .branches()
            .unwrap()
            .iter()
            .any(|b| b.name == create.name)
    );
}

#[test]
fn untracked_file_collision_is_rejected_without_force() {
    for ignored in [false, true] {
        let f = Repo::new();
        f.seed();
        f.git(&["switch", "-c", "feature"]);
        f.write("collision.txt", "tracked\n");
        f.git(&["add", "."]);
        f.git(&["commit", "-m", "Collision"]);
        f.git(&["switch", "main"]);
        if ignored {
            f.write(".git/info/exclude", "collision.txt\n");
        }
        f.write("collision.txt", "my untracked file\n");
        if ignored {
            assert!(f.repo().snapshot().unwrap().files.is_empty());
        }
        let error = f
            .repo()
            .switch_branch(&f.switch("refs/heads/feature", !ignored), &Repo::context())
            .unwrap_err();
        assert!(error.contains("untracked working tree files"));
        assert_eq!(
            fs::read_to_string(f.0.join("collision.txt")).unwrap(),
            "my untracked file\n"
        );
        assert_eq!(f.repo().snapshot().unwrap().branch, "main");
    }
}
