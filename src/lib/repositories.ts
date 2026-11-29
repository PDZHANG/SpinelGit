import type { KnownRepository } from '../domain/git';

export const MAX_RECENT_REPOSITORIES = 100;
export const repositoryStorageKey = (demo: boolean) =>
  demo ? 'spinel.demo.repositories' : 'spinel.repositories';
export const lastRepositoryStorageKey = (demo: boolean) =>
  demo ? 'spinel.demo.repository' : 'spinel.repository';

export function repositoryName(root: string) {
  return root.replace(/\/+$/, '').split('/').pop() || root;
}

export function parseRepositories(raw: string | null): KnownRepository[] {
  try {
    const value: unknown = JSON.parse(raw ?? 'null');
    if (
      !value ||
      typeof value !== 'object' ||
      !('version' in value) ||
      value.version !== 1 ||
      !('repositories' in value) ||
      !Array.isArray(value.repositories)
    )
      return [];
    const result: KnownRepository[] = [];
    const roots = new Set<string>();
    for (const entry of value.repositories) {
      if (
        !entry ||
        typeof entry !== 'object' ||
        typeof entry.root !== 'string' ||
        typeof entry.name !== 'string' ||
        !entry.root ||
        entry.root.includes('\0') ||
        !entry.name ||
        roots.has(entry.root)
      )
        continue;
      roots.add(entry.root);
      result.push({ root: entry.root, name: entry.name });
      if (result.length === MAX_RECENT_REPOSITORIES) break;
    }
    return result;
  } catch {
    return [];
  }
}

export function rememberRepository(
  repositories: KnownRepository[],
  entry: KnownRepository,
  requestedRoot = entry.root,
) {
  return [
    entry,
    ...repositories.filter((item) => item.root !== entry.root && item.root !== requestedRoot),
  ].slice(0, MAX_RECENT_REPOSITORIES);
}
