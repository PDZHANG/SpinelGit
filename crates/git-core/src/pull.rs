use crate::{
    FileStatus, OperationContext, Repository, git, process, validate_commit, write::FileLock,
};
use std::{
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
};

static NEXT_PULL: AtomicU64 = AtomicU64::new(0);
#[derive(Debug, Clone, PartialEq)]
pub struct PullTarget {
    pub remote: String,
    pub branch: String,
    pub reference: String,
}
pub struct PullRequest {
    pub expected_state: String,
    pub target: PullTarget,
}
#[derive(Debug)]
pub struct PullOutcome {
    pub status: String,
    pub head: Option<String>,
    pub commits: u64,
    pub message: String,
    pub details: Option<String>,
    pub reason: Option<String>,
}
// Fetch into a private ref so neither FETCH_HEAD nor another fetch can change our merge target.
struct FetchRef {
    root: PathBuf,
    reference: String,
}
impl Drop for FetchRef {
    fn drop(&mut self) {
        let _ = git(
            &self.root,
            &["update-ref", "--no-deref", "-d", &self.reference],
        );
    }
}

impl Repository {
    pub fn pull_target(&self) -> Result<PullTarget, String> {
        let reference = git(&self.root, &["symbolic-ref", "--quiet", "HEAD"])
            .map_err(|_| "Switch to a local branch before pulling.")?;
        let name = reference
            .trim_end_matches('\n')
            .strip_prefix("refs/heads/")
            .ok_or("Pull requires a local branch.")?;
        if self.head().is_none() {
            return Err("Create the first commit and publish a branch before pulling.".into());
        }
        let config = |key: &str| -> Result<String, String> {
            let output = git(&self.root, &["config", "--null", "--get-all", &format!("branch.{name}.{key}")])
                .map_err(|_| "No upstream configured. Publish this branch, or set its upstream in Git before pulling.")?;
            let values: Vec<_> = output.split_terminator('\0').collect();
            if values.len() != 1 || values[0].is_empty() {
                return Err("Pull requires exactly one configured upstream branch.".into());
            }
            Ok(values[0].into())
        };
        let remote = config("remote")?;
        let branch = config("merge")?;
        if remote == "."
            || !git(&self.root, &["remote"])?
                .lines()
                .any(|name| name == remote)
        {
            return Err(
                "The upstream must use a configured remote, not a local branch or missing remote."
                    .into(),
            );
        }
        if !branch.starts_with("refs/heads/")
            || git(&self.root, &["check-ref-format", &branch]).is_err()
        {
            return Err("The upstream must point to a single remote branch.".into());
        }
        let output = git(
            &self.root,
            &[
                "for-each-ref",
                "--format=%(upstream)%00",
                reference.trim_end_matches('\n'),
            ],
        )?;
        let tracking = output.split('\0').next().unwrap_or_default();
        if !tracking.starts_with("refs/remotes/")
            || git(&self.root, &["check-ref-format", tracking]).is_err()
        {
            return Err("The upstream has no safe remote-tracking ref. Check the remote fetch mapping in Git.".into());
        }
        if git(&self.root, &["symbolic-ref", "--quiet", tracking]).is_ok() {
            return Err("The upstream tracking ref is an alias. Configure a concrete remote branch before pulling.".into());
        }
        Ok(PullTarget {
            remote,
            branch,
            reference: tracking.into(),
        })
    }

    fn pull_review(&self, request: &PullRequest) -> Result<crate::Snapshot, String> {
        let snapshot = self.snapshot()?;
        if snapshot.state_token != request.expected_state {
            return Err(
                "The local repository changed. Refresh and review Changes before pulling again."
                    .into(),
            );
        }
        if snapshot.pull_target.as_ref() != Some(&request.target) {
            return Err("The branch upstream changed. Refresh and review the pull destination before trying again.".into());
        }
        if let Some(reason) = &snapshot.operation_state {
            return Err(reason.clone());
        }
        if snapshot
            .files
            .iter()
            .any(|f| f.status == FileStatus::Conflicted)
        {
            return Err("Resolve existing file conflicts before pulling. Pull will not start a merge or rebase.".into());
        }
        Ok(snapshot)
    }

