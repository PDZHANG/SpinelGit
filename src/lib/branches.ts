import type { Branch } from '../domain/git';

export function branchNameError(name: string, branches: Branch[]): string {
  if (!name) return 'Enter a name for your branch.';
  if (
    name === 'HEAD' ||
    name === '@' ||
    name.startsWith('-') ||
    /[\x00-\x20\x7f~^:?*\[\\]/.test(name) ||
    name.includes('..') ||
    name.includes('@{') ||
    name
      .split('/')
      .some((part) => !part || part.startsWith('.') || part.endsWith('.') || part.endsWith('.lock'))
  )
    return 'Use a name like feature/my-change, without spaces or Git special characters.';
  if (branches.some((branch) => branch.kind === 'local' && branch.name === name))
    return 'A local branch with this name already exists.';
  return '';
}

export function branchUnavailable(branch: Branch, branches: Branch[]): string {
  if (branch.current) return 'Current branch';
  if (branch.kind === 'local' && branch.worktreePath)
    return `Checked out in another worktree: ${branch.worktreePath}`;
  if (!branch.head) return 'Create the first commit before switching to this branch.';
  if (branch.kind === 'remote') {
    if (!branch.localName)
      return 'This branch has no configured remote. Fetch a configured remote first.';
    if (branches.some((local) => local.kind === 'local' && local.name === branch.localName))
      return `Local branch ${branch.localName} already exists. Choose it above, or create a differently named branch from this remote branch.`;
  }
  return '';
}
