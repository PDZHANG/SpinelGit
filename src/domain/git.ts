export type FileStatus = 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflicted';

export interface ChangedFile {
  path: string;
  status: FileStatus;
  staged: boolean;
  originalPath?: string | null;
  indexStatus?: string;
  worktreeStatus?: string;
}

export type DiffScope = 'all' | 'staged' | 'unstaged';
export interface CommitRequest {
  paths: string[];
  summary: string;
  description: string;
  expectedState: string;
}
export interface CommitOutcome {
  id: string;
  summary: string;
  warning: string | null;
  confirmed: boolean;
}

export interface Commit {
  id: string;
  summary: string;
  author: string;
  timestamp: number;
}

export interface HistoryPage {
  commits: Commit[];
  nextOffset: number | null;
}

export interface Branch {
  name: string;
  reference: string;
  kind: 'local' | 'remote';
  current: boolean;
  head: string | null;
  upstream: string | null;
  worktreePath: string | null;
  localName: string | null;
}
export interface SwitchBranchRequest {
  reference: string;
  expectedHead: string;
  expectedState: string;
  carryChanges: boolean;
}
export interface CreateBranchRequest {
  name: string;
  startPoint: string;
  expectedHead: string;
  expectedState: string;
  carryChanges: boolean;
}
export interface BranchOutcome {
  branch: string;
  confirmed: boolean;
  warning: string | null;
}
export interface PullTarget {
  remote: string;
  branch: string;
  reference: string;
}
export interface PullRequest {
  expectedState: string;
  target: PullTarget;
}
export interface PullOutcome {
  status: 'updated' | 'up-to-date' | 'blocked' | 'unconfirmed';
  head: string | null;
  commits: number;
  message: string;
  details: string | null;
  reason: 'diverged' | 'local-changes' | 'git-error' | 'uncertain' | null;
}
export interface PushTarget {
  branch: string;
  published: boolean;
  ahead: number;
  behind: number;
}

export interface RepositorySnapshot {
  root: string;
  name: string;
  branch: string;
  branches: Branch[];
  files: ChangedFile[];
  upstream: string | null;
  pullTarget: PullTarget | null;
  pullUnavailableReason: string | null;
  ahead: number;
  behind: number;
  head: string | null;
  stateToken: string;
  operationState: string | null;
  authorName: string;
  authorEmail: string;
  remotes: { name: string; pushUrl: string; push: PushTarget | null }[];
}

export interface KnownRepository {
  root: string;
  name: string;
}

export interface GitGateway {
  readonly mode: 'desktop' | 'demo';
  readonly demoRepositories?: KnownRepository[];
  snapshot(path: string): Promise<RepositorySnapshot>;
  history(root: string, head: string, offset: number): Promise<HistoryPage>;
  diff(root: string, path: string, commit?: string, scope?: DiffScope): Promise<string>;
  commitFiles(root: string, commit: string): Promise<ChangedFile[]>;
  commit(root: string, request: CommitRequest, operationId: string): Promise<CommitOutcome>;
  fetch(root: string, remote: string, operationId: string): Promise<void>;
  pull(root: string, request: PullRequest, operationId: string): Promise<PullOutcome>;
  push(root: string, remote: string, expectedHead: string, operationId: string): Promise<string>;
  cancel(operationId: string): Promise<boolean>;
  configureIdentity(root: string, name: string, email: string): Promise<void>;
  switchBranch(
    root: string,
    request: SwitchBranchRequest,
    operationId: string,
  ): Promise<BranchOutcome>;
  createBranch(
    root: string,
    request: CreateBranchRequest,
    operationId: string,
  ): Promise<BranchOutcome>;
}
