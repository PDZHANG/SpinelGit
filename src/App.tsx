import { useEffect, useRef, useState } from 'react';
import { Command, FolderGit2, FolderOpen, History, Info, Moon, Sun, X } from 'lucide-react';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  IconButton,
  Input,
  ResizablePanels,
  Tabs,
} from './components/ui';
import { AppHeader, StatusBar } from './components/layout/AppShell';
import { RepositoryToolbar } from './components/repository/RepositoryToolbar';
import { PullFeedback } from './components/repository/PullFeedback';
import { IdentityForm } from './components/repository/IdentityForm';
import { useHistory } from './hooks/useHistory';
import { HistoryList } from './components/repository/HistoryList';
import { useRepositoryView } from './hooks/useRepositoryView';
import { useCommitDraft } from './hooks/useCommitDraft';
import { useGitOperation } from './hooks/useGitOperation';
import type {
  BranchOutcome,
  PullOutcome,
  CreateBranchRequest,
  SwitchBranchRequest,
} from './domain/git';
import { CommitComposer } from './components/repository/CommitComposer';
import { DiffViewer } from './components/repository/DiffViewer';
import { FileList } from './components/repository/FileList';
import { useCommitFiles, useFileDiff, useRepository } from './hooks/useRepository';
import { chooseRepository, git } from './services/git';
import './styles/tokens.css';
import './styles/app.css';

type Tab = 'changes' | 'history';
const layouts = {
  changes: {
    defaultWidths: [304],
    minWidths: [220, 320],
    separatorLabels: ['Resize changes list'],
  },
  history: {
    defaultWidths: [280, 250],
    minWidths: [200, 180, 300],
    separatorLabels: ['Resize commit list', 'Resize commit files'],
  },
};
const readStorage = (key: string, fallback: string) => {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
};

