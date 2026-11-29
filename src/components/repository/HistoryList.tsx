import { useLayoutEffect, useRef, useState } from 'react';
import { GitCommitHorizontal } from 'lucide-react';
import type { Commit } from '../../domain/git';
import { Button } from '../ui';

const ROW_HEIGHT = 58;
const OVERSCAN = 4;

export function HistoryList({
  commits,
  selected,
  onSelect,
  loading,
  error,
  hasMore,
  onLoadMore,
}: {
  commits: Commit[];
  selected: string | undefined;
  onSelect: (id: string) => void;
  loading: boolean;
  error: string;
  hasMore: boolean;
  onLoadMore: () => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(232);
  useLayoutEffect(() => {
    const node = viewport.current;
    if (!node) return;
    const selectedIndex = commits.findIndex((commit) => commit.id === selected);
    if (selectedIndex > 0) {
      node.scrollTop = selectedIndex * ROW_HEIGHT;
      setScrollTop(node.scrollTop);
    }
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setHeight(node.clientHeight));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const end = Math.min(commits.length, Math.ceil((scrollTop + height) / ROW_HEIGHT) + OVERSCAN);
  function selectIndex(index: number) {
    const next = Math.max(0, Math.min(index, commits.length - 1));
    const commit = commits[next];
    if (!commit) return;
    onSelect(commit.id);
    const node = viewport.current;
    if (node) {
      const top = next * ROW_HEIGHT;
      if (top < node.scrollTop) node.scrollTop = top;
      else if (top + ROW_HEIGHT > node.scrollTop + node.clientHeight)
        node.scrollTop = top + ROW_HEIGHT - node.clientHeight;
      setScrollTop(node.scrollTop);
    }
  }
  return (
    <>
      <div
        ref={viewport}
        className="commit-list"
        role="listbox"
        aria-label="Commit history"
        tabIndex={0}
        aria-busy={loading}
        aria-activedescendant={
          commits.slice(start, end).some((commit) => commit.id === selected)
            ? `commit-${selected}`
            : undefined
        }
        onScroll={(event) => {
          const node = event.currentTarget;
          setScrollTop(node.scrollTop);
          if (
            node.scrollHeight - node.scrollTop - node.clientHeight < ROW_HEIGHT * 2 &&
            hasMore &&
            !loading &&
            !error
          )
            onLoadMore();
        }}
        onKeyDown={(event) => {
          const index = commits.findIndex((commit) => commit.id === selected);
          if (
            event.key === 'ArrowDown' ||
            event.key === 'ArrowUp' ||
            event.key === 'Home' ||
            event.key === 'End'
          ) {
            event.preventDefault();
            selectIndex(
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? commits.length - 1
                  : index + (event.key === 'ArrowDown' ? 1 : -1),
            );
          }
        }}
      >
        <div style={{ height: commits.length * ROW_HEIGHT, position: 'relative' }}>
          {commits.slice(start, end).map((commit, index) => (
            <div
              key={commit.id}
              id={`commit-${commit.id}`}
              role="option"
              aria-label={`${commit.summary}, ${commit.author}, ${commit.id.slice(0, 7)}`}
              aria-selected={commit.id === selected}
              aria-setsize={hasMore ? -1 : commits.length}
              aria-posinset={start + index + 1}
              className={`commit-item ${commit.id === selected ? 'is-active' : ''}`}
              style={{
                position: 'absolute',
                top: (start + index) * ROW_HEIGHT,
                height: ROW_HEIGHT,
              }}
              onClick={() => {
                onSelect(commit.id);
                viewport.current?.focus();
              }}
            >
              <span className="commit-timeline">
                <GitCommitHorizontal size={17} />
              </span>
              <span>
                <strong title={commit.summary}>{commit.summary}</strong>
                <small title={commit.author}>
                  {commit.author} <span>· {commit.id.slice(0, 7)}</span>
                </small>
              </span>
            </div>
          ))}
        </div>
        {!commits.length && !loading && !error && (
          <p className="list-empty">Your first commit starts the story.</p>
        )}
      </div>
      <div className="history-page-status">
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        {loading ? (
          <span role="status">Loading history…</span>
        ) : hasMore || error ? (
          <Button variant="ghost" onClick={onLoadMore}>
            {error ? 'Retry history' : 'Load older commits'}
          </Button>
        ) : commits.length > 0 ? (
          <span>End of history</span>
        ) : null}
      </div>
    </>
  );
}
