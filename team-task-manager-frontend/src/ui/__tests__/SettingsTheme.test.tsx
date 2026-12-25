import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import { AuthProvider } from '../../auth/AuthContext';
import Dashboard from '../../pages/Dashboard';
import { ensureLocalStorage } from './testHelpers';

ensureLocalStorage();

describe('Sidebar SettingsModal & Theme Toggle', () => {
  beforeEach(() => {
    ensureLocalStorage();
    localStorage.clear();
    document.documentElement.dataset.theme = 'light';
    document.documentElement.style.colorScheme = 'light';
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('opens SettingsModal (.ttm-modal.glass) from Sidebar Settings button, toggles Light/Dark theme on data-theme, and has no .ttm-theme-shell', async () => {
    const adminUser = {
      id: 'user-admin-1',
      email: 'admin@acme.test',
      name: 'Acme Leader',
      role: 'admin',
      authProvider: 'local',
      organizationId: 'org-1',
      organizationName: 'Acme Corp',
    };

    localStorage.setItem('ttm_token', 'test-token');
    localStorage.setItem('ttm_user', JSON.stringify(adminUser));

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/auth/me')) {
        return new Response(JSON.stringify({ user: adminUser }), { status: 200 });
      }
      if (url.endsWith('/api/projects')) {
        return new Response(JSON.stringify({ projects: [] }), { status: 200 });
      }
      if (url.endsWith('/api/tasks/dashboard')) {
        return new Response(
          JSON.stringify({
            summary: {
              totalProjects: 0,
              totalTasks: 0,
              completedTasks: 0,
              pendingTasks: 0,
              inProgressTasks: 0,
              overdueTasks: 0,
            },
            tasks: [],
            recentActivity: [],
            teamProgress: [],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/api/auth/users')) {
        return new Response(JSON.stringify({ users: [adminUser] }), { status: 200 });
      }
      if (url.endsWith('/api/organizations')) {
        return new Response(JSON.stringify({ organizations: [] }), { status: 200 });
      }
      if (url.endsWith('/api/groups')) {
        return new Response(JSON.stringify({ groups: [] }), { status: 200 });
      }
      if (url.endsWith('/api/tickets')) {
        return new Response(JSON.stringify({ tickets: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <MemoryRouter initialEntries={['/admin/board']}>
            <Dashboard routeRole="admin" routeView="board" />
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>
    );

    expect(container.querySelector('.ttm-theme-shell')).toBeNull();
    expect(document.querySelector('.ttm-theme-shell')).toBeNull();

    const settingsBtn = await screen.findByRole('button', { name: /settings/i });
    fireEvent.click(settingsBtn);

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveClass('ttm-modal', 'glass');
    expect(screen.getByText('Workspace settings')).toBeInTheDocument();

    const themeSwitch = screen.getByRole('switch', { name: /dark theme/i });
    expect(themeSwitch).toHaveAttribute('aria-checked', 'false');
    expect(document.documentElement.dataset.theme).toBe('light');

    fireEvent.click(themeSwitch);

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('dark');
    });
    expect(localStorage.getItem('ttm_theme')).toBe('dark');
    expect(themeSwitch).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(themeSwitch);
    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('light');
    });
    expect(localStorage.getItem('ttm_theme')).toBe('light');
  });

  it('never renders a floating .ttm-theme-shell pill in App root', () => {
    window.history.pushState({}, '', '/employee/login');
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    );

    expect(container.querySelector('.ttm-theme-shell')).toBeNull();
    expect(document.querySelector('.ttm-theme-shell')).toBeNull();
  });
});
