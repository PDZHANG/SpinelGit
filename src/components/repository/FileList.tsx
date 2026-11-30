import { FileCode2, FileText } from 'lucide-react';
import type { ChangedFile, FileStatus } from '../../domain/git';
import { Checkbox, SearchField } from '../ui';

const statusLabels: Record<FileStatus, string> = {
  modified: 'Modified',
  added: 'Added',
  untracked: 'Untracked',
  deleted: 'Deleted',
  renamed: 'Renamed',
  conflicted: 'Conflicted',
};
const statusSymbols: Record<FileStatus, string> = {
  modified: 'M',
  added: 'A',
  untracked: 'U',
  deleted: 'D',
  renamed: 'R',
  conflicted: '!',
};

export function FileStatusBadge({ status }: { status: FileStatus }) {
  return (
    <span
      className={`file-status file-status--${status}`}
      title={statusLabels[status]}
      aria-label={statusLabels[status]}
    >
      {statusSymbols[status]}
    </span>
  );
}

export function FileList({
  files,
  selected,
  onSelect,
  checked,
  onToggle,
  filter,
  onFilter,
  readOnly = false,
  disabled = false,
  label = 'Changed files',
}: {
  files: ChangedFile[];
  selected?: string;
  onSelect: (path: string) => void;
  checked: Set<string>;
  onToggle: (path: string) => void;
  filter: string;
  onFilter: (value: string) => void;
  readOnly?: boolean;
  disabled?: boolean;
  label?: string;
}) {
  const visible = files.filter((file) => file.path.toLowerCase().includes(filter.toLowerCase()));
  return (
    <>
      <SearchField
        label="Filter changed files"
        placeholder="Filter files…"
        value={filter}
        onValueChange={onFilter}
        shortcut="/"
      />
      <div className="file-list" role="region" aria-label={label} tabIndex={0}>
        {visible.map((file) => {
          const segments = file.path.split('/');
          const name = segments.pop();
          const Icon = /\.(md|txt|json)$/.test(file.path) ? FileText : FileCode2;
          return (
            <div
              key={file.path}
              className={`file-row ${selected === file.path ? 'is-selected' : ''}`}
            >
              {!readOnly && (
                <Checkbox
                  checked={checked.has(file.path)}
                  aria-label={`Include ${file.path} in commit`}
                  onChange={() => onToggle(file.path)}
                  disabled={disabled || file.status === 'conflicted'}
                />
              )}
              <button
                className="file-select"
                onClick={() => onSelect(file.path)}
                aria-pressed={selected === file.path}
                title={file.path}
              >
                <Icon className="file-icon" size={17} strokeWidth={1.6} />
                <span className="file-name">
                  <span>{name}</span>
                  <small>
                    {segments.join('/') || 'Repository root'}
                    {file.originalPath
                      ? ` · from ${file.originalPath}`
                      : file.staged
                        ? file.worktreeStatus && file.worktreeStatus !== ' '
                          ? ' · staged + unstaged'
                          : ' · staged'
                        : ''}
                  </small>
                </span>
                <FileStatusBadge status={file.status} />
              </button>
            </div>
          );
        })}
        {!visible.length && (
          <p className="list-empty">
            {filter ? 'No files match your search.' : 'No changed files. A clean slate.'}
          </p>
        )}
      </div>
    </>
  );
}
