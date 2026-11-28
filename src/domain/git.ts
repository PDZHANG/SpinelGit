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

export interface RepositorySnapshot {
  root: string;
  name: string;
  branch: string;
  branches: Branch[];
  files: ChangedFile[];
  commits: Commit[];
  upstream: string | null;
  ahead: number;
  behind: number;
  head: string | null;
  stateToken: string;
  operationState: string | null;
  authorName: string;
  authorEmail: string;
  remotes: { name: string; pushUrl: string }[];
}

export interface GitGateway {
  readonly mode: 'desktop' | 'demo';
  snapshot(path: string): Promise<RepositorySnapshot>;
  diff(root: string, path: string, commit?: string, scope?: DiffScope): Promise<string>;
  commitFiles(root: string, commit: string): Promise<ChangedFile[]>;
  commit(root: string, request: CommitRequest, operationId: string): Promise<CommitOutcome>;
  fetch(root: string, remote: string, operationId: string): Promise<void>;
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
