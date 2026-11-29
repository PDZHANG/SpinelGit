import { CircleHelp, GitBranch, LoaderCircle, Moon, Settings2, Sun } from 'lucide-react';
import { Badge, IconButton } from '../ui';
import type { RepositorySnapshot } from '../../domain/git';

export function AppHeader({
  demo,
  theme,
  onToggleTheme,
  onHelp,
  onPreferences,
}: {
  demo: boolean;
  theme: string;
  onToggleTheme: () => void;
  onHelp: () => void;
  onPreferences: () => void;
}) {
  return (
    <header className="app-header">
      <div className="brand">
        <img className="brand-mark" src="/spinel.svg" alt="" aria-hidden="true" />
        <strong>
          Spinel<span>Git</span>
        </strong>
        <span className="header-divider" />
        <span className="workspace-label">Workspace</span>
      </div>
      <div className="header-actions">
        <Badge tone="accent">{demo ? 'Demo workspace' : 'Local repository'}</Badge>
        <IconButton
          icon={theme === 'light' ? Moon : Sun}
          label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
          onClick={onToggleTheme}
        />
        <IconButton icon={CircleHelp} label="Help and shortcuts" onClick={onHelp} />
        <IconButton icon={Settings2} label="Preferences" onClick={onPreferences} />
      </div>
    </header>
  );
}

export function StatusBar({
  repository,
  loading,
  demo,
}: {
  repository: RepositorySnapshot | null;
  loading: boolean;
  demo: boolean;
}) {
  return (
    <footer className="status-bar">
      <div>
        <span className={`connection-dot ${loading ? 'is-loading' : ''}`} />
        {loading ? (
          <>
            <LoaderCircle size={12} className="spinning" /> Refreshing repository
          </>
        ) : demo ? (
          'Demo data · no repository is modified'
        ) : (
          'Local workspace'
        )}
        {repository && (
          <>
            <span className="footer-separator">|</span>
            <GitBranch size={12} />
            <span>{repository.branch}</span>
          </>
        )}
      </div>
      <div>
        <span className="linux-tag">Linux first</span>
        <span className="footer-separator">·</span>
        <span>v0.1.0-dev</span>
      </div>
    </footer>
  );
}
