//! Framework-independent Git operations. Commands never invoke a shell.
mod branch;
mod process;
mod pull;
pub use pull::{PullOutcome, PullRequest, PullTarget};
mod write;
pub use branch::{Branch, BranchOutcome, CreateBranchRequest, SwitchBranchRequest};
pub use process::OperationContext;
use std::{
    fs,
    io::Read,
    path::{Component, Path, PathBuf},
};
pub use write::{CommitOutcome, CommitRequest, PushTarget};
#[cfg(test)]
const MAX_OUTPUT: u64 = 2 * 1024 * 1024;
const MAX_FILE: u64 = 512 * 1024;

#[derive(Debug, Clone, PartialEq)]
pub enum FileStatus {
    Modified,
    Added,
    Deleted,
    Renamed,
    Untracked,
    Conflicted,
}
impl FileStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Modified => "modified",
            Self::Added => "added",
            Self::Deleted => "deleted",
            Self::Renamed => "renamed",
            Self::Untracked => "untracked",
            Self::Conflicted => "conflicted",
        }
    }
}
#[derive(Debug, Clone)]
pub struct ChangedFile {
    pub path: String,
    pub status: FileStatus,
    pub staged: bool,
    pub original_path: Option<String>,
    pub index_status: String,
    pub worktree_status: String,
}
#[derive(Debug)]
pub struct Commit {
    pub id: String,
    pub summary: String,
    pub author: String,
    pub timestamp: u64,
}
#[derive(Debug)]
pub struct Remote {
    pub name: String,
    pub push_url: String,
    pub push: Option<PushTarget>,
}
#[derive(Debug)]
pub struct Snapshot {
    pub root: String,
    pub name: String,
    pub branch: String,
    pub branches: Vec<Branch>,
    pub files: Vec<ChangedFile>,
    pub commits: Vec<Commit>,
    pub upstream: Option<String>,
    pub pull_target: Option<PullTarget>,
    pub pull_unavailable_reason: Option<String>,
    pub ahead: u64,
    pub behind: u64,
    pub head: Option<String>,
    pub state_token: String,
    pub operation_state: Option<String>,
    pub author_name: String,
    pub author_email: String,
    pub remotes: Vec<Remote>,
}
#[derive(Debug)]
pub struct Repository {
    root: PathBuf,
}

fn git(root: &Path, args: &[&str]) -> Result<String, String> {
    process::run(
        root,
        args,
        None,
        None,
        &OperationContext::with_timeout(std::time::Duration::from_secs(30)),
    )
}

fn redact_url(url: &str) -> String {
    if let Some((scheme, rest)) = url.split_once("://") {
        let (authority, suffix) = rest.split_once('/').unwrap_or((rest, ""));
        let host = authority.rsplit('@').next().unwrap_or(authority);
        format!(
            "{scheme}://{host}{}{suffix}",
            if suffix.is_empty() { "" } else { "/" }
        )
    } else {
        url.into()
    }
}

fn validate_file(path: &str) -> Result<(), String> {
    if path.is_empty()
        || !Path::new(path)
            .components()
            .all(|part| matches!(part, Component::Normal(_)))
    {
        return Err("Expected a repository-relative file path without traversal.".into());
    }
    Ok(())
}
fn validate_commit(commit: &str) -> Result<(), String> {
    if ![40, 64].contains(&commit.len()) || !commit.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err("Expected a full Git commit object ID.".into());
    }
    Ok(())
}

pub fn parse_status(output: &str) -> Vec<ChangedFile> {
    let mut fields = output.split('\0').filter(|field| !field.is_empty());
    let mut files = Vec::new();
    while let Some(field) = fields.next() {
        let bytes = field.as_bytes();
        if bytes.len() < 4 || bytes[2] != b' ' || !field.is_char_boundary(3) {
            continue;
        }
        let code = &field[..2];
        let status = if ["DD", "AU", "UD", "UA", "DU", "AA", "UU"].contains(&code) {
            FileStatus::Conflicted
        } else if code == "??" {
            FileStatus::Untracked
        } else if code.contains('R') || code.contains('C') {
            FileStatus::Renamed
        } else if code.contains('D') {
            FileStatus::Deleted
        } else if code.contains('A') {
            FileStatus::Added
        } else {
            FileStatus::Modified
        };
        let original_path = if code.contains('R') || code.contains('C') {
            fields.next().map(str::to_string)
        } else {
            None
        };
        files.push(ChangedFile {
            path: field[3..].into(),
            status,
            staged: bytes[0] != b' ' && bytes[0] != b'?',
            original_path,
            index_status: code[..1].into(),
            worktree_status: code[1..].into(),
        });
    }
    files
}

