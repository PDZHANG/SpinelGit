use crate::{Commit, Repository, git, validate_commit};

pub const HISTORY_PAGE_SIZE: usize = 60;

#[derive(Debug)]
pub struct HistoryPage {
    pub commits: Vec<Commit>,
    pub next_offset: Option<u64>,
}

impl Repository {
    /// Page through one fixed commit graph. Never resolve a moving HEAD between pages.
    /// Git's --skip still walks preceding commits; this is bounded-output pagination,
    /// not a persistent rev-walk cursor or a constant-time deep-history index.
    pub fn history(&self, head: &str, offset: u64) -> Result<HistoryPage, String> {
        validate_commit(head)?;
        if offset > 10_000_000 {
            return Err("History offset exceeds the supported range.".into());
        }
        let log = git(
            &self.root,
            &[
                "log",
                "--no-color",
                "--no-decorate",
                "--no-notes",
                "--no-show-signature",
                "--encoding=UTF-8",
                &format!("--max-count={}", HISTORY_PAGE_SIZE + 1),
                &format!("--skip={offset}"),
                "--format=%H%x00%s%x00%an%x00%at",
                "-z",
                head,
                "--",
            ],
        )?;
        let fields: Vec<&str> = log.split_terminator('\0').collect();
        let (records, remainder) = fields.as_chunks::<4>();
        if !remainder.is_empty() {
            return Err("Git returned an incomplete history record.".into());
        }
        let mut commits = Vec::with_capacity(records.len().min(HISTORY_PAGE_SIZE));
        for record in records.iter().take(HISTORY_PAGE_SIZE) {
            validate_commit(record[0])?;
            commits.push(Commit {
                id: record[0].into(),
                summary: record[1].into(),
                author: record[2].into(),
                timestamp: record[3]
                    .parse()
                    .map_err(|_| "Git returned an invalid commit timestamp.")?,
            });
        }
        Ok(HistoryPage {
            next_offset: (records.len() > HISTORY_PAGE_SIZE)
                .then_some(offset + commits.len() as u64),
            commits,
        })
    }
}
