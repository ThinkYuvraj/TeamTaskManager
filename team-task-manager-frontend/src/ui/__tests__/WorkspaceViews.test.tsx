import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../../auth/AuthContext';
import GroupsView from '../../components/GroupsView';
import OrganizationsView from '../../components/OrganizationsView';
import TicketsView from '../../components/TicketsView';
import Dashboard from '../../pages/Dashboard';
import { queryKeys } from '../../lib/queryKeys';
import type { Group, Organization, Ticket, UserOption } from '../../types';
import { ensureLocalStorage } from './testHelpers';

ensureLocalStorage();

const superAdminUser = {
  id: 'sa-1',
  name: 'Root Master',
  email: 'master@company.test',
  role: 'super_admin' as const,
  authProvider: 'local' as const,
};

const sampleOrgs: Organization[] = [
  {
    id: 'org-1',
    name: 'Northstar Labs',
    description: 'Core engineering org',
    status: 'active',
    leaderId: 'admin-1',
    leaderName: 'Alice Leader',
    leaderEmail: 'alice@northstar.test',
    groupsCount: 1,
    employeesCount: 1,
  },
];

const sampleUsers: UserOption[] = [
  superAdminUser,
  {
    id: 'admin-1',
    name: 'Alice Leader',
    email: 'alice@northstar.test',
    role: 'admin',
    authProvider: 'local',
    organizationId: 'org-1',
    organizationName: 'Northstar Labs',
    createdAt: '2026-12-25T10:00:00.000Z',
  },
  {
    id: 'admin-google-2',
    name: 'Grace GoogleAdmin',
    email: 'grace@external.test',
    role: 'admin',
    authProvider: 'google',
    organizationId: null,
    organizationName: null,
    createdAt: '2026-12-25T10:30:00.000Z',
  },
  {
    id: 'emp-1',
    name: 'Bob Engineer',
    email: 'bob@northstar.test',
    role: 'employee',
    authProvider: 'local',
    organizationId: 'org-1',
    organizationName: 'Northstar Labs',
    groupId: 'grp-1',
    groupName: 'Tech',
    createdAt: '2026-12-25T10:20:00.000Z',
  },
];

const sampleGroups: Group[] = [
  {
    id: 'grp-1',
    name: 'Tech',
    description: 'Platform engineering',
    organizationId: 'org-1',
    organizationName: 'Northstar Labs',
    employeesCount: 1,
    employees: [
      {
        id: 'emp-1',
        name: 'Bob Engineer',
        email: 'bob@northstar.test',
        role: 'employee',
        groupId: 'grp-1',
        organizationId: 'org-1',
        jobTitle: 'Backend Engineer',
      },
    ],
  },
];

const sampleTickets: Ticket[] = [
  {
    id: 'tkt-1',
    ticketNumber: 'TKT-A101',
    title: 'Staging VPN access blocked',
    description: 'Need VPN role provisioned for Tech team',
    category: 'access',
    priority: 'high',
    status: 'open',
    targetLevel: 'admin',
    organizationId: 'org-1',
    organizationName: 'Northstar Labs',
    groupId: 'grp-1',
    groupName: 'Tech',
    createdBy: 'emp-1',
    createdByName: 'Bob Engineer',
    createdByRole: 'employee',
    assignedTo: 'admin-1',
    assignedToName: 'Alice Leader',
    comments: [],
    createdAt: '2026-12-25T09:00:00.000Z',
  },
];

