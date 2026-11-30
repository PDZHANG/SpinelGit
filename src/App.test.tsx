import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Commit, HistoryPage, RepositorySnapshot } from './domain/git';
import App from './App';
import { HistoryList } from './components/repository/HistoryList';

const gateway = vi.hoisted(() => ({
  mode: 'desktop' as const,
  snapshot: vi.fn(),
  history: vi.fn(),
  diff: vi.fn(),
  commitFiles: vi.fn(),
  commit: vi.fn(),
  fetch: vi.fn(),
  push: vi.fn(),
  pull: vi.fn(),
  cancel: vi.fn(),
  configureIdentity: vi.fn(),
  switchBranch: vi.fn(),
  createBranch: vi.fn(),
}));
vi.mock('./services/git', () => ({ git: gateway, chooseRepository: vi.fn() }));
const initial: RepositorySnapshot = {
  root: '/tmp/spinel-ui-test',
  name: 'test-repository',
  branch: 'main',
  branches: [
    {
      name: 'main',
      reference: 'refs/heads/main',
      kind: 'local',
      current: true,
      head: 'a'.repeat(40),
      upstream: null,
      worktreePath: '/tmp/spinel-ui-test',
      localName: 'main',
    },
  ],
  files: [
    {
      path: 'selected.ts',
      status: 'modified',
      staged: true,
      indexStatus: 'M',
      worktreeStatus: 'M',
    },
    {
      path: 'leave-staged.ts',
      status: 'modified',
      staged: true,
      indexStatus: 'M',
      worktreeStatus: ' ',
    },
  ],
  upstream: null,
  pullTarget: null,
  pullUnavailableReason: 'No upstream configured. Publish this branch before pulling.',
  ahead: 0,
  behind: 0,
  head: 'a'.repeat(40),
  stateToken: 'reviewed-state',
  operationState: null,
  authorName: 'Test Author',
  authorEmail: 'test@example.invalid',
  remotes: [
    {
      name: 'origin',
      pushUrl: '/tmp/test-remote.git',
      push: { branch: 'refs/heads/main', published: false, ahead: 0, behind: 0 },
    },
  ],
};
async function workspace() {
  const app = render(<App />);
  await screen.findByText('2 changed files');
  return app;
}
beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  localStorage.setItem('spinel.repository', initial.root);
  gateway.snapshot.mockResolvedValue(structuredClone(initial));
  gateway.history.mockResolvedValue({ commits: [], nextOffset: null });
  gateway.diff.mockResolvedValue('@@ -1 +1 @@\n-old\n+new\n');
  gateway.commitFiles.mockResolvedValue([]);
});

describe('real repository commit workflow', () => {
  it('submits only selected files with the reviewed state, then clears the confirmed draft', async () => {
    await workspace();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include leave-staged.ts in commit' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Commit summary' }), {
      target: { value: 'feat: real commit' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Commit description' }), {
      target: { value: 'Keep the other file staged.' },
    });
    gateway.commit.mockResolvedValue({
      id: 'b'.repeat(40),
      summary: 'feat: real commit',
      warning: null,
      confirmed: true,
    });
    gateway.snapshot.mockResolvedValue({
      ...initial,
      head: 'b'.repeat(40),
      files: initial.files.slice(1),
      stateToken: 'after',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Commit 1 file' }));
    await waitFor(() =>
      expect(gateway.commit).toHaveBeenCalledWith(
        initial.root,
        {
          paths: ['selected.ts'],
          summary: 'feat: real commit',
          description: 'Keep the other file staged.',
          expectedState: 'reviewed-state',
        },
        expect.any(String),
      ),
    );
    await waitFor(() =>
      expect(
        (screen.getByRole('textbox', { name: 'Commit summary' }) as HTMLInputElement).value,
      ).toBe(''),
    );
    expect(JSON.parse(localStorage.getItem(`spinel.draft:${initial.root}`) ?? '{}').summary).toBe(
      '',
    );
    expect(await screen.findByText('Committed bbbbbbb · feat: real commit')).toBeTruthy();
  });

  it('keeps the draft and selection on hook failure and restores the draft after reopening', async () => {
    const app = await workspace();
    fireEvent.change(screen.getByRole('textbox', { name: 'Commit summary' }), {
      target: { value: 'do not lose this draft' },
    });
    gateway.commit.mockRejectedValue('pre-commit hook rejected the change');
    fireEvent.click(screen.getByRole('button', { name: 'Commit 2 files' }));
    expect(await screen.findByText('pre-commit hook rejected the change')).toBeTruthy();
    expect(
      (screen.getByRole('textbox', { name: 'Commit summary' }) as HTMLInputElement).value,
    ).toBe('do not lose this draft');
    expect(
      (
        screen.getByRole('checkbox', {
          name: 'Include leave-staged.ts in commit',
        }) as HTMLInputElement
      ).checked,
    ).toBe(true);
    expect(JSON.parse(localStorage.getItem(`spinel.draft:${initial.root}`) ?? '{}').summary).toBe(
      'do not lose this draft',
    );
    app.unmount();
    await workspace();
    expect(
      (screen.getByRole('textbox', { name: 'Commit summary' }) as HTMLInputElement).value,
    ).toBe('do not lose this draft');
  });

  it('changes the diff scope and pushes the displayed HEAD to the chosen remote', async () => {
    await workspace();
    fireEvent.change(screen.getByRole('combobox', { name: 'Diff scope' }), {
      target: { value: 'staged' },
    });
    await waitFor(() =>
      expect(gateway.diff).toHaveBeenLastCalledWith(
        initial.root,
        'selected.ts',
        undefined,
        'staged',
      ),
    );
    gateway.push.mockResolvedValue(initial.head);
    fireEvent.click(screen.getByRole('button', { name: 'Publish branch' }));
    await waitFor(() =>
      expect(gateway.push).toHaveBeenCalledWith(
        initial.root,
        'origin',
        initial.head,
        expect.any(String),
      ),
    );
    expect(await screen.findByText('Pushed main to origin.')).toBeTruthy();
  });

  it('offers cancellation while Git is running and preserves a draft for an uncertain outcome', async () => {
    await workspace();
    fireEvent.change(screen.getByRole('textbox', { name: 'Commit summary' }), {
      target: { value: 'waiting on a hook' },
    });
    let resolve: (value: unknown) => void = () => {};
    gateway.commit.mockImplementation(
      () =>
        new Promise((value) => {
          resolve = value;
        }),
    );
    gateway.cancel.mockResolvedValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Commit 2 files' }));
    const cancel = await screen.findByRole('button', { name: 'Cancel' });
    fireEvent.click(cancel);
    await waitFor(() => expect(gateway.cancel).toHaveBeenCalledWith(expect.any(String)));
    resolve({
      id: 'c'.repeat(40),
      summary: 'waiting on a hook',
      warning: 'Verify this commit before retrying.',
      confirmed: false,
    });
    expect(await screen.findByText('Verify this commit before retrying.')).toBeTruthy();
    expect(
      (screen.getByRole('textbox', { name: 'Commit summary' }) as HTMLInputElement).value,
    ).toBe('waiting on a hook');
  });
});

const feature = {
  name: 'feature/work',
  reference: 'refs/heads/feature/work',
  kind: 'local' as const,
  current: false,
  head: 'b'.repeat(40),
  upstream: null,
  worktreePath: null,
  localName: 'feature/work',
};
const remoteBranch = {
  ...feature,
  name: 'origin/topic',
  reference: 'refs/remotes/origin/topic',
  kind: 'remote' as const,
  head: 'c'.repeat(40),
  localName: 'topic',
};
function branchWorkspace(files = initial.files) {
  gateway.snapshot.mockResolvedValue({
    ...initial,
    files,
    branches: [
      ...initial.branches,
      feature,
      remoteBranch,
      {
        ...feature,
        name: 'occupied',
        reference: 'refs/heads/occupied',
        localName: 'occupied',
        worktreePath: '/tmp/another-worktree',
      },
    ],
  });
}
function branchMenu() {
  fireEvent.click(
    screen
      .getAllByText('Current branch')
      .find((element) => element.closest('summary'))!
      .closest('summary')!,
  );
}

