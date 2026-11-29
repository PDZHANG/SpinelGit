import { useRef, useState } from 'react';
import { readDraft, writeDraft, type CommitDraft } from '../lib/drafts';
import { MAX_RECENT_REPOSITORIES } from '../lib/repositories';

export function useCommitDraft(root: string | undefined) {
  const drafts = useRef(new Map<string, CommitDraft>());
  const [entry, setEntry] = useState<{ root?: string; draft: CommitDraft }>(() => ({
    root,
    draft: readDraft(root),
  }));
  const current =
    (root ? drafts.current.get(root) : undefined) ??
    (entry.root === root ? entry.draft : readDraft(root));
  function update(draft: CommitDraft) {
    writeDraft(root, draft);
    if (root) {
      drafts.current.delete(root);
      drafts.current.set(root, draft);
      if (drafts.current.size > MAX_RECENT_REPOSITORIES) {
        const oldest = drafts.current.keys().next().value;
        if (oldest) drafts.current.delete(oldest);
      }
    }
    setEntry({ root, draft });
  }
  return {
    ...current,
    setSummary: (summary: string) => update({ ...current, summary }),
    setDescription: (description: string) => update({ ...current, description }),
    clear: () => update({ summary: '', description: '' }),
  };
}
