use crate::{
    FileStatus, OperationContext, Repository, Snapshot, git, process, validate_commit,
    write::FileLock,
};

#[derive(Debug, Clone)]
pub struct Branch {
    pub name: String,
    pub reference: String,
    pub kind: String,
    pub current: bool,
    pub head: Option<String>,
    pub upstream: Option<String>,
    pub worktree_path: Option<String>,
    pub local_name: Option<String>,
}

pub struct SwitchBranchRequest {
    pub reference: String,
    pub expected_head: String,
    pub expected_state: String,
    pub carry_changes: bool,
}
pub struct CreateBranchRequest {
    pub name: String,
    pub start_point: String,
    pub expected_head: String,
    pub expected_state: String,
    pub carry_changes: bool,
}
#[derive(Debug)]
pub struct BranchOutcome {
    pub branch: String,
    pub confirmed: bool,
    pub warning: Option<String>,
}

impl Repository {
    pub fn branches(&self) -> Result<Vec<Branch>, String> {
        let current = git(&self.root, &["symbolic-ref", "--quiet", "HEAD"])
            .ok()
            .map(|s| s.trim_end_matches('\n').to_string());
        let remotes = git(&self.root, &["remote"])?;
        // Every field ends in NUL, including paths which can contain newlines.
        let output = git(
            &self.root,
            &[
                "for-each-ref",
                "--sort=refname",
                "--format=%(refname)%00%(objectname)%00%(upstream:short)%00%(worktreepath)%00%(symref)%00",
                "refs/heads/",
                "refs/remotes/",
            ],
        )?;
        let fields: Vec<_> = output.split('\0').collect();
        let mut branches = Vec::new();
        for row in fields.as_chunks::<5>().0 {
            let reference = row[0].strip_prefix('\n').unwrap_or(row[0]);
            if !row[4].is_empty() {
                continue;
            } // origin/HEAD is an alias, not a branch.
            let (kind, name, local_name) = if let Some(name) = reference.strip_prefix("refs/heads/")
            {
                ("local", name, Some(name.to_string()))
            } else if let Some(name) = reference.strip_prefix("refs/remotes/") {
                let local = remotes
                    .lines()
                    .filter_map(|remote| {
                        name.strip_prefix(&format!("{remote}/"))
                            .map(|local| (remote.len(), local))
                    })
                    .max_by_key(|(len, _)| *len)
                    .map(|(_, local)| local.to_string());
                ("remote", name, local)
            } else {
                continue;
            };
            branches.push(Branch {
                name: name.into(),
                reference: reference.into(),
                kind: kind.into(),
                current: current.as_deref() == Some(reference),
                head: Some(row[1].into()),
                upstream: (!row[2].is_empty()).then(|| row[2].into()),
                worktree_path: (!row[3].is_empty()).then(|| row[3].into()),
                local_name,
            });
        }
        if let Some(reference) =
            current.filter(|reference| !branches.iter().any(|b| &b.reference == reference))
        {
            let name = reference
                .strip_prefix("refs/heads/")
                .ok_or("HEAD does not point to a local branch")?;
            branches.insert(
                0,
                Branch {
                    name: name.into(),
                    reference: reference.clone(),
                    kind: "local".into(),
                    current: true,
                    head: None,
                    upstream: None,
                    worktree_path: Some(self.root.to_string_lossy().into()),
                    local_name: Some(name.into()),
                },
            );
        }
        Ok(branches)
    }

    fn branch_review(&self, expected: &str, carry: bool) -> Result<Snapshot, String> {
        let snapshot = self.snapshot()?;
        if snapshot.state_token != expected {
            return Err("The repository changed. Refresh and review your changes before switching branches.".into());
        }
        if let Some(reason) = &snapshot.operation_state {
            return Err(reason.clone());
        }
        if snapshot
            .files
            .iter()
            .any(|f| f.status == FileStatus::Conflicted)
        {
            return Err("Resolve all conflicts before changing branches.".into());
        }
        if !carry && !snapshot.files.is_empty() {
            return Err("You have uncommitted changes. Confirm bringing them to the destination branch first.".into());
        }
        Ok(snapshot)
    }

    fn branch_name(&self, name: &str) -> Result<(), String> {
        if name.is_empty()
            || name.starts_with('-')
            || name == "HEAD"
            || name.contains(['\0', '\n', '\r'])
        {
            return Err("Enter a valid branch name.".into());
        }
        let validated = git(&self.root, &["check-ref-format", "--branch", name])
            .map_err(|_| "Invalid branch name. Use a name such as feature/my-change; spaces, .., ~, ^, :, ?, *, [ and backslashes are not allowed.")?;
        if validated.trim_end_matches('\n') != name {
            return Err("Enter a literal branch name, not a previous-checkout expression.".into());
        }
        Ok(())
    }