describe('branch management', () => {
  it('searches local and remote branches, shows occupancy, and carries changes only after confirmation', async () => {
    branchWorkspace();
    await workspace();
    fireEvent.change(screen.getByRole('textbox', { name: 'Commit summary' }), {
      target: { value: 'keep draft across branches' },
    });
    branchMenu();
    expect(
      (screen.getByRole('button', { name: 'Switch to occupied' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.change(screen.getByRole('textbox', { name: 'Search branches' }), {
      target: { value: 'TOPIC' },
    });
    expect(screen.getByRole('button', { name: 'Track origin/topic' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Switch to feature/work' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Track origin/topic' }));
    expect(await screen.findByRole('dialog', { name: 'Bring your changes?' })).toBeTruthy();
    expect(gateway.switchBranch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Stay on current branch' }));
    expect(gateway.switchBranch).not.toHaveBeenCalled();
    branchMenu();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search branches' }), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Switch to feature/work' }));
    gateway.switchBranch.mockResolvedValue({
      branch: feature.name,
      confirmed: true,
      warning: null,
    });
    gateway.snapshot.mockResolvedValue({
      ...initial,
      branch: feature.name,
      head: feature.head,
      branches: [
        { ...feature, current: true },
        { ...initial.branches[0], current: false },
      ],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Bring changes and switch' }));
    await waitFor(() =>
      expect(gateway.switchBranch).toHaveBeenCalledWith(
        initial.root,
        {
          reference: feature.reference,
          expectedHead: feature.head,
          expectedState: initial.stateToken,
          carryChanges: true,
        },
        expect.any(String),
      ),
    );
    expect(await screen.findByText('Switched to feature/work.')).toBeTruthy();
    expect(
      (screen.getByRole('textbox', { name: 'Commit summary' }) as HTMLInputElement).value,
    ).toBe('keep draft across branches');
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Bring your changes?' })).toBeNull(),
    );
  });

  it('validates a new name, selects an explicit remote base, and keeps the commit draft', async () => {
    branchWorkspace();
    await workspace();
    fireEvent.change(screen.getByRole('textbox', { name: 'Commit summary' }), {
      target: { value: 'my draft' },
    });
    branchMenu();
    fireEvent.click(screen.getByRole('button', { name: 'New branch…' }));
    const input = screen.getByRole('textbox', { name: 'Name' });
    fireEvent.change(input, { target: { value: 'main' } });
    fireEvent.blur(input);
    expect(screen.getByText('A local branch with this name already exists.')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Create branch' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.change(input, { target: { value: 'feature/new' } });
    fireEvent.change(screen.getByLabelText('Create branch based on…'), {
      target: { value: remoteBranch.reference },
    });
    expect(
      (screen.getByRole('button', { name: 'Create branch' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /Bring my 2 uncommitted changes/ }));
    gateway.createBranch.mockResolvedValue({
      branch: 'feature/new',
      confirmed: true,
      warning: null,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create branch' }));
    await waitFor(() =>
      expect(gateway.createBranch).toHaveBeenCalledWith(
        initial.root,
        {
          name: 'feature/new',
          startPoint: remoteBranch.reference,
          expectedHead: remoteBranch.head,
          expectedState: initial.stateToken,
          carryChanges: true,
        },
        expect.any(String),
      ),
    );
    expect(await screen.findByText('Created and switched to feature/new.')).toBeTruthy();
    expect(
      (screen.getByRole('textbox', { name: 'Commit summary' }) as HTMLInputElement).value,
    ).toBe('my draft');
  });

  it('switches a clean worktree directly and refreshes after a safe Git refusal', async () => {
    branchWorkspace([]);
    render(<App />);
    await screen.findByText('0 changed files');
    branchMenu();
    gateway.switchBranch.mockRejectedValue('Local files would be overwritten.');
    fireEvent.click(screen.getByRole('button', { name: 'Switch to feature/work' }));
    expect(await screen.findByText('Local files would be overwritten.')).toBeTruthy();
    expect(gateway.switchBranch).toHaveBeenCalledWith(
      initial.root,
      expect.objectContaining({ carryChanges: false, reference: feature.reference }),
      expect.any(String),
    );
    await waitFor(() => expect(gateway.snapshot.mock.calls.length).toBeGreaterThan(1));
    expect(screen.queryByText('Switched to feature/work.')).toBeNull();
  });

  it('keeps the new branch dialog and name on failure and reports uncertain outcomes without success', async () => {
    branchWorkspace();
    await workspace();
    branchMenu();
    fireEvent.click(screen.getByRole('button', { name: 'New branch…' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), {
      target: { value: 'keep-this-name' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /Bring my 2 uncommitted changes/ }));
    gateway.createBranch.mockRejectedValue('The base branch changed. Refresh before trying again.');
    gateway.snapshot.mockResolvedValue({ ...initial, stateToken: 'refreshed-state' });
    fireEvent.click(screen.getByRole('button', { name: 'Create branch' }));
    await waitFor(() =>
      expect(
        screen.getAllByText('The base branch changed. Refresh before trying again.').length,
      ).toBeGreaterThan(0),
    );
    expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe(
      'keep-this-name',
    );
    await waitFor(() => expect(gateway.snapshot.mock.calls.length).toBeGreaterThan(1));
    fireEvent.click(screen.getByRole('button', { name: 'Review latest state' }));
    expect(
      (screen.getByRole('button', { name: 'Create branch' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /Bring my 2 uncommitted changes/ }));
    gateway.createBranch.mockResolvedValue({
      branch: 'keep-this-name',
      confirmed: false,
      warning: 'HEAD changed during a cancelled hook. Verify the branch.',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create branch' }));
    await waitFor(() =>
      expect(gateway.createBranch).toHaveBeenLastCalledWith(
        initial.root,
        expect.objectContaining({
          expectedState: 'refreshed-state',
          name: 'keep-this-name',
          carryChanges: true,
        }),
        expect.any(String),
      ),
    );
    await waitFor(() =>
      expect(
        screen.getAllByText('HEAD changed during a cancelled hook. Verify the branch.').length,
      ).toBeGreaterThan(0),
    );
    expect(screen.queryByText('Created and switched to keep-this-name.')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Create a branch' })).toBeTruthy();
  });

  it('offers task cancellation in the branch dialog and prevents dismissing a running operation', async () => {
    branchWorkspace();
    await workspace();
    branchMenu();
    fireEvent.click(screen.getByRole('button', { name: 'Switch to feature/work' }));
    let reject: (reason: unknown) => void = () => {};
    gateway.switchBranch.mockImplementation(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail;
        }),
    );
    gateway.cancel.mockResolvedValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Bring changes and switch' }));
    const cancel = await screen.findByRole('button', { name: 'Cancel operation' });
    const dialog = screen.getByRole('dialog', { name: 'Bring your changes?' });
    const cancelEvent = new Event('cancel', { cancelable: true });
    fireEvent(dialog, cancelEvent);
    expect(cancelEvent.defaultPrevented).toBe(true);
    expect(dialog.hasAttribute('open')).toBe(true);
    fireEvent.click(cancel);
    await waitFor(() => expect(gateway.cancel).toHaveBeenCalledWith(expect.any(String)));
    reject('Operation cancelled.');
    await waitFor(() =>
      expect(screen.getAllByText('Operation cancelled.').length).toBeGreaterThan(0),
    );
    expect(screen.queryByText('Switched to feature/work.')).toBeNull();
  });
});

const upstreamTarget = {
  remote: 'origin',
  branch: 'refs/heads/trunk',
  reference: 'refs/remotes/origin/trunk',
};
function pullWorkspace(overrides: Partial<RepositorySnapshot> = {}) {
  gateway.snapshot.mockResolvedValue({
    ...initial,
    upstream: 'origin/trunk',
    pullTarget: upstreamTarget,
    pullUnavailableReason: null,
    behind: 2,
    ...overrides,
  });
}
const pullSuccess = {
  status: 'updated',
  head: 'd'.repeat(40),
  commits: 2,
  message: 'Pulled 2 commits from origin/trunk · fast-forward only.',
  details: null,
  reason: null,
};

describe('fast-forward pull workflow', () => {
  it('pulls the displayed upstream and review state, refreshes, and preserves the draft', async () => {
    pullWorkspace();
    await workspace();
    fireEvent.change(screen.getByRole('textbox', { name: 'Commit summary' }), {
      target: { value: 'keep my draft' },
    });
    gateway.pull.mockResolvedValue(pullSuccess);
    fireEvent.click(screen.getByRole('button', { name: 'Pull origin 2' }));
    await waitFor(() =>
      expect(gateway.pull).toHaveBeenCalledWith(
        initial.root,
        { target: upstreamTarget, expectedState: initial.stateToken },
        expect.any(String),
      ),
    );
    expect(await screen.findByText(pullSuccess.message)).toBeTruthy();
    await waitFor(() => expect(gateway.snapshot.mock.calls.length).toBeGreaterThan(1));
    expect(
      (screen.getByRole('textbox', { name: 'Commit summary' }) as HTMLInputElement).value,
    ).toBe('keep my draft');
  });

  it('shows a persistent divergence explanation with history access and no success toast', async () => {
    pullWorkspace({ ahead: 1 });
    await workspace();
    gateway.pull.mockResolvedValue({
      ...pullSuccess,
      status: 'blocked',
      reason: 'diverged',
      commits: 0,
      message:
        'Cannot fast-forward: main and origin/trunk have diverged (1 local, 2 remote commits). Resolve outside SpinelGit, then fetch again.',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pull origin 2' }));
    expect(await screen.findByRole('alert', { name: 'Branches have diverged' })).toBeTruthy();
    expect(screen.getByText(/Cannot fast-forward: main and origin\/trunk/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'View history' }));
    expect(screen.getByRole('tab', { name: 'History' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByText(pullSuccess.message)).toBeNull();
    expect(gateway.commit).not.toHaveBeenCalled();
    expect(gateway.push).not.toHaveBeenCalled();
  });

  it('shows file conflict diagnostics and returns to Changes without losing the draft or selection', async () => {
    pullWorkspace();
    await workspace();
    fireEvent.change(screen.getByRole('textbox', { name: 'Commit summary' }), {
      target: { value: 'local work' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include leave-staged.ts in commit' }));
    fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    gateway.pull.mockResolvedValue({
      ...pullSuccess,
      status: 'blocked',
      reason: 'local-changes',
      commits: 0,
      message:
        'Local changes would be overwritten. Commit or move the affected files before pulling.',
      details: 'error: selected.ts would be overwritten by merge',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pull origin 2' }));
    expect(await screen.findByRole('alert', { name: 'Local changes prevent pull' })).toBeTruthy();
    fireEvent.click(screen.getByText('Git details'));
    expect(screen.getByText('error: selected.ts would be overwritten by merge')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Review changes' }));
    expect(
      (screen.getByRole('textbox', { name: 'Commit summary' }) as HTMLInputElement).value,
    ).toBe('local work');
    expect(
      (
        screen.getByRole('checkbox', {
          name: 'Include leave-staged.ts in commit',
        }) as HTMLInputElement
      ).checked,
    ).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss pull message' }));
    expect(screen.queryByRole('alert', { name: 'Local changes prevent pull' })).toBeNull();
  });

  it('requires the upstream remote and prevents pulling from a different selected remote', async () => {
    pullWorkspace({
      remotes: [
        ...initial.remotes,
        {
          name: 'backup',
          pushUrl: '/tmp/backup.git',
          push: { branch: 'refs/heads/main', published: false, ahead: 0, behind: 0 },
        },
      ],
    });
    await workspace();
    fireEvent.change(screen.getByRole('combobox', { name: 'Remote' }), {
      target: { value: 'backup' },
    });
    const fetch = screen.getByRole('button', { name: 'Fetch backup' }) as HTMLButtonElement;
    expect(fetch.disabled).toBe(false);
    expect(screen.queryByRole('button', { name: /^Pull / })).toBeNull();
    expect(gateway.pull).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('combobox', { name: 'Remote' }), {
      target: { value: 'origin' },
    });
    expect(
      (screen.getByRole('button', { name: 'Pull origin 2' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('disables Pull without an upstream and explains how to enable it', async () => {
    await workspace();
    expect(screen.queryByRole('button', { name: /^Pull / })).toBeNull();
    expect(
      (screen.getByRole('button', { name: 'Fetch origin' }) as HTMLButtonElement).disabled,
    ).toBe(false);
    expect(screen.getByRole('button', { name: 'Publish branch' })).toBeTruthy();
  });

  it('supports cancellation and keeps uncertain outcomes visible without reporting success', async () => {
    pullWorkspace();
    await workspace();
    let resolve: (result: unknown) => void = () => {};
    gateway.pull.mockImplementation(
      () =>
        new Promise((finish) => {
          resolve = finish;
        }),
    );
    gateway.cancel.mockResolvedValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Pull origin 2' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(gateway.cancel).toHaveBeenCalledWith(expect.any(String)));
    resolve({
      ...pullSuccess,
      status: 'unconfirmed',
      reason: 'uncertain',
      commits: 0,
      message: 'Pull was interrupted. Inspect Changes and History before retrying.',
      details: 'Operation cancelled after HEAD changed.',
    });
    expect(await screen.findByRole('alert', { name: 'Verify the pull result' })).toBeTruthy();
    expect(screen.queryByText(pullSuccess.message)).toBeNull();
    expect(screen.getByRole('button', { name: 'Review changes' })).toBeTruthy();
  });

  it('keeps fetch failures visible and allows another pull after refresh', async () => {
    pullWorkspace();
    await workspace();
    gateway.pull.mockRejectedValue('Could not fetch origin. Check connection and credentials.');
    fireEvent.click(screen.getByRole('button', { name: 'Pull origin 2' }));
    expect(
      await screen.findByText('Could not fetch origin. Check connection and credentials.'),
    ).toBeTruthy();
    await waitFor(() =>
      expect(
        (screen.getByRole('button', { name: 'Pull origin 2' }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
    gateway.pull.mockResolvedValue({
      ...pullSuccess,
      status: 'up-to-date',
      commits: 0,
      message: 'Already up to date with origin/trunk.',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pull origin 2' }));
    expect(await screen.findByText('Already up to date with origin/trunk.')).toBeTruthy();
    expect(
      screen.queryByText('Could not fetch origin. Check connection and credentials.'),
    ).toBeNull();
  });
});

describe('sync controls and stable refresh', () => {
  const published = { branch: 'refs/heads/main', published: true, ahead: 0, behind: 0 };
  function synced(overrides: Partial<RepositorySnapshot> = {}) {
    gateway.snapshot.mockResolvedValue({
      ...initial,
      upstream: 'origin/main',
      pullTarget: {
        remote: 'origin',
        branch: 'refs/heads/main',
        reference: 'refs/remotes/origin/main',
      },
      pullUnavailableReason: null,
      remotes: [{ ...initial.remotes[0], push: published }],
      ...overrides,
    });
  }
  it('disables Push when commits are synchronized even with uncommitted files', async () => {
    synced();
    await workspace();
    const push = screen.getByRole('button', { name: 'Push origin' }) as HTMLButtonElement;
    expect(push.disabled).toBe(true);
    expect(push.title).toContain('No new commits');
    fireEvent.click(push);
    expect(gateway.push).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Fetch origin' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Pull / })).toBeNull();
  });
  it('shows one Fetch/Pull control and changes it after new remote commits are fetched', async () => {
    synced();
    await workspace();
    gateway.fetch.mockResolvedValue(undefined);
    const incoming = {
      ...initial,
      upstream: 'origin/main',
      pullTarget: {
        remote: 'origin',
        branch: 'refs/heads/main',
        reference: 'refs/remotes/origin/main',
      },
      pullUnavailableReason: null,
      behind: 2,
      remotes: [{ ...initial.remotes[0], push: { ...published, behind: 2 } }],
    };
    gateway.snapshot.mockResolvedValue(incoming);
    fireEvent.click(screen.getByRole('button', { name: 'Fetch origin' }));
    expect(await screen.findByRole('button', { name: 'Pull origin 2' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Fetch origin' })).toBeNull();
    await waitFor(() =>
      expect(
        (screen.getByRole('button', { name: 'Pull origin 2' }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
    gateway.pull.mockResolvedValue(pullSuccess);
    gateway.snapshot.mockResolvedValue({
      ...incoming,
      behind: 0,
      remotes: [{ ...initial.remotes[0], push: published }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pull origin 2' }));
    expect(await screen.findByRole('button', { name: 'Fetch origin' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Pull / })).toBeNull();
    expect(gateway.fetch).toHaveBeenCalledTimes(1);
    expect(gateway.pull).toHaveBeenCalledTimes(1);
  });
  it('allows Push only for the selected remote with outgoing commits', async () => {
    synced({
      remotes: [
        { ...initial.remotes[0], push: published },
        { name: 'backup', pushUrl: '/tmp/backup.git', push: { ...published, ahead: 1 } },
      ],
    });
    await workspace();
    expect(
      (screen.getByRole('button', { name: 'Push origin' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.change(screen.getByRole('combobox', { name: 'Remote' }), {
      target: { value: 'backup' },
    });
    const push = screen.getByRole('button', { name: 'Push backup' }) as HTMLButtonElement;
    expect(push.disabled).toBe(false);
    gateway.push.mockResolvedValue(initial.head);
    fireEvent.click(push);
    await waitFor(() =>
      expect(gateway.push).toHaveBeenCalledWith(
        initial.root,
        'backup',
        initial.head,
        expect.any(String),
      ),
    );
  });
  it('coalesces window focus changes and keeps an unchanged diff, draft and selection', async () => {
    synced();
    await workspace();
    await screen.findByText('new');
    fireEvent.change(screen.getByRole('textbox', { name: 'Commit summary' }), {
      target: { value: 'keep this draft' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include leave-staged.ts in commit' }));
    const snapshots = gateway.snapshot.mock.calls.length;
    const diffs = gateway.diff.mock.calls.length;
    for (let index = 0; index < 5; index++) {
      fireEvent.blur(window);
      fireEvent(window, new Event('resize'));
      fireEvent.focus(window);
    }
    expect(gateway.snapshot).toHaveBeenCalledTimes(snapshots);
    await waitFor(() => expect(gateway.snapshot).toHaveBeenCalledTimes(snapshots + 1));
    expect(gateway.diff).toHaveBeenCalledTimes(diffs);
    expect(
      (screen.getByRole('textbox', { name: 'Commit summary' }) as HTMLInputElement).value,
    ).toBe('keep this draft');
    expect(
      (
        screen.getByRole('checkbox', {
          name: 'Include leave-staged.ts in commit',
        }) as HTMLInputElement
      ).checked,
    ).toBe(false);
  });
  it('refreshes on a real hidden-to-visible transition but keeps an unchanged diff mounted', async () => {
    synced();
    await workspace();
    await screen.findByText('new');
    const snapshots = gateway.snapshot.mock.calls.length;
    const diffs = gateway.diff.mock.calls.length;
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    visibility.mockReturnValue('visible');
    fireEvent(document, new Event('visibilitychange'));
    expect(gateway.snapshot).toHaveBeenCalledTimes(snapshots);
    visibility.mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    visibility.mockReturnValue('visible');
    fireEvent(document, new Event('visibilitychange'));
    await waitFor(() => expect(gateway.snapshot).toHaveBeenCalledTimes(snapshots + 1));
    expect(gateway.diff).toHaveBeenCalledTimes(diffs);
    expect(screen.getByText('new')).toBeTruthy();
    visibility.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh repository (Ctrl R)' }));
    await waitFor(() => expect(gateway.snapshot).toHaveBeenCalledTimes(snapshots + 2));
    expect(gateway.diff).toHaveBeenCalledTimes(diffs);
  });
  it('keeps first publication available only after creating a commit', async () => {
    gateway.snapshot.mockResolvedValue({
      ...initial,
      head: null,
      remotes: [{ ...initial.remotes[0], push: null }],
    });
    await workspace();
    expect(
      (screen.getByRole('button', { name: 'Publish branch' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});

describe('author footer and lazy history', () => {
  const commits: Commit[] = Array.from({ length: 61 }, (_, index) => ({
    id: (index + 1).toString(16).padStart(40, '0'),
    summary: `History commit ${index + 1}`,
    author: 'History Author',
    timestamp: 1700000000 + index,
  }));
  it('shows only the current author in the footer and offers one setup entry when missing', async () => {
    await workspace();
    const author = screen.getByRole('button', { name: 'Commit author: Test Author' });
    expect(author.textContent).toBe('Test Author');
    expect(screen.queryByText('Your next commit')).toBeNull();
    expect(screen.queryByText('Selected files include staged + unstaged changes.')).toBeNull();
    expect(screen.queryByText('Local workspace')).toBeNull();
    gateway.snapshot.mockResolvedValue({ ...initial, authorName: '', authorEmail: '' });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh repository (Ctrl R)' }));
    const setup = await screen.findByRole('button', { name: 'Set commit author' });
    expect(screen.queryByText('Set your commit author in Preferences.')).toBeNull();
    fireEvent.click(setup);
    expect(await screen.findByRole('dialog', { name: 'Make yourself at home' })).toBeTruthy();
  });

  it('loads history on demand, retains it across tabs, and loads only selected commit files and diff', async () => {
    gateway.history.mockResolvedValue({ commits: commits.slice(0, 60), nextOffset: 60 });
    gateway.commitFiles.mockResolvedValue([
      { path: 'historic.txt', status: 'modified', staged: false },
    ]);
    await workspace();
    expect(gateway.history).not.toHaveBeenCalled();
    expect(gateway.commitFiles).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    await screen.findByRole('option', { name: /^History commit 1,/ });
    await waitFor(() =>
      expect(gateway.commitFiles).toHaveBeenCalledWith(initial.root, commits[0].id),
    );
    expect(gateway.history).toHaveBeenCalledWith(initial.root, initial.head, 0);
    expect(gateway.history).toHaveBeenCalledTimes(1);
    expect(
      screen.getAllByRole('option').filter((option) => option.id.startsWith('commit-')).length,
    ).toBeLessThan(20);
    fireEvent.click(screen.getByRole('option', { name: /^History commit 2,/ }));
    await waitFor(() =>
      expect(gateway.diff).toHaveBeenCalledWith(initial.root, 'historic.txt', commits[1].id, 'all'),
    );
    gateway.history.mockResolvedValue({ commits: commits.slice(60), nextOffset: null });
    fireEvent.click(screen.getByRole('button', { name: 'Load older commits' }));
    await screen.findByText('End of history');
    expect(gateway.history).toHaveBeenLastCalledWith(initial.root, initial.head, 60);
    expect(
      screen.getByRole('option', { name: /^History commit 2,/ }).getAttribute('aria-selected'),
    ).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: /Changes/ }));
    fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    await screen.findByRole('option', { name: /^History commit 2,/ });
    expect(gateway.history).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh repository (Ctrl R)' }));
    await waitFor(() => expect(gateway.snapshot).toHaveBeenCalledTimes(2));
    expect(gateway.history).toHaveBeenCalledTimes(2);
  });

  it('keeps loaded commits after a page error and retries the same offset', async () => {
    gateway.history
      .mockResolvedValueOnce({ commits: commits.slice(0, 60), nextOffset: 60 })
      .mockRejectedValueOnce(new Error('History read timed out'))
      .mockResolvedValueOnce({ commits: commits.slice(60), nextOffset: null });
    await workspace();
    fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Load older commits' }));
    await screen.findByText('Error: History read timed out');
    expect(screen.getByRole('option', { name: /^History commit 1,/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry history' }));
    await screen.findByText('End of history');
    expect(gateway.history.mock.calls.map((call) => call[2])).toEqual([0, 60, 60]);
  });

  it('drops an old page response after HEAD changes', async () => {
    let resolveOld!: (page: HistoryPage) => void;
    gateway.history
      .mockImplementationOnce(
        () =>
          new Promise<HistoryPage>((resolve) => {
            resolveOld = resolve;
          }),
      )
      .mockResolvedValue({ commits: [commits[60]], nextOffset: null });
    await workspace();
    fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    await waitFor(() => expect(gateway.history).toHaveBeenCalledTimes(1));
    const nextHead = 'c'.repeat(40);
    gateway.snapshot.mockResolvedValue({ ...initial, head: nextHead });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh repository (Ctrl R)' }));
    await screen.findByRole('option', { name: /^History commit 61,/ });
    resolveOld({ commits: commits.slice(0, 60), nextOffset: 60 });
    await waitFor(() =>
      expect(gateway.history).toHaveBeenLastCalledWith(initial.root, nextHead, 0),
    );
    expect(screen.queryByRole('option', { name: /^History commit 1,/ })).toBeNull();
    expect(screen.getByRole('option', { name: /^History commit 61,/ })).toBeTruthy();
  });

  it('avoids requests for unborn history and retries an initial error only on request', async () => {
    gateway.snapshot.mockResolvedValue({ ...initial, head: null });
    await workspace();
    fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    await screen.findByText('Your first commit starts the story.');
    expect(gateway.history).not.toHaveBeenCalled();
    gateway.history
      .mockRejectedValueOnce(new Error('Cannot read commit graph'))
      .mockResolvedValue({ commits: [commits[0]], nextOffset: null });
    gateway.snapshot.mockResolvedValue(initial);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh repository (Ctrl R)' }));
    await screen.findByText('Error: Cannot read commit graph');
    expect(gateway.history).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Retry history' }));
    await screen.findByRole('option', { name: /^History commit 1,/ });
    expect(gateway.history).toHaveBeenCalledTimes(2);
  });

  it('renders a small visible window for 10,000 loaded commits and supports keyboard navigation', async () => {
    const many = Array.from({ length: 10000 }, (_, index) => ({
      ...commits[0],
      id: index.toString(16).padStart(40, '0'),
      summary: `Large history ${index}`,
    }));
    const onSelect = vi.fn();
    render(
      <HistoryList
        commits={many}
        selected={many[0].id}
        onSelect={onSelect}
        loading={false}
        error=""
        hasMore={false}
        onLoadMore={vi.fn()}
      />,
    );
    const list = screen.getByRole('listbox', { name: 'Commit history' });
    expect(screen.getAllByRole('option').length).toBeLessThan(20);
    fireEvent.scroll(list, { target: { scrollTop: 58000 } });
    expect(screen.getAllByRole('option').length).toBeLessThan(20);
    expect(screen.getByRole('option', { name: /^Large history 1000,/ })).toBeTruthy();
    fireEvent.keyDown(list, { key: 'End' });
    expect(onSelect).toHaveBeenLastCalledWith(many[9999].id);
  });
});

describe('multiple repository workflow', () => {
  const other: RepositorySnapshot = {
    ...initial,
    root: '/tmp/other-project',
    name: 'test-repository',
    authorName: 'Other Author',
    head: 'b'.repeat(40),
    stateToken: 'other-review',
    files: [initial.files[0], { path: 'b-only.ts', status: 'modified', staged: false }],
  };
  function catalog(entries = [initial, other], last = initial.root) {
    localStorage.setItem(
      'spinel.repositories',
      JSON.stringify({
        version: 1,
        repositories: entries.map(({ root, name }) => ({ root, name })),
      }),
    );
    localStorage.setItem('spinel.repository', last);
  }
  function menu() {
    fireEvent.click(document.querySelector('.repository-picker summary')!);
  }
  function choose(repository: RepositorySnapshot) {
    menu();
    fireEvent.click(
      screen.getByRole('button', {
        name: `Switch to repository ${repository.name} (${repository.root})`,
      }),
    );
  }
  function snapshots() {
    gateway.snapshot.mockImplementation(async (path: string) =>
      structuredClone(path === other.root ? other : initial),
    );
  }

  it('migrates the previous last repository into a persistent catalog and distinguishes identical names by path', async () => {
    snapshots();
    await workspace();
    expect(JSON.parse(localStorage.getItem('spinel.repositories')!).repositories).toEqual([
      { root: initial.root, name: initial.name },
    ]);
    menu();
    fireEvent.click(screen.getByRole('button', { name: /Open repository…/ }));
    fireEvent.change(screen.getByPlaceholderText('/home/you/Projects/my-repo'), {
      target: { value: other.root },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open repository' }));
    await screen.findByRole('button', { name: 'Commit author: Other Author' });
    menu();
    expect(
      screen.getByRole('button', {
        name: `Switch to repository ${initial.name} (${initial.root})`,
      }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole('button', { name: `Switch to repository ${other.name} (${other.root})` })
        .getAttribute('aria-current'),
    ).toBe('true');
    fireEvent.change(screen.getByRole('textbox', { name: 'Filter repositories' }), {
      target: { value: 'OTHER-PROJECT' },
    });
    expect(
      screen.queryByRole('button', {
        name: `Switch to repository ${initial.name} (${initial.root})`,
      }),
    ).toBeNull();
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Filter repositories' }), {
      key: 'ArrowDown',
    });
    expect(document.activeElement?.getAttribute('aria-label')).toContain(other.root);
  });

  it('restores the catalog and last active repository after restart and deduplicates canonical roots', async () => {
    catalog();
    snapshots();
    const first = await workspace();
    choose(other);
    await screen.findByRole('button', { name: 'Commit author: Other Author' });
    first.unmount();
    await workspace();
    await screen.findByRole('button', { name: 'Commit author: Other Author' });
    expect(gateway.snapshot).toHaveBeenLastCalledWith(other.root);
    menu();
    fireEvent.click(screen.getByRole('button', { name: /Open repository…/ }));
    fireEvent.change(screen.getByPlaceholderText('/home/you/Projects/my-repo'), {
      target: { value: `${initial.root}/nested-folder` },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open repository' }));
    await screen.findByRole('button', { name: 'Commit author: Test Author' });
    const saved = JSON.parse(localStorage.getItem('spinel.repositories')!).repositories;
    expect(saved.map((entry: { root: string }) => entry.root)).toEqual([initial.root, other.root]);
  });

  it('keeps drafts, checked files, selected file, filter and diff scope independent per repository', async () => {
    catalog();
    snapshots();
    await workspace();
    fireEvent.change(screen.getByRole('textbox', { name: 'Commit summary' }), {
      target: { value: 'Draft for A' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include leave-staged.ts in commit' }));
    fireEvent.click(screen.getByRole('button', { name: /^leave-staged.ts/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Filter changed files' }), {
      target: { value: 'leave' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'Diff scope' }), {
      target: { value: 'unstaged' },
    });
    choose(other);
    await screen.findByRole('button', { name: 'Commit author: Other Author' });
    expect(
      (screen.getByRole('textbox', { name: 'Commit summary' }) as HTMLInputElement).value,
    ).toBe('');
    expect(
      (screen.getByRole('textbox', { name: 'Filter changed files' }) as HTMLInputElement).value,
    ).toBe('');
    expect(screen.getByRole('button', { name: 'Commit 2 files' })).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'Commit summary' }), {
      target: { value: 'Draft for B' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include b-only.ts in commit' }));
    choose(initial);
    await screen.findByRole('button', { name: 'Commit author: Test Author' });
    expect(
      (screen.getByRole('textbox', { name: 'Commit summary' }) as HTMLInputElement).value,
    ).toBe('Draft for A');
    expect(
      (screen.getByRole('textbox', { name: 'Filter changed files' }) as HTMLInputElement).value,
    ).toBe('leave');
    expect((screen.getByRole('combobox', { name: 'Diff scope' }) as HTMLSelectElement).value).toBe(
      'unstaged',
    );
    expect(screen.getByRole('button', { name: 'Commit 1 file' })).toBeTruthy();
    await waitFor(() =>
      expect(gateway.diff).toHaveBeenLastCalledWith(
        initial.root,
        'leave-staged.ts',
        undefined,
        'unstaged',
      ),
    );
    choose(other);
    await screen.findByRole('button', { name: 'Commit author: Other Author' });
    expect(
      (screen.getByRole('textbox', { name: 'Commit summary' }) as HTMLInputElement).value,
    ).toBe('Draft for B');
    expect(screen.getByRole('button', { name: 'Commit 1 file' })).toBeTruthy();
    expect(gateway.commit).not.toHaveBeenCalled();
    gateway.commit.mockResolvedValue({
      id: other.head,
      summary: 'Draft for B',
      confirmed: false,
      warning: 'Verify B commit',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Commit 1 file' }));
    await waitFor(() =>
      expect(gateway.commit).toHaveBeenCalledWith(
        other.root,
        {
          paths: ['selected.ts'],
          summary: 'Draft for B',
          description: '',
          expectedState: other.stateToken,
        },
        expect.any(String),
      ),
    );
  });

  it('retains the current workspace when a known repository is unavailable and retries the failed path', async () => {
    catalog();
    gateway.snapshot.mockImplementation(async (path: string) => {
      if (path === other.root) throw new Error('Repository folder was moved');
      return structuredClone(initial);
    });
    await workspace();
    fireEvent.change(screen.getByRole('textbox', { name: 'Commit summary' }), {
      target: { value: 'Keep this draft' },
    });
    choose(other);
    await screen.findByText(/Repository folder was moved/);
    expect(screen.getByRole('button', { name: 'Commit author: Test Author' })).toBeTruthy();
    expect(
      (screen.getByRole('textbox', { name: 'Commit summary' }) as HTMLInputElement).value,
    ).toBe('Keep this draft');
    expect(localStorage.getItem('spinel.repository')).toBe(initial.root);
    menu();
    expect(screen.getByText('Unavailable · select to retry')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    snapshots();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByRole('button', { name: 'Commit author: Other Author' });
    expect(gateway.snapshot).toHaveBeenLastCalledWith(other.root);
  });

  it('can recover from an unavailable startup repository using the saved list without browsing again', async () => {
    catalog([initial, other], other.root);
    gateway.snapshot.mockImplementation(async (path: string) => {
      if (path === other.root) throw new Error('Startup repository unavailable');
      return structuredClone(initial);
    });
    render(<App />);
    await screen.findByText(/Startup repository unavailable/);
    choose(initial);
    await screen.findByRole('button', { name: 'Commit author: Test Author' });
    expect(screen.queryByRole('dialog', { name: 'Open a repository' })).toBeNull();
  });

  it('ignores a late repository response and a late diff from the previous project', async () => {
    const third = {
      ...other,
      root: '/tmp/third-project',
      name: 'Third',
      authorName: 'Third Author',
    };
    catalog([initial, other, third]);
    let resolveOther!: (repository: RepositorySnapshot) => void;
    let resolveOldDiff!: (patch: string) => void;
    gateway.snapshot.mockImplementation((path: string) =>
      path === other.root
        ? new Promise<RepositorySnapshot>((resolve) => {
            resolveOther = resolve;
          })
        : Promise.resolve(structuredClone(path === third.root ? third : initial)),
    );
    gateway.diff.mockImplementation((root: string) =>
      root === initial.root
        ? new Promise<string>((resolve) => {
            resolveOldDiff = resolve;
          })
        : Promise.resolve('@@ -1 +1 @@\n-old\n+FROM_NEW_PROJECT\n'),
    );
    await workspace();
    await waitFor(() => expect(gateway.diff).toHaveBeenCalled());
    choose(other);
    fireEvent.click(screen.getByRole('button', { name: 'Preferences' }));
    expect(
      (screen.getByRole('button', { name: 'Save author' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save author' }));
    expect(gateway.configureIdentity).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    choose(third);
    await screen.findByRole('button', { name: 'Commit author: Third Author' });
    await screen.findByText('FROM_NEW_PROJECT');
    resolveOther(other);
    resolveOldDiff('@@ -1 +1 @@\n-old\n+FROM_OLD_PROJECT\n');
    await waitFor(() => expect(localStorage.getItem('spinel.repository')).toBe(third.root));
    expect(screen.queryByRole('button', { name: 'Commit author: Other Author' })).toBeNull();
    expect(document.body.textContent).not.toContain('FROM_OLD_PROJECT');
  });

  it('blocks repository switching while a write is running', async () => {
    catalog();
    snapshots();
    let resolveCommit!: (outcome: unknown) => void;
    gateway.commit.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCommit = resolve;
        }),
    );
    await workspace();
    gateway.snapshot.mockRejectedValueOnce(new Error('Project temporarily unavailable'));
    choose(other);
    await screen.findByText(/Project temporarily unavailable/);
    const requestsBeforeWrite = gateway.snapshot.mock.calls.length;
    fireEvent.change(screen.getByRole('textbox', { name: 'Commit summary' }), {
      target: { value: 'Pending commit' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Commit 2 files' }));
    await screen.findByText('Creating commit…');
    const retry = screen.getByRole('button', { name: 'Retry' });
    expect((retry as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(retry);
    expect(gateway.snapshot).toHaveBeenCalledTimes(requestsBeforeWrite);
    menu();
    const details = document.querySelector<HTMLDetailsElement>('.repository-picker')!;
    expect(details.open).toBe(false);
    details.open = true;
    const target = screen.getByRole('button', {
      name: `Switch to repository ${other.name} (${other.root})`,
    });
    expect((target as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(target);
    expect(gateway.snapshot).toHaveBeenCalledTimes(requestsBeforeWrite);
    resolveCommit({
      id: initial.head,
      summary: 'Pending commit',
      warning: 'Review the result',
      confirmed: false,
    });
    await screen.findByText('Review the result');
    expect(
      gateway.snapshot.mock.calls
        .slice(requestsBeforeWrite)
        .every((call) => call[0] === initial.root),
    ).toBe(true);
  });

  it('removes entries without Git writes, switches away from a removed active repository, and stays closed when the last one is removed', async () => {
    catalog();
    snapshots();
    await workspace();
    menu();
    fireEvent.click(
      screen.getByRole('button', { name: `Remove ${initial.root} from repository list` }),
    );
    await screen.findByRole('button', { name: 'Commit author: Other Author' });
    const details = document.querySelector<HTMLDetailsElement>('.repository-picker')!;
    if (!details.open) menu();
    fireEvent.click(
      screen.getByRole('button', { name: `Remove ${other.root} from repository list` }),
    );
    await screen.findByText('Good work starts here.');
    expect(JSON.parse(localStorage.getItem('spinel.repositories')!).repositories).toEqual([]);
    expect(localStorage.getItem('spinel.repository')).toBeNull();
    const requests = gateway.snapshot.mock.calls.length;
    fireEvent.keyDown(document, { key: 'r', ctrlKey: true });
    expect(gateway.snapshot).toHaveBeenCalledTimes(requests);
    expect(gateway.commit).not.toHaveBeenCalled();
    expect(gateway.switchBranch).not.toHaveBeenCalled();
  });

  it('warns if persistence fails but keeps the repository switch working in memory', async () => {
    catalog();
    snapshots();
    const original = Storage.prototype.setItem;
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (key === 'spinel.repositories') throw new Error('Storage full');
      return original.call(this, key, value);
    });
    try {
      await workspace();
      choose(other);
      await screen.findByRole('button', { name: 'Commit author: Other Author' });
      expect(screen.getByText(/The repository list could not be saved/)).toBeTruthy();
      choose(initial);
      await screen.findByRole('button', { name: 'Commit author: Test Author' });
    } finally {
      spy.mockRestore();
    }
  });
});

it('retains both repository drafts in memory even if all persistent writes fail', async () => {
  const other = {
    ...initial,
    root: '/tmp/memory-only-project',
    name: 'Memory Project',
    authorName: 'Memory Author',
  };
  localStorage.setItem(
    'spinel.repositories',
    JSON.stringify({
      version: 1,
      repositories: [initial, other].map(({ root, name }) => ({ root, name })),
    }),
  );
  gateway.snapshot.mockImplementation(async (path: string) =>
    path === other.root ? structuredClone(other) : structuredClone(initial),
  );
  const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('Storage unavailable');
  });
  const choose = (repository: RepositorySnapshot) => {
    fireEvent.click(document.querySelector('.repository-picker summary')!);
    fireEvent.click(
      screen.getByRole('button', {
        name: `Switch to repository ${repository.name} (${repository.root})`,
      }),
    );
  };
  try {
    await workspace();
    fireEvent.change(screen.getByRole('textbox', { name: 'Commit summary' }), {
      target: { value: 'Memory draft A' },
    });
    choose(other);
    await screen.findByRole('button', { name: 'Commit author: Memory Author' });
    fireEvent.change(screen.getByRole('textbox', { name: 'Commit summary' }), {
      target: { value: 'Memory draft B' },
    });
    choose(initial);
    await screen.findByRole('button', { name: 'Commit author: Test Author' });
    expect(
      (screen.getByRole('textbox', { name: 'Commit summary' }) as HTMLInputElement).value,
    ).toBe('Memory draft A');
    choose(other);
    await screen.findByRole('button', { name: 'Commit author: Memory Author' });
    expect(
      (screen.getByRole('textbox', { name: 'Commit summary' }) as HTMLInputElement).value,
    ).toBe('Memory draft B');
  } finally {
    spy.mockRestore();
  }
});

describe('compact operation feedback', () => {
  it.each([
    ['fetch', 'Fetch origin', 'Fetching origin…'],
    ['push', 'Publish branch', 'Pushing to origin…'],
  ] as const)(
    'keeps %s feedback on its button and leaves cancellation accessible',
    async (kind, idleLabel, busyLabel) => {
      let reject!: (reason: string) => void;
      gateway[kind].mockImplementation(
        () =>
          new Promise((_, fail) => {
            reject = fail;
          }),
      );
      gateway.cancel.mockResolvedValue(true);
      await workspace();
      fireEvent.change(screen.getByRole('textbox', { name: 'Commit summary' }), {
        target: { value: 'Retain my draft' },
      });
      fireEvent.click(screen.getByRole('button', { name: idleLabel }));
      const active = await screen.findByRole('button', { name: busyLabel });
      expect(active.getAttribute('aria-busy')).toBe('true');
      expect(active.querySelector('.spinning')).toBeTruthy();
      expect(document.querySelector('.operation-banner')).toBeNull();
      expect(document.querySelector('.content-heading')).toBeNull();
      expect(screen.queryByText('A little progress, ready to commit.')).toBeNull();
      expect(document.querySelector('.repository-toolbar')!.hasAttribute('inert')).toBe(false);
      const commit = screen.getByRole('button', { name: 'Commit 2 files' }) as HTMLButtonElement;
      expect(commit.disabled).toBe(true);
      expect(commit.getAttribute('aria-busy')).toBeNull();
      expect((screen.getByRole('combobox', { name: 'Remote' }) as HTMLSelectElement).disabled).toBe(
        true,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      const cancelling = await screen.findByRole('button', { name: 'Cancelling…' });
      expect(cancelling.getAttribute('aria-busy')).toBe('true');
      expect(
        (screen.getByRole('button', { name: 'Cancelling operation' }) as HTMLButtonElement)
          .disabled,
      ).toBe(true);
      reject('Operation cancelled.');
      await screen.findByText('Operation cancelled.');
      await screen.findByRole('button', { name: idleLabel });
      expect(
        (screen.getByRole('textbox', { name: 'Commit summary' }) as HTMLInputElement).value,
      ).toBe('Retain my draft');
      expect(screen.getByRole('button', { name: 'Refresh repository (Ctrl R)' })).toBeTruthy();
    },
  );
});

describe('history columns', () => {
  it('places commit files in their own pane and resizes without refetching or disturbing Changes', async () => {
    const commit: Commit = {
      id: 'd'.repeat(40),
      summary: 'A large commit',
      author: 'History Author',
      timestamp: 1700000000,
    };
    const files = Array.from({ length: 120 }, (_, index) => ({
      path: `src/history/file-${index}.ts`,
      status: 'modified' as const,
      staged: false,
    }));
    gateway.history.mockResolvedValue({ commits: [commit], nextOffset: null });
    gateway.commitFiles.mockResolvedValue(files);
    await workspace();
    fireEvent.change(screen.getByRole('textbox', { name: 'Commit summary' }), {
      target: { value: 'Preserve Changes draft' },
    });
    fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    await screen.findByRole('button', { name: /file-119.ts/ });
    const pane = screen.getByRole('region', { name: 'Files in selected commit' });
    expect(pane.contains(screen.getByRole('region', { name: 'Commit files' }))).toBe(true);
    expect(pane.contains(screen.getByRole('listbox', { name: 'Commit history' }))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /file-119.ts/ }));
    await waitFor(() =>
      expect(gateway.diff).toHaveBeenCalledWith(initial.root, files[119].path, commit.id, 'all'),
    );
    const snapshots = gateway.snapshot.mock.calls.length;
    const histories = gateway.history.mock.calls.length;
    const fileRequests = gateway.commitFiles.mock.calls.length;
    const diffs = gateway.diff.mock.calls.length;
    const resizer = screen.getByRole('separator', { name: 'Resize commit files' });
    const previous = Number(resizer.getAttribute('aria-valuenow'));
    fireEvent.keyDown(resizer, { key: 'ArrowLeft' });
    expect(Number(resizer.getAttribute('aria-valuenow'))).toBe(previous - 10);
    expect(gateway.snapshot).toHaveBeenCalledTimes(snapshots);
    expect(gateway.history).toHaveBeenCalledTimes(histories);
    expect(gateway.commitFiles).toHaveBeenCalledTimes(fileRequests);
    expect(gateway.diff).toHaveBeenCalledTimes(diffs);
    fireEvent.click(screen.getByRole('tab', { name: /Changes\s*2/ }));
    expect(
      (screen.getByRole('textbox', { name: 'Commit summary' }) as HTMLInputElement).value,
    ).toBe('Preserve Changes draft');
    expect(screen.queryByRole('separator', { name: 'Resize commit files' })).toBeNull();
    expect(screen.getByRole('separator', { name: 'Resize changes list' })).toBeTruthy();
  });
});

describe('automatic activation refresh', () => {
  it('shows external changes after focus while preserving drafts and existing selection', async () => {
    const app = await workspace();
    await screen.findByText('new');
    fireEvent.change(screen.getByRole('textbox', { name: 'Commit summary' }), {
      target: { value: 'Keep my draft' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include leave-staged.ts in commit' }));
    gateway.snapshot.mockResolvedValue({
      ...initial,
      stateToken: 'external-edit',
      files: [...initial.files, { path: 'external.txt', status: 'untracked', staged: false }],
    });
    gateway.diff.mockResolvedValue('@@ -1 +1 @@\n-old\n+external edit\n');
    const count = gateway.snapshot.mock.calls.length;
    vi.useFakeTimers();
    try {
      fireEvent.focus(window);
      fireEvent.focus(window);
      await act(() => vi.advanceTimersByTimeAsync(350));
      expect(gateway.snapshot).toHaveBeenCalledTimes(count + 1);
      expect(screen.getByText('3 changed files')).toBeTruthy();
      expect(screen.getByText('external edit')).toBeTruthy();
      expect(
        (screen.getByRole('textbox', { name: 'Commit summary' }) as HTMLInputElement).value,
      ).toBe('Keep my draft');
      expect(
        (
          screen.getByRole('checkbox', {
            name: 'Include leave-staged.ts in commit',
          }) as HTMLInputElement
        ).checked,
      ).toBe(false);
      expect(screen.queryByText('Refreshing repository…')).toBeNull();
    } finally {
      app.unmount();
      vi.useRealTimers();
    }
  });

  it('cancels queued refreshes on blur, manual refresh and unmount', async () => {
    const app = await workspace();
    const count = gateway.snapshot.mock.calls.length;
    vi.useFakeTimers();
    try {
      fireEvent.focus(window);
      fireEvent.blur(window);
      await act(() => vi.advanceTimersByTimeAsync(350));
      expect(gateway.snapshot).toHaveBeenCalledTimes(count);
      fireEvent.focus(window);
      fireEvent.click(screen.getByRole('button', { name: 'Refresh repository (Ctrl R)' }));
      await act(() => vi.advanceTimersByTimeAsync(350));
      expect(gateway.snapshot).toHaveBeenCalledTimes(count + 1);
      fireEvent.focus(window);
      app.unmount();
      await act(() => vi.advanceTimersByTimeAsync(350));
      expect(gateway.snapshot).toHaveBeenCalledTimes(count + 1);
    } finally {
      app.unmount();
      vi.useRealTimers();
    }
  });

  it('waits for writes and merges activation with the task completion refresh', async () => {
    let finish!: (result: unknown) => void;
    gateway.commit.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const app = await workspace();
    fireEvent.change(screen.getByRole('textbox', { name: 'Commit summary' }), {
      target: { value: 'Pending write' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Commit 2 files' }));
    const count = gateway.snapshot.mock.calls.length;
    vi.useFakeTimers();
    try {
      fireEvent.blur(window);
      fireEvent.focus(window);
      await act(() => vi.advanceTimersByTimeAsync(350));
      expect(gateway.snapshot).toHaveBeenCalledTimes(count);
      await act(async () => {
        finish({
          id: initial.head,
          summary: 'Pending write',
          confirmed: false,
          warning: 'Review this result',
        });
      });
      expect(gateway.snapshot).toHaveBeenCalledTimes(count + 1);
      await act(() => vi.advanceTimersByTimeAsync(350));
      expect(gateway.snapshot).toHaveBeenCalledTimes(count + 1);
      expect(screen.getByText('Review this result')).toBeTruthy();
    } finally {
      app.unmount();
      vi.useRealTimers();
    }
  });

  it('does not interrupt a repository switch with an activation read of the old project', async () => {
    const other = {
      ...initial,
      root: '/tmp/focus-other',
      name: 'Other Project',
      authorName: 'Other Author',
    };
    localStorage.setItem(
      'spinel.repositories',
      JSON.stringify({
        version: 1,
        repositories: [initial, other].map(({ root, name }) => ({ root, name })),
      }),
    );
    let finish!: (result: RepositorySnapshot) => void;
    gateway.snapshot.mockImplementation(async (root: string) =>
      root === other.root
        ? new Promise<RepositorySnapshot>((resolve) => {
            finish = resolve;
          })
        : structuredClone(initial),
    );
    const app = await workspace();
    fireEvent.click(document.querySelector('.repository-picker summary')!);
    fireEvent.click(
      screen.getByRole('button', { name: `Switch to repository ${other.name} (${other.root})` }),
    );
    vi.useFakeTimers();
    try {
      fireEvent.focus(window);
      await act(() => vi.advanceTimersByTimeAsync(350));
      expect(gateway.snapshot).toHaveBeenCalledTimes(2);
      await act(async () => finish(other));
      expect(screen.getByRole('button', { name: 'Commit author: Other Author' })).toBeTruthy();
      await act(() => vi.advanceTimersByTimeAsync(350));
      expect(gateway.snapshot).toHaveBeenCalledTimes(2);
    } finally {
      app.unmount();
      vi.useRealTimers();
    }
  });

  it('discards an activation read that finishes during a newly started write', async () => {
    const app = await workspace();
    let snapshot!: (value: RepositorySnapshot) => void;
    gateway.snapshot.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          snapshot = resolve;
        }),
    );
    let finish!: (value: unknown) => void;
    gateway.commit.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    fireEvent.change(screen.getByRole('textbox', { name: 'Commit summary' }), {
      target: { value: 'Start after read' },
    });
    vi.useFakeTimers();
    try {
      fireEvent.focus(window);
      await act(() => vi.advanceTimersByTimeAsync(350));
      expect(
        (screen.getByRole('button', { name: 'Commit 2 files' }) as HTMLButtonElement).disabled,
      ).toBe(false);
      fireEvent.click(screen.getByRole('button', { name: 'Commit 2 files' }));
      await act(async () => snapshot({ ...initial, authorName: 'Intermediate write state' }));
      expect(
        screen.queryByRole('button', { name: 'Commit author: Intermediate write state' }),
      ).toBeNull();
      await act(async () =>
        finish({ id: initial.head, summary: 'Start after read', confirmed: false, warning: null }),
      );
      expect(screen.getByRole('button', { name: 'Commit author: Test Author' })).toBeTruthy();
      expect(gateway.snapshot).toHaveBeenCalledTimes(3);
    } finally {
      app.unmount();
      vi.useRealTimers();
    }
  });
});

it('flushes a queued activation after a failed author save that has no completion refresh', async () => {
  const app = await workspace();
  let fail!: (reason: string) => void;
  gateway.configureIdentity.mockImplementation(
    () =>
      new Promise((_, reject) => {
        fail = reject;
      }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Preferences' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), {
    target: { value: 'Author draft' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save author' }));
  const count = gateway.snapshot.mock.calls.length;
  vi.useFakeTimers();
  try {
    fireEvent.focus(window);
    await act(() => vi.advanceTimersByTimeAsync(350));
    expect(gateway.snapshot).toHaveBeenCalledTimes(count);
    await act(async () => fail('Config could not be saved'));
    await act(() => vi.advanceTimersByTimeAsync(350));
    expect(gateway.snapshot).toHaveBeenCalledTimes(count + 1);
    expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe(
      'Author draft',
    );
    expect(screen.getAllByText(/Config could not be saved/).length).toBeGreaterThan(0);
  } finally {
    app.unmount();
    vi.useRealTimers();
  }
});
