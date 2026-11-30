import { useEffect, useState } from 'react';
import type { RepositorySnapshot } from '../../domain/git';
import { Button, Input } from '../ui';

export function IdentityForm({
  repository,
  disabled,
  saving,
  onSave,
}: {
  repository: RepositorySnapshot;
  disabled: boolean;
  saving: boolean;
  onSave: (name: string, email: string) => Promise<void>;
}) {
  const [name, setName] = useState(repository.authorName);
  const [email, setEmail] = useState(repository.authorEmail);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    setName(repository.authorName);
    setEmail(repository.authorEmail);
    setSaved(false);
  }, [repository.root, repository.authorName, repository.authorEmail]);
  return (
    <form
      className="identity-form"
      onSubmit={(event) => {
        event.preventDefault();
        setSaved(false);
        setError('');
        void onSave(name, email)
          .then(() => setSaved(true))
          .catch((reason) => setError(String(reason)));
      }}
    >
      <h3>Commit author</h3>
      <p>
        Saved only for <strong>{repository.name}</strong>. Your global Git identity is unchanged.
      </p>
      <label className="field-label" htmlFor="author-name">
        Name
      </label>
      <Input
        id="author-name"
        required
        disabled={disabled}
        autoComplete="name"
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          setSaved(false);
        }}
      />
      <label className="field-label" htmlFor="author-email">
        Email
      </label>
      <Input
        id="author-email"
        type="email"
        required
        disabled={disabled}
        autoComplete="email"
        value={email}
        onChange={(event) => {
          setEmail(event.target.value);
          setSaved(false);
        }}
      />
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-footer">
        <span className="identity-saved" role="status">
          {saved ? 'Author saved for this repository.' : ''}
        </span>
        <Button
          type="submit"
          loading={saving}
          variant="primary"
          disabled={disabled || !name.trim() || !email.trim()}
        >
          {saving ? 'Saving author…' : 'Save author'}
        </Button>
      </div>
    </form>
  );
}
