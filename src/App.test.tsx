import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { RepositorySnapshot } from './domain/git';
import App from './App';

const gateway = vi.hoisted(() => ({
  mode: 'desktop' as const,
  snapshot: vi.fn(),
  diff: vi.fn(),
  commitFiles: vi.fn(),
  commit: vi.fn(),
  fetch: vi.fn(),
  push: vi.fn(),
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
  commits: [],
  upstream: null,
  ahead: 0,
  behind: 0,
  head: 'a'.repeat(40),
  stateToken: 'reviewed-state',
  operationState: null,
  authorName: 'Test Author',
  authorEmail: 'test@example.invalid',
  remotes: [{ name: 'origin', pushUrl: '/tmp/test-remote.git' }],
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