describe('Organizations, Groups, Tickets & Super Admin Console Views', () => {
  beforeEach(() => {
    ensureLocalStorage();
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('OrganizationsView renders organizations and invalidates TanStack Query caches on create', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const onCloseCreate = vi.fn();
    const onSuccess = vi.fn();

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          organization: {
            id: 'org-2',
            name: 'Atlas Product',
            status: 'active',
            groupsCount: 0,
            employeesCount: 0,
          },
        }),
        { status: 201 }
      )
    );

    render(
      <QueryClientProvider client={queryClient}>
        <OrganizationsView
          userId="sa-1"
          organizations={sampleOrgs}
          users={sampleUsers}
          createOpen={true}
          onCloseCreate={onCloseCreate}
          onOpenCreate={vi.fn()}
          onSuccess={onSuccess}
          onError={vi.fn()}
        />
      </QueryClientProvider>
    );

    expect(screen.getByText('Northstar Labs')).toBeInTheDocument();
    expect(screen.getByText(/Alice Leader \(alice@northstar\.test\)/)).toBeInTheDocument();

    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Organization name'), {
      target: { value: 'Atlas Product' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create organization' }));

    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalledWith('Organization created: Atlas Product');
    });
    expect(onCloseCreate).toHaveBeenCalled();
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.organizations('sa-1'),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.users('sa-1'),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.groups('sa-1'),
    });
  });

  it('GroupsView renders department groups, onboards an employee, and invalidates TanStack Query caches', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const onSuccess = vi.fn();

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          employee: {
            id: 'emp-2',
            name: 'Carol QA',
            email: 'carol@northstar.test',
            role: 'employee',
          },
          group: sampleGroups[0],
        }),
        { status: 201 }
      )
    );

    render(
      <QueryClientProvider client={queryClient}>
        <GroupsView
          user={{
            id: 'admin-1',
            name: 'Alice Leader',
            email: 'alice@northstar.test',
            role: 'admin',
            organizationId: 'org-1',
            organizationName: 'Northstar Labs',
          }}
          activeRole="admin"
          groups={sampleGroups}
          organizations={sampleOrgs}
          users={sampleUsers}
          createOpen={false}
          onCloseCreate={vi.fn()}
          onOpenCreate={vi.fn()}
          onSuccess={onSuccess}
          onError={vi.fn()}
        />
      </QueryClientProvider>
    );

    expect(screen.getByText('Tech')).toBeInTheDocument();
    expect(screen.getByText('Bob Engineer')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Onboard employee' }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Employee full name'), {
      target: { value: 'Carol QA' },
    });
    fireEvent.change(within(dialog).getByLabelText('Login email'), {
      target: { value: 'carol@northstar.test' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Initial password/i), {
      target: { value: 'secret123' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Onboard employee' }));

    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalledWith('Onboarded Carol QA into Tech');
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.groups('admin-1'),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.users('admin-1'),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.projects('admin-1'),
    });
  });

  it('TicketsView renders tickets, creates a ticket, posts a comment, and invalidates tickets cache', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const onCloseCreate = vi.fn();
    const onSuccess = vi.fn();

    const updatedTicket: Ticket = {
      ...sampleTickets[0],
      comments: [
        {
          id: 'c-1',
          authorName: 'Alice Leader',
          authorRole: 'admin',
          body: 'Investigating VPN role now',
        },
      ],
    };

    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ticket: {
              ...sampleTickets[0],
              id: 'tkt-2',
              ticketNumber: 'TKT-B202',
              title: 'Build runner timeout',
            },
          }),
          { status: 201 }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ticket: updatedTicket }), { status: 201 })
      );

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <TicketsView
          user={{
            id: 'admin-1',
            name: 'Alice Leader',
            email: 'alice@northstar.test',
            role: 'admin',
            organizationId: 'org-1',
            organizationName: 'Northstar Labs',
          }}
          activeRole="admin"
          tickets={sampleTickets}
          organizations={sampleOrgs}
          groups={sampleGroups}
          users={sampleUsers}
          createOpen={true}
          onCloseCreate={onCloseCreate}
          onOpenCreate={vi.fn()}
          onSuccess={onSuccess}
          onError={vi.fn()}
        />
      </QueryClientProvider>
    );

    expect(screen.getByText(/TKT-A101 · Staging VPN access blocked/)).toBeInTheDocument();

    const createDialog = screen.getByRole('dialog', { name: 'Raise ticket' });
    fireEvent.change(within(createDialog).getByLabelText('Title'), {
      target: { value: 'Build runner timeout' },
    });
    fireEvent.change(within(createDialog).getByLabelText('Description'), {
      target: { value: 'CI job exceeds 10m timeout' },
    });
    fireEvent.click(within(createDialog).getByRole('button', { name: 'Submit ticket' }));

    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalledWith('Ticket raised: TKT-B202');
    });
    expect(onCloseCreate).toHaveBeenCalled();

    rerender(
      <QueryClientProvider client={queryClient}>
        <TicketsView
          user={{
            id: 'admin-1',
            name: 'Alice Leader',
            email: 'alice@northstar.test',
            role: 'admin',
            organizationId: 'org-1',
            organizationName: 'Northstar Labs',
          }}
          activeRole="admin"
          tickets={sampleTickets}
          organizations={sampleOrgs}
          groups={sampleGroups}
          users={sampleUsers}
          createOpen={false}
          onCloseCreate={onCloseCreate}
          onOpenCreate={vi.fn()}
          onSuccess={onSuccess}
          onError={vi.fn()}
        />
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByText(/TKT-A101 · Staging VPN access blocked/));
    const drawer = await screen.findByRole('dialog', { name: 'TKT-A101' });
    expect(drawer).toHaveClass('kb-drawer', 'glass');

    fireEvent.change(within(drawer).getByPlaceholderText('Write an update or reply...'), {
      target: { value: 'Investigating VPN role now' },
    });
    fireEvent.click(within(drawer).getByRole('button', { name: 'Post comment' }));

    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalledWith('Comment posted');
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.tickets('admin-1'),
    });
  });

  it('Super Admin Overview & Admins & Users render management-only sidebar and auto-entries for Local & Google registrations', async () => {
    localStorage.setItem('ttm_token', 'sa-token');
    localStorage.setItem('ttm_user', JSON.stringify(superAdminUser));

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/auth/me')) {
        return new Response(JSON.stringify({ user: superAdminUser }), { status: 200 });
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
        return new Response(JSON.stringify({ users: sampleUsers }), { status: 200 });
      }
      if (url.endsWith('/api/organizations')) {
        return new Response(JSON.stringify({ organizations: sampleOrgs }), { status: 200 });
      }
      if (url.endsWith('/api/groups')) {
        return new Response(JSON.stringify({ groups: sampleGroups }), { status: 200 });
      }
      if (url.endsWith('/api/tickets')) {
        return new Response(JSON.stringify({ tickets: sampleTickets }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <MemoryRouter initialEntries={['/master/progress']}>
            <Dashboard routeRole="super_admin" routeView="status" />
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>
    );

    expect(await screen.findByText('Recent Account Registrations')).toBeInTheDocument();
    expect(screen.getByText(/Grace GoogleAdmin \(grace@external\.test\)/)).toBeInTheDocument();
    expect(screen.getAllByText('Google').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Local').length).toBeGreaterThan(0);

    // Management-only sidebar: Overview, Organizations, Admins & Users, Groups, Tickets, Settings, Log out
    const nav = screen.getByRole('navigation', { name: /dashboard navigation/i });
    expect(within(nav).getByRole('button', { name: /overview/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /organizations/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /admins & users/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /groups/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /tickets/i })).toBeInTheDocument();
    expect(within(nav).queryByRole('button', { name: /^board$/i })).toBeNull();
    expect(within(nav).queryByRole('button', { name: /^backlog$/i })).toBeNull();

    // Switch to Admins & Users view
    rerender(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <MemoryRouter initialEntries={['/master/team']}>
            <Dashboard routeRole="super_admin" routeView="teams" />
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>
    );

    expect(await screen.findByRole('heading', { name: 'Admins & Users' })).toBeInTheDocument();
    expect(screen.getByText('Grace GoogleAdmin')).toBeInTheDocument();
    expect(screen.getByText('Bob Engineer')).toBeInTheDocument();
  });
});
