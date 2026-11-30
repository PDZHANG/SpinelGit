import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, CloudDownload, RefreshCw, X } from 'lucide-react';
import { Button, IconButton } from '../ui';
import type {
  BranchOutcome,
  CreateBranchRequest,
  SwitchBranchRequest,
  RepositorySnapshot,
} from '../../domain/git';
import type { OperationKind } from '../../hooks/useGitOperation';
import { BranchPicker } from './BranchPicker';
import { RepositoryPicker } from './RepositoryPicker';
import type { KnownRepository } from '../../domain/git';
export function RepositoryToolbar({
  repository,
  loading,
  refresh,
  onOpen,
  repositories,
  requestedRoot,
  unavailable,
  onSelectRepository,
  onRemoveRepository,
  onFetch,
  onPush,
  onPull,
  busy,
  cancelling,
  operationKind,
  operationLabel,
  demo,
  onCancel,
  onSwitchBranch,
  onCreateBranch,
}: {
  repository: RepositorySnapshot | null;
  loading: boolean;
  refresh: () => void;
  onOpen: () => void;
  repositories: KnownRepository[];
  requestedRoot: string;
  unavailable: Record<string, string>;
  onSelectRepository: (root: string) => void;
  onRemoveRepository: (root: string) => void;
  onFetch: (remote: string) => void;
  onPush: (remote: string) => void;
  onPull: () => void;
  busy: boolean;
  cancelling: boolean;
  operationKind: OperationKind | undefined;
  operationLabel: string;
  demo: boolean;
  onCancel: () => void;
  onSwitchBranch: (request: SwitchBranchRequest) => Promise<BranchOutcome>;
  onCreateBranch: (request: CreateBranchRequest) => Promise<BranchOutcome>;
}) {
  const [selectedRemote, setSelectedRemote] = useState('origin');
  useEffect(() => {
    setSelectedRemote(repository?.pullTarget?.remote ?? 'origin');
  }, [repository?.root, repository?.pullTarget?.remote]);
  const remote =
    repository?.remotes.find((remote) => remote.name === selectedRemote) ??
    repository?.remotes.find((remote) => remote.name === 'origin') ??
    repository?.remotes[0];
  const target = repository?.pullTarget;
  const repositoryUnavailable = !!repository && !!unavailable[repository.root];
  const pullReason =
    (repositoryUnavailable ? 'Reopen or locate this repository before pulling.' : '') ||
    repository?.operationState ||
    (repository?.files.some((file) => file.status === 'conflicted')
      ? 'Resolve existing conflicts before pulling.'
      : repository?.pullUnavailableReason ||
        (!target
          ? 'Publish this branch or configure an upstream before pulling.'
          : remote?.name !== target.remote
            ? `This branch tracks ${target.remote}. Select ${target.remote} to pull its upstream.`
            : ''));
  const incoming = !!target && target.remote === remote?.name && (repository?.behind ?? 0) > 0;
  const push = remote?.push;
  const pushReason = repositoryUnavailable
    ? 'Reopen or locate this repository before pushing.'
    : !remote
      ? 'Configure a Git remote before publishing.'
      : !repository?.head
        ? 'Create your first commit before publishing a branch.'
        : !push
          ? 'Switch to a local branch before pushing.'
          : push.published && push.ahead === 0
            ? 'No new commits to push. Commit your file changes first.'
            : push.published && push.behind > 0
              ? 'Pull incoming commits first. Resolve diverged histories externally before pushing.'
              : '';
  const canPush = !pushReason;
  const receiving = operationKind === 'fetch' || operationKind === 'pull';
  const pushing = operationKind === 'push';
  const progressLabel = cancelling
    ? 'Cancelling…'
    : operationLabel.replace(' · fast-forward only', '');
  return (
    <div className="repository-toolbar">
      <RepositoryPicker
        repository={repository}
        repositories={repositories}
        requestedRoot={requestedRoot}
        unavailable={unavailable}
        loading={loading}
        disabled={busy}
        onSelect={onSelectRepository}
        onRemove={onRemoveRepository}
        onOpen={onOpen}
      />
      {repository ? (
        <BranchPicker
          key={repository.root}
          repository={repository}
          disabled={loading || busy || repositoryUnavailable}
          busy={operationKind === 'branch'}
          cancelling={cancelling}
          demo={demo}
          onCancel={onCancel}
          onSwitch={onSwitchBranch}
          onCreate={onCreateBranch}
        />
      ) : (
        <div className="branch-picker toolbar-label">
          <small>Current branch</small>
          <strong>—</strong>
        </div>
      )}
      <div className="sync-area">
        {!!repository?.remotes.length && (
          <select
            className="remote-select"
            disabled={busy || loading}
            aria-label="Remote"
            value={remote?.name}
            title={remote?.pushUrl}
            onChange={(event) => setSelectedRemote(event.target.value)}
          >
            {repository.remotes.map((remote) => (
              <option key={remote.name} value={remote.name}>
                {remote.name}
              </option>
            ))}
          </select>
        )}
        <Button
          variant={incoming ? 'primary' : 'secondary'}
          loading={receiving}
          aria-label={
            receiving
              ? progressLabel
              : incoming
                ? `Pull ${remote?.name} ${repository?.behind}`
                : `Fetch ${remote?.name ?? 'remote'}`
          }
          disabled={
            busy || !remote || loading || repositoryUnavailable || (incoming && !!pullReason)
          }
          title={
            incoming
              ? pullReason ||
                `Pull ${target?.remote}/${target?.branch.replace(/^refs\/heads\//, '')} · fast-forward only`
              : `Check ${remote?.name ?? 'remote'} for new commits`
          }
          onClick={() => {
            if (incoming) onPull();
            else if (remote) onFetch(remote.name);
          }}
        >
          {!receiving && (incoming ? <ArrowDown size={15} /> : <CloudDownload size={15} />)}
          <span>
            {receiving
              ? progressLabel
              : `${incoming ? 'Pull' : 'Fetch'} ${remote?.name ?? 'remote'}`}
          </span>
          {incoming && !receiving && (
            <span className="sync-button-count">{repository?.behind}</span>
          )}
        </Button>
        <Button
          variant={canPush && !incoming ? 'primary' : 'secondary'}
          onClick={() => remote && canPush && onPush(remote.name)}
          disabled={busy || !canPush || loading}
          loading={pushing}
          aria-label={
            pushing ? progressLabel : push?.published ? `Push ${remote?.name}` : 'Publish branch'
          }
          title={
            pushReason ||
            `${push?.published ? 'Push' : 'Publish'} ${push?.branch.replace(/^refs\/heads\//, '')} to ${remote?.pushUrl}`
          }
        >
          {!pushing && <ArrowUp size={15} />}
          <span>
            {pushing ? progressLabel : push?.published ? `Push ${remote?.name}` : 'Publish branch'}
          </span>
          {!pushing && push?.published && push.ahead > 0 && (
            <span className="sync-button-count">{push.ahead}</span>
          )}
        </Button>
        {busy && operationKind !== 'identity' ? (
          <IconButton
            icon={X}
            label={cancelling ? 'Cancelling operation' : 'Cancel'}
            title={cancelling ? 'Waiting for Git to stop safely' : 'Cancel current operation'}
            disabled={cancelling}
            onClick={onCancel}
          />
        ) : (
          <IconButton
            icon={RefreshCw}
            label="Refresh repository (Ctrl R)"
            onClick={refresh}
            disabled={busy || loading || !repository}
          />
        )}
      </div>
    </div>
  );
}
