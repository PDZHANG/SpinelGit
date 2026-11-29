import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Commit } from '../domain/git';
import { git } from '../services/git';

export function useHistory(
  root: string | undefined,
  head: string | null | undefined,
  active: boolean,
) {
  const identity = useMemo(() => ({ root, head }), [root, head]);
  const latest = useRef<typeof identity | null>(identity);
  latest.current = identity;
  const pending = useRef<typeof identity | null>(null);
  const [state, setState] = useState<{
    identity: typeof identity;
    commits: Commit[];
    nextOffset: number | null;
    loaded: boolean;
    loading: boolean;
    error: string;
  }>();
  const current = state?.identity === identity ? state : undefined;
  const nextOffset = current?.nextOffset ?? (current?.loaded ? null : 0);

  useEffect(() => {
    latest.current = identity;
    return () => {
      if (latest.current === identity) latest.current = null;
    };
  }, [identity]);

  const loadMore = useCallback(async () => {
    if (!root || !head || nextOffset === null || pending.current === identity) return;
    pending.current = identity;
    setState((previous) => ({
      identity,
      commits: previous?.identity === identity ? previous.commits : [],
      nextOffset,
      loaded: previous?.identity === identity && previous.loaded,
      loading: true,
      error: '',
    }));
    try {
      const page = await git.history(root, head, nextOffset);
      if (latest.current !== identity) return;
      setState((previous) => ({
        identity,
        commits: [...(previous?.identity === identity ? previous.commits : []), ...page.commits],
        nextOffset: page.nextOffset,
        loaded: true,
        loading: false,
        error: '',
      }));
    } catch (reason) {
      if (latest.current !== identity) return;
      setState((previous) => ({
        identity,
        commits: previous?.identity === identity ? previous.commits : [],
        nextOffset,
        loaded: previous?.identity === identity && previous.loaded,
        loading: false,
        error: String(reason),
      }));
    } finally {
      if (pending.current === identity) pending.current = null;
    }
  }, [root, head, identity, nextOffset]);

  useEffect(() => {
    if (active && !current?.loaded && !current?.error) void loadMore();
  }, [active, current?.loaded, current?.error, loadMore]);

  return {
    commits: current?.commits ?? [],
    loading: current?.loading ?? (!!head && active),
    error: current?.error ?? '',
    hasMore: !!head && nextOffset !== null,
    loadMore,
  };
}
