import { useEffect, useMemo, useState } from 'react';
import {
  AlignLeft,
  ChevronRight,
  Columns2,
  Copy,
  FileCode2,
  GitCompareArrows,
  LoaderCircle,
} from 'lucide-react';
import type { ChangedFile, DiffScope } from '../../domain/git';
import { diffStats, parseDiff, type DiffLine } from '../../lib/diff';
import { Badge, Button, EmptyState, IconButton } from '../ui';

function Syntax({ text }: { text: string }) {
  const tokens = text.split(
    /('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|\b(?:import|from|export|const|return|interface|function|if|false|true|undefined)\b|\/\/.*$)/g,
  );
  return (
    <>
      {tokens.map((token, index) => (
        <span
          key={index}
          className={
            /^['"]/.test(token)
              ? 'syntax-string'
              : token.startsWith('//')
                ? 'syntax-comment'
                : /^(import|from|export|const|return|interface|function|if|false|true|undefined)$/.test(
                      token,
                    )
                  ? 'syntax-keyword'
                  : undefined
          }
        >
          {token}
        </span>
      ))}
    </>
  );
}

function UnifiedLine({ line }: { line: DiffLine }) {
  if (line.kind === 'notice') return <div className="diff-notice">{line.content}</div>;
  if (line.kind === 'hunk')
    return (
      <div className="diff-hunk">
        <span>···</span>
        <code>{line.content}</code>
      </div>
    );
  return (
    <div className={`diff-line diff-line--${line.kind}`}>
      <span className="line-number">{line.oldNumber}</span>
      <span className="line-number">{line.newNumber}</span>
      <span className="line-marker">
        {line.kind === 'addition' ? '+' : line.kind === 'deletion' ? '−' : ' '}
      </span>
      <code>
        <Syntax text={line.content} />
      </code>
    </div>
  );
}

function SplitDiff({ lines }: { lines: DiffLine[] }) {
  const rows: { left?: DiffLine; right?: DiffLine; hunk?: string }[] = [];
  for (let index = 0; index < lines.length;) {
    const line = lines[index];
    if (line.kind === 'hunk' || line.kind === 'notice') {
      rows.push({ hunk: line.content });
      index++;
    } else if (line.kind === 'context') {
      rows.push({ left: line, right: line });
      index++;
    } else {
      const removed: DiffLine[] = [],
        added: DiffLine[] = [];
      while (index < lines.length && ['deletion', 'addition'].includes(lines[index].kind)) {
        (lines[index].kind === 'deletion' ? removed : added).push(lines[index++]);
      }
      for (let offset = 0; offset < Math.max(removed.length, added.length); offset++)
        rows.push({ left: removed[offset], right: added[offset] });
    }
  }
  return (
    <div className="split-diff">
      {rows.map((row, index) =>
        row.hunk ? (
          <div className="diff-hunk" key={index}>
            <code>{row.hunk}</code>
          </div>
        ) : (
          <div className="split-row" key={index}>
            {(['left', 'right'] as const).map((side) => (
              <div key={side} className={`split-cell diff-line--${row[side]?.kind ?? 'empty'}`}>
                <span className="line-number">
                  {side === 'left' ? row[side]?.oldNumber : row[side]?.newNumber}
                </span>
                <code>
                  <Syntax text={row[side]?.content ?? ''} />
                </code>
              </div>
            ))}
          </div>
        ),
      )}
    </div>
  );
}

export function DiffViewer({
  file,
  patch,
  loading,
  error,
  onNotice,
  scope,
  onScopeChange,
}: {
  file?: ChangedFile;
  patch: string;
  loading: boolean;
  error: string;
  onNotice: (message: string) => void;
  scope?: DiffScope;
  onScopeChange?: (scope: DiffScope) => void;
}) {
  const [layout, setLayout] = useState<'unified' | 'split'>('unified');
  const [limit, setLimit] = useState(2000);
  useEffect(() => {
    setLimit(2000);
  }, [file?.path, patch]);
  const lines = useMemo(() => parseDiff(patch), [patch]);
  const stats = useMemo(() => diffStats(lines), [lines]);
  const visibleLines = lines.slice(0, limit);
  const parts = file?.path.split('/') ?? [];
  const filename = parts.pop();
  if (!file)
    return (
      <section className="diff-viewer">
        <EmptyState icon={GitCompareArrows} title="A clear view of your work">
          <p>Select a file to explore its changes.</p>
        </EmptyState>
      </section>
    );
  return (
    <section className="diff-viewer" aria-label={`Changes to ${file.path}`}>
      <div className="diff-breadcrumb">
        <div
          className="diff-path"
          title={file.originalPath ? `${file.originalPath} → ${file.path}` : file.path}
        >
          <span>Changes</span>
          <ChevronRight size={13} />
          <span>{parts.join('/') || 'Repository'}</span>
          <ChevronRight size={13} />
          <strong>{filename}</strong>
        </div>
        {onScopeChange && (
          <select
            className="diff-scope-select"
            aria-label="Diff scope"
            value={scope}
            onChange={(event) => onScopeChange(event.target.value as DiffScope)}
          >
            <option value="all">All changes</option>
            <option value="staged">Staged changes</option>
            <option value="unstaged">Unstaged changes</option>
          </select>
        )}
      </div>
      <div className="diff-toolbar">
        <div className="diff-file-title">
          <FileCode2 size={18} strokeWidth={1.5} />
          <strong>{filename}</strong>
          <Badge>{file.status === 'untracked' ? 'New file' : file.status}</Badge>
        </div>
        <div className="diff-tools">
          <span className="diff-stat additions">+{stats.additions}</span>
          <span className="diff-stat deletions">−{stats.deletions}</span>
          <span className="toolbar-divider" />
          <div className="view-toggle" role="group" aria-label="Diff layout">
            <button
              aria-label="Unified diff"
              title="Unified diff"
              aria-pressed={layout === 'unified'}
              onClick={() => setLayout('unified')}
            >
              <AlignLeft size={15} />
            </button>
            <button
              aria-label="Split diff"
              title="Split diff"
              aria-pressed={layout === 'split'}
              onClick={() => setLayout('split')}
            >
              <Columns2 size={15} />
            </button>
          </div>
          <IconButton
            icon={Copy}
            label="Copy file path"
            onClick={() => {
              navigator.clipboard
                .writeText(file.path)
                .then(() => onNotice('File path copied.'))
                .catch(() => onNotice('Clipboard access is unavailable.'));
            }}
          />
        </div>
      </div>
      <div className="diff-body" tabIndex={0} aria-label="Scrollable diff" aria-busy={loading}>
        {loading ? (
          <div className="diff-loading">
            <LoaderCircle className="spinning" size={20} /> Loading changes…
          </div>
        ) : error ? (
          <div className="inline-error" role="alert">
            {error}
          </div>
        ) : lines.length ? (
          layout === 'unified' ? (
            visibleLines.map((line, index) => <UnifiedLine key={index} line={line} />)
          ) : (
            <SplitDiff lines={visibleLines} />
          )
        ) : (
          <EmptyState
            icon={FileCode2}
            title={patch.includes('Binary') ? 'Binary file' : 'No text preview'}
          >
            <p>{patch || 'This file has no displayable text changes.'}</p>
          </EmptyState>
        )}
        {lines.length > visibleLines.length && (
          <p className="list-empty">
            Showing {visibleLines.length.toLocaleString()} of {lines.length.toLocaleString()} lines.{' '}
            <Button onClick={() => setLimit((value) => value + 2000)}>Load more lines</Button>
          </p>
        )}
      </div>
      <div className="diff-footer">
        <span>
          <span className="legend-dot additions-dot" /> Additions{' '}
          <span className="legend-dot deletions-dot" /> Deletions
        </span>
        <span>
          UTF-8 <span className="footer-separator">·</span>{' '}
          {filename?.split('.').pop()?.toUpperCase()}
        </span>
      </div>
    </section>
  );
}
