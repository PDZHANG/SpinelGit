use spinel_git_core::{HISTORY_PAGE_SIZE, Repository};
use std::{
    fs,
    io::Write,
    path::PathBuf,
    process::{Command, Stdio},
    sync::atomic::{AtomicUsize, Ordering},
    time::Instant,
};

static NEXT: AtomicUsize = AtomicUsize::new(0);
struct Fixture(PathBuf);
impl Fixture {
    fn new(count: usize) -> Self {
        let path = std::env::temp_dir().join(format!(
            "spinel-history-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&path).unwrap();
        let fixture = Self(path);
        fixture.git(&["init", "-b", "main"]);
        let mut input = String::new();
        for index in 0..count {
            let message = format!("Commit {index} · 中文\n");
            input.push_str(&format!("commit refs/heads/main\ncommitter History Test <history@example.invalid> {} +0000\ndata {}\n{}\n",1700000000+index,message.len(),message));
        }
        input.push_str("done\n");
        let mut child = Command::new("git")
            .arg("-C")
            .arg(&fixture.0)
            .args(["fast-import", "--quiet"])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        child
            .stdin
            .take()
            .unwrap()
            .write_all(input.as_bytes())
            .unwrap();
        let output = child.wait_with_output().unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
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
        String::from_utf8(output.stdout).unwrap().trim().into()
    }
    fn repo(&self) -> Repository {
        Repository::open(self.0.to_str().unwrap()).unwrap()
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn pages_a_fixed_graph_without_gaps_when_head_moves() {
    let fixture = Fixture::new(137);
    let repo = fixture.repo();
    let head = fixture.git(&["rev-parse", "HEAD"]);
    let expected = fixture.git(&["log", "--format=%H", &head, "--"]);
    let first = repo.history(&head, 0).unwrap();
    assert_eq!(first.commits.len(), HISTORY_PAGE_SIZE);
    assert_eq!(first.next_offset, Some(60));
    assert_eq!(first.commits[0].summary, "Commit 136 · 中文");
    // Move HEAD to a different graph while the user reads the existing history.
    fixture.git(&["update-ref", "refs/heads/main", &first.commits[40].id]);
    let second = repo.history(&head, 60).unwrap();
    let third = repo.history(&head, second.next_offset.unwrap()).unwrap();
    assert_eq!(second.commits.len(), 60);
    assert_eq!(third.commits.len(), 17);
    assert_eq!(third.next_offset, None);
    let actual: Vec<_> = first
        .commits
        .into_iter()
        .chain(second.commits)
        .chain(third.commits)
        .map(|commit| commit.id)
        .collect();
    assert_eq!(actual, expected.lines().collect::<Vec<_>>());
    assert!(repo.history(&head, 137).unwrap().commits.is_empty());
}

#[test]
fn paginated_history_keeps_commits_from_both_sides_of_a_merge() {
    let fixture = Fixture::new(90);
    let repo = fixture.repo();
    let main = fixture.git(&["rev-parse", "HEAD"]);
    let base = fixture.git(&["rev-parse", "HEAD~80"]);
    let tree = fixture.git(&["rev-parse", "HEAD^{tree}"]);
    let branch = fixture.git(&[
        "-c",
        "user.name=History Test",
        "-c",
        "user.email=history@example.invalid",
        "commit-tree",
        &tree,
        "-p",
        &base,
        "-m",
        "Side branch",
    ]);
    let merge = fixture.git(&[
        "-c",
        "user.name=History Test",
        "-c",
        "user.email=history@example.invalid",
        "commit-tree",
        &tree,
        "-p",
        &main,
        "-p",
        &branch,
        "-m",
        "Merge branch",
    ]);
    let expected = fixture.git(&["log", "--format=%H", &merge, "--"]);
    let first = repo.history(&merge, 0).unwrap();
    let next = repo.history(&merge, first.next_offset.unwrap()).unwrap();
    let actual: Vec<_> = first
        .commits
        .into_iter()
        .chain(next.commits)
        .map(|commit| commit.id)
        .collect();
    assert_eq!(actual, expected.lines().collect::<Vec<_>>());
    assert!(actual.contains(&branch));
    assert_eq!(next.next_offset, None);
}

#[test]
fn empty_invalid_and_end_of_history_requests_are_safe() {
    let fixture = Fixture::new(1);
    let repo = fixture.repo();
    let head = fixture.git(&["rev-parse", "HEAD"]);
    let page = repo.history(&head, 0).unwrap();
    assert_eq!(page.commits.len(), 1);
    assert_eq!(page.next_offset, None);
    for input in ["HEAD", "--all", "", &"f".repeat(40)] {
        assert!(repo.history(input, 0).is_err());
    }
    assert!(repo.history(&head, 10_000_001).is_err());
    assert!(repo.history(&head, 60).unwrap().commits.is_empty());
    assert_eq!(fixture.git(&["rev-parse", "HEAD"]), head);
}

#[test]
fn large_history_returns_only_one_bounded_page() {
    let fixture = Fixture::new(10_000);
    let repo = fixture.repo();
    let head = fixture.git(&["rev-parse", "HEAD"]);
    let start = Instant::now();
    let first = repo.history(&head, 0).unwrap();
    let first_time = start.elapsed();
    let start = Instant::now();
    let deep = repo.history(&head, 9_900).unwrap();
    println!(
        "10,000 synthetic commits: first 60 {:?}, offset 9,900 {:?}",
        first_time,
        start.elapsed()
    );
    assert_eq!(first.commits.len(), 60);
    assert_eq!(deep.commits.len(), 60);
    assert_eq!(deep.commits[0].summary, "Commit 99 · 中文");
    assert_eq!(deep.next_offset, Some(9_960));
}
