import { AlertTriangle, Info, X } from 'lucide-react';
import type { PullOutcome } from '../../domain/git';
import { Button, IconButton } from '../ui';

export function PullFeedback({
  outcome,
  onDismiss,
  onChanges,
  onHistory,
  onRefresh,
}: {
  outcome: PullOutcome;
  onDismiss: () => void;
  onChanges: () => void;
  onHistory: () => void;
  onRefresh: () => void;
}) {
  const title =
    outcome.reason === 'diverged'
      ? 'Branches have diverged'
      : outcome.reason === 'local-changes'
        ? 'Local changes prevent pull'
        : outcome.status === 'unconfirmed'
          ? 'Verify the pull result'
          : 'Pull stopped';
  return (
    <section className="pull-feedback" role="alert" aria-label={title}>
      {outcome.reason === 'diverged' || outcome.status === 'unconfirmed' ? (
        <AlertTriangle size={18} />
      ) : (
        <Info size={18} />
      )}
      <div className="pull-feedback-content">
        <strong>{title}</strong>
        <p>{outcome.message}</p>
        {outcome.details && (
          <details className="pull-git-details">
            <summary>Git details</summary>
            <pre>{outcome.details}</pre>
          </details>
        )}
        <div className="pull-feedback-actions">
          {outcome.reason !== 'diverged' && <Button onClick={onChanges}>Review changes</Button>}
          {outcome.reason !== 'local-changes' && <Button onClick={onHistory}>View history</Button>}
          <Button variant="ghost" onClick={onRefresh}>
            Refresh repository
          </Button>
        </div>
      </div>
      <IconButton icon={X} label="Dismiss pull message" onClick={onDismiss} />
    </section>
  );
}
