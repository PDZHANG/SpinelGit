import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangedFile, DiffScope, KnownRepository, RepositorySnapshot } from '../domain/git';
import { git } from '../services/git';
import { watchWindowFocus } from '../services/windowFocus';
import {
  MAX_RECENT_REPOSITORIES,
  lastRepositoryStorageKey,
  parseRepositories,
  rememberRepository,
  repositoryName,
  repositoryStorageKey,
} from '../lib/repositories';

const storageWarning =
  'The repository list could not be saved. It will remain available until the app closes.';

function initialWorkspace() {
  const demo = git.mode === 'demo';
  try {
    const repositories = parseRepositories(localStorage.getItem(repositoryStorageKey(demo)));
    const last = localStorage.getItem(lastRepositoryStorageKey(demo)) ?? '';
    if (last && !last.includes('\0') && !repositories.some((entry) => entry.root === last))
      repositories.unshift({ root: last, name: repositoryName(last) });
    const list = repositories.length
      ? repositories.slice(0, MAX_RECENT_REPOSITORIES)
      : demo
        ? (git.demoRepositories ?? [])
        : [];
    return { repositories: list, path: last || list[0]?.root || '', warning: '' };
  } catch {
    const list = demo ? (git.demoRepositories ?? []) : [];
    return { repositories: list, path: list[0]?.root ?? '', warning: storageWarning };
  }
}

export const ACTIVATION_REFRESH_DELAY = 300;
const notBusy = () => false;

