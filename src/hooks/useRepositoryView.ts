import { useEffect, useRef, useState, type SetStateAction } from 'react';
import type { ChangedFile, DiffScope } from '../domain/git';
import { MAX_RECENT_REPOSITORIES } from '../lib/repositories';

interface RepositoryView {
  tab: 'changes' | 'history';
  selectedFile: string | undefined;
  selectedCommit: string | undefined;
  checked: Set<string>;
  filter: string;
  scope: DiffScope;
}
function createView(files: ChangedFile[]): RepositoryView {
  return {
    tab: 'changes',
    selectedFile: undefined,
    selectedCommit: undefined,
    checked: new Set(files.map((file) => file.path)),
    filter: '',
    scope: 'all',
  };
}

export function useRepositoryView(root: string | undefined, files: ChangedFile[] | undefined) {
  const views = useRef(new Map<string, RepositoryView>());
  const [, render] = useState(0);
  function remember(key: string, view: RepositoryView) {
    views.current.delete(key);
    views.current.set(key, view);
    if (views.current.size > MAX_RECENT_REPOSITORIES) {
      const oldest = views.current.keys().next().value;
      if (oldest) views.current.delete(oldest);
    }
  }
  const saved = root ? views.current.get(root) : undefined;
  const view = saved ?? createView(files ?? []);
  const known = new Set(files?.map((file) => file.path));
  const checked = new Set([...view.checked].filter((path) => known.has(path)));

  useEffect(() => {
    if (!root) return;
    const previous = views.current.get(root);
    if (!previous) {
      remember(root, createView(files ?? []));
      return;
    }
    const paths = new Set(files?.map((file) => file.path));
    const checked = new Set([...previous.checked].filter((path) => paths.has(path)));
    if (checked.size !== previous.checked.size) {
      remember(root, { ...previous, checked });
      render((value) => value + 1);
    }
  }, [root, files]);

  function setter<K extends keyof RepositoryView>(key: K) {
    return (action: SetStateAction<RepositoryView[K]>) => {
      if (!root) return;
      const previous = views.current.get(root) ?? createView(files ?? []);
      const value =
        typeof action === 'function'
          ? (action as (value: RepositoryView[K]) => RepositoryView[K])(previous[key])
          : action;
      if (previous[key] === value) return;
      remember(root, { ...previous, [key]: value });
      render((value) => value + 1);
    };
  }
  return {
    ...view,
    checked,
    setTab: setter('tab'),
    setSelectedFile: setter('selectedFile'),
    setSelectedCommit: setter('selectedCommit'),
    setChecked: setter('checked'),
    setFilter: setter('filter'),
    setScope: setter('scope'),
  };
}