    fn branch_result(
        &self,
        before: &Snapshot,
        name: &str,
        head: &str,
        result: Result<String, String>,
    ) -> Result<BranchOutcome, String> {
        let actual_ref = git(&self.root, &["symbolic-ref", "--quiet", "HEAD"]).ok();
        let actual_head = self.head();
        let expected_ref = format!("refs/heads/{name}");
        let on_target = actual_ref.as_deref().map(str::trim_end) == Some(expected_ref.as_str())
            && actual_head.as_deref() == Some(head);
        if result.is_ok() && on_target {
            return Ok(BranchOutcome {
                branch: name.into(),
                confirmed: true,
                warning: None,
            });
        }
        let actual_branch = actual_ref
            .as_deref()
            .map(str::trim_end)
            .and_then(|r| r.strip_prefix("refs/heads/"))
            .unwrap_or("detached HEAD");
        let changed = actual_head != before.head
            || if actual_ref.is_some() {
                actual_branch != before.branch
            } else {
                !before.branch.starts_with("Detached ·")
            };
        if changed || result.is_ok() {
            return Ok(BranchOutcome {
                branch: actual_branch.into(),
                confirmed: false,
                warning: Some(format!(
                    "Branch operation needs verification: {}. Current branch: {actual_branch}. Refresh and inspect Changes and History before retrying. Hooks may have run; no automatic rollback was attempted.",
                    result
                        .err()
                        .unwrap_or_else(|| "HEAD differs from the reviewed destination".into())
                )),
            });
        }
        Err(format!(
            "Could not change branches: {}\nCommit your changes or choose a different branch, then refresh and try again. No force checkout or automatic stash was used.",
            result.unwrap_err()
        ))
    }

    pub fn switch_branch(
        &self,
        request: &SwitchBranchRequest,
        context: &OperationContext,
    ) -> Result<BranchOutcome, String> {
        context.check()?;
        let _lock = FileLock::acquire(self.git_path("spinel-operation.lock")?)?;
        let snapshot = self.branch_review(&request.expected_state, request.carry_changes)?;
        let target = snapshot
            .branches
            .iter()
            .find(|b| b.reference == request.reference)
            .ok_or("The branch no longer exists. Refresh the branch list.")?;
        validate_commit(&request.expected_head)?;
        if target.head.as_deref() != Some(&request.expected_head) {
            return Err("The destination branch changed. Refresh before switching.".into());
        }
        let name = target.local_name.as_deref().ok_or("This remote-tracking branch has no configured remote. Fetch a configured remote first.")?;
        self.branch_name(name)?;
        if target.kind == "local" {
            if !target.current && target.worktree_path.is_some() {
                return Err(format!(
                    "This branch is checked out in another worktree: {}",
                    target.worktree_path.as_deref().unwrap_or_default()
                ));
            }
            if target.current {
                return Ok(BranchOutcome {
                    branch: name.into(),
                    confirmed: true,
                    warning: None,
                });
            }
        } else if snapshot
            .branches
            .iter()
            .any(|b| b.kind == "local" && b.name == name)
        {
            return Err(format!(
                "Local branch {name} already exists. Choose it from Local branches, or create a branch with a different name."
            ));
        }
        // Git owns index/ref locks and refuses any checkout that would overwrite local files.
        let args = if target.kind == "remote" {
            vec![
                "switch",
                "--no-guess",
                "--no-recurse-submodules",
                "--no-overwrite-ignore",
                "--track=direct",
                "-c",
                name,
                "--",
                target.reference.as_str(),
            ]
        } else {
            vec![
                "switch",
                "--no-guess",
                "--no-recurse-submodules",
                "--no-overwrite-ignore",
                "--",
                name,
            ]
        };
        let result = process::run(&self.root, &args, None, None, context);
        self.branch_result(&snapshot, name, &request.expected_head, result)
    }

    pub fn create_branch(
        &self,
        request: &CreateBranchRequest,
        context: &OperationContext,
    ) -> Result<BranchOutcome, String> {
        context.check()?;
        let _lock = FileLock::acquire(self.git_path("spinel-operation.lock")?)?;
        self.branch_name(&request.name)?;
        let snapshot = self.branch_review(&request.expected_state, request.carry_changes)?;
        if snapshot
            .branches
            .iter()
            .any(|b| b.kind == "local" && b.name == request.name)
        {
            return Err("A branch with this name already exists. Choose a different name.".into());
        }
        validate_commit(&request.expected_head)?;
        let base = if request.start_point == "HEAD" {
            snapshot.head.as_deref()
        } else {
            snapshot
                .branches
                .iter()
                .find(|b| b.reference == request.start_point)
                .and_then(|b| b.head.as_deref())
        };
        if base != Some(request.expected_head.as_str()) {
            return Err("The base branch changed or has no commits. Refresh and select a base branch with a commit.".into());
        }
        let result = process::run(
            &self.root,
            &[
                "switch",
                "--no-guess",
                "--no-recurse-submodules",
                "--no-overwrite-ignore",
                "--no-track",
                "-c",
                &request.name,
                "--",
                &request.expected_head,
            ],
            None,
            None,
            context,
        );
        self.branch_result(&snapshot, &request.name, &request.expected_head, result)
    }
}