export function useRepository({
  busy = false,
  isBusy = notBusy,
}: { busy?: boolean; isBusy?: () => boolean } = {}) {
  const [initial] = useState(initialWorkspace);
  const [repositories, setRepositories] = useState(initial.repositories);
  const catalog = useRef(initial.repositories);
  const [repository, setRepository] = useState<RepositorySnapshot | null>(null);
  const active = useRef<RepositorySnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [requestedRoot, setRequestedRoot] = useState(initial.path);
  const [failure, setFailure] = useState<{ root: string; message: string } | null>(null);
  const failed = useRef<typeof failure>(null);
  const [unavailable, setUnavailable] = useState<Record<string, string>>({});
  const [persistenceWarning, setPersistenceWarning] = useState(initial.warning);
  const generation = useRef(0);
  const pendingRoot = useRef<string | null>(null);
  const autoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const autoQueued = useRef(false);
  const foreground = useRef(true);
  const clearAutoRefresh = useCallback(() => {
    clearTimeout(autoTimer.current);
    autoTimer.current = undefined;
    autoQueued.current = false;
  }, []);

  const saveCatalog = useCallback((next: KnownRepository[], last: string) => {
    catalog.current = next;
    setRepositories(next);
    try {
      const demo = git.mode === 'demo';
      localStorage.setItem(
        repositoryStorageKey(demo),
        JSON.stringify({ version: 1, repositories: next }),
      );
      if (last) localStorage.setItem(lastRepositoryStorageKey(demo), last);
      else localStorage.removeItem(lastRepositoryStorageKey(demo));
      setPersistenceWarning('');
    } catch {
      setPersistenceWarning(storageWarning);
    }
  }, []);

  const load = useCallback(
    async (path: string, background = false) => {
      if (!path) return;
      clearAutoRefresh();
      const current = ++generation.current;
      pendingRoot.current = path;
      setRequestedRoot(path);
      setLoading(!background);
      failed.current = null;
      setFailure(null);
      try {
        const next = await git.snapshot(path);
        if (current !== generation.current || (background && isBusy())) return;
        active.current = next;
        setRepository(next);
        setUnavailable((previous) => {
          const nextStatus = { ...previous };
          delete nextStatus[path];
          delete nextStatus[next.root];
          return nextStatus;
        });
        saveCatalog(
          rememberRepository(catalog.current, { root: next.root, name: next.name }, path),
          next.root,
        );
      } catch (reason) {
        if (current !== generation.current || (background && isBusy())) return;
        const issue = { root: path, message: String(reason) };
        failed.current = issue;
        setFailure(issue);
        setUnavailable((previous) => ({ ...previous, [path]: issue.message }));
      } finally {
        if (current === generation.current) {
          pendingRoot.current = null;
          setLoading(false);
        }
      }
    },
    [saveCatalog, clearAutoRefresh, isBusy],
  );

  useEffect(() => {
    if (initial.path) void load(initial.path);
    return () => {
      generation.current++;
    };
  }, [initial.path, load]);

  const refresh = useCallback(() => {
    const root = active.current?.root || failed.current?.root;
    if (root) void load(root);
  }, [load]);
  const retry = useCallback(() => {
    const root = failed.current?.root || active.current?.root;
    if (root) void load(root);
  }, [load]);
  const open = useCallback(
    (path: string) => {
      void load(path);
    },
    [load],
  );
  const forget = useCallback(
    (root: string) => {
      clearAutoRefresh();
      const next = catalog.current.filter((entry) => entry.root !== root);
      const removingActive = active.current?.root === root;
      const removingAttempt = failed.current?.root === root || pendingRoot.current === root;
      saveCatalog(
        next,
        removingActive ? (next[0]?.root ?? '') : (active.current?.root ?? next[0]?.root ?? ''),
      );
      setUnavailable((previous) => {
        const copy = { ...previous };
        delete copy[root];
        return copy;
      });
      if (removingActive || removingAttempt) {
        generation.current++;
        pendingRoot.current = null;
        setFailure(null);
        failed.current = null;
        setLoading(false);
        if (removingActive) {
          active.current = null;
          setRepository(null);
          if (next[0]) void load(next[0].root);
          else setRequestedRoot('');
        }
      }
    },
    [load, saveCatalog, clearAutoRefresh],
  );

  const queueAutoRefresh = useCallback(() => {
    if (git.mode !== 'desktop' || !active.current) return;
    clearTimeout(autoTimer.current);
    autoQueued.current = true;
    autoTimer.current = setTimeout(() => {
      autoTimer.current = undefined;
      if (!foreground.current || document.visibilityState === 'hidden') {
        autoQueued.current = false;
        return;
      }
      // Keep a queued activation through writes. Their normal completion refresh
      // clears it; operations without a completion refresh flush it when idle.
      if (isBusy()) return;
      autoQueued.current = false;
      if (active.current && !pendingRoot.current) void load(active.current.root, true);
    }, ACTIVATION_REFRESH_DELAY);
  }, [load, isBusy]);

  useEffect(() => {
    if (git.mode !== 'desktop') return;
    const stop = watchWindowFocus((focused) => {
      foreground.current = focused;
      if (focused) queueAutoRefresh();
      else clearAutoRefresh();
    });
    let wasHidden = document.visibilityState === 'hidden';
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        wasHidden = true;
        clearAutoRefresh();
      } else if (wasHidden) {
        wasHidden = false;
        foreground.current = true;
        queueAutoRefresh();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      clearAutoRefresh();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [queueAutoRefresh, clearAutoRefresh]);

  useEffect(() => {
    if (!busy && autoQueued.current) queueAutoRefresh();
  }, [busy, queueAutoRefresh]);

  return {
    repository,
    repositories,
    loading,
    requestedRoot,
    error: failure?.message ?? '',
    failedRoot: failure?.root,
    unavailable,
    persistenceWarning,
    open,
    forget,
    refresh,
    retry,
  };
}

export function useFileDiff(
  root: string | undefined,
  file: string | undefined,
  commit?: string,
  revision?: unknown,
  scope: DiffScope = 'all',
) {
  const identity = useMemo(
    () => ({ root, file, commit, revision, scope }),
    [root, file, commit, revision, scope],
  );
  const [result, setResult] = useState<{
    identity: typeof identity;
    patch: string;
    error: string;
    loading: boolean;
  }>();
  useEffect(() => {
    let cancelled = false;
    if (!root || !file) return;
    setResult({ identity, patch: '', error: '', loading: true });
    git
      .diff(root, file, commit, scope)
      .then((patch) => {
        if (!cancelled) setResult({ identity, patch, error: '', loading: false });
      })
      .catch((reason) => {
        if (!cancelled) setResult({ identity, patch: '', error: String(reason), loading: false });
      });
    return () => {
      cancelled = true;
    };
  }, [root, file, commit, identity, scope]);
  const current = result?.identity === identity ? result : undefined;
  return {
    patch: current?.patch ?? '',
    error: current?.error ?? '',
    loading: current?.loading ?? (!!root && !!file),
  };
}

export function useCommitFiles(root: string | undefined, commit: string | undefined) {
  const identity = useMemo(() => ({ root, commit }), [root, commit]);
  const [result, setResult] = useState<{
    identity: typeof identity;
    files: ChangedFile[];
    error: string;
    loading: boolean;
  }>();
  useEffect(() => {
    let cancelled = false;
    if (!root || !commit) return;
    setResult({ identity, files: [], error: '', loading: true });
    git
      .commitFiles(root, commit)
      .then((files) => {
        if (!cancelled) setResult({ identity, files, error: '', loading: false });
      })
      .catch((reason) => {
        if (!cancelled) setResult({ identity, files: [], error: String(reason), loading: false });
      });
    return () => {
      cancelled = true;
    };
  }, [root, commit, identity]);
  const current = result?.identity === identity ? result : undefined;
  return {
    files: current?.files ?? [],
    error: current?.error ?? '',
    loading: current?.loading ?? (!!root && !!commit),
  };
}
