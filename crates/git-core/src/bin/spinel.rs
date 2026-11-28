//! Headless entry point using exactly the same Git service as the desktop commands.
use spinel_git_core::{CommitRequest, OperationContext, Repository};

fn run() -> Result<(), String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let usage = "Usage: spinel <status|diff|commit|push|fetch|identity> <absolute-repository> [arguments]\ncommit: --all --message-file <path>; push/fetch: <remote>; identity: <name> <email>";
    if args.len() < 2 {
        return Err(usage.into());
    }
    let repository = Repository::open(&args[1])?;
    match args[0].as_str() {
        "status" => {
            let snapshot = repository.snapshot()?;
            println!(
                "{} · {} · {}",
                snapshot.name,
                snapshot.branch,
                snapshot.head.as_deref().unwrap_or("unborn")
            );
            println!(
                "Author: {} <{}>",
                snapshot.author_name, snapshot.author_email
            );
            for file in snapshot.files {
                println!(
                    "{}{} {}",
                    file.index_status,
                    file.worktree_status,
                    file.path.escape_debug()
                );
            }
        }
        "diff" => {
            println!(
                "{}",
                repository.diff(args.get(2).ok_or("Expected file path")?, None)?
            );
        }
        "identity" if args.len() == 4 => {
            repository.configure_identity(&args[2], &args[3])?;
            println!("Repository-local identity configured.");
        }
        "commit" => {
            if !args.iter().any(|arg| arg == "--all") {
                return Err("Explicit --all is required for the headless commit command.".into());
            }
            let position = args
                .iter()
                .position(|arg| arg == "--message-file")
                .ok_or("Expected --message-file")?;
            let message = std::fs::read_to_string(
                args.get(position + 1).ok_or("Expected message file path")?,
            )
            .map_err(|error| error.to_string())?;
            let (summary, description) = message
                .trim()
                .split_once('\n')
                .unwrap_or((message.trim(), ""));
            let snapshot = repository.snapshot()?;
            let request = CommitRequest {
                paths: snapshot.files.into_iter().map(|file| file.path).collect(),
                summary: summary.into(),
                description: description.trim().into(),
                expected_state: snapshot.state_token,
            };
            let outcome = repository.commit(&request, &OperationContext::default())?;
            println!("Commit {}: {}", outcome.id, outcome.summary);
            if let Some(warning) = outcome.warning {
                eprintln!("{warning}");
            }
            if !outcome.confirmed {
                return Err("Commit outcome requires manual inspection.".into());
            }
        }
        "push" => {
            let head = repository.head().ok_or("Create a commit before pushing")?;
            let id = repository.push(
                args.get(2).ok_or("Expected remote name")?,
                &head,
                &OperationContext::default(),
            )?;
            println!("Pushed {id}");
        }
        "fetch" => {
            repository.fetch(
                args.get(2).ok_or("Expected remote name")?,
                &OperationContext::default(),
            )?;
            println!("Fetch complete.");
        }
        _ => return Err(usage.into()),
    }
    Ok(())
}
fn main() {
    if let Err(error) = run() {
        eprintln!("SpinelGit: {error}");
        std::process::exit(1);
    }
}