export default function App() {
  const operation = useGitOperation();
  const {
    repository,
    repositories,
    loading,
    error,
    failedRoot,
    requestedRoot,
    unavailable,
    persistenceWarning,
    open,
    forget,
    refresh,
    retry,
  } = useRepository({ busy: operation.busy, isBusy: operation.isBusy });
  const {
    tab,
    setTab,
    selectedFile,
    setSelectedFile,
    selectedCommit,
    setSelectedCommit,
    checked,
    setChecked,
    filter,
    setFilter,
    scope,
    setScope,
  } = useRepositoryView(repository?.root, repository?.files);
  const draft = useCommitDraft(repository?.root);
  const { summary, description, setSummary, setDescription } = draft;
  const [warning, setWarning] = useState('');
  const [pullFeedback, setPullFeedback] = useState<PullOutcome | null>(null);
  useEffect(() => {
    setPullFeedback(null);
  }, [repository?.root]);
  const [notice, setNotice] = useState('');
  const [dialog, setDialog] = useState<'settings' | 'help' | 'repository' | null>(null);
  const [repoPath, setRepoPath] = useState('');
  const [theme, setTheme] = useState(() => readStorage('spinel.theme', 'light'));
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const history = useHistory(repository?.root, repository?.head, tab === 'history');
  const commit = history.commits.find((item) => item.id === selectedCommit);
  const historic = useCommitFiles(repository?.root, tab === 'history' ? commit?.id : undefined);
  const files = tab === 'changes' ? (repository?.files ?? []) : historic.files;
  const selected = files.find((file) => file.path === selectedFile) ?? files[0];
  const diff = useFileDiff(
    repository?.root,
    selected?.path,
    tab === 'history' ? commit?.id : undefined,
    repository?.stateToken,
    tab === 'changes' ? scope : 'all',
  );

  function notify(message: string) {
    setNotice(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setNotice(''), 5000);
  }
  useEffect(() => () => clearTimeout(toastTimer.current), []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('spinel.theme', theme);
    } catch {
      /* Optional persistence. */
    }
  }, [theme]);
  useEffect(() => {
    setSelectedCommit(history.commits[0]?.id);
  }, [repository?.root, repository?.head, history.commits[0]?.id]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'r') {
        event.preventDefault();
        refresh();
      }
      if (!operation.busy && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o') {
        event.preventDefault();
        setDialog('repository');
      }
      if (
        event.key === '/' &&
        !(event.target instanceof HTMLInputElement) &&
        !(event.target instanceof HTMLTextAreaElement)
      ) {
        event.preventDefault();
        document.querySelector<HTMLInputElement>('[aria-label="Filter changed files"]')?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [refresh, operation.busy]);

  const identityReason =
    git.mode === 'desktop' && (!repository?.authorName || !repository.authorEmail)
      ? 'Set your commit author in Preferences.'
      : '';
  const blockedReason =
    (repository && unavailable[repository.root]
      ? 'Reopen or locate this repository before committing.'
      : '') ||
    repository?.operationState ||
    (repository?.files.some((file) => file.status === 'conflicted')
      ? 'Resolve conflicts before committing.'
      : repository?.branch.startsWith('Detached ·')
        ? 'Switch to a branch before committing.'
        : identityReason
          ? identityReason
          : loading
            ? 'Refreshing repository…'
            : '');

  async function submitCommit() {
    if (
      !repository ||
      loading ||
      operation.busy ||
      blockedReason ||
      !summary.trim() ||
      !checked.size
    )
      return;
    if (git.mode === 'demo') {
      notify(`Preview ready: “${summary}” · ${checked.size} files. No commit was created.`);
      return;
    }
    setWarning('');
    try {
      const outcome = await operation.run('commit', 'Creating commit…', (id) =>
        git.commit(
          repository.root,
          { paths: [...checked], summary, description, expectedState: repository.stateToken },
          id,
        ),
      );
      if (outcome.confirmed) {
        draft.clear();
        notify(`Committed ${outcome.id.slice(0, 7)} · ${outcome.summary}`);
      }
      if (outcome.warning) setWarning(outcome.warning);
    } catch {
      /* Keep the draft and show the persistent operation error. */
    } finally {
      refresh();
    }
  }
  async function synchronize(kind: 'fetch' | 'push', remote: string) {
    setPullFeedback(null);
    if (!repository || operation.busy || loading || unavailable[repository.root]) return;
    if (git.mode === 'demo') {
      notify('Demo mode does not contact remote repositories.');
      return;
    }
    try {
      await operation.run(
        kind,
        kind === 'push' ? `Pushing to ${remote}…` : `Fetching ${remote}…`,
        (id) =>
          kind === 'push'
            ? git.push(repository.root, remote, repository.head ?? '', id).then(() => {})
            : git.fetch(repository.root, remote, id),
      );
      notify(kind === 'push' ? `Pushed ${repository.branch} to ${remote}.` : `Fetched ${remote}.`);
    } catch {
      /* Inline error includes authentication or non-fast-forward diagnostics. */
    } finally {
      refresh();
    }
  }
  async function pullChanges() {
    if (
      !repository ||
      !repository.pullTarget ||
      operation.busy ||
      loading ||
      unavailable[repository.root]
    )
      return;
    if (git.mode === 'demo') {
      notify('Demo mode does not contact remotes or pull commits. Open the desktop app to pull.');
      return;
    }
    setWarning('');
    setPullFeedback(null);
    try {
      const outcome = await operation.run(
        'pull',
        `Pulling ${repository.pullTarget.remote}… · fast-forward only`,
        (id) =>
          git.pull(
            repository.root,
            { expectedState: repository.stateToken, target: repository.pullTarget! },
            id,
          ),
      );
      if (outcome.status === 'updated' || outcome.status === 'up-to-date') notify(outcome.message);
      else setPullFeedback(outcome);
    } catch {
      /* Persistent operation error shows fetch, credential and stale review diagnostics. */
    } finally {
      refresh();
    }
  }
  async function changeBranch(
    request: SwitchBranchRequest | CreateBranchRequest,
  ): Promise<BranchOutcome> {
    if (!repository || operation.busy || loading || unavailable[repository.root])
      throw new Error('Wait for the repository to finish refreshing.');
    if (git.mode === 'demo') throw new Error('Open the desktop app to change real branches.');
    setWarning('');
    setPullFeedback(null);
    try {
      const outcome = await operation.run(
        'branch',
        'name' in request ? 'Creating branch…' : 'Switching branch…',
        (id) =>
          'name' in request
            ? git.createBranch(repository.root, request, id)
            : git.switchBranch(repository.root, request, id),
      );
      if (outcome.confirmed) {
        setSelectedFile(undefined);
        setFilter('');
        setScope('all');
        changeTab('changes');
        notify(
          `${'name' in request ? 'Created and switched to' : 'Switched to'} ${outcome.branch}.`,
        );
      }
      if (outcome.warning) setWarning(outcome.warning);
      return outcome;
    } finally {
      refresh();
    }
  }
  async function saveIdentity(name: string, email: string) {
    if (!repository || git.mode === 'demo')
      throw new Error('Open a local repository to configure its author.');
    if (loading || unavailable[repository.root])
      throw new Error('Wait for the repository to be available before saving its author.');
    await operation.run('identity', 'Saving author…', () =>
      git.configureIdentity(repository.root, name, email),
    );
    refresh();
  }

  function toggle(path: string) {
    setChecked((previous) => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }
  function changeTab(next: Tab) {
    setTab(next);
    setSelectedFile(undefined);
    setFilter('');
  }
  function selectRepository(path: string) {
    if (operation.isBusy()) return;
    setWarning('');
    setPullFeedback(null);
    operation.dismissError();
    setNotice('');
    clearTimeout(toastTimer.current);
    open(path);
  }
  function removeRepository(path: string) {
    if (operation.isBusy()) return;
    if (path === repository?.root) {
      setWarning('');
      setPullFeedback(null);
      operation.dismissError();
      setNotice('');
    }
    forget(path);
  }
  async function browse() {
    if (operation.isBusy()) return;
    try {
      const path = await chooseRepository();
      if (path) {
        selectRepository(path);
        setDialog(null);
      } else if (git.mode === 'demo')
        notify(
          'Browser preview uses a demo repository. Open the desktop app to browse local folders.',
        );
    } catch (reason) {
      notify(String(reason));
    }
  }

  return (
    <div className="app-shell">
      <AppHeader
        demo={git.mode === 'demo'}
        theme={theme}
        onToggleTheme={() => setTheme(theme === 'light' ? 'dark' : 'light')}
        onHelp={() => setDialog('help')}
        onPreferences={() => setDialog('settings')}
      />

      <RepositoryToolbar
        repository={repository}
        loading={loading}
        refresh={refresh}
        repositories={repositories}
        requestedRoot={requestedRoot}
        unavailable={unavailable}
        onSelectRepository={selectRepository}
        onRemoveRepository={removeRepository}
        onOpen={() => setDialog('repository')}
        onFetch={(remote) => {
          void synchronize('fetch', remote);
        }}
        onPull={() => {
          void pullChanges();
        }}
        onPush={(remote) => {
          void synchronize('push', remote);
        }}
        busy={operation.busy}
        cancelling={operation.cancelling}
        operationKind={operation.kind}
        operationLabel={operation.label}
        demo={git.mode === 'demo'}
        onCancel={() => {
          void operation.cancel();
        }}
        onSwitchBranch={changeBranch}
        onCreateBranch={changeBranch}
      />

      {error && (
        <div className="error-banner" role="alert">
          <Info size={16} />
          <span>
            <strong>Could not open {failedRoot}</strong>
            <br />
            {error}
            {repository
              ? repository.root === failedRoot
                ? ' Cached state is shown until this repository is available again.'
                : ' Your current repository is still open.'
              : ''}
          </span>
          <Button variant="ghost" disabled={operation.busy} onClick={() => setDialog('repository')}>
            Choose another repository
          </Button>
          <Button
            variant="ghost"
            disabled={operation.busy}
            onClick={() => {
              if (failedRoot) selectRepository(failedRoot);
              else if (!operation.isBusy()) retry();
            }}
          >
            Retry
          </Button>
        </div>
      )}

      {persistenceWarning && (
        <div className="operation-warning" role="status">
          <Info size={16} />
          <span>{persistenceWarning}</span>
        </div>
      )}

      {operation.error && (
        <div className="operation-error" role="alert">
          <Info size={16} />
          <pre>{operation.error}</pre>
          <IconButton icon={X} label="Dismiss operation error" onClick={operation.dismissError} />
        </div>
      )}
      {warning && (
        <div className="operation-warning" role="alert">
          <Info size={16} />
          <span>{warning}</span>
          <IconButton icon={X} label="Dismiss warning" onClick={() => setWarning('')} />
        </div>
      )}

      {pullFeedback && (
        <PullFeedback
          outcome={pullFeedback}
          onDismiss={() => setPullFeedback(null)}
          onChanges={() => changeTab('changes')}
          onHistory={() => changeTab('history')}
          onRefresh={refresh}
        />
      )}

      {repository ? (
        <main
          className={`workspace workspace--${tab}`}
          inert={loading && requestedRoot !== repository.root}
        >
          <ResizablePanels key={tab} {...layouts[tab]} storageKey={`spinel.layout.${tab}`}>
            <aside className="changes-panel">
              <Tabs<Tab>
                items={[
                  { value: 'changes', label: 'Changes', count: repository.files.length },
                  { value: 'history', label: 'History' },
                ]}
                value={tab}
                onChange={changeTab}
                label="Repository views"
              />
              <div
                className={`sidebar-content ${tab === 'history' ? 'history-content' : ''}`}
                role="tabpanel"
                id={`panel-${tab}`}
                aria-labelledby={`tab-${tab}`}
              >
                {tab === 'changes' ? (
                  <>
                    <div className="file-list-heading">
                      <label>
                        <Checkbox
                          aria-label="Select all changed files"
                          disabled={operation.busy}
                          checked={files.length > 0 && checked.size === files.length}
                          indeterminate={checked.size > 0 && checked.size < files.length}
                          onChange={() =>
                            setChecked(
                              checked.size === files.length
                                ? new Set()
                                : new Set(files.map((file) => file.path)),
                            )
                          }
                        />
                        <span>{files.length} changed files</span>
                      </label>
                      <span className="selected-count">{checked.size} selected</span>
                    </div>
                    <FileList
                      files={files}
                      selected={selected?.path}
                      onSelect={setSelectedFile}
                      checked={checked}
                      onToggle={toggle}
                      filter={filter}
                      onFilter={setFilter}
                      disabled={operation.busy}
                    />
                  </>
                ) : (
                  <>
                    <div className="history-heading">
                      <History size={14} />
                      <span>Recent commits</span>
                      <span title="Loaded commits">
                        <Badge>
                          {history.commits.length}
                          {history.hasMore ? '+' : ''}
                        </Badge>
                      </span>
                    </div>
                    <HistoryList
                      key={`${repository.root}:${repository.head}`}
                      commits={history.commits}
                      selected={selectedCommit}
                      onSelect={(id) => {
                        setSelectedCommit(id);
                        setSelectedFile(undefined);
                      }}
                      loading={history.loading}
                      error={history.error}
                      hasMore={history.hasMore}
                      onLoadMore={() => {
                        void history.loadMore();
                      }}
                    />
                  </>
                )}
              </div>
              {tab === 'changes' ? (
                <CommitComposer
                  branch={repository.branch}
                  count={checked.size}
                  summary={summary}
                  description={description}
                  onSummary={setSummary}
                  onDescription={setDescription}
                  onSubmit={() => {
                    void submitCommit();
                  }}
                  demo={git.mode === 'demo'}
                  busy={operation.busy}
                  submitting={operation.kind === 'commit'}
                  cancelling={operation.cancelling}
                  blockedReason={blockedReason}
                  blockedMessage={blockedReason === identityReason ? '' : blockedReason}
                />
              ) : null}
            </aside>
            {tab === 'history' && (
              <section className="commit-files-panel" aria-label="Files in selected commit">
                <div className="history-file-label">
                  Changed files <Badge>{files.length}</Badge>
                </div>
                {historic.error ? (
                  <p className="inline-error" role="alert">
                    {historic.error}
                  </p>
                ) : historic.loading ? (
                  <p className="list-empty">Loading commit…</p>
                ) : (
                  <FileList
                    files={files}
                    selected={selected?.path}
                    onSelect={setSelectedFile}
                    checked={checked}
                    onToggle={toggle}
                    filter={filter}
                    onFilter={setFilter}
                    label="Commit files"
                    readOnly
                  />
                )}
              </section>
            )}
            <div className="content-panel">
              {tab === 'history' && commit && (
                <div className="content-heading">
                  <div>
                    <h1 title={commit.summary}>{commit.summary}</h1>
                    <p>
                      {commit.author} ·{' '}
                      {new Date(commit.timestamp * 1000).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}{' '}
                      · {commit.id.slice(0, 7)}
                    </p>
                  </div>
                </div>
              )}
              <DiffViewer
                file={selected}
                patch={diff.patch}
                loading={diff.loading}
                error={diff.error}
                onNotice={notify}
                scope={scope}
                onScopeChange={tab === 'changes' ? setScope : undefined}
              />
            </div>
          </ResizablePanels>
        </main>
      ) : (
        <main className="welcome">
          <EmptyState
            icon={FolderGit2}
            title={loading ? 'Opening your workspace…' : 'Good work starts here.'}
          >
            <p>
              Give your repositories a little room to breathe.
              <br />
              Open a local Git repository to get started.
            </p>
            <Button variant="primary" onClick={() => setDialog('repository')}>
              <FolderOpen size={17} /> Open repository <kbd>Ctrl O</kbd>
            </Button>
          </EmptyState>
        </main>
      )}

      <StatusBar
        repository={repository}
        loading={loading}
        demo={git.mode === 'demo'}
        onConfigureAuthor={() => setDialog('settings')}
        busy={operation.busy}
      />

      {notice && (
        <div className="toast" role="status">
          <Info size={17} />
          <span>{notice}</span>
          <IconButton icon={X} label="Dismiss notification" onClick={() => setNotice('')} />
        </div>
      )}
      <Dialog
        open={dialog === 'repository'}
        title="Open a repository"
        onClose={() => setDialog(null)}
      >
        <p className="dialog-description">
          {git.mode === 'demo'
            ? 'You are exploring the browser demo. Local repositories are available in the Tauri desktop app.'
            : 'Choose a local folder that already contains a Git repository.'}
        </p>
        <Button className="browse-button" disabled={operation.busy} onClick={browse}>
          <FolderOpen size={17} /> Browse folders
        </Button>
        {git.mode === 'desktop' && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (repoPath.trim()) {
                selectRepository(repoPath.trim());
                setDialog(null);
              }
            }}
          >
            <label className="field-label" htmlFor="repo-path">
              Or enter an absolute path
            </label>
            <Input
              id="repo-path"
              placeholder="/home/you/Projects/my-repo"
              value={repoPath}
              onChange={(event) => setRepoPath(event.target.value)}
              required
              disabled={operation.busy}
            />
            <div className="dialog-footer">
              <Button variant="ghost" onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={operation.busy}>
                Open repository
              </Button>
            </div>
          </form>
        )}
        {git.mode === 'demo' && (
          <div className="dialog-footer">
            <Button variant="primary" onClick={() => setDialog(null)}>
              Back to demo
            </Button>
          </div>
        )}
      </Dialog>
      <Dialog
        open={dialog === 'settings'}
        title="Make yourself at home"
        onClose={() => setDialog(null)}
      >
        <p className="dialog-description">Small preferences for your everyday workspace.</p>
        <div className="setting-row">
          <span>
            <strong>Appearance</strong>
            <small>Choose the light that feels right.</small>
          </span>
          <div className="theme-options">
            <Button
              variant={theme === 'light' ? 'primary' : 'secondary'}
              onClick={() => setTheme('light')}
            >
              <Sun size={15} /> Light
            </Button>
            <Button
              variant={theme === 'dark' ? 'primary' : 'secondary'}
              onClick={() => setTheme('dark')}
            >
              <Moon size={15} /> Dark
            </Button>
          </div>
        </div>
        <div className="setting-row">
          <span>
            <strong>Git engine</strong>
            <small>System Git · selected-file commits</small>
          </span>
          <Badge tone="success">{git.mode === 'demo' ? 'Demo' : 'Native CLI'}</Badge>
        </div>
        {repository && git.mode === 'desktop' && (
          <IdentityForm
            repository={repository}
            disabled={operation.busy || loading || !!unavailable[repository.root]}
            saving={operation.kind === 'identity'}
            onSave={saveIdentity}
          />
        )}
        <p className="settings-note">
          SpinelGit 0.1.0 · Built with Tauri & React.
          <br />
          Selected-file commits, fetch, and push use your system Git configuration.
        </p>
      </Dialog>
      <Dialog
        open={dialog === 'help'}
        title="A few useful shortcuts"
        onClose={() => setDialog(null)}
      >
        <p className="dialog-description">Keep your hands on the keyboard.</p>
        {[
          ['Open repository', 'Ctrl O'],
          ['Refresh repository', 'Ctrl R'],
          ['Filter files', '/'],
          ['Close a dialog or menu', 'Esc'],
        ].map(([label, key]) => (
          <div className="shortcut-row" key={key}>
            <span>{label}</span>
            <kbd>{key}</kbd>
          </div>
        ))}
        <div className="help-note">
          <Command size={18} />
          <p>
            Review all, staged, or unstaged changes. Commits include every current change in
            selected files; unselected staged content is preserved.
          </p>
        </div>
      </Dialog>
    </div>
  );
}