    pub fn pull(
        &self,
        request: &PullRequest,
        context: &OperationContext,
    ) -> Result<PullOutcome, String> {
        context.check()?;
        let _lock = FileLock::acquire(self.git_path("spinel-operation.lock")?)?;
        let before = self.pull_review(request)?;
        let before_head = before
            .head
            .as_deref()
            .ok_or("Create a commit before pulling.")?;
        let tracking_before = git(
            &self.root,
            &["rev-parse", "--verify", &request.target.reference],
        )
        .ok()
        .map(|id| id.trim().to_string());
        let fetch_reference = format!(
            "refs/spinel/pull/{}-{}",
            std::process::id(),
            NEXT_PULL.fetch_add(1, Ordering::Relaxed)
        );
        if git(
            &self.root,
            &["show-ref", "--verify", "--quiet", &fetch_reference],
        )
        .is_ok()
        {
            return Err("A previous pull reference still exists. Refresh and retry.".into());
        }
        let fetched = FetchRef {
            root: self.root.clone(),
            reference: fetch_reference,
        };
        let refspec = format!("{}:{}", request.target.branch, fetched.reference);
        process::run(&self.root, &[
            "fetch", "--no-tags", "--no-prune", "--no-prune-tags", "--no-recurse-submodules",
            "--no-write-fetch-head", "--refmap=", "--", &request.target.remote, &refspec,
        ], None, None, context).map_err(|error| format!("Could not fetch {} from {}. Check the remote branch, connection and credentials.\n{error}", request.target.branch, request.target.remote))?;
        let target = git(
            &self.root,
            &[
                "rev-parse",
                "--verify",
                &format!("{}^{{commit}}", fetched.reference),
            ],
        )?;
        let target = target.trim();
        validate_commit(target)?;
        // Fetch can take time. Recheck local work and upstream configuration before updating anything local.
        self.pull_review(request)?;
        context.check()?;
        let empty_oid = "0".repeat(target.len());
        process::run(&self.root, &[
            "update-ref", "--no-deref", &request.target.reference, target,
            tracking_before.as_deref().unwrap_or(&empty_oid),
        ], None, None, context).map_err(|error| format!("The upstream tracking ref changed or could not be updated. Refresh before pulling again.\n{error}"))?;
        let counts = git(
            &self.root,
            &[
                "rev-list",
                "--left-right",
                "--count",
                &format!("{before_head}...{target}"),
                "--",
            ],
        )?;
        let counts: Vec<u64> = counts
            .split_whitespace()
            .map(str::parse)
            .collect::<Result<_, _>>()
            .map_err(|_| "Cannot compare local and upstream history.")?;
        let [ahead, behind] = counts.as_slice() else {
            return Err("Cannot compare local and upstream history.".into());
        };
        let label = format!(
            "{}/{}",
            request.target.remote,
            request
                .target
                .branch
                .strip_prefix("refs/heads/")
                .unwrap_or(&request.target.branch)
        );
        let outcome = |status: &str,
                       reason: Option<&str>,
                       message: String,
                       details: Option<String>,
                       commits: u64| PullOutcome {
            status: status.into(),
            reason: reason.map(Into::into),
            message,
            details,
            commits,
            head: self.head(),
        };
        if *ahead > 0 && *behind > 0 {
            return Ok(outcome(
                "blocked",
                Some("diverged"),
                format!(
                    "Cannot fast-forward: {} and {label} have diverged ({ahead} local, {behind} remote commits). Review History and resolve the divergence with Git outside SpinelGit, then fetch again. No merge or rebase was started.",
                    before.branch
                ),
                None,
                0,
            ));
        }
        if *behind == 0 {
            return Ok(outcome(
                "up-to-date",
                None,
                format!("Already up to date with {label}."),
                None,
                0,
            ));
        }
        if before.files.iter().any(|f| f.staged) {
            return Ok(outcome("blocked", Some("local-changes"), "Your staging area contains uncommitted changes. Commit them before pulling; your staged and unstaged work has been kept. No automatic stash was used.".into(), None, 0));
        }
        // Refuse concurrent edits during the comparison too. Git owns the final index and ref locks.
        self.pull_review(request)?;
        let result = process::run(
            &self.root,
            &[
                "-c",
                "submodule.recurse=false",
                "-c",
                "merge.autoStash=false",
                "-c",
                &format!("branch.{}.mergeOptions=", before.branch),
                "merge",
                "--ff-only",
                "--no-autostash",
                "--no-edit",
                "--no-stat",
                "--no-progress",
                "--no-overwrite-ignore",
                "--",
                target,
            ],
            None,
            None,
            context,
        );
        let actual_branch = git(&self.root, &["symbolic-ref", "--quiet", "--short", "HEAD"]).ok();
        let actual_head = self.head();
        if result.is_ok()
            && actual_head.as_deref() == Some(target)
            && actual_branch.as_deref().map(str::trim_end) == Some(before.branch.as_str())
        {
            return Ok(outcome(
                "updated",
                None,
                format!(
                    "Pulled {behind} {} from {label} · fast-forward only.",
                    if *behind == 1 { "commit" } else { "commits" }
                ),
                None,
                *behind,
            ));
        }
        let command_succeeded = result.is_ok();
        let error = result
            .err()
            .unwrap_or_else(|| "HEAD differs from the expected fast-forward result.".into());
        if command_succeeded
            || actual_head != before.head
            || actual_branch.as_deref().map(str::trim_end) != Some(before.branch.as_str())
            || error.contains("cancelled")
            || error.contains("timed out")
        {
            return Ok(outcome("unconfirmed", Some("uncertain"), "Pull was interrupted or HEAD changed unexpectedly. Inspect Changes and History before retrying; hooks may have run. No automatic rollback was attempted.".into(), Some(error), 0));
        }
        let conflict = [
            "would be overwritten",
            "not uptodate",
            "not up to date",
            "local changes",
            "untracked working tree",
        ]
        .iter()
        .any(|text| error.contains(text));
        Ok(outcome(
            "blocked",
            Some(if conflict {
                "local-changes"
            } else {
                "git-error"
            }),
            if conflict {
                "Local changes would be overwritten by this pull. Commit or move the affected files first, then retry. Git stopped before applying the incoming changes; no automatic stash was used.".into()
            } else {
                "Git stopped the fast-forward pull. Review the Git details, resolve the issue externally if needed, then refresh and retry.".into()
            },
            Some(error),
            0,
        ))
    }
}
