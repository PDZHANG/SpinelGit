import type { Commit, GitGateway, RepositorySnapshot } from '../domain/git';

export const demoCommits: Commit[] = [
  {
    id: 'd4e8f2a12bcae159574a2c2ba0d1c62b988abbcc',
    summary: 'Add a little more room to breathe',
    author: 'Alex Chen',
    timestamp: 1795919400,
  },
  {
    id: 'a72c09e12bcae159574a2c2ba0d1c62b988abbcc',
    summary: 'Introduce shared design tokens',
    author: 'Alex Chen',
    timestamp: 1795915800,
  },
  {
    id: 'b31f6d412bcae159574a2c2ba0d1c62b988abbcc',
    summary: 'Build the repository workspace',
    author: 'Sam Rivera',
    timestamp: 1795840200,
  },
  {
    id: 'e82a03112bcae159574a2c2ba0d1c62b988abbcc',
    summary: 'Set up the Tauri application',
    author: 'Alex Chen',
    timestamp: 1795753800,
  },
];

export const demoRepository: RepositorySnapshot = {
  root: '~/Projects/spinel-git',
  name: 'spinel-git',
  branch: 'feature/workspace',
  branches: [
    'feature/workspace',
    'main',
    'develop',
    'origin/feature/branch-picker',
    'origin/main',
  ].map((name) => ({
    name,
    reference: `${name.startsWith('origin/') ? 'refs/remotes/' : 'refs/heads/'}${name}`,
    kind: name.startsWith('origin/') ? ('remote' as const) : ('local' as const),
    current: name === 'feature/workspace',
    head: 'd4e8f2a12bcae159574a2c2ba0d1c62b988abbcc',
    upstream: name === 'feature/workspace' ? 'origin/feature/workspace' : null,
    worktreePath: null,
    localName: name.replace(/^origin\//, ''),
  })),
  files: [
    { path: 'src/components/RepositoryList.tsx', status: 'modified', staged: false },
    { path: 'src/components/BranchPicker.tsx', status: 'modified', staged: false },
    { path: 'src/styles/tokens.css', status: 'modified', staged: false },
    { path: 'src/hooks/useRepository.ts', status: 'added', staged: false },
    { path: 'src/lib/git.ts', status: 'modified', staged: false },
    { path: 'src/assets/logo-old.svg', status: 'deleted', staged: false },
    { path: 'README.md', status: 'modified', staged: false },
  ],
  upstream: 'origin/feature/workspace',
  pullTarget: {
    remote: 'origin',
    branch: 'refs/heads/feature/workspace',
    reference: 'refs/remotes/origin/feature/workspace',
  },
  pullUnavailableReason: null,
  ahead: 2,
  behind: 1,
  head: 'd4e8f2a12bcae159574a2c2ba0d1c62b988abbcc',
  stateToken: 'demo',
  operationState: null,
  authorName: 'Demo author',
  authorEmail: 'demo@example.invalid',
  remotes: [
    {
      name: 'origin',
      pushUrl: 'https://github.com/example/spinel-git.git',
      push: { branch: 'refs/heads/feature/workspace', published: true, ahead: 2, behind: 1 },
    },
  ],
};

const repositoryPatch = `diff --git a/src/components/RepositoryList.tsx b/src/components/RepositoryList.tsx
--- a/src/components/RepositoryList.tsx
+++ b/src/components/RepositoryList.tsx
@@ -1,21 +1,36 @@
 import { useState } from 'react';
 import { FolderGit2, Search } from 'lucide-react';
+import { EmptyState } from './ui/EmptyState';
+import { RepositoryItem } from './RepositoryItem';
 
 interface RepositoryListProps {
   repositories: Repository[];
   onSelect: (repository: Repository) => void;
+  activeId?: string;
 }
 
 export function RepositoryList({
   repositories,
   onSelect,
+  activeId,
 }: RepositoryListProps) {
   const [query, setQuery] = useState('');
-  const items = repositories;
+  const items = repositories.filter(repository =>
+    repository.name.toLowerCase().includes(query.toLowerCase())
+  );
 
   return (
-    <div className="repository-list">
-      {items.map(repo => <div>{repo.name}</div>)}
+    <section className="repository-list" aria-label="Repositories">
+      <SearchField value={query} onChange={setQuery} />
+      {items.length === 0 && <EmptyState title="No repositories found" />}
+      {items.map(repository => (
+        <RepositoryItem
+          key={repository.id}
+          repository={repository}
+          active={repository.id === activeId}
+          onSelect={() => onSelect(repository)}
+        />
+      ))}
     </section>
   );
 }
`;

const patches: Record<string, string> = {
  'src/components/RepositoryList.tsx': repositoryPatch,
  'src/styles/tokens.css':
    '@@ -1,5 +1,8 @@\n :root {\n-  --accent: #5653d8;\n+  --accent: #7464d8;\n+  --accent-subtle: #f0edfc;\n+  --surface: #ffffff;\n+  --border: #e8e9ef;\n   --radius: 8px;\n }\n',
  'README.md':
    '@@ -1,3 +1,5 @@\n # SpinelGit\n \n-A Git client.\n+A lighter home for your Git workflow.\n+\n+Built with Tauri, React, and a little attention to detail.\n',
};

const demoSnapshots: RepositorySnapshot[] = [
  demoRepository,
  {
    ...structuredClone(demoRepository),
    root: '~/Projects/design-kit',
    name: 'design-kit',
    branch: 'main',
    branches: demoRepository.branches.map((branch) => ({
      ...branch,
      current: branch.name === 'main',
    })),
    upstream: 'origin/main',
    pullTarget: {
      remote: 'origin',
      branch: 'refs/heads/main',
      reference: 'refs/remotes/origin/main',
    },
    authorName: 'Sam Rivera',
    authorEmail: 'sam@example.invalid',
    files: [
      { path: 'src/styles/tokens.css', status: 'modified', staged: false },
      { path: 'README.md', status: 'modified', staged: false },
    ],
  },
];

export const demoGateway: GitGateway = {
  mode: 'demo',
  demoRepositories: demoSnapshots.map(({ root, name }) => ({ root, name })),
  async history(_root, _head, offset) {
    const commits = demoCommits.slice(offset, offset + 60);
    return {
      commits: structuredClone(commits),
      nextOffset: offset + 60 < demoCommits.length ? offset + 60 : null,
    };
  },
  async snapshot(path) {
    const repository =
      demoSnapshots.find((entry) => entry.root === path) ??
      (path === 'demo' ? demoRepository : undefined);
    if (!repository)
      throw new Error(
        'This repository is not part of the browser demo. Open the desktop app for local repositories.',
      );
    return structuredClone(repository);
  },
  async diff(_root, path) {
    return (
      patches[path] ??
      (path.endsWith('.svg')
        ? '@@ -1 +0,0 @@\n-<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" />\n'
        : `@@ -1,3 +1,5 @@\n // ${path}\n-export const ready = false;\n+export const ready = true;\n+\n+// A more thoughtful workspace, one change at a time.\n`)
    );
  },
  async commitFiles(root) {
    return structuredClone(
      (demoSnapshots.find((entry) => entry.root === root) ?? demoRepository).files.slice(0, 3),
    );
  },
  async commit() {
    throw new Error('Demo mode does not create real commits.');
  },
  async fetch() {
    throw new Error('Demo mode does not access remotes.');
  },
  async push() {
    throw new Error('Demo mode does not push commits.');
  },
  async pull() {
    throw new Error('Demo mode does not pull commits.');
  },
  async cancel() {
    return false;
  },
  async configureIdentity() {
    throw new Error('Open the desktop app to configure a repository identity.');
  },
  async switchBranch() {
    throw new Error('Demo mode does not switch real branches.');
  },
  async createBranch() {
    throw new Error('Demo mode does not create real branches.');
  },
};