impl Repository {
    pub fn open(path: &str) -> Result<Self, String> {
        if !Path::new(path).is_absolute() {
            return Err("Choose an absolute repository path.".into());
        }
        let directory =
            fs::canonicalize(path).map_err(|error| format!("Cannot open repository: {error}"))?;
        if !directory.is_dir() {
            return Err("Choose a repository folder, not a file.".into());
        }
        let root = git(&directory, &["rev-parse", "--show-toplevel"])?;
        // Remove the one newline added by Git; spaces can be part of a folder name.
        let root = root.strip_suffix('\n').unwrap_or(&root);
        Ok(Self {
            root: PathBuf::from(root),
        })
    }
    fn has_head(&self) -> bool {
        git(&self.root, &["rev-parse", "--verify", "HEAD"]).is_ok()
    }
    pub fn snapshot(&self) -> Result<Snapshot, String> {
        let status = git(
            &self.root,
            &["status", "--porcelain=v1", "-z", "--untracked-files=all"],
        )?;
        let branch = git(&self.root, &["symbolic-ref", "--quiet", "--short", "HEAD"])
            .map(|value| value.trim_end_matches('\n').to_string())
            .or_else(|_| {
                git(&self.root, &["rev-parse", "--short", "HEAD"])
                    .map(|id| format!("Detached · {}", id.trim()))
            })?;
        let branches = self.branches()?;
        let mut commits = Vec::new();
        if self.has_head() {
            let log = git(
                &self.root,
                &[
                    "log",
                    "-60",
                    "--format=%H%x00%s%x00%an%x00%at",
                    "-z",
                    "HEAD",
                ],
            )?;
            let fields: Vec<&str> = log.split('\0').collect();
            for chunk in fields.as_chunks::<4>().0 {
                commits.push(Commit {
                    id: chunk[0].into(),
                    summary: chunk[1].into(),
                    author: chunk[2].into(),
                    timestamp: chunk[3].parse().unwrap_or(0),
                });
            }
        }
        let upstream = git(
            &self.root,
            &[
                "rev-parse",
                "--abbrev-ref",
                "--symbolic-full-name",
                "@{upstream}",
            ],
        )
        .ok()
        .map(|value| value.trim().to_string());
        let (mut ahead, mut behind) = (0, 0);
        if upstream.is_some() && self.has_head() {
            let counts = git(
                &self.root,
                &["rev-list", "--left-right", "--count", "HEAD...@{upstream}"],
            )?;
            let mut fields = counts.split_whitespace();
            ahead = fields.next().unwrap_or("0").parse().unwrap_or(0);
            behind = fields.next().unwrap_or("0").parse().unwrap_or(0);
        }
        let files = parse_status(&status);
        let (pull_target, pull_unavailable_reason) = match self.pull_target() {
            Ok(target) => (Some(target), None),
            Err(reason) => (None, Some(reason)),
        };
        let head = self.head();
        let state_token = self.review_state(&files, head.as_deref(), &branch)?;
        let operation_state = self.operation_state()?;
        let (author_name, author_email) = self.identity();
        let mut remotes = Vec::new();
        for name in git(&self.root, &["remote"])?.lines() {
            let url = git(&self.root, &["remote", "get-url", "--push", name])?;
            remotes.push(Remote {
                name: name.into(),
                push_url: redact_url(url.trim()),
                push: if let Some(head) = &head {
                    if branch.starts_with("Detached ·") {
                        None
                    } else {
                        Some(self.push_target(name, &branch, head, pull_target.as_ref())?)
                    }
                } else {
                    None
                },
            });
        }
        Ok(Snapshot {
            root: self
                .root
                .to_str()
                .ok_or("Non-UTF-8 repository paths are not supported yet.")?
                .into(),
            name: self
                .root
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("Repository")
                .into(),
            branch,
            branches,
            files,
            head,
            state_token,
            operation_state,
            author_name,
            author_email,
            remotes,
            commits,
            upstream,
            pull_target,
            pull_unavailable_reason,
            ahead,
            behind,
        })
    }
    fn parent(&self, commit: &str) -> Result<Option<String>, String> {
        validate_commit(commit)?;
        let parents = git(
            &self.root,
            &["rev-list", "--parents", "-n", "1", commit, "--"],
        )?;
        Ok(parents.split_whitespace().nth(1).map(str::to_string))
    }
    pub fn commit_files(&self, commit: &str) -> Result<Vec<ChangedFile>, String> {
        let output = if let Some(parent) = self.parent(commit)? {
            git(
                &self.root,
                &[
                    "diff",
                    "--name-status",
                    "-z",
                    "--no-renames",
                    &parent,
                    commit,
                    "--",
                ],
            )?
        } else {
            git(
                &self.root,
                &[
                    "diff-tree",
                    "--root",
                    "--no-commit-id",
                    "--name-status",
                    "-r",
                    "-z",
                    "--no-renames",
                    commit,
                    "--",
                ],
            )?
        };
        let fields: Vec<&str> = output.split('\0').collect();
        Ok(fields
            .as_chunks::<2>()
            .0
            .iter()
            .map(|pair| ChangedFile {
                path: pair[1].into(),
                status: match pair[0] {
                    "A" => FileStatus::Added,
                    "D" => FileStatus::Deleted,
                    _ => FileStatus::Modified,
                },
                staged: false,
                original_path: None,
                index_status: " ".into(),
                worktree_status: " ".into(),
            })
            .collect())
    }
    pub fn diff(&self, path: &str, commit: Option<&str>) -> Result<String, String> {
        self.diff_scoped(path, commit, "all")
    }
    pub fn diff_scoped(
        &self,
        path: &str,
        commit: Option<&str>,
        scope: &str,
    ) -> Result<String, String> {
        validate_file(path)?;
        if !["all", "staged", "unstaged"].contains(&scope) {
            return Err("Unknown diff scope".into());
        }
        if let Some(commit) = commit {
            if let Some(parent) = self.parent(commit)? {
                return git(
                    &self.root,
                    &[
                        "diff",
                        "--no-ext-diff",
                        "--no-textconv",
                        "--no-renames",
                        "--unified=5",
                        &parent,
                        commit,
                        "--",
                        path,
                    ],
                );
            }
            return git(
                &self.root,
                &[
                    "show",
                    "--format=",
                    "--no-ext-diff",
                    "--no-textconv",
                    "--no-renames",
                    "--unified=5",
                    commit,
                    "--",
                    path,
                ],
            );
        }
        let files = git(
            &self.root,
            &[
                "status",
                "--porcelain=v1",
                "-z",
                "--untracked-files=all",
                "--",
                path,
            ],
        )?;
        let file = parse_status(&files)
            .into_iter()
            .find(|file| file.path == path)
            .ok_or("File is no longer changed. Refresh the repository.")?;
        if scope == "staged" {
            let mut args = vec![
                "diff",
                "--cached",
                "--no-ext-diff",
                "--no-textconv",
                "--find-renames",
                "--unified=5",
                "--",
                path,
            ];
            if let Some(original) = file.original_path.as_deref() {
                args.push(original);
            }
            return git(&self.root, &args);
        }
        if file.status == FileStatus::Untracked
            || (scope == "all" && !self.has_head() && file.status == FileStatus::Added)
        {
            let mut full = self.root.clone();
            for component in Path::new(path).components() {
                full.push(component.as_os_str());
                if fs::symlink_metadata(&full)
                    .map_err(|error| error.to_string())?
                    .file_type()
                    .is_symlink()
                {
                    return Ok("Symlink preview is not available in this version.".into());
                }
            }
            let metadata = fs::metadata(&full).map_err(|error| error.to_string())?;
            if !metadata.is_file() {
                return Ok("Preview is available for regular files only.".into());
            }
            if metadata.len() > MAX_FILE {
                return Ok("File exceeds the 512 KiB preview limit.".into());
            }
            let mut bytes = Vec::new();
            fs::File::open(full)
                .map_err(|error| error.to_string())?
                .take(MAX_FILE + 1)
                .read_to_end(&mut bytes)
                .map_err(|error| error.to_string())?;
            if bytes.len() as u64 > MAX_FILE {
                return Ok("File exceeds the 512 KiB preview limit.".into());
            }
            if bytes.contains(&0) {
                return Ok("Binary file — text preview is unavailable.".into());
            }
            let text = String::from_utf8(bytes)
                .map_err(|_| "This file is not UTF-8. Text preview is unavailable.")?;
            let mut patch = format!("@@ -0,0 +1,{} @@\n", text.lines().count());
            for line in text.lines() {
                patch.push('+');
                patch.push_str(line);
                patch.push('\n');
            }
            return Ok(patch);
        }
        let mut args = vec![
            "diff",
            "--no-ext-diff",
            "--no-textconv",
            "--find-renames",
            "--unified=5",
        ];
        if scope == "all" && self.has_head() {
            args.push("HEAD");
        } else if scope == "all" {
            args.push("--cached");
        }
        args.push("--");
        args.push(path);
        if let Some(original) = file.original_path.as_deref() {
            args.push(original);
        }
        git(&self.root, &args)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    static NEXT: AtomicUsize = AtomicUsize::new(0);
    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!(
                "spinel-git-{}-{} space 中文",
                std::process::id(),
                NEXT.fetch_add(1, Ordering::Relaxed)
            ));
            fs::create_dir_all(&path).unwrap();
            let fixture = Self(path);
            fixture.run(&["init", "--initial-branch=main"]);
            fixture.run(&["config", "user.name", "Spinel Test"]);
            fixture.run(&["config", "user.email", "test@example.invalid"]);
            fixture
        }
        fn run(&self, args: &[&str]) -> String {
            git(&self.0, args).unwrap()
        }
        fn repo(&self) -> Repository {
            Repository::open(self.0.to_str().unwrap()).unwrap()
        }
        fn commit(&self) -> String {
            self.run(&["add", "."]);
            self.run(&[
                "-c",
                "core.hooksPath=/dev/null",
                "-c",
                "commit.gpgsign=false",
                "commit",
                "-m",
                "Initial commit",
            ]);
            self.run(&["rev-parse", "HEAD"]).trim().into()
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    #[test]
    fn parses_nul_paths_rename_and_conflicts() {
        let files = parse_status(
            " M src/hello world.ts\0R  新名字.ts\0old.ts\0?? line\nbreak.txt\0UU conflict.txt\0",
        );
        assert_eq!(files.len(), 4);
        assert_eq!(files[1].path, "新名字.ts");
        assert_eq!(files[1].status, FileStatus::Renamed);
        assert!(files[1].staged);
        assert_eq!(files[2].path, "line\nbreak.txt");
        assert_eq!(files[3].status, FileStatus::Conflicted);
    }
    #[test]
    fn supports_unborn_repositories_and_literal_untracked_paths() {
        let f = Fixture::new();
        fs::write(f.0.join("[draft] 中文.txt"), "hello\n").unwrap();
        let repo = f.repo();
        let snapshot = repo.snapshot().unwrap();
        assert_eq!(snapshot.branch, "main");
        assert!(snapshot.commits.is_empty());
        assert_eq!(snapshot.files[0].status, FileStatus::Untracked);
        assert!(
            repo.diff("[draft] 中文.txt", None)
                .unwrap()
                .contains("+hello")
        );
        assert!(repo.diff("../outside", None).is_err());
        assert!(repo.diff("/etc/passwd", None).is_err());
    }
    #[test]
    fn reads_history_diff_and_preserves_index() {
        let f = Fixture::new();
        fs::write(f.0.join("hello.txt"), "before\n").unwrap();
        let oid = f.commit();
        fs::write(f.0.join("hello.txt"), "staged\n").unwrap();
        f.run(&["add", "hello.txt"]);
        fs::write(f.0.join("hello.txt"), "working\n").unwrap();
        let before = f.run(&["diff", "--cached"]);
        let repo = f.repo();
        let snapshot = repo.snapshot().unwrap();
        assert_eq!(snapshot.commits.len(), 1);
        assert_eq!(snapshot.commits[0].id, oid);
        assert_eq!(snapshot.commits[0].summary, "Initial commit");
        assert!(snapshot.files[0].staged);
        assert!(repo.diff("hello.txt", None).unwrap().contains("+working"));
        assert!(
            repo.diff("hello.txt", Some(&oid))
                .unwrap()
                .contains("+before")
        );
        assert_eq!(repo.commit_files(&oid).unwrap()[0].path, "hello.txt");
        assert_eq!(before, f.run(&["diff", "--cached"]));
        assert!(repo.commit_files("--all").is_err());
    }
    #[test]
    fn handles_detached_head_binary_and_linked_worktree() {
        let f = Fixture::new();
        fs::write(f.0.join("hello.txt"), "hello\n").unwrap();
        let oid = f.commit();
        f.run(&["checkout", "--detach", &oid]);
        assert!(f.repo().snapshot().unwrap().branch.starts_with("Detached"));
        fs::write(f.0.join("image.bin"), [0_u8, 1, 2]).unwrap();
        assert!(
            f.repo()
                .diff("image.bin", None)
                .unwrap()
                .starts_with("Binary")
        );
        let linked = f.0.join("linked");
        f.run(&[
            "worktree",
            "add",
            "-b",
            "linked-test",
            linked.to_str().unwrap(),
        ]);
        assert_eq!(
            Repository::open(linked.to_str().unwrap())
                .unwrap()
                .snapshot()
                .unwrap()
                .branch,
            "linked-test"
        );
    }
    #[cfg(unix)]
    #[test]
    fn does_not_follow_untracked_symlinks() {
        let f = Fixture::new();
        std::os::unix::fs::symlink("/etc/passwd", f.0.join("outside-link")).unwrap();
        assert!(
            f.repo()
                .diff("outside-link", None)
                .unwrap()
                .contains("Symlink")
        );
    }

    #[test]
    fn reads_multiple_commits_and_compares_merge_to_first_parent() {
        let f = Fixture::new();
        fs::write(f.0.join("base.txt"), "base\n").unwrap();
        f.commit();
        f.run(&["checkout", "-b", "feature"]);
        fs::write(f.0.join("feature.txt"), "feature\n").unwrap();
        f.commit();
        f.run(&["checkout", "main"]);
        fs::write(f.0.join("main.txt"), "main\n").unwrap();
        f.commit();
        f.run(&[
            "-c",
            "core.hooksPath=/dev/null",
            "-c",
            "commit.gpgsign=false",
            "merge",
            "--no-ff",
            "feature",
            "-m",
            "Merge feature",
        ]);
        let repo = f.repo();
        let snapshot = repo.snapshot().unwrap();
        assert_eq!(snapshot.commits.len(), 4);
        assert!(
            snapshot
                .commits
                .iter()
                .all(|commit| commit.id.len() == 40 && commit.timestamp > 0)
        );
        assert_eq!(snapshot.commits[0].summary, "Merge feature");
        let oid = &snapshot.commits[0].id;
        let files = repo.commit_files(oid).unwrap();
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].path, "feature.txt");
        assert!(
            repo.diff("feature.txt", Some(oid))
                .unwrap()
                .contains("+feature")
        );
    }

    #[test]
    fn bounds_untracked_files_and_git_output() {
        let f = Fixture::new();
        fs::write(f.0.join("large.txt"), vec![b'x'; MAX_FILE as usize + 1]).unwrap();
        assert!(
            f.repo()
                .diff("large.txt", None)
                .unwrap()
                .contains("512 KiB")
        );
        fs::write(f.0.join("tracked.txt"), "before\n").unwrap();
        f.commit();
        fs::write(
            f.0.join("tracked.txt"),
            "long new line\n".repeat(MAX_OUTPUT as usize / 8),
        )
        .unwrap();
        assert!(
            f.repo()
                .diff("tracked.txt", None)
                .unwrap_err()
                .contains("2 MiB")
        );
    }
}
