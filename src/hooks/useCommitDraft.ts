import { useState } from 'react';
import { readDraft, writeDraft, type CommitDraft } from '../lib/drafts';

export function useCommitDraft(root: string | undefined) {
  const [entry, setEntry] = useState<{ root?: string; draft: CommitDraft }>(() => ({
    root,
    draft: readDraft(root),
  }));
  const current = entry.root === root ? entry.draft : readDraft(root);
  function update(draft: CommitDraft) {
    writeDraft(root, draft);
    setEntry({ root, draft });
  }
  return {
    ...current,
    setSummary: (summary: string) => update({ ...current, summary }),
    setDescription: (description: string) => update({ ...current, description }),
    clear: () => update({ summary: '', description: '' }),
  };
}
