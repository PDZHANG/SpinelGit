import { ArrowRight, GitCommitHorizontal } from 'lucide-react';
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
  submitting,
  cancelling,
  blockedReason,
  blockedMessage,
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
  submitting: boolean;
  cancelling: boolean;
  blockedReason: string;
  blockedMessage: string;
}) {
  return (
    <form
      className="commit-composer"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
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
        loading={submitting}
        variant="primary"
        disabled={!count || !summary.trim() || busy || !!blockedReason}
        title={
          demo
            ? 'Preview the commit interaction; no Git writes are performed'
            : blockedReason ||
              `Commit all current changes in the selected files to ${branch}. Unselected staged content is preserved.`
        }
      >
        {!submitting && <GitCommitHorizontal size={17} />}
        <span>
          {submitting
            ? cancelling
              ? 'Cancelling…'
              : 'Creating commit…'
            : demo
              ? `Preview commit · ${count} ${count === 1 ? 'file' : 'files'}`
              : `Commit ${count} ${count === 1 ? 'file' : 'files'}`}
        </span>
        <ArrowRight size={15} />
      </Button>
      {!!blockedMessage && (
        <p className="composer-blocked" role="status">
          {blockedMessage}
        </p>
      )}
    </form>
  );
}
