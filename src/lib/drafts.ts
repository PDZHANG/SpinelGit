export interface CommitDraft {
  summary: string;
  description: string;
}
const empty: CommitDraft = { summary: '', description: '' };
const key = (root: string) => `spinel.draft:${root}`;
export function readDraft(root: string | undefined): CommitDraft {
  if (!root) return { ...empty };
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key(root)) ?? 'null');
    if (
      value &&
      typeof value === 'object' &&
      'summary' in value &&
      'description' in value &&
      typeof value.summary === 'string' &&
      typeof value.description === 'string'
    )
      return { summary: value.summary, description: value.description };
  } catch {
    /* Damaged or unavailable storage must not prevent opening a repository. */
  }
  return { ...empty };
}
export function writeDraft(root: string | undefined, draft: CommitDraft) {
  if (!root) return;
  try {
    localStorage.setItem(key(root), JSON.stringify(draft));
  } catch {
    /* In-memory editing remains available. */
  }
}
