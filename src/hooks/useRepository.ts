import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangedFile, DiffScope, RepositorySnapshot } from '../domain/git';
import { git } from '../services/git';

function storedPath() {
  try {
    return localStorage.getItem('spinel.repository') ?? '';
  } catch {
    return '';
  }
}

export function useRepository() {
  const [path, setPath] = useState(git.mode === 'demo' ? 'demo' : storedPath);
  const [repository, setRepository] = useState<RepositorySnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const generation = useRef(0);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    if (!path) return;
    const current = ++generation.current;
    setLoading(true);
    setError('');
    git
      .snapshot(path)
      .then((next) => {
        if (current !== generation.current) return;
        setRepository(next);
        if (git.mode === 'desktop') {
          try {
            localStorage.setItem('spinel.repository', next.root);
          } catch {
            /* Storage may be unavailable. */
          }
        }
      })
      .catch((reason) => {
        if (current === generation.current) setError(String(reason));
      })
      .finally(() => {
        if (current === generation.current) setLoading(false);
      });
    return () => {
      generation.current++;
    };
  }, [path, revision]);

  useEffect(() => {
    // Window managers can emit focus while moving/resizing a window. Only a real
    // hidden → visible transition should trigger an automatic repository refresh.
    let wasHidden = document.visibilityState === 'hidden';
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') wasHidden = true;
      else if (wasHidden) {
        wasHidden = false;
        if (path && git.mode === 'desktop') refresh();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [path, refresh]);

  const open = useCallback(
    (next: string) => {
      setRepository(null);
      setPath(next);
      refresh();
    },
    [refresh],
  );
  return { repository, loading, error, open, refresh };
}

export function useFileDiff(
  root: string | undefined,
  file: string | undefined,
  commit?: string,
  revision?: unknown,
  scope: DiffScope = 'all',
) {
  const [patch, setPatch] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setPatch('');
    setError('');
    if (!root || !file) {
      setLoading(false);
      return;
    }
    setLoading(true);
    git
      .diff(root, file, commit, scope)
      .then((value) => {
        if (!cancelled) setPatch(value);
      })
      .catch((reason) => {
        if (!cancelled) setError(String(reason));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [root, file, commit, revision, scope]);
  return { patch, error, loading };
}

export function useCommitFiles(root: string | undefined, commit: string | undefined) {
  const [result, setResult] = useState<{ root: string; commit: string; files: ChangedFile[] }>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setResult(undefined);
    setError('');
    if (!root || !commit) {
      setLoading(false);
      return;
    }
    setLoading(true);
    git
      .commitFiles(root, commit)
      .then((value) => {
        if (!cancelled) setResult({ root, commit, files: value });
      })
      .catch((reason) => {
        if (!cancelled) setError(String(reason));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [root, commit]);
  const files = result?.root === root && result?.commit === commit ? (result?.files ?? []) : [];
  return { files, error, loading };
}
