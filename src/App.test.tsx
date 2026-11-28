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
}));
vi.mock('./services/git', () => ({ git: gateway, chooseRepository: vi.fn() }));
const initial: RepositorySnapshot = {
  root: '/tmp/spinel-ui-test',
  name: 'test-repository',
  branch: 'main',
  branches: ['main'],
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
