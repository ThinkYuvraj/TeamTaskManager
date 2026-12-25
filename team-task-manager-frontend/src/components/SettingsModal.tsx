import { getRoleLabel, type User } from '../auth/AuthContext';
import type { Role, Theme } from '../types';

type SettingsModalProps = {
  open: boolean;
  onClose: () => void;
  theme: Theme;
  onToggleTheme: () => void;
  defaultMineOnly: boolean;
  onToggleDefaultMineOnly: () => void;
  user: User | null;
  activeRole: Role;
};

export default function SettingsModal({
  open,
  onClose,
  theme,
  onToggleTheme,
  defaultMineOnly,
  onToggleDefaultMineOnly,
  user,
  activeRole,
}: SettingsModalProps) {
  if (!open) return null;

  const isDark = theme === 'dark';
  const authProviderLabel = user?.authProvider === 'google' ? 'Google' : 'Local';

  return (
    <div className="ttm-modal-backdrop" onClick={onClose}>
      <div
        className="ttm-modal glass"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ttm-modal-head">
          <h2 id="settings-modal-title">Workspace settings</h2>
          <button
            type="button"
            className="ttm-inline-icon-btn"
            aria-label="Close settings"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <div className="ttm-settings-row">
          <div>
            <strong>Appearance</strong>
            <span>Switch between Light and Dark theme</span>
          </div>
          <button
            type="button"
            className="ttm-settings-switch"
            role="switch"
            aria-checked={isDark}
            aria-label="Dark theme"
            onClick={onToggleTheme}
          >
            <span className="ttm-theme-track">
              <span className="ttm-theme-thumb" />
            </span>
            <span>{isDark ? 'Dark' : 'Light'}</span>
          </button>
        </div>

        {activeRole !== 'super_admin' ? (
          <div className="ttm-settings-row">
            <div>
              <strong>Default to my tasks only</strong>
              <span>Automatically filter Board and Backlog to tasks assigned to you</span>
            </div>
            <button
              type="button"
              className="ttm-settings-switch"
              role="switch"
              aria-checked={defaultMineOnly}
              aria-label="My tasks only preference"
              onClick={onToggleDefaultMineOnly}
            >
              <span className="ttm-theme-track">
                <span className="ttm-theme-thumb" />
              </span>
              <span>{defaultMineOnly ? 'On' : 'Off'}</span>
            </button>
          </div>
        ) : null}

        <div className="ttm-settings-row">
          <div>
            <strong>Account context</strong>
            <span>
              {user?.name || 'Workspace User'} ({user?.email || 'No email'}) · {getRoleLabel(activeRole)}
            </span>
            <span>
              Auth Provider: {authProviderLabel} · Organization: {user?.organizationName || 'Global workspace'}
              {user?.groupName ? ` · Department: ${user.groupName}` : ''}
              {user?.jobTitle ? ` · ${user.jobTitle}` : ''}
            </span>
          </div>
        </div>

        <div className="ttm-modal-actions">
          <button type="button" className="gh-btn gh-btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
