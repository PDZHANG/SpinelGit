import { invoke, isTauri } from '@tauri-apps/api/core';
import type {
  BranchOutcome,
  ChangedFile,
  CommitOutcome,
  GitGateway,
  HistoryPage,
  RepositorySnapshot,
  PullOutcome,
} from '../domain/git';
import { demoGateway } from './demo';

const desktopGateway: GitGateway = {
  mode: 'desktop',
  snapshot: (path) => invoke<RepositorySnapshot>('repository_snapshot', { path }),
  history: (root, head, offset) => invoke<HistoryPage>('history_page', { root, head, offset }),
  diff: (root, path, commit, scope = 'all') =>
    invoke<string>('file_diff', { root, path, commit: commit ?? null, scope }),
  commitFiles: (root, commit) => invoke<ChangedFile[]>('commit_files', { root, commit }),
  commit: (root, request, operationId) =>
    invoke<CommitOutcome>('create_commit', { root, request, operationId }),
  fetch: (root, remote, operationId) => invoke<void>('fetch_remote', { root, remote, operationId }),
  pull: (root, request, operationId) =>
    invoke<PullOutcome>('pull_remote', { root, request, operationId }),
  push: (root, remote, expectedHead, operationId) =>
    invoke<string>('push_remote', { root, remote, expectedHead, operationId }),
  cancel: (operationId) => invoke<boolean>('cancel_operation', { operationId }),
  configureIdentity: (root, name, email) =>
    invoke<void>('configure_identity', { root, name, email }),
  switchBranch: (root, request, operationId) =>
    invoke<BranchOutcome>('switch_branch', { root, request, operationId }),
  createBranch: (root, request, operationId) =>
    invoke<BranchOutcome>('create_branch', { root, request, operationId }),
};

export const git = isTauri() ? desktopGateway : demoGateway;

export async function chooseRepository(): Promise<string | null> {
  if (!isTauri()) return null;
  const { open } = await import('@tauri-apps/plugin-dialog');
  const result = await open({ directory: true, multiple: false, title: 'Open a Git repository' });
  return typeof result === 'string' ? result : null;
}
