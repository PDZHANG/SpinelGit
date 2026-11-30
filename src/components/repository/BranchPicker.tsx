import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown, GitBranch, GitFork, Info, Plus, LoaderCircle } from 'lucide-react';
import type {
  Branch,
  BranchOutcome,
  CreateBranchRequest,
  RepositorySnapshot,
  SwitchBranchRequest,
} from '../../domain/git';
import { branchNameError, branchUnavailable } from '../../lib/branches';
import { Button, Checkbox, Dialog, Input, Popover, SearchField } from '../ui';

type Props = {
  repository: RepositorySnapshot;
  disabled: boolean;
  busy: boolean;
  cancelling: boolean;
  demo: boolean;
  onCancel: () => void;
  onSwitch: (request: SwitchBranchRequest) => Promise<BranchOutcome>;
  onCreate: (request: CreateBranchRequest) => Promise<BranchOutcome>;
};

export function BranchPicker({
  repository,
  disabled,
  busy,
  cancelling,
  demo,
  onCancel,
  onSwitch,
  onCreate,
}: Props) {
  const [query, setQuery] = useState('');
  const [creation, setCreation] = useState<RepositorySnapshot | null>(null);
  const [destination, setDestination] = useState<{
    branch: Branch;
    repository: RepositorySnapshot;
  } | null>(null);
  const [name, setName] = useState('');
  const [base, setBase] = useState('HEAD');
  const [carry, setCarry] = useState(false);
  const [error, setError] = useState('');
  const [touched, setTouched] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const dialogWasOpen = useRef(false);
  useEffect(() => {
    const open = !!creation || !!destination;
    if (!open && dialogWasOpen.current)
      list.current?.closest('details')?.querySelector('summary')?.focus();
    dialogWasOpen.current = open;
  }, [creation, destination]);
  const matches = repository.branches.filter((b) =>
    b.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  );
  const blocked =
    repository.operationState ||
    (repository.files.some((f) => f.status === 'conflicted')
      ? 'Resolve conflicts before changing branches.'
      : '');
  const validation = branchNameError(name, creation?.branches ?? []);
  const baseHead =
    base === 'HEAD' ? creation?.head : creation?.branches.find((b) => b.reference === base)?.head;

  function move(event: KeyboardEvent) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const buttons = Array.from(
      list.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [],
    );
    if (!buttons.length) return;
    event.preventDefault();
    const index = buttons.indexOf(event.target as HTMLButtonElement);
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? buttons.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next].focus();
  }
  async function switchTo(branch: Branch, reviewed: RepositorySnapshot, carryChanges: boolean) {
    setError('');
    try {
      const result = await onSwitch({
        reference: branch.reference,
        expectedHead: branch.head ?? '',
        expectedState: reviewed.stateToken,
        carryChanges,
      });
      if (result.confirmed) setDestination(null);
      else setError(result.warning ?? 'Verify the current branch before retrying.');
    } catch (reason) {
      setError(String(reason));
    }
  }
  function choose(branch: Branch) {
    setError('');
    if (repository.files.length) setDestination({ branch, repository });
    else void switchTo(branch, repository, false);
  }
  function openCreate() {
    setCreation(repository);
    setName(query);
    setBase('HEAD');
    setCarry(false);
    setTouched(false);
    setError('');
  }
  function cancelButton() {
    return busy ? (
      <Button disabled={cancelling} onClick={onCancel}>
        {cancelling ? 'Cancelling…' : 'Cancel operation'}
      </Button>
    ) : null;
  }
  function reviewLatest() {
    setError('');
    if (creation) {
      setCreation(repository);
      setCarry(false);
      if (
        base !== 'HEAD' &&
        !repository.branches.some((branch) => branch.reference === base && branch.head)
      )
        setBase('HEAD');
    }
    if (destination) {
      const branch = repository.branches.find(
        (branch) => branch.reference === destination.branch.reference,
      );
      setDestination(
        branch && !branchUnavailable(branch, repository.branches) ? { branch, repository } : null,
      );
    }
  }
  function actionError() {
    return error ? (
      <div className="branch-action-error">
        <p role="alert">{error}</p>
        <Button disabled={disabled} onClick={reviewLatest}>
          Review latest state
        </Button>
      </div>
    ) : null;
  }
  return (
    <>
      <Popover
        className="branch-picker"
        disabled={disabled}
        onOpen={() => {
          setQuery('');
        }}
        trigger={
          <>
            <span className="toolbar-icon">
              {busy ? (
                <LoaderCircle size={20} className="spinning" />
              ) : (
                <GitBranch size={20} strokeWidth={1.6} />
              )}
            </span>
            <span className="toolbar-label">
              <small>
                {busy ? (cancelling ? 'Cancelling…' : 'Updating branch…') : 'Current branch'}
              </small>
              <strong title={repository.branch}>{repository.branch}</strong>
            </span>
            <ChevronDown size={15} />
          </>
        }
      >
        <div className="branch-menu-heading">
          <strong>Switch branch</strong>
          <span>{repository.branches.length}</span>
        </div>
        <div
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              list.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
            }
          }}
        >
          <SearchField
            label="Search branches"
            placeholder="Find a branch…"
            value={query}
            onValueChange={setQuery}
          />
        </div>
        {repository.branch.startsWith('Detached ·') && (
          <p className="branch-note">
            <Info size={14} /> Detached HEAD. Create a branch to keep your work.
          </p>
        )}
        <div ref={list} className="branch-menu-list" onKeyDown={move}>
          {(['local', 'remote'] as const).map((kind) => {
            const group = matches.filter((b) => b.kind === kind);
            if (!group.length) return null;
            return (
              <div
                key={kind}
                role="group"
                aria-label={kind === 'local' ? 'Local branches' : 'Remote branches'}
              >
                <div className="menu-label">
                  {kind === 'local' ? 'LOCAL BRANCHES' : 'REMOTE BRANCHES'}
                </div>
                {group.map((branch) => {
                  const unavailable = branchUnavailable(branch, repository.branches);
                  return (
                    <button
                      key={branch.reference}
                      className={`menu-item branch-menu-item ${branch.current ? 'is-current' : ''}`}
                      aria-label={`${branch.kind === 'remote' ? 'Track' : 'Switch to'} ${branch.name}`}
                      disabled={!!unavailable || !!blocked || disabled}
                      title={unavailable || blocked || branch.reference}
                      onClick={() => choose(branch)}
                    >
                      {kind === 'local' ? <GitBranch size={16} /> : <GitFork size={16} />}
                      <span>
                        <strong>{branch.name}</strong>
                        <small>
                          {branch.current
                            ? branch.head
                              ? 'Current branch'
                              : 'No commits yet'
                            : branch.worktreePath
                              ? 'In another worktree'
                              : unavailable
                                ? unavailable
                                : branch.upstream
                                  ? `Tracking ${branch.upstream}`
                                  : kind === 'remote'
                                    ? `Create local ${branch.localName}`
                                    : 'Local branch'}
                        </small>
                      </span>
                      {branch.current && <Check size={15} />}
                    </button>
                  );
                })}
              </div>
            );
          })}
          {!matches.length && <p className="list-empty">No branches match “{query}”.</p>}
        </div>
        {blocked && <p className="branch-note">{blocked}</p>}
        {!repository.head && !blocked && (
          <p className="branch-note">Create your first commit to start a new branch.</p>
        )}
        <div className="branch-menu-footer">
          <Button
            disabled={disabled || !!blocked || !repository.head}
            title={
              blocked ||
              (!repository.head ? 'Create a commit first' : 'Create and switch to a new branch')
            }
            onClick={openCreate}
          >
            <Plus size={16} /> New branch…
          </Button>
          <small>
            {demo
              ? 'Demo · branch writes are disabled'
              : 'Remote branches reflect your last fetch.'}
          </small>
        </div>
      </Popover>
      <Dialog
        open={!!creation}
        title="Create a branch"
        focusFirstField
        dismissible={!busy}
        onClose={() => setCreation(null)}
      >
        {creation && (
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              setTouched(true);
              if (validation || !baseHead || busy || (creation.files.length > 0 && !carry)) return;
              setError('');
              try {
                const result = await onCreate({
                  name,
                  startPoint: base,
                  expectedHead: baseHead,
                  expectedState: creation.stateToken,
                  carryChanges: carry,
                });
                if (result.confirmed) setCreation(null);
                else setError(result.warning ?? 'Verify the current branch before retrying.');
              } catch (reason) {
                setError(String(reason));
              }
            }}
          >
            <p className="dialog-description">
              A new branch lets you work on changes independently. You’ll switch to it after
              creation.
            </p>
            <label htmlFor="branch-name" className="field-label">
              Name
            </label>
            <Input
              id="branch-name"
              value={name}
              placeholder="feature/my-change"
              disabled={busy}
              onBlur={() => setTouched(true)}
              onChange={(event) => {
                setTouched(true);
                setName(event.target.value);
              }}
              aria-invalid={touched && !!validation}
              aria-describedby="branch-name-help"
            />
            <p
              id="branch-name-help"
              className={touched && validation ? 'branch-field-error' : 'branch-field-help'}
            >
              {touched && validation
                ? validation
                : 'Use / to organize branches, for example feature/new-layout.'}
            </p>
            <label htmlFor="branch-base" className="field-label">
              Create branch based on…
            </label>
            <select
              id="branch-base"
              className="text-input branch-base-select"
              value={base}
              disabled={busy}
              onChange={(event) => setBase(event.target.value)}
            >
              <option value="HEAD">Current HEAD · {creation.branch}</option>
              {(['local', 'remote'] as const).map((kind) => (
                <optgroup
                  key={kind}
                  label={kind === 'local' ? 'Local branches' : 'Remote branches'}
                >
                  {creation.branches
                    .filter((b) => b.kind === kind && b.head)
                    .map((b) => (
                      <option key={b.reference} value={b.reference}>
                        {b.name}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
            {!!creation.files.length && (
              <label className="branch-carry-option">
                <Checkbox
                  checked={carry}
                  disabled={busy}
                  onChange={(event) => setCarry(event.target.checked)}
                />
                <span>
                  Bring my {creation.files.length} uncommitted{' '}
                  {creation.files.length === 1 ? 'change' : 'changes'} to the new branch
                  <small>
                    Staged and unstaged changes travel together. Git will stop if files would be
                    overwritten.
                  </small>
                </span>
              </label>
            )}
            {demo && <p className="branch-note">Open the desktop app to create a real branch.</p>}
            {actionError()}
            <div className="dialog-footer">
              {cancelButton()}
              <Button disabled={busy} onClick={() => setCreation(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={busy}
                disabled={
                  busy || !!validation || !baseHead || (!!creation.files.length && !carry) || demo
                }
              >
                {busy ? (cancelling ? 'Cancelling…' : 'Creating branch…') : 'Create branch'}
              </Button>
            </div>
          </form>
        )}
      </Dialog>
      <Dialog
        open={!!destination}
        title="Bring your changes?"
        dismissible={!busy}
        onClose={() => setDestination(null)}
      >
        {destination && (
          <>
            <p className="dialog-description">
              You have {destination.repository.files.length} uncommitted{' '}
              {destination.repository.files.length === 1 ? 'change' : 'changes'} on{' '}
              <strong>{destination.repository.branch}</strong>.
            </p>
            <div className="branch-destination">
              <GitBranch size={18} />
              <span>
                Switch to<strong>{destination.branch.localName ?? destination.branch.name}</strong>
                {destination.branch.kind === 'remote' && (
                  <small>Tracking {destination.branch.name}</small>
                )}
              </span>
            </div>
            <p className="branch-dialog-note">
              Your staged and unstaged changes will move with you. If files would be overwritten,
              Git will stop the switch. To leave changes on the current branch, cancel and commit
              them first.
            </p>
            {demo && <p className="branch-note">Open the desktop app to switch real branches.</p>}
            {actionError()}
            <div className="dialog-footer">
              {cancelButton()}
              <Button
                disabled={busy}
                title={destination.repository.branch}
                onClick={() => setDestination(null)}
              >
                Stay on current branch
              </Button>
              <Button
                variant="primary"
                loading={busy}
                disabled={busy || demo}
                onClick={() => {
                  void switchTo(destination.branch, destination.repository, true);
                }}
              >
                {busy ? (cancelling ? 'Cancelling…' : 'Switching…') : 'Bring changes and switch'}
              </Button>
            </div>
          </>
        )}
      </Dialog>
    </>
  );
}
