import { useCallback, useRef, useState } from 'react';
import { git } from '../services/git';

export type OperationKind = 'commit' | 'fetch' | 'push' | 'pull' | 'branch' | 'identity';

export function useGitOperation() {
  const active = useRef<string | null>(null);
  const [task, setTask] = useState<{ kind: OperationKind; label: string } | null>(null);
  const [error, setError] = useState('');
  const [cancelling, setCancelling] = useState(false);
  async function run<T>(
    kind: OperationKind,
    label: string,
    action: (id: string) => Promise<T>,
  ): Promise<T> {
    if (active.current) throw new Error('Wait for the current operation to finish.');
    const id = crypto.randomUUID();
    active.current = id;
    setTask({ kind, label });
    setError('');
    setCancelling(false);
    try {
      return await action(id);
    } catch (reason) {
      setError(String(reason));
      throw reason;
    } finally {
      active.current = null;
      setTask(null);
      setCancelling(false);
    }
  }
  async function cancel() {
    if (!active.current) return;
    try {
      if (await git.cancel(active.current)) setCancelling(true);
    } catch (reason) {
      setError(String(reason));
    }
  }
  const isBusy = useCallback(() => active.current !== null, []);
  return {
    busy: !!task,
    kind: task?.kind,
    isBusy,
    label: task?.label ?? '',
    error,
    cancelling,
    run,
    cancel,
    dismissError: () => setError(''),
  };
}
