import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronDown, FolderGit2, Plus, RefreshCw } from 'lucide-react';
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
  busy: boolean;
  cancelling: boolean;
  demo: boolean;
  onCancel: () => void;
  onSwitchBranch: (request: SwitchBranchRequest) => Promise<BranchOutcome>;
  onCreateBranch: (request: CreateBranchRequest) => Promise<BranchOutcome>;
}) {
  const [selectedRemote, setSelectedRemote] = useState('origin');
  useEffect(() => {
    setSelectedRemote('origin');
  }, [repository?.root]);
  const remote =
    repository?.remotes.find((remote) => remote.name === selectedRemote) ??
    repository?.remotes.find((remote) => remote.name === 'origin') ??
    repository?.remotes[0];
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
        {repository?.upstream && (
          <span className="sync-count">
            <ArrowDown size={13} />
            {repository.behind}
            <ArrowUp size={13} />
            {repository.ahead}
          </span>
        )}
        <IconButton
          icon={ArrowDown}
          label={`Fetch ${remote?.name ?? 'remote'}`}
          disabled={!remote || loading}
          onClick={() => remote && onFetch(remote.name)}
        />
        <Button
          variant="primary"
          onClick={() => remote && onPush(remote.name)}
          disabled={!repository?.head || !remote || loading}
          title={
            remote
              ? `Push ${repository?.branch} to ${remote.pushUrl}`
              : 'Configure a Git remote in your terminal to enable push'
          }
        >
          <ArrowUp size={15} />
          <span>{repository?.upstream ? `Push ${remote?.name ?? ''}` : 'Publish branch'}</span>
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
