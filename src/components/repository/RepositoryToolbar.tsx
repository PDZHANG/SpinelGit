import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  CloudDownload,
  FolderGit2,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { Button, IconButton, Popover } from '../ui';
import type {
  BranchOutcome,
  CreateBranchRequest,
  SwitchBranchRequest,
  RepositorySnapshot,
} from '../../domain/git';
import { BranchPicker } from './BranchPicker';
export function RepositoryToolbar({
  repository,
  loading,
  refresh,
  notify,
  onOpen,
  onFetch,
  onPush,
  onPull,
  busy,
  cancelling,
  demo,
  onCancel,
  onSwitchBranch,
  onCreateBranch,
}: {
  repository: RepositorySnapshot | null;
  loading: boolean;
  refresh: () => void;
  notify: (message: string) => void;
  onOpen: () => void;
  onFetch: (remote: string) => void;
  onPush: (remote: string) => void;
  onPull: () => void;
  busy: boolean;
  cancelling: boolean;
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
  const pullReason =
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
  const pushReason = !remote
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
  return (
    <div className="repository-toolbar" inert={busy}>
      <Popover
        className="repository-picker"
        trigger={
          <>
            <span className="toolbar-icon">
              <FolderGit2 size={21} strokeWidth={1.5} />
            </span>
            <span className="toolbar-label">
              <small>Current repository</small>
              <strong>{repository?.name ?? 'Choose a repository'}</strong>
            </span>
            <ChevronDown size={15} />
          </>
        }
      >
        <div className="menu-label">YOUR WORKSPACE</div>
        {repository && (
          <button
            className="menu-item"
            onClick={() => notify(`Current repository: ${repository.root}`)}
          >
            <FolderGit2 size={16} />
            <span>
              {repository.name}
              <small>{repository.root}</small>
            </span>
            <Check size={15} />
          </button>
        )}
        <div className="menu-divider" />
        <button className="menu-item" onClick={onOpen}>
          <Plus size={16} /> Open repository…<kbd>Ctrl O</kbd>
        </button>
      </Popover>
      {repository ? (
        <BranchPicker
          key={repository.root}
          repository={repository}
          disabled={loading || busy}
          busy={busy}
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
          aria-label={
            incoming
              ? `Pull ${remote?.name} ${repository?.behind}`
              : `Fetch ${remote?.name ?? 'remote'}`
          }
          disabled={!remote || loading || (incoming && !!pullReason)}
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
          {incoming ? <ArrowDown size={15} /> : <CloudDownload size={15} />}
          <span>
            {incoming ? 'Pull' : 'Fetch'} {remote?.name ?? 'remote'}
          </span>
          {incoming && <span className="sync-button-count">{repository?.behind}</span>}
        </Button>
        <Button
          variant={canPush && !incoming ? 'primary' : 'secondary'}
          onClick={() => remote && canPush && onPush(remote.name)}
          disabled={!canPush || loading}
          aria-label={push?.published ? `Push ${remote?.name}` : 'Publish branch'}
          title={
            pushReason ||
            `${push?.published ? 'Push' : 'Publish'} ${push?.branch.replace(/^refs\/heads\//, '')} to ${remote?.pushUrl}`
          }
        >
          <ArrowUp size={15} />
          <span>{push?.published ? `Push ${remote?.name}` : 'Publish branch'}</span>
          {push?.published && push.ahead > 0 && (
            <span className="sync-button-count">{push.ahead}</span>
          )}
        </Button>
        <IconButton
          icon={RefreshCw}
          label="Refresh repository (Ctrl R)"
          onClick={refresh}
          disabled={loading || !repository}
        />
      </div>
    </div>
  );
}
