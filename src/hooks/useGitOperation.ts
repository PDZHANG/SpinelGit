import { useRef, useState } from 'react';
import { git } from '../services/git';

export function useGitOperation() {
  const active = useRef<string | null>(null);
  const [label, setLabel] = useState('');
  const [error, setError] = useState('');
  const [cancelling, setCancelling] = useState(false);
  async function run<T>(label: string, action: (id: string) => Promise<T>): Promise<T> {
    if (active.current) throw new Error('Wait for the current operation to finish.');
    const id = crypto.randomUUID();
    active.current = id;
    setLabel(label);
    setError('');
    setCancelling(false);
    try {
      return await action(id);
    } catch (reason) {
      setError(String(reason));
      throw reason;
    } finally {
      active.current = null;
      setLabel('');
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
  return {
    busy: !!label,
    isBusy: () => active.current !== null,
    label,
    error,
    cancelling,
    run,
    cancel,
    dismissError: () => setError(''),
  };
}
