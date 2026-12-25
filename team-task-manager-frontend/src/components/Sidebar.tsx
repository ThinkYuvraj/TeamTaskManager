import { useState } from 'react';
import { getRoleLabel, type User } from '../auth/AuthContext';
import type { DashboardView, Project, Role, Theme } from '../types';

type NavItem = {
  view: DashboardView;
  label: string;
  count?: number;
  isPercentage?: boolean;
};

type SidebarProps = {
  user: User | null;
  activeRole: Role;
  activeView: DashboardView;
  onSelectView: (view: DashboardView) => void;
  projects: Project[];
  selectedProjectId: string;
  onSelectProject: (projectId: string) => void;
  counts: {
    board: number;
    tasks: number;
    progress: number;
    overdue: number;
    teams: number;
    organizations: number;
    groups: number;
    tickets: number;
  };
  theme: Theme;
  onOpenSettings: () => void;
  onLogout: () => void;
};

export default function Sidebar({
  user,
  activeRole,
  activeView,
  onSelectView,
  projects,
  selectedProjectId,
  onSelectProject,
  counts,
  onOpenSettings,
  onLogout,
}: SidebarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems: NavItem[] =
    activeRole === 'super_admin'
      ? [
          { view: 'status', label: 'Overview' },
          { view: 'organizations', label: 'Organizations', count: counts.organizations },
          { view: 'teams', label: 'Admins & Users', count: counts.teams },
          { view: 'groups', label: 'Groups', count: counts.groups },
          { view: 'tickets', label: 'Tickets', count: counts.tickets },
        ]
      : activeRole === 'admin'
      ? [
          { view: 'board', label: 'Board', count: counts.board },
          { view: 'tasks', label: 'Backlog', count: counts.tasks },
          { view: 'status', label: 'Progress', count: counts.progress, isPercentage: true },
          { view: 'overdue', label: 'Overdue', count: counts.overdue },
          { view: 'groups', label: 'Groups', count: counts.groups },
          { view: 'tickets', label: 'Tickets', count: counts.tickets },
          { view: 'teams', label: 'Team', count: counts.teams },
        ]
      : [
          { view: 'tasks', label: 'Backlog', count: counts.tasks },
          { view: 'board', label: 'Board', count: counts.board },
          { view: 'status', label: 'Progress', count: counts.progress, isPercentage: true },
          { view: 'overdue', label: 'Overdue', count: counts.overdue },
          { view: 'groups', label: 'Groups', count: counts.groups },
          { view: 'tickets', label: 'Tickets', count: counts.tickets },
          { view: 'teams', label: 'Team', count: counts.teams },
        ];

  const contextSubtext = [user?.organizationName, user?.groupName].filter(Boolean).join(' · ');

  return (
    <>
      <div className="ttm-mobile-bar">
        <span className="ttm-mobile-bar-title">Team Task Manager</span>
        <button
          type="button"
          className="ttm-mobile-menu-btn"
          aria-expanded={mobileOpen}
          aria-controls="projects"
          onClick={() => setMobileOpen((open) => !open)}
        >
          {mobileOpen ? 'Close' : 'Menu'}
        </button>
      </div>

      {mobileOpen ? (
        <div
          className="ttm-sidebar-backdrop"
          aria-hidden="true"
          onClick={() => setMobileOpen(false)}
        />
      ) : null}

      <aside
        id="projects"
        className={`gh-sidebar gh-unified-sidebar is-drawer-mode ${mobileOpen ? 'is-open' : ''}`}
        aria-label="Workspace navigation and projects"
      >
        <div className="gh-sidebar-profile">
          <h1>Team Task Manager</h1>
          <p>{contextSubtext || user?.name || user?.email || getRoleLabel(activeRole)}</p>
        </div>

        {activeRole !== 'super_admin' ? (
          <section className="gh-side-section">
            <label className="gh-side-label" htmlFor="sidebar-project-select">
              Project
            </label>
            <select
              id="sidebar-project-select"
              aria-label="Project"
              className="ttm-sidebar-project-select"
              value={selectedProjectId}
              onChange={(e) => {
                onSelectProject(e.target.value);
                setMobileOpen(false);
              }}
            >
              <option value="">All projects</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </section>
        ) : null}

        <nav className="gh-side-section" aria-label="Dashboard navigation">
          <div className="gh-side-label">
            {activeRole === 'super_admin' ? 'Management' : 'Workspace'}
          </div>
          <div className="gh-side-nav-list">
            {navItems.map(({ view, label, count, isPercentage }) => (
              <button
                key={view}
                type="button"
                className={`gh-side-nav-item ${activeView === view ? 'is-active' : ''} ${
                  view === 'overdue' && (count ?? 0) > 0 ? 'is-danger' : ''
                }`}
                onClick={() => {
                  onSelectView(view);
                  setMobileOpen(false);
                }}
              >
                <span>{label}</span>
                {count !== undefined ? <b>{isPercentage ? `${count}%` : count}</b> : null}
              </button>
            ))}
          </div>
        </nav>

        <div className="ttm-sidebar-footer">
          <button
            type="button"
            className="ttm-sidebar-settings-btn"
            onClick={() => {
              onOpenSettings();
              setMobileOpen(false);
            }}
          >
            <span className="ttm-sidebar-settings-label">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
              Settings
            </span>
          </button>

          <div className="ttm-sidebar-identity">
            <span>Signed in as</span>
            <strong>{getRoleLabel(activeRole)}</strong>
          </div>

          <button
            type="button"
            className="gh-btn ttm-sidebar-logout"
            onClick={onLogout}
          >
            Log out
          </button>
        </div>
      </aside>
    </>
  );
}
