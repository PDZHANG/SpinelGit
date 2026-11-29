import { useRef, useState, type KeyboardEvent } from 'react';
import { AlertCircle, Check, ChevronDown, FolderGit2, LoaderCircle, Plus, X } from 'lucide-react';
import type { KnownRepository, RepositorySnapshot } from '../../domain/git';
import { IconButton, Popover, SearchField } from '../ui';
import { repositoryName } from '../../lib/repositories';

export function RepositoryPicker({
  repository,
  repositories,
  requestedRoot,
  loading,
  disabled,
  unavailable,
  onSelect,
  onRemove,
  onOpen,
}: {
  repository: RepositorySnapshot | null;
  repositories: KnownRepository[];
  requestedRoot: string;
  loading: boolean;
  disabled: boolean;
  unavailable: Record<string, string>;
  onSelect: (root: string) => void;
  onRemove: (root: string) => void;
  onOpen: () => void;
}) {
  const [query, setQuery] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const needle = query.toLocaleLowerCase();
  const matches = repositories.filter((entry) =>
    `${entry.name}\n${entry.root}`.toLocaleLowerCase().includes(needle),
  );
  const target = repositories.find((entry) => entry.root === requestedRoot);
  function move(event: KeyboardEvent) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const buttons = Array.from(
      list.current?.querySelectorAll<HTMLButtonElement>('.repository-option:not(:disabled)') ?? [],
    );
    if (!buttons.length) return;
    event.preventDefault();
    const current = buttons.indexOf(event.target as HTMLButtonElement);
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? buttons.length - 1
          : current < 0
            ? event.key === 'ArrowDown'
              ? 0
              : buttons.length - 1
            : (current + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next].focus();
    buttons[next].scrollIntoView?.({ block: 'nearest' });
  }
  return (
    <Popover
      className="repository-picker"
      disabled={disabled}
      onOpen={() => setQuery('')}
      trigger={
        <>
          <span className="toolbar-icon">
            {loading ? (
              <LoaderCircle size={21} className="spinning" />
            ) : (
              <FolderGit2 size={21} strokeWidth={1.5} />
            )}
          </span>
          <span className="toolbar-label">
            <small>
              {loading && requestedRoot !== repository?.root
                ? 'Opening repository…'
                : 'Current repository'}
            </small>
            <strong>
              {loading
                ? (target?.name ?? repositoryName(requestedRoot))
                : (repository?.name ?? 'Choose a repository')}
            </strong>
          </span>
          <ChevronDown size={15} />
        </>
      }
    >
      <div className="menu-label">
        REPOSITORIES <span>{repositories.length}</span>
      </div>
      <div className="repository-search" onKeyDown={move}>
        <SearchField
          label="Filter repositories"
          placeholder="Filter repositories…"
          value={query}
          onValueChange={setQuery}
        />
      </div>
      <div className="repository-options" ref={list} onKeyDown={move}>
        {matches.map((entry) => (
          <div className="repository-option-row" key={entry.root}>
            <button
              type="button"
              className={`menu-item repository-option ${repository?.root === entry.root ? 'is-current' : ''}`}
              disabled={disabled}
              aria-label={`Switch to repository ${entry.name} (${entry.root})`}
              aria-current={repository?.root === entry.root ? 'true' : undefined}
              title={
                unavailable[entry.root]
                  ? `${entry.root}\nUnavailable. Select to retry.\n${unavailable[entry.root]}`
                  : entry.root
              }
              onClick={(event) => {
                onSelect(entry.root);
                event.currentTarget.closest('details')?.querySelector('summary')?.focus();
              }}
            >
              {unavailable[entry.root] ? (
                <AlertCircle size={16} className="repository-unavailable" />
              ) : (
                <FolderGit2 size={16} />
              )}
              <span>
                <strong>{entry.name}</strong>
                <small>{entry.root}</small>
                {unavailable[entry.root] && (
                  <small className="repository-unavailable">Unavailable · select to retry</small>
                )}
              </span>
              {loading && requestedRoot === entry.root ? (
                <LoaderCircle size={15} className="spinning" />
              ) : repository?.root === entry.root ? (
                <Check size={15} />
              ) : null}
            </button>
            <IconButton
              className="icon-button repository-remove"
              icon={X}
              label={`Remove ${entry.root} from repository list`}
              disabled={disabled}
              onClick={(event) => {
                event.stopPropagation();
                onRemove(entry.root);
                event.currentTarget.closest('details')?.querySelector('input')?.focus();
              }}
            />
          </div>
        ))}
        {!matches.length && (
          <p className="repository-list-empty">
            {repositories.length
              ? 'No matching repositories.'
              : 'Open a repository to keep it here.'}
          </p>
        )}
      </div>
      <div className="menu-divider" />
      <button type="button" className="menu-item" disabled={disabled} onClick={onOpen}>
        <Plus size={16} /> Open repository…<kbd>Ctrl O</kbd>
      </button>
    </Popover>
  );
}
