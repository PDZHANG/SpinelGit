import { ArrowRight, GitCommitHorizontal, LoaderCircle } from 'lucide-react';
import { Button, Input, TextArea } from '../ui';

export function CommitComposer({
  branch,
  count,
  summary,
  description,
  onSummary,
  onDescription,
  onSubmit,
  demo,
  busy,
  blockedReason,
  authorName,
  onConfigureAuthor,
}: {
  branch: string;
  count: number;
  summary: string;
  description: string;
  onSummary: (value: string) => void;
  onDescription: (value: string) => void;
  onSubmit: () => void;
  demo: boolean;
  busy: boolean;
  blockedReason: string;
  authorName: string;
  onConfigureAuthor: () => void;
}) {
  return (
    <form
      className="commit-composer"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <div className="composer-label">
        <GitCommitHorizontal size={16} />
        <span>Your next commit</span>
        <span className="avatar" title={authorName || 'Configure commit author'}>
          {authorName ? authorName.slice(0, 1).toUpperCase() : '?'}
        </span>
      </div>
      <Input
        className="summary-input"
        aria-label="Commit summary"
        placeholder="Summary (required)"
        value={summary}
        onChange={(event) => onSummary(event.target.value)}
        maxLength={500}
        disabled={busy}
      />
      <TextArea
        className="description-input"
        aria-label="Commit description"
        placeholder="A little more detail, if you need it…"
        value={description}
        onChange={(event) => onDescription(event.target.value)}
        maxLength={30000}
        disabled={busy}
      />
      <Button
        type="submit"
        variant="primary"
        disabled={!count || !summary.trim() || busy || !!blockedReason}
        title={
          demo
            ? 'Preview the commit interaction; no Git writes are performed'
            : blockedReason ||
              'Commit all current changes in the selected files. Unselected staged content is preserved.'
        }
      >
        {busy ? <LoaderCircle size={17} className="spinning" /> : <GitCommitHorizontal size={17} />}
        <span>
          {busy
            ? 'Working…'
            : demo
              ? `Preview commit · ${count} ${count === 1 ? 'file' : 'files'}`
              : `Commit ${count} ${count === 1 ? 'file' : 'files'}`}
        </span>
        <ArrowRight size={15} />
      </Button>
      {!authorName && !demo && (
        <button type="button" className="text-action" disabled={busy} onClick={onConfigureAuthor}>
          Configure commit author
        </button>
      )}
      {!!blockedReason && <p className="composer-blocked">{blockedReason}</p>}
      <p className="composer-hint">
        to <span>{branch}</span>
      </p>
      <p className="composer-policy">Selected files include staged + unstaged changes.</p>
    </form>
  );
}
