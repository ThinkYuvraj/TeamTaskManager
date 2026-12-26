import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getRoleBasePath, useAuth } from '../auth/AuthContext';
import { apiFetch, getErrorMessage } from '../frontend-api';
import { queryKeys } from '../lib/queryKeys';
import Sidebar from '../components/Sidebar';
import SettingsModal from '../components/SettingsModal';
import NotificationsModal from '../components/NotificationsModal';
import OrganizationsView from '../components/OrganizationsView';
import GroupsView from '../components/GroupsView';
import TicketsView from '../components/TicketsView';
import TaskDrawer from '../components/TaskDrawer';
import type {
  AppNotification,
  DashboardPayload,
  DashboardView,
  Group,
  Organization,
  Project,
  ProjectMember,
  ProjectRole,
  Role,
  Task,
  TaskPriority,
  TaskStatus,
  Theme,
  Ticket,
  UserOption,
} from '../types';

export type { DashboardView };

type TaskStatusFilter = 'all' | TaskStatus;

const VIEW_TO_SEGMENT: Record<DashboardView, string> = {
  board: 'board',
  tasks: 'tasks',
  status: 'progress',
  overdue: 'overdue',
  teams: 'team',
  organizations: 'organizations',
  groups: 'groups',
  tickets: 'tickets',
};

const MINE_ONLY_PREF_KEY = 'ttm_pref_mine_only';
const THEME_KEY = 'ttm_theme';

function toIsoDate(value: string) {
  if (!value) return null;
  return new Date(`${value}T12:00:00.000Z`).toISOString();
}

function label(value: string) {
  return value.replace('_', ' ').replace(/\b\w/g, (char) => char.toUpperCase());
}

function initials(value?: string) {
  if (!value) return '?';
  return value
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

function percent(part: number, total: number) {
  return total ? Math.round((part / total) * 100) : 0;
}

function readMineOnlyPref(activeRouteRole: Role): boolean {
  const stored = localStorage.getItem(MINE_ONLY_PREF_KEY);
  if (stored === 'true') return true;
  if (stored === 'false') return false;
  return activeRouteRole === 'employee';
}

export default function Dashboard({
  routeRole,
  routeView,
  theme: propTheme,
  onToggleTheme: propOnToggleTheme,
}: {
  routeRole?: Role;
  routeView?: DashboardView;
  theme?: Theme;
  onToggleTheme?: () => void;
}) {
  const { user, token, logout } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const activeRouteRole: Role = routeRole ?? user?.role ?? 'employee';
  const roleBasePath = getRoleBasePath(activeRouteRole);
  const activeView: DashboardView =
    routeView ?? (activeRouteRole === 'employee' ? 'tasks' : 'board');

  const [internalTheme, setInternalTheme] = useState<Theme>(() => {
    const stored = localStorage.getItem(THEME_KEY);
    return stored === 'dark' ? 'dark' : 'light';
  });
  const theme = propTheme ?? internalTheme;
  const toggleTheme =
    propOnToggleTheme ??
    (() => {
      setInternalTheme((prev) => {
        const next = prev === 'dark' ? 'light' : 'dark';
        document.documentElement.dataset.theme = next;
        document.documentElement.style.colorScheme = next;
        localStorage.setItem(THEME_KEY, next);
        return next;
      });
    });

  const setActiveView = (view: DashboardView) => {
    navigate(`${roleBasePath}/${VIEW_TO_SEGMENT[view]}`);
  };

  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [taskSearch, setTaskSearch] = useState('');
  const [taskStatusFilter, setTaskStatusFilter] = useState<TaskStatusFilter>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TaskPriority>('all');
  const [assigneeFilter, setAssigneeFilter] = useState('all');
  const [defaultMineOnly, setDefaultMineOnly] = useState<boolean>(() =>
    readMineOnlyPref(activeRouteRole)
  );
  const [mineOnly, setMineOnly] = useState<boolean>(() => readMineOnlyPref(activeRouteRole));
  const [sortBy, setSortBy] = useState<'due' | 'priority' | 'updated'>('due');
  const [issueSidebarFilter, setIssueSidebarFilter] = useState<
    'all' | 'open' | 'done' | 'overdue'
  >('open');
  const [taskDraft, setTaskDraft] = useState<Task | null>(null);
  const [dragId, setDragId] = useState('');
  const [dragOverCol, setDragOverCol] = useState<TaskStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // Modals
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [newProjectModalOpen, setNewProjectModalOpen] = useState(false);
  const [newTaskModalOpen, setNewTaskModalOpen] = useState(false);
  const [createOrgOpen, setCreateOrgOpen] = useState(false);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [createTicketOpen, setCreateTicketOpen] = useState(false);
  const [createAccountOpen, setCreateAccountOpen] = useState(false);
  const [assignOrgUser, setAssignOrgUser] = useState<UserOption | null>(null);
  const [assignOrgId, setAssignOrgId] = useState('');
  const [projectSettingsOpen, setProjectSettingsOpen] = useState(false);
  const [deleteProjectConfirmOpen, setDeleteProjectConfirmOpen] = useState(false);
  const [resetPwUser, setResetPwUser] = useState<UserOption | null>(null);
  const [resetPwValue, setResetPwValue] = useState('');
  const [deleteAccountUser, setDeleteAccountUser] = useState<UserOption | null>(null);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);

  const projectsQuery = useQuery({
    queryKey: queryKeys.projects(user?.id),
    queryFn: () => apiFetch<{ projects: Project[] }>('/api/projects'),
    enabled: Boolean(token),
  });

  const dashboardQuery = useQuery({
    queryKey: queryKeys.dashboard(user?.id),
    queryFn: () => apiFetch<DashboardPayload>('/api/tasks/dashboard'),
    enabled: Boolean(token),
  });

  const usersQuery = useQuery({
    queryKey: queryKeys.users(user?.id),
    queryFn: () => apiFetch<{ users: UserOption[] }>('/api/auth/users'),
    enabled: Boolean(token),
  });

  const organizationsQuery = useQuery({
    queryKey: queryKeys.organizations(user?.id),
    queryFn: () => apiFetch<{ organizations: Organization[] }>('/api/organizations'),
    enabled: Boolean(token),
  });

  const notificationsQuery = useQuery({
    queryKey: queryKeys.notifications(user?.id),
    queryFn: () =>
      apiFetch<{ notifications: AppNotification[]; unreadCount: number }>('/api/notifications'),
    enabled: Boolean(token),
    refetchInterval: 30_000,
  });

  const markNotifReadMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ notification: AppNotification }>(`/api/notifications/${id}/read`, {
        method: 'PATCH',
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.notifications(user?.id) });
    },
  });

  const markAllNotifReadMutation = useMutation({
    mutationFn: () => apiFetch<{ ok: boolean }>('/api/notifications/read-all', { method: 'PATCH' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.notifications(user?.id) });
    },
  });

  const groupsQuery = useQuery({
    queryKey: queryKeys.groups(user?.id),
    queryFn: () => apiFetch<{ groups: Group[] }>('/api/groups'),
    enabled: Boolean(token),
  });

  const ticketsQuery = useQuery({
    queryKey: queryKeys.tickets(user?.id),
    queryFn: () => apiFetch<{ tickets: Ticket[] }>('/api/tickets'),
    enabled: Boolean(token),
  });

  const projects = useMemo(() => projectsQuery.data?.projects ?? [], [projectsQuery.data]);
  const users = useMemo(() => usersQuery.data?.users ?? [], [usersQuery.data]);
  const sortedUsers = useMemo(() => {
    return [...users].sort((a, b) => {
      if (a.createdAt && b.createdAt) {
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      if (a.createdAt) return -1;
      if (b.createdAt) return 1;
      return 0;
    });
  }, [users]);
  const organizations = useMemo(
    () => organizationsQuery.data?.organizations ?? [],
    [organizationsQuery.data]
  );
  const groups = useMemo(() => groupsQuery.data?.groups ?? [], [groupsQuery.data]);
  const tickets = useMemo(() => ticketsQuery.data?.tickets ?? [], [ticketsQuery.data]);
  const tasks = useMemo(() => dashboardQuery.data?.tasks ?? [], [dashboardQuery.data]);
  const recentActivity = dashboardQuery.data?.recentActivity ?? [];

  const actionMutation = useMutation({
    mutationFn: (action: () => Promise<string>) => action(),
    onMutate: () => {
      setActionMsg(null);
      setErr(null);
    },
    onSuccess: async (message) => {
      setActionMsg(message);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.projects(user?.id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(user?.id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.users(user?.id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.organizations(user?.id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.groups(user?.id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.tickets(user?.id) }),
      ]);
    },
    onError: (e: unknown) => {
      setErr(getErrorMessage(e, 'Action failed'));
    },
  });

  const busy = actionMutation.isPending;
  const isInitialLoading =
    Boolean(token) && (projectsQuery.isLoading || dashboardQuery.isLoading);
  const queryError =
    projectsQuery.error ||
    dashboardQuery.error ||
    usersQuery.error ||
    organizationsQuery.error ||
    groupsQuery.error ||
    ticketsQuery.error;
  const displayErr =
    err ?? (queryError ? getErrorMessage(queryError, 'Failed loading workspace') : null);

  const [newAccountForm, setNewAccountForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'admin' as 'admin' | 'employee',
  });
  const [newProjectForm, setNewProjectForm] = useState({
    name: '',
    description: '',
    organizationId: '',
    groupId: '',
  });
  const [projectForm, setProjectForm] = useState({ name: '', description: '' });
  const [memberForm, setMemberForm] = useState({ userId: '', role: 'member' as ProjectRole });
  const [taskForm, setTaskForm] = useState({
    projectId: '',
    title: '',
    description: '',
    priority: 'medium' as TaskPriority,
    status: 'pending' as TaskStatus,
    dueDate: '',
    assigneeId: '',
  });

  const isSuperAdmin = user?.role === 'super_admin';
  const isGlobalAdmin = user?.role === 'super_admin' || user?.role === 'admin';

  // Preserve '' (All projects); only fall back to '' if selected project was deleted
  const activeProjectId = useMemo(() => {
    if (!selectedProjectId) return '';
    if (!projectsQuery.data) return selectedProjectId;
    return projects.some((project) => project.id === selectedProjectId) ? selectedProjectId : '';
  }, [selectedProjectId, projectsQuery.data, projects]);

  const selectedProject = useMemo(
    () => projects.find((project) => project.id === activeProjectId),
    [projects, activeProjectId]
  );

  const handleSelectProject = (projectId: string) => {
    setSelectedProjectId(projectId);
    const proj = projects.find((p) => p.id === projectId);
    setProjectForm({
      name: proj?.name ?? '',
      description: proj?.description ?? '',
    });
  };

  const selectedMemberRole = selectedProject?.members.find(
    (member) => member.userId === user?.id
  )?.role;
  const canManageSelectedProject = Boolean(isGlobalAdmin || selectedMemberRole === 'admin');

  const canManageTask = (task: Task) => {
    if (isGlobalAdmin) return true;
    const proj = projects.find((p) => p.id === task.projectId);
    return proj?.members.some((m) => m.userId === user?.id && m.role === 'admin') ?? false;
  };

  const selectedMembers: ProjectMember[] = useMemo(() => {
    if (selectedProject) return selectedProject.members;
    const map = new Map<string, ProjectMember>();
    for (const proj of projects) {
      for (const m of proj.members) {
        if (!map.has(m.userId)) map.set(m.userId, m);
      }
    }
    return Array.from(map.values());
  }, [selectedProject, projects]);

  const availableUsers = users.filter(
    (option) => !selectedMembers.some((member) => member.userId === option.id)
  );

  const projectTasks = useMemo(
    () =>
      activeProjectId
        ? tasks.filter((task) => task.projectId === activeProjectId)
        : tasks,
    [tasks, activeProjectId]
  );

  const isOverdue = (t: Task) =>
    t.status !== 'completed' &&
    !!t.dueDate &&
    new Date(t.dueDate) < new Date(new Date().toDateString());

  const projectCompletedTasks = projectTasks.filter((task) => task.status === 'completed').length;
  const projectPendingTasks = projectTasks.filter((task) => task.status === 'pending').length;
  const projectInProgressTasks = projectTasks.filter((task) => task.status === 'in_progress').length;
  const projectOverdueTasks = projectTasks.filter(isOverdue).length;
  const projectCompletion = percent(projectCompletedTasks, projectTasks.length);
  const overdueTasks = projectTasks.filter(isOverdue);

  const visibleTasks = projectTasks
    .filter((task) => {
      const q = taskSearch.trim().toLowerCase();
      const matchesSearch =
        !q ||
        [task.title, task.description, task.assigneeName, task.assigneeEmail, task.projectName]
          .filter(Boolean)
          .some((value) => value!.toLowerCase().includes(q));
      const matchesStatus = taskStatusFilter === 'all' || task.status === taskStatusFilter;
      return (
        matchesSearch &&
        matchesStatus &&
        (priorityFilter === 'all' || task.priority === priorityFilter) &&
        (assigneeFilter === 'all' ||
          (assigneeFilter === 'unassigned' ? !task.assigneeId : task.assigneeId === assigneeFilter)) &&
        (!mineOnly || task.assigneeId === user?.id)
      );
    })
    .sort((a, b) =>
      sortBy === 'priority'
        ? { urgent: 0, high: 1, medium: 2, low: 3 }[a.priority] -
          { urgent: 0, high: 1, medium: 2, low: 3 }[b.priority]
        : sortBy === 'updated'
        ? String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? ''))
        : String(a.dueDate ?? '9999').localeCompare(String(b.dueDate ?? '9999'))
    );

  const sidebarIssues = useMemo(() => {
    return projectTasks
      .filter((task) => {
        if (issueSidebarFilter === 'open') return task.status !== 'completed';
        if (issueSidebarFilter === 'done') return task.status === 'completed';
        if (issueSidebarFilter === 'overdue') return isOverdue(task);
        return true;
      })
      .sort((a, b) => {
        const overdueDiff = Number(isOverdue(b)) - Number(isOverdue(a));
        if (overdueDiff !== 0) return overdueDiff;
        return String(a.dueDate ?? '9999').localeCompare(String(b.dueDate ?? '9999'));
      });
  }, [projectTasks, issueSidebarFilter]);

  const exportTasksCsv = () => {
    const headers = [
      'Title',
      'Status',
      'Priority',
      'Assignee',
      'Due Date',
      'Tags',
      'Subtasks Done',
      'Comments',
    ];
    const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const rows = visibleTasks.map((t) => {
      const doneSub = (t.subtasks ?? []).filter((s) => s.completed).length;
      const totalSub = (t.subtasks ?? []).length;
      return [
        t.title,
        label(t.status),
        label(t.priority),
        t.assigneeName ?? 'Unassigned',
        t.dueDate ? new Date(t.dueDate).toLocaleDateString() : '',
        (t.tags ?? []).join('; '),
        totalSub ? `${doneSub}/${totalSub}` : '',
        String((t.comments ?? []).length),
      ]
        .map((cell) => escape(String(cell)))
        .join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(selectedProject?.name || 'tasks')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}-tasks.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const taskIdFromUrl = searchParams.get('task');
  const openTask = useMemo(() => {
    if (taskDraft && (!taskIdFromUrl || taskDraft.id === taskIdFromUrl)) return taskDraft;
    if (taskIdFromUrl) return tasks.find((t) => t.id === taskIdFromUrl) ?? null;
    return null;
  }, [taskDraft, taskIdFromUrl, tasks]);

  const syncOpenTask = (updated: Task) => {
    setTaskDraft(updated);
    queryClient.setQueryData<DashboardPayload>(queryKeys.dashboard(user?.id), (prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        tasks: prev.tasks.map((item) => (item.id === updated.id ? updated : item)),
      };
    });
  };

  const openTaskDrawer = (task: Task | null) => {
    setTaskDraft(task);
    const next = new URLSearchParams(searchParams);
    if (task) next.set('task', task.id);
    else next.delete('task');
    setSearchParams(next, { replace: true });
  };

  const runAction = (action: () => Promise<string>) => {
    actionMutation.mutate(action);
  };

  const openCreateTaskModal = () => {
    setTaskForm({
      projectId: activeProjectId || projects[0]?.id || '',
      title: '',
      description: '',
      priority: 'medium',
      status: 'pending',
      dueDate: '',
      assigneeId: '',
    });
    setNewTaskModalOpen(true);
  };

  const renderEditableTask = (task: Task) => {
    const taskManageable = canManageTask(task);
    const canEditTask = taskManageable || task.assigneeId === user?.id;
    const overdue = isOverdue(task);
    const subtasksDone = (task.subtasks ?? []).filter((s) => s.completed).length;
    const subtasksTotal = (task.subtasks ?? []).length;
    const commentsCount = (task.comments ?? []).length;
    return (
      <article
        key={task.id}
        className={`gh-issue gh-issue-compact ${overdue ? 'gh-issue-overdue' : ''}`}
      >
        <div className={`gh-status-dot gh-status-${task.status}`} aria-hidden="true" />
        <button
          type="button"
          className="gh-issue-body gh-issue-trigger"
          onClick={() => openTaskDrawer(task)}
        >
          <div className="gh-issue-title-row">
            <span className="gh-issue-title">{task.title}</span>
            <span className={`gh-label gh-label-${task.priority}`}>{label(task.priority)}</span>
            {(task.tags ?? []).slice(0, 2).map((tag) => (
              <span key={tag} className="gh-tag">
                {tag}
              </span>
            ))}
          </div>
          <div className="gh-issue-meta">
            {task.description ? <span className="gh-issue-desc">{task.description}</span> : null}
            {!activeProjectId && task.projectName ? <span>{task.projectName}</span> : null}
            <span>{task.assigneeName || 'Unassigned'}</span>
            {subtasksTotal > 0 ? (
              <span>
                ✓ {subtasksDone}/{subtasksTotal}
              </span>
            ) : null}
            {commentsCount > 0 ? <span>💬 {commentsCount}</span> : null}
            {task.dueDate ? (
              <span className={overdue ? 'kb-overdue' : ''}>
                Due {new Date(task.dueDate).toLocaleDateString()}
              </span>
            ) : null}
          </div>
        </button>
        <div className="gh-issue-actions">
          <select
            aria-label={`Status for ${task.title}`}
            value={task.status}
            disabled={!canEditTask || busy}
            onChange={(e) =>
              runAction(async () => {
                await apiFetch(`/api/tasks/${task.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify({ status: e.target.value }),
                });
                return 'Task status updated';
              })
            }
          >
            <option value="pending">To Do</option>
            <option value="in_progress">In Progress</option>
            <option value="completed">Completed</option>
          </select>
          <button
            className="gh-btn gh-btn-sm"
            type="button"
            onClick={() => openTaskDrawer(task)}
          >
            Edit
          </button>
          {taskManageable ? (
            <button
              className="gh-btn gh-btn-sm gh-btn-danger"
              disabled={busy}
              onClick={() =>
                runAction(async () => {
                  await apiFetch(`/api/tasks/${task.id}`, { method: 'DELETE' });
                  return 'Task deleted';
                })
              }
              type="button"
            >
              Delete
            </button>
          ) : null}
        </div>
      </article>
    );
  };

  const pageHeadingMap: Record<DashboardView, string> = {
    board: 'Board',
    tasks: 'Backlog',
    status: activeRouteRole === 'super_admin' ? 'Overview' : 'Progress',
    overdue: 'Overdue',
    teams: activeRouteRole === 'super_admin' ? 'Admins & Users' : 'Team',
    organizations: 'Organizations',
    groups: 'Groups',
    tickets: 'Tickets',
  };

  const pageSubtitle =
    activeRouteRole === 'super_admin'
      ? activeView === 'organizations'
        ? 'Manage organizations and Team Leaders'
        : activeView === 'teams'
        ? 'Manage admins, employees, and account registrations'
        : activeView === 'groups'
        ? 'Department groups across organizations'
        : activeView === 'tickets'
        ? 'Cross-organization support and escalations'
        : 'Workspace management console'
      : [selectedProject?.name ?? 'All projects', user?.organizationName, user?.groupName]
          .filter(Boolean)
          .join(' · ');

  const taskModalProject = projects.find((p) => p.id === taskForm.projectId) ?? projects[0];
  const taskModalMembers = taskModalProject?.members ?? [];

  const drawerMembers = useMemo(() => {
    if (!openTask) return selectedMembers;
    const taskProject = projects.find((p) => p.id === openTask.projectId);
    return taskProject?.members ?? selectedMembers;
  }, [openTask, projects, selectedMembers]);

  const showOnboarding =
    activeView === 'status' && (projects.length === 0 || !onboardingDismissed);

  const step1Done = projects.length > 0;
  const step2Done = users.length > 1 || selectedMembers.length > 1;
  const step3Done = projectTasks.length > 0;

  return (
    <main className="gh-shell gh-app-shell">
      <div className={`gh-workspace gh-app-layout gh-view-${activeView}`}>
        <Sidebar
          user={user}
          activeRole={activeRouteRole}
          activeView={activeView}
          onSelectView={setActiveView}
          projects={projects}
          selectedProjectId={activeProjectId}
          onSelectProject={handleSelectProject}
          counts={{
            board: projectTasks.length,
            tasks: projectPendingTasks + projectInProgressTasks,
            progress: projectCompletion,
            overdue: projectOverdueTasks,
            teams:
              activeRouteRole === 'super_admin'
                ? users.length
                : selectedMembers.length,
            organizations: organizations.length,
            groups: groups.length,
            tickets: tickets.filter((t) => t.status === 'open' || t.status === 'in_progress')
              .length,
          }}
          theme={theme}
          unreadNotifications={notificationsQuery.data?.unreadCount ?? 0}
          onOpenNotifications={() => setNotificationsOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onLogout={logout}
        />

        <section className="gh-main">
          <header className="ttm-page-header">
            <div className="ttm-page-header-copy">
              <h1>{pageHeadingMap[activeView]}</h1>
              <p>{pageSubtitle}</p>
            </div>
            <div className="ttm-page-header-actions">
              {activeView === 'organizations' && isSuperAdmin ? (
                <button
                  type="button"
                  className="gh-btn gh-btn-primary"
                  onClick={() => setCreateOrgOpen(true)}
                >
                  New organization
                </button>
              ) : activeView === 'status' && activeRouteRole === 'super_admin' ? (
                <button
                  type="button"
                  className="gh-btn gh-btn-primary"
                  onClick={() => {
                    setCreateOrgOpen(true);
                    setActiveView('organizations');
                  }}
                >
                  New organization
                </button>
              ) : activeView === 'teams' && activeRouteRole === 'super_admin' ? (
                <button
                  type="button"
                  className="gh-btn gh-btn-primary"
                  onClick={() => setCreateAccountOpen(true)}
                >
                  Create account
                </button>
              ) : activeView === 'groups' && isGlobalAdmin ? (
                <button
                  type="button"
                  className="gh-btn gh-btn-primary"
                  onClick={() => setCreateGroupOpen(true)}
                >
                  New group
                </button>
              ) : activeView === 'tickets' ? (
                <button
                  type="button"
                  className="gh-btn gh-btn-primary"
                  onClick={() => setCreateTicketOpen(true)}
                >
                  Raise ticket
                </button>
              ) : (
                <>
                  {selectedProject && canManageSelectedProject && activeView === 'tasks' ? (
                    <button
                      type="button"
                      className="gh-btn"
                      onClick={() => setProjectSettingsOpen(true)}
                    >
                      Project settings
                    </button>
                  ) : null}
                  {projects.length > 0 &&
                  (activeView === 'board' ||
                    activeView === 'tasks' ||
                    activeView === 'status' ||
                    activeView === 'overdue') ? (
                    <button
                      type="button"
                      className="gh-btn"
                      onClick={openCreateTaskModal}
                    >
                      New task
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="gh-btn gh-btn-primary"
                    onClick={() => setNewProjectModalOpen(true)}
                  >
                    New project
                  </button>
                </>
              )}
            </div>
          </header>

          {displayErr ? <div className="gh-alert gh-alert-error">{displayErr}</div> : null}
          {actionMsg ? <div className="gh-alert gh-alert-success">{actionMsg}</div> : null}
          {isInitialLoading ? <div className="gh-alert">Syncing workspace data...</div> : null}

          {activeView === 'organizations' && isSuperAdmin ? (
            <OrganizationsView
              userId={user?.id}
              organizations={organizations}
              users={users}
              createOpen={createOrgOpen}
              onCloseCreate={() => setCreateOrgOpen(false)}
              onOpenCreate={() => setCreateOrgOpen(true)}
              onSuccess={(msg) => {
                setErr(null);
                setActionMsg(msg);
              }}
              onError={(msg) => {
                setActionMsg(null);
                setErr(msg);
              }}
            />
          ) : null}

          {activeView === 'groups' ? (
            <GroupsView
              user={user}
              activeRole={activeRouteRole}
              groups={groups}
              organizations={organizations}
              users={users}
              createOpen={createGroupOpen}
              onCloseCreate={() => setCreateGroupOpen(false)}
              onOpenCreate={() => setCreateGroupOpen(true)}
              onSuccess={(msg) => {
                setErr(null);
                setActionMsg(msg);
              }}
              onError={(msg) => {
                setActionMsg(null);
                setErr(msg);
              }}
            />
          ) : null}

          {activeView === 'tickets' ? (
            <TicketsView
              user={user}
              activeRole={activeRouteRole}
              tickets={tickets}
              organizations={organizations}
              groups={groups}
              users={users}
              createOpen={createTicketOpen}
              onCloseCreate={() => setCreateTicketOpen(false)}
              onOpenCreate={() => setCreateTicketOpen(true)}
              onSuccess={(msg) => {
                setErr(null);
                setActionMsg(msg);
              }}
              onError={(msg) => {
                setActionMsg(null);
                setErr(msg);
              }}
            />
          ) : null}

          {activeView === 'board' ? (
            <section className="gh-panel">
              <div className="gh-task-toolbar">
                <input
                  value={taskSearch}
                  onChange={(e) => setTaskSearch(e.target.value)}
                  placeholder="Search board"
                />
                {isGlobalAdmin ? (
                  <select
                    aria-label="Filter by assignee"
                    value={assigneeFilter}
                    onChange={(e) => setAssigneeFilter(e.target.value)}
                  >
                    <option value="all">All assignees</option>
                    <option value="unassigned">Unassigned</option>
                    {users.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.name}
                      </option>
                    ))}
                  </select>
                ) : null}
                <button
                  className="gh-btn"
                  type="button"
                  onClick={() => setMineOnly((v) => !v)}
                >
                  {mineOnly ? '✓ My tasks' : 'My tasks'}
                </button>
              </div>
              <div className="kb-board">
                {(
                  [
                    ['pending', 'To Do'],
                    ['in_progress', 'In Progress'],
                    ['completed', 'Done'],
                  ] as [TaskStatus, string][]
                ).map(([status, title]) => {
                  const colTasks = visibleTasks.filter((t) => t.status === status);
                  return (
                    <div
                      key={status}
                      className={`kb-col kb-col-${status} ${dragOverCol === status ? 'is-drag-over' : ''}`}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverCol !== status) setDragOverCol(status);
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                          setDragOverCol((cur) => (cur === status ? null : cur));
                        }
                      }}
                      onDrop={() => {
                        const droppedId = dragId;
                        setDragId('');
                        setDragOverCol(null);
                        if (!droppedId) return;
                        const draggedTask = tasks.find((t) => t.id === droppedId);
                        if (draggedTask && draggedTask.status === status) return;
                        runAction(async () => {
                          await apiFetch(`/api/tasks/${droppedId}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status }),
                          });
                          return `Moved to ${title}`;
                        });
                      }}
                    >
                      <div className="kb-col-head">
                        <span className="kb-col-title">
                          <i className={`gh-status-dot gh-status-${status}`} aria-hidden="true" />
                          {title}
                        </span>
                        <span className="kb-col-count">{colTasks.length}</span>
                      </div>
                      {colTasks.length === 0 ? (
                        <div className="kb-col-empty">Drop task here</div>
                      ) : (
                        colTasks.map((task) => {
                          const subTotal = (task.subtasks ?? []).length;
                          const subDone = (task.subtasks ?? []).filter((s) => s.completed).length;
                          const subPct = subTotal ? Math.round((subDone / subTotal) * 100) : 0;
                          const overdue = isOverdue(task);
                          const taskManageable = canManageTask(task);
                          const taskProject = projects.find((p) => p.id === task.projectId);
                          const assigneeOptions =
                            taskProject && taskProject.members.length > 0
                              ? taskProject.members.map((m) => ({ id: m.userId, name: m.name }))
                              : users.map((u) => ({ id: u.id, name: u.name }));
                          return (
                            <div
                              key={task.id}
                              role="button"
                              tabIndex={0}
                              className={`kb-card kb-card-${task.priority} ${
                                overdue ? 'kb-card-overdue' : ''
                              }`}
                              draggable
                              onDragStart={() => setDragId(task.id)}
                              onDragEnd={() => setDragId('')}
                              onClick={() => openTaskDrawer(task)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  openTaskDrawer(task);
                                }
                              }}
                            >
                              <div className="kb-card-top">
                                <strong>{task.title}</strong>
                                <span className={`gh-label gh-label-${task.priority}`}>
                                  {label(task.priority)}
                                </span>
                              </div>
                              {!activeProjectId && task.projectName ? (
                                <div className="kb-card-project">{task.projectName}</div>
                              ) : null}
                              {task.description ? <p>{task.description}</p> : null}
                              {(task.tags ?? []).length > 0 ? (
                                <div className="kb-card-tags">
                                  {(task.tags ?? []).slice(0, 2).map((tag) => (
                                    <span key={tag} className="gh-tag">
                                      {tag}
                                    </span>
                                  ))}
                                  {(task.tags ?? []).length > 2 ? (
                                    <span className="kb-chip">+{(task.tags ?? []).length - 2}</span>
                                  ) : null}
                                </div>
                              ) : null}
                              {subTotal > 0 ? (
                                <div
                                  className="kb-sub-progress"
                                  aria-label={`${subDone} of ${subTotal} subtasks completed`}
                                >
                                  <span style={{ width: `${subPct}%` }} />
                                </div>
                              ) : null}
                              <div className="kb-meta">
                                {task.proofOfDone ? (
                                  <span className="kb-chip kb-chip-proof-done">✓ Proof</span>
                                ) : task.proofRequirement?.enabled ? (
                                  <span className="kb-chip kb-chip-proof-req">Proof req.</span>
                                ) : null}
                                {subTotal > 0 ? (
                                  <span className="kb-chip">
                                    ✓ {subDone}/{subTotal}
                                  </span>
                                ) : null}
                                {(task.comments ?? []).length > 0 ? (
                                  <span className="kb-chip">💬 {(task.comments ?? []).length}</span>
                                ) : null}
                                {task.dueDate ? (
                                  <span className={overdue ? 'kb-overdue' : 'kb-chip'}>
                                    {new Date(task.dueDate).toLocaleDateString()}
                                  </span>
                                ) : null}
                                <span
                                  className="kb-assignee-pill"
                                  title={task.assigneeName ?? 'Unassigned'}
                                >
                                  <span className="kb-avatar">{initials(task.assigneeName)}</span>
                                  <span className="kb-assignee-name">
                                    {task.assigneeName ?? 'Unassigned'}
                                  </span>
                                </span>
                              </div>
                              {taskManageable ? (
                                <div
                                  className="kb-card-manage"
                                  onClick={(e) => e.stopPropagation()}
                                  onKeyDown={(e) => e.stopPropagation()}
                                >
                                  <select
                                    aria-label={`Status for ${task.title}`}
                                    className="kb-inline-select"
                                    value={task.status}
                                    onChange={(e) => {
                                      const nextStatus = e.target.value as TaskStatus;
                                      const nextLabel =
                                        nextStatus === 'pending'
                                          ? 'To Do'
                                          : nextStatus === 'in_progress'
                                          ? 'In Progress'
                                          : 'Done';
                                      runAction(async () => {
                                        await apiFetch(`/api/tasks/${task.id}`, {
                                          method: 'PATCH',
                                          body: JSON.stringify({ status: nextStatus }),
                                        });
                                        return `Moved to ${nextLabel}`;
                                      });
                                    }}
                                  >
                                    <option value="pending">To Do</option>
                                    <option value="in_progress">In Progress</option>
                                    <option value="completed">Done</option>
                                  </select>
                                  <select
                                    aria-label={`Assignee for ${task.title}`}
                                    className="kb-inline-select"
                                    value={task.assigneeId ?? ''}
                                    onChange={(e) => {
                                      const nextAssigneeId = e.target.value || null;
                                      const nextAssigneeName =
                                        assigneeOptions.find((a) => a.id === nextAssigneeId)?.name ??
                                        'Unassigned';
                                      runAction(async () => {
                                        await apiFetch(`/api/tasks/${task.id}`, {
                                          method: 'PATCH',
                                          body: JSON.stringify({ assigneeId: nextAssigneeId }),
                                        });
                                        return nextAssigneeId
                                          ? `Assigned to ${nextAssigneeName}`
                                          : 'Task unassigned';
                                      });
                                    }}
                                  >
                                    <option value="">Unassigned</option>
                                    {assigneeOptions.map((member) => (
                                      <option key={member.id} value={member.id}>
                                        {member.name}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              ) : null}
                            </div>
                          );
                        })
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          {activeView === 'tasks' ? (
            <section className="gh-panel">
              <div className="gh-task-toolbar">
                <input
                  value={taskSearch}
                  onChange={(e) => setTaskSearch(e.target.value)}
                  placeholder="Search tasks"
                />
                <select
                  value={taskStatusFilter}
                  onChange={(e) => setTaskStatusFilter(e.target.value as TaskStatusFilter)}
                >
                  <option value="all">All statuses</option>
                  <option value="pending">To Do</option>
                  <option value="in_progress">In progress</option>
                  <option value="completed">Completed</option>
                </select>
                <select
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value as 'all' | TaskPriority)}
                >
                  <option value="all">All priorities</option>
                  <option value="urgent">Urgent</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
                <select
                  value={assigneeFilter}
                  onChange={(e) => setAssigneeFilter(e.target.value)}
                >
                  <option value="all">All assignees</option>
                  {selectedMembers.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name ?? m.email}
                    </option>
                  ))}
                </select>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'due' | 'priority' | 'updated')}
                >
                  <option value="due">Sort: due date</option>
                  <option value="priority">Sort: priority</option>
                  <option value="updated">Sort: recently updated</option>
                </select>
                <button
                  className="gh-btn"
                  type="button"
                  onClick={() => setMineOnly((v) => !v)}
                >
                  {mineOnly ? '✓ My tasks' : 'My tasks'}
                </button>
                <button
                  className="gh-btn"
                  type="button"
                  disabled={visibleTasks.length === 0}
                  onClick={exportTasksCsv}
                >
                  Export CSV
                </button>
                <span>
                  {visibleTasks.length} of {projectTasks.length}
                </span>
              </div>
              <div className="gh-issue-list">
                {visibleTasks.length === 0 ? (
                  <div className="gh-empty">No tasks to show.</div>
                ) : (
                  visibleTasks.map(renderEditableTask)
                )}
              </div>
            </section>
          ) : null}

          {activeView === 'status' && activeRouteRole === 'super_admin' ? (
            <>
              <section className="ttm-kpi-card gh-panel" aria-label="Management overview summary">
                <div className="ttm-kpi-grid">
                  <div className="ttm-kpi-item">
                    <span>Organizations</span>
                    <strong>{organizations.length}</strong>
                  </div>
                  <div className="ttm-kpi-item">
                    <span>Admins</span>
                    <strong>{users.filter((u) => u.role === 'admin').length}</strong>
                  </div>
                  <div className="ttm-kpi-item">
                    <span>Department Groups</span>
                    <strong>{groups.length}</strong>
                  </div>
                  <div className="ttm-kpi-item">
                    <span>Employees</span>
                    <strong>{users.filter((u) => u.role === 'employee').length}</strong>
                  </div>
                  <div className="ttm-kpi-item">
                    <span>Open Tickets</span>
                    <strong>
                      {
                        tickets.filter(
                          (t) => t.status === 'open' || t.status === 'in_progress'
                        ).length
                      }
                    </strong>
                  </div>
                </div>
              </section>

              <div className="ttm-overview-split">
                <section className="gh-panel" aria-label="Recent Account Registrations">
                  <div className="gh-panel-head">
                    <h2>Recent Account Registrations</h2>
                    <button
                      type="button"
                      className="gh-btn"
                      onClick={() => setActiveView('teams')}
                    >
                      Manage users
                    </button>
                  </div>
                  <div className="gh-issue-rail">
                    {sortedUsers.length === 0 ? (
                      <div className="gh-empty">No user accounts registered yet.</div>
                    ) : (
                      sortedUsers.slice(0, 8).map((account) => {
                        const roleDisplay =
                          account.role === 'super_admin'
                            ? 'Super Admin'
                            : account.role === 'admin'
                            ? 'Admin'
                            : 'Employee';
                        const providerLabel =
                          account.authProvider === 'google' ? 'Google' : 'Local';
                        return (
                          <div key={account.id} className="gh-activity-row">
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '8px',
                                flexWrap: 'wrap',
                              }}
                            >
                              <strong>
                                {account.name} ({account.email})
                              </strong>
                              <div className="ttm-org-meta">
                                <span
                                  className={`ttm-badge ${
                                    account.role === 'employee'
                                      ? 'gh-member-role-member'
                                      : 'gh-member-role-admin'
                                  }`}
                                >
                                  {roleDisplay}
                                </span>
                                <span className="ttm-badge">{providerLabel}</span>
                              </div>
                            </div>
                            <span>
                              {[account.organizationName, account.groupName]
                                .filter(Boolean)
                                .join(' · ') || 'No organization assigned'}
                              {account.createdAt
                                ? ` · ${new Date(account.createdAt).toLocaleString()}`
                                : ''}
                            </span>
                          </div>
                        );
                      })
                    )}
                  </div>
                </section>

                <section className="gh-panel" aria-label="Organization and Ticket Snapshot">
                  <div className="gh-panel-head">
                    <h2>Organization &amp; Ticket Snapshot</h2>
                    <button
                      type="button"
                      className="gh-btn"
                      onClick={() => setActiveView('organizations')}
                    >
                      Organizations
                    </button>
                  </div>
                  <div className="gh-activity">
                    {organizations.slice(0, 4).map((org) => (
                      <div key={org.id} className="gh-activity-row">
                        <strong>{org.name}</strong>
                        <span>
                          Leader: {org.leaderName || 'Unassigned'} · {org.groupsCount} groups ·{' '}
                          {org.employeesCount} members
                        </span>
                      </div>
                    ))}
                    {tickets
                      .filter((t) => t.status === 'open' || t.status === 'in_progress')
                      .slice(0, 4)
                      .map((ticket) => (
                        <div key={ticket.id} className="gh-activity-row">
                          <strong>
                            {ticket.ticketNumber} · {ticket.title}
                          </strong>
                          <span>
                            {label(ticket.priority)} · {label(ticket.status)}
                            {ticket.organizationName ? ` · ${ticket.organizationName}` : ''}
                          </span>
                        </div>
                      ))}
                    {organizations.length === 0 && tickets.length === 0 ? (
                      <div className="gh-empty">
                        Create an organization or monitor incoming tickets here.
                      </div>
                    ) : null}
                  </div>
                </section>
              </div>
            </>
          ) : null}

          {activeView === 'status' && activeRouteRole !== 'super_admin' ? (
            <>
              {showOnboarding ? (
                <section className="ttm-onboarding-card gh-panel">
                  <div className="ttm-onboarding-head">
                    <h2>Set up your first project</h2>
                    {projects.length > 0 && projectTasks.length > 0 ? (
                      <button
                        type="button"
                        className="ttm-inline-icon-btn"
                        onClick={() => setOnboardingDismissed(true)}
                      >
                        Dismiss
                      </button>
                    ) : null}
                  </div>
                  <div className="ttm-onboarding-steps">
                    <button
                      type="button"
                      className={`ttm-onboarding-step ${
                        step1Done ? 'is-done' : 'is-current'
                      }`}
                      onClick={() => setNewProjectModalOpen(true)}
                    >
                      <strong>1. Create a project</strong>
                      <span>Name it and set its scope.</span>
                    </button>
                    <button
                      type="button"
                      className={`ttm-onboarding-step ${
                        step2Done ? 'is-done' : step1Done ? 'is-current' : ''
                      }`}
                      onClick={() =>
                        setActiveView(activeRouteRole === 'admin' ? 'groups' : 'teams')
                      }
                    >
                      <strong>2. Add your team</strong>
                      <span>Invite admins and employees.</span>
                    </button>
                    <button
                      type="button"
                      className={`ttm-onboarding-step ${
                        step3Done ? 'is-done' : step1Done ? 'is-current' : ''
                      }`}
                      onClick={() => {
                        if (projects.length === 0) setNewProjectModalOpen(true);
                        else openCreateTaskModal();
                      }}
                    >
                      <strong>3. Create tasks</strong>
                      <span>Assign owners and due dates.</span>
                    </button>
                  </div>
                </section>
              ) : null}

              <section className="ttm-kpi-card gh-panel" aria-label="Progress summary">
                <div className="ttm-kpi-grid">
                  <div className="ttm-kpi-item">
                    <span>Total tasks</span>
                    <strong>{projectTasks.length}</strong>
                  </div>
                  <div className="ttm-kpi-item">
                    <span>To do</span>
                    <strong>{projectPendingTasks}</strong>
                  </div>
                  <div className="ttm-kpi-item">
                    <span>In progress</span>
                    <strong>{projectInProgressTasks}</strong>
                  </div>
                  <div className="ttm-kpi-item">
                    <span>Completed</span>
                    <strong>{projectCompletedTasks}</strong>
                  </div>
                  <div className="ttm-kpi-item ttm-kpi-overdue">
                    <span>Overdue</span>
                    <strong>{projectOverdueTasks}</strong>
                  </div>
                </div>
                <div className="ttm-progress-bar-wrap">
                  <div className="ttm-progress-bar" aria-hidden="true">
                    <span style={{ width: `${projectCompletion}%` }} />
                  </div>
                  <small>{projectCompletion}% complete</small>
                </div>
              </section>

              <div className="ttm-overview-split">
                <section className="gh-panel" aria-label="Issues overview">
                  <div className="gh-panel-head">
                    <h2>Issues</h2>
                    <span>{projectTasks.length}</span>
                  </div>
                  <div className="gh-issue-filter-pills" role="tablist" aria-label="Filter issues">
                    {(
                      [
                        ['open', 'Open', projectPendingTasks + projectInProgressTasks],
                        ['overdue', 'Overdue', projectOverdueTasks],
                        ['done', 'Done', projectCompletedTasks],
                        ['all', 'All', projectTasks.length],
                      ] as const
                    ).map(([key, text, count]) => (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={issueSidebarFilter === key}
                        className={`gh-filter-pill ${
                          issueSidebarFilter === key ? 'gh-filter-pill-active' : ''
                        }`}
                        onClick={() => setIssueSidebarFilter(key)}
                      >
                        {text} {count}
                      </button>
                    ))}
                  </div>
                  <div className="gh-issue-rail">
                    {sidebarIssues.length === 0 ? (
                      <div className="gh-empty">
                        No open issues. Overdue and blocked work will show up here.
                      </div>
                    ) : (
                      sidebarIssues.map((task) => {
                        const overdue = isOverdue(task);
                        return (
                          <button
                            key={task.id}
                            type="button"
                            className={`gh-rail-item ${
                              openTask?.id === task.id ? 'gh-rail-item-active' : ''
                            } ${overdue ? 'gh-rail-item-overdue' : ''}`}
                            onClick={() => openTaskDrawer(task)}
                          >
                            <span
                              className={`gh-status-dot gh-status-${task.status}`}
                              aria-hidden="true"
                            />
                            <span className="gh-rail-body">
                              <strong>{task.title}</strong>
                              <small>
                                <span className={`gh-label gh-label-${task.priority}`}>
                                  {label(task.priority)}
                                </span>
                                {task.dueDate ? (
                                  <em className={overdue ? 'kb-overdue' : ''}>
                                    {new Date(task.dueDate).toLocaleDateString()}
                                  </em>
                                ) : null}
                              </small>
                            </span>
                            <span
                              className="gh-rail-avatar"
                              title={task.assigneeName ?? 'Unassigned'}
                            >
                              {initials(task.assigneeName)}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </section>

                <section className="gh-panel" aria-label="Recent activity">
                  <div className="gh-panel-head">
                    <h2>Recent activity</h2>
                  </div>
                  <div className="gh-activity">
                    {recentActivity.length === 0 ? (
                      <div className="gh-empty">Task updates from your team will appear here.</div>
                    ) : (
                      recentActivity.map((activity) => (
                        <div key={activity.id} className="gh-activity-row">
                          <strong>{activity.label}</strong>
                          <span>
                            {activity.projectName ?? 'Project'}{' '}
                            {activity.at ? `- ${new Date(activity.at).toLocaleString()}` : ''}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>
            </>
          ) : null}

          {activeView === 'overdue' ? (
            <section className="gh-panel">
              <div className="gh-issue-list">
                {overdueTasks.length === 0 ? (
                  <div className="gh-empty">No overdue tasks.</div>
                ) : (
                  overdueTasks.map(renderEditableTask)
                )}
              </div>
            </section>
          ) : null}

          {activeView === 'teams' ? (
            <>
              {activeRouteRole !== 'super_admin' ? (
                <section id="teams" className="gh-panel">
                <div className="gh-panel-head">
                  <h2>Team access</h2>
                  <span>{selectedMembers.length}</span>
                </div>

                <div className="gh-team-overview">
                  <div className="gh-team-summary">
                    <div>
                      <span>Members</span>
                      <strong>{selectedMembers.length}</strong>
                    </div>
                    <div>
                      <span>Admins</span>
                      <strong>
                        {selectedMembers.filter((member) => member.role === 'admin').length}
                      </strong>
                    </div>
                    <div>
                      <span>Assigned tasks</span>
                      <strong>{projectTasks.filter((task) => task.assigneeId).length}</strong>
                    </div>
                  </div>
                </div>

                {selectedProject && canManageSelectedProject ? (
                  <div className="gh-team-add-card">
                    <div>
                      <h3>Add team member</h3>
                      <p>Add an existing user to this project and choose their access role.</p>
                    </div>
                    <div className="gh-member-add">
                      <label>
                        <span>User</span>
                        <select
                          value={memberForm.userId}
                          onChange={(e) =>
                            setMemberForm((f) => ({ ...f, userId: e.target.value }))
                          }
                        >
                          <option value="">Choose user</option>
                          {availableUsers.map((option) => (
                            <option key={option.id} value={option.id}>
                              {option.name} ({option.email})
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        <span>Role</span>
                        <select
                          value={memberForm.role}
                          onChange={(e) =>
                            setMemberForm((f) => ({
                              ...f,
                              role: e.target.value as ProjectRole,
                            }))
                          }
                        >
                          <option value="member">Member</option>
                          <option value="admin">Project Admin</option>
                        </select>
                      </label>
                      <button
                        className="gh-btn gh-btn-primary"
                        disabled={busy || !memberForm.userId}
                        onClick={() =>
                          runAction(async () => {
                            await apiFetch(`/api/projects/${selectedProject.id}/members`, {
                              method: 'POST',
                              body: JSON.stringify(memberForm),
                            });
                            setMemberForm({ userId: '', role: 'member' });
                            return 'Member access updated';
                          })
                        }
                        type="button"
                      >
                        Add member
                      </button>
                    </div>
                  </div>
                ) : null}

                <div className="gh-member-list">
                  {selectedMembers.length === 0 ? (
                    <div className="gh-empty">
                      {selectedProject
                        ? 'No members in this project.'
                        : 'Select a specific project from the sidebar to manage project members.'}
                    </div>
                  ) : (
                    selectedMembers.map((member) => (
                      <div key={member.userId} className="gh-member">
                        <div className="gh-avatar">
                          {initials(member.name ?? member.email)}
                        </div>
                        <div className="gh-member-identity">
                          <strong>{member.name ?? member.email ?? member.userId}</strong>
                          <span>{member.email ?? 'No email available'}</span>
                          <small>User ID: {member.userId}</small>
                        </div>
                        <div className={`gh-member-role gh-member-role-${member.role}`}>
                          {member.role === 'admin' ? 'Project Admin' : 'Member'}
                        </div>
                        <select
                          value={member.role}
                          disabled={!selectedProject || !canManageSelectedProject || busy}
                          onChange={(e) =>
                            runAction(async () => {
                              await apiFetch(
                                `/api/projects/${activeProjectId}/members/${member.userId}`,
                                {
                                  method: 'PATCH',
                                  body: JSON.stringify({ role: e.target.value }),
                                }
                              );
                              return 'Member role updated';
                            })
                          }
                        >
                          <option value="member">Member</option>
                          <option value="admin">Project Admin</option>
                        </select>
                        {selectedProject && canManageSelectedProject ? (
                          <button
                            className="gh-link-danger"
                            disabled={busy}
                            onClick={() =>
                              runAction(async () => {
                                await apiFetch(
                                  `/api/projects/${activeProjectId}/members/${member.userId}`,
                                  { method: 'DELETE' }
                                );
                                return 'Member removed';
                              })
                            }
                            type="button"
                          >
                            Remove
                          </button>
                        ) : null}
                      </div>
                    ))
                  )}
                </div>
              </section>
              ) : null}

              {isGlobalAdmin ? (
                <section className="gh-panel">
                  {activeRouteRole !== 'super_admin' ? (
                    <div className="gh-panel-head">
                      <h2>Employees</h2>
                      <span>{users.filter((u) => u.role === 'employee').length} employees</span>
                    </div>
                  ) : null}

                  {activeRouteRole === 'super_admin' ? (
                    <div className="gh-team-overview">
                      <div className="gh-team-summary">
                        <div>
                          <span>Admins</span>
                          <strong>{users.filter((u) => u.role === 'admin').length}</strong>
                        </div>
                        <div>
                          <span>Employees</span>
                          <strong>{users.filter((u) => u.role === 'employee').length}</strong>
                        </div>
                        <div>
                          <span>Total users</span>
                          <strong>{users.length}</strong>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  <div className="gh-member-list">
                    {sortedUsers.length === 0 ? (
                      <div className="gh-empty">No users found.</div>
                    ) : (
                      sortedUsers.map((account) => {
                        const isElevated =
                          account.role === 'super_admin' || account.role === 'admin';
                        const canEditAccount = isSuperAdmin && account.id !== user?.id;
                        const roleDisplay =
                          account.role === 'super_admin'
                            ? 'Super Admin'
                            : account.role === 'admin'
                            ? 'Admin'
                            : 'Employee';
                        const providerLabel =
                          account.authProvider === 'google' ? 'Google' : 'Local';
                        return (
                          <div key={account.id} className="gh-member sa-user-row">
                            <div className="gh-avatar">
                              {initials(account.name || account.email)}
                            </div>
                            <div className="gh-member-identity">
                              <strong>{account.name}</strong>
                              <span>{account.email}</span>
                              <small>
                                {[
                                  providerLabel,
                                  account.organizationName || 'No organization',
                                  account.groupName,
                                  account.createdAt
                                    ? `Joined ${new Date(account.createdAt).toLocaleDateString()}`
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </small>
                            </div>
                            <div
                              className={`gh-member-role gh-member-role-${
                                isElevated ? 'admin' : 'member'
                              }`}
                            >
                              {roleDisplay}
                            </div>
                            {canEditAccount ? (
                              <>
                                <select
                                  aria-label={`Workspace role for ${account.email}`}
                                  value={account.role}
                                  disabled={busy}
                                  onChange={(e) =>
                                    runAction(async () => {
                                      await apiFetch(`/api/auth/users/${account.id}/role`, {
                                        method: 'PATCH',
                                        body: JSON.stringify({ role: e.target.value }),
                                      });
                                      return `Updated ${account.name}'s role to ${e.target.value.replace('_', ' ')}`;
                                    })
                                  }
                                >
                                  <option value="super_admin">Super Admin</option>
                                  <option value="admin">Admin</option>
                                  <option value="employee">Employee</option>
                                </select>
                                <div className="sa-user-actions">
                                  {organizations.length > 0 ? (
                                    <button
                                      className="gh-btn gh-btn-sm"
                                      type="button"
                                      disabled={busy}
                                      onClick={() => {
                                        setAssignOrgUser(account);
                                        setAssignOrgId(
                                          account.organizationId || organizations[0]?.id || ''
                                        );
                                      }}
                                    >
                                      Assign org
                                    </button>
                                  ) : null}
                                  <button
                                    className="gh-btn gh-btn-sm"
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                      setResetPwUser(account);
                                      setResetPwValue('');
                                    }}
                                  >
                                    Reset pw
                                  </button>
                                  <button
                                    className="gh-btn gh-btn-sm gh-btn-danger"
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setDeleteAccountUser(account)}
                                  >
                                    Delete
                                  </button>
                                </div>
                              </>
                            ) : (
                              <span className="ttm-muted">
                                {account.id === user?.id
                                  ? 'You'
                                  : isElevated
                                  ? 'Managed by Super Admin'
                                  : 'Employee'}
                              </span>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </section>
              ) : null}
            </>
          ) : null}
        </section>
      </div>

      {/* Super Admin Create Account Modal (.ttm-modal.glass) */}
      {createAccountOpen ? (
        <div className="ttm-modal-backdrop" onClick={() => setCreateAccountOpen(false)}>
          <div
            className="ttm-modal glass"
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-account-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ttm-modal-head">
              <h2 id="create-account-modal-title">Create account</h2>
              <button
                type="button"
                className="ttm-inline-icon-btn"
                aria-label="Close"
                onClick={() => setCreateAccountOpen(false)}
              >
                ✕
              </button>
            </div>
            <form
              className="gh-form"
              onSubmit={(e) => {
                e.preventDefault();
                setCreateAccountOpen(false);
                runAction(async () => {
                  const res = await apiFetch<{ user: UserOption }>('/api/auth/users', {
                    method: 'POST',
                    body: JSON.stringify(newAccountForm),
                  });
                  setNewAccountForm({
                    name: '',
                    email: '',
                    password: '',
                    role: 'admin',
                  });
                  return `Created ${res.user.role} account for ${res.user.name}`;
                });
              }}
            >
              <label htmlFor="create-acct-name">Full name</label>
              <input
                id="create-acct-name"
                placeholder="Full name"
                value={newAccountForm.name}
                onChange={(e) =>
                  setNewAccountForm((f) => ({ ...f, name: e.target.value }))
                }
                required
              />
              <label htmlFor="create-acct-email">Email address</label>
              <input
                id="create-acct-email"
                type="email"
                placeholder="Email address"
                value={newAccountForm.email}
                onChange={(e) =>
                  setNewAccountForm((f) => ({ ...f, email: e.target.value }))
                }
                required
              />
              <label htmlFor="create-acct-password">Password (min 6 chars)</label>
              <input
                id="create-acct-password"
                type="password"
                placeholder="Password (min 6 chars)"
                value={newAccountForm.password}
                onChange={(e) =>
                  setNewAccountForm((f) => ({ ...f, password: e.target.value }))
                }
                required
              />
              <label htmlFor="create-acct-role">Role</label>
              <select
                id="create-acct-role"
                value={newAccountForm.role}
                onChange={(e) =>
                  setNewAccountForm((f) => ({
                    ...f,
                    role: e.target.value as 'admin' | 'employee',
                  }))
                }
              >
                <option value="admin">Admin</option>
                <option value="employee">Employee</option>
              </select>
              <div className="ttm-modal-actions">
                <button
                  type="button"
                  className="gh-btn"
                  onClick={() => setCreateAccountOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="gh-btn gh-btn-primary"
                  disabled={
                    busy ||
                    newAccountForm.name.trim().length < 2 ||
                    !newAccountForm.email.includes('@') ||
                    newAccountForm.password.length < 6
                  }
                >
                  Create account
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Super Admin Assign User to Organization Modal (.ttm-modal.glass) */}
      {assignOrgUser ? (
        <div className="ttm-modal-backdrop" onClick={() => setAssignOrgUser(null)}>
          <div
            className="ttm-modal glass"
            role="dialog"
            aria-modal="true"
            aria-labelledby="assign-org-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ttm-modal-head">
              <h2 id="assign-org-modal-title">Assign {assignOrgUser.name} as Team Leader</h2>
              <button
                type="button"
                className="ttm-inline-icon-btn"
                aria-label="Close"
                onClick={() => setAssignOrgUser(null)}
              >
                ✕
              </button>
            </div>
            <form
              className="gh-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (!assignOrgId) return;
                const targetUser = assignOrgUser;
                const targetOrgId = assignOrgId;
                setAssignOrgUser(null);
                runAction(async () => {
                  const res = await apiFetch<{ organization: Organization }>(
                    `/api/organizations/${targetOrgId}/leader`,
                    {
                      method: 'POST',
                      body: JSON.stringify({ userId: targetUser.id }),
                    }
                  );
                  return `Assigned ${targetUser.name} as Team Leader of ${res.organization.name}`;
                });
              }}
            >
              <label htmlFor="assign-org-select">Organization</label>
              <select
                id="assign-org-select"
                value={assignOrgId}
                onChange={(e) => setAssignOrgId(e.target.value)}
                required
              >
                <option value="">Select organization</option>
                {organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </select>
              <div className="ttm-modal-actions">
                <button
                  type="button"
                  className="gh-btn"
                  onClick={() => setAssignOrgUser(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="gh-btn gh-btn-primary"
                  disabled={busy || !assignOrgId}
                >
                  Assign as Team Leader
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* New Project Modal (.ttm-modal.glass) */}
      {newProjectModalOpen ? (
        <div className="ttm-modal-backdrop" onClick={() => setNewProjectModalOpen(false)}>
          <div
            className="ttm-modal glass"
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-project-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ttm-modal-head">
              <h2 id="new-project-modal-title">New project</h2>
              <button
                type="button"
                className="ttm-inline-icon-btn"
                aria-label="Close"
                onClick={() => setNewProjectModalOpen(false)}
              >
                ✕
              </button>
            </div>
            <form
              className="gh-form"
              onSubmit={(e) => {
                e.preventDefault();
                runAction(async () => {
                  const res = await apiFetch<{ project: Project }>('/api/projects', {
                    method: 'POST',
                    body: JSON.stringify({
                      name: newProjectForm.name.trim(),
                      description: newProjectForm.description.trim() || undefined,
                      ...(isSuperAdmin && newProjectForm.organizationId
                        ? { organizationId: newProjectForm.organizationId }
                        : {}),
                      ...(newProjectForm.groupId ? { groupId: newProjectForm.groupId } : {}),
                    }),
                  });
                  setSelectedProjectId(res.project.id);
                  setProjectForm({
                    name: res.project.name,
                    description: res.project.description ?? '',
                  });
                  setNewProjectForm({
                    name: '',
                    description: '',
                    organizationId: '',
                    groupId: '',
                  });
                  setNewProjectModalOpen(false);
                  return `Project created: ${res.project.name}`;
                });
              }}
            >
              <label htmlFor="new-project-name">Project name</label>
              <input
                id="new-project-name"
                value={newProjectForm.name}
                onChange={(e) => setNewProjectForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Project name"
                required
              />
              <label htmlFor="new-project-desc">Description</label>
              <textarea
                id="new-project-desc"
                value={newProjectForm.description}
                onChange={(e) =>
                  setNewProjectForm((f) => ({ ...f, description: e.target.value }))
                }
                placeholder="Short description"
              />
              {isSuperAdmin && organizations.length > 0 ? (
                <>
                  <label htmlFor="new-project-org">Organization (optional)</label>
                  <select
                    id="new-project-org"
                    value={newProjectForm.organizationId}
                    onChange={(e) =>
                      setNewProjectForm((f) => ({
                        ...f,
                        organizationId: e.target.value,
                        groupId: '',
                      }))
                    }
                  >
                    <option value="">None / Global</option>
                    {organizations.map((org) => (
                      <option key={org.id} value={org.id}>
                        {org.name}
                      </option>
                    ))}
                  </select>
                </>
              ) : null}
              {groups.length > 0 && isGlobalAdmin ? (
                <>
                  <label htmlFor="new-project-group">Department Group (optional)</label>
                  <select
                    id="new-project-group"
                    value={newProjectForm.groupId}
                    onChange={(e) =>
                      setNewProjectForm((f) => ({ ...f, groupId: e.target.value }))
                    }
                  >
                    <option value="">None</option>
                    {groups
                      .filter(
                        (g) =>
                          !newProjectForm.organizationId ||
                          g.organizationId === newProjectForm.organizationId
                      )
                      .map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                          {g.organizationName ? ` (${g.organizationName})` : ''}
                        </option>
                      ))}
                  </select>
                </>
              ) : null}
              <div className="ttm-modal-actions">
                <button
                  type="button"
                  className="gh-btn"
                  onClick={() => setNewProjectModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="gh-btn gh-btn-primary"
                  disabled={busy || newProjectForm.name.trim().length < 2}
                >
                  Create project
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* New Task Modal (.ttm-modal.glass) */}
      {newTaskModalOpen ? (
        <div className="ttm-modal-backdrop" onClick={() => setNewTaskModalOpen(false)}>
          <div
            className="ttm-modal glass"
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-task-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ttm-modal-head">
              <h2 id="new-task-modal-title">New task</h2>
              <button
                type="button"
                className="ttm-inline-icon-btn"
                aria-label="Close"
                onClick={() => setNewTaskModalOpen(false)}
              >
                ✕
              </button>
            </div>
            <form
              className="gh-form"
              onSubmit={(e) => {
                e.preventDefault();
                const targetProjectId = taskForm.projectId || projects[0]?.id;
                if (!targetProjectId) return;
                runAction(async () => {
                  await apiFetch('/api/tasks', {
                    method: 'POST',
                    body: JSON.stringify({
                      title: taskForm.title,
                      description: taskForm.description,
                      priority: taskForm.priority,
                      status: taskForm.status,
                      projectId: targetProjectId,
                      dueDate: toIsoDate(taskForm.dueDate),
                      assigneeId: taskForm.assigneeId || null,
                    }),
                  });
                  setNewTaskModalOpen(false);
                  return 'Task created';
                });
              }}
            >
              <label htmlFor="new-task-project">Project</label>
              <select
                id="new-task-project"
                value={taskForm.projectId || projects[0]?.id || ''}
                onChange={(e) =>
                  setTaskForm((f) => ({ ...f, projectId: e.target.value, assigneeId: '' }))
                }
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>

              <label htmlFor="new-task-title">Task title</label>
              <input
                id="new-task-title"
                value={taskForm.title}
                onChange={(e) => setTaskForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="Task title"
                required
              />

              <label htmlFor="new-task-desc">Details or notes</label>
              <textarea
                id="new-task-desc"
                value={taskForm.description}
                onChange={(e) => setTaskForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Details or notes"
              />

              <div className="gh-composer-pair">
                <div>
                  <label htmlFor="new-task-priority">Priority</label>
                  <select
                    id="new-task-priority"
                    value={taskForm.priority}
                    onChange={(e) =>
                      setTaskForm((f) => ({ ...f, priority: e.target.value as TaskPriority }))
                    }
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="new-task-status">Status</label>
                  <select
                    id="new-task-status"
                    value={taskForm.status}
                    onChange={(e) =>
                      setTaskForm((f) => ({ ...f, status: e.target.value as TaskStatus }))
                    }
                  >
                    <option value="pending">To Do</option>
                    <option value="in_progress">In Progress</option>
                    <option value="completed">Completed</option>
                  </select>
                </div>
              </div>

              <div className="gh-composer-pair">
                <div>
                  <label htmlFor="new-task-due">Due date</label>
                  <input
                    id="new-task-due"
                    type="date"
                    value={taskForm.dueDate}
                    onChange={(e) => setTaskForm((f) => ({ ...f, dueDate: e.target.value }))}
                  />
                </div>
                <div>
                  <label htmlFor="new-task-assignee">Assignee</label>
                  <select
                    id="new-task-assignee"
                    value={taskForm.assigneeId}
                    onChange={(e) =>
                      setTaskForm((f) => ({ ...f, assigneeId: e.target.value }))
                    }
                  >
                    <option value="">Unassigned</option>
                    {taskModalMembers.map((member) => (
                      <option key={member.userId} value={member.userId}>
                        {member.name ?? member.email ?? member.userId}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="ttm-modal-actions">
                <button
                  type="button"
                  className="gh-btn"
                  onClick={() => setNewTaskModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="gh-btn gh-btn-primary"
                  disabled={busy || taskForm.title.trim().length < 2 || !taskModalProject}
                >
                  Create task
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Super Admin Password Reset Modal (.ttm-modal.glass) */}
      {resetPwUser ? (
        <div className="ttm-modal-backdrop" onClick={() => setResetPwUser(null)}>
          <div
            className="ttm-modal glass"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-pw-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ttm-modal-head">
              <h2 id="reset-pw-modal-title">Reset password for {resetPwUser.name}</h2>
              <button
                type="button"
                className="ttm-inline-icon-btn"
                aria-label="Close"
                onClick={() => setResetPwUser(null)}
              >
                ✕
              </button>
            </div>
            <form
              className="gh-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (resetPwValue.length < 6) {
                  setErr('Password must be at least 6 characters');
                  return;
                }
                const target = resetPwUser;
                const pw = resetPwValue;
                setResetPwUser(null);
                setResetPwValue('');
                runAction(async () => {
                  await apiFetch(`/api/auth/users/${target.id}/password`, {
                    method: 'PATCH',
                    body: JSON.stringify({ password: pw }),
                  });
                  return `Password reset for ${target.name}`;
                });
              }}
            >
              <label htmlFor="reset-pw-input">New password (min 6 characters)</label>
              <input
                id="reset-pw-input"
                type="password"
                value={resetPwValue}
                onChange={(e) => setResetPwValue(e.target.value)}
                placeholder="Enter new password"
                required
              />
              <div className="ttm-modal-actions">
                <button
                  type="button"
                  className="gh-btn"
                  onClick={() => setResetPwUser(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="gh-btn gh-btn-primary"
                  disabled={busy || resetPwValue.length < 6}
                >
                  Update password
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Super Admin Delete Account Confirmation Modal (.ttm-modal.glass) */}
      {deleteAccountUser ? (
        <div className="ttm-modal-backdrop" onClick={() => setDeleteAccountUser(null)}>
          <div
            className="ttm-modal glass"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-account-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ttm-modal-head">
              <h2 id="delete-account-modal-title">Delete account</h2>
              <button
                type="button"
                className="ttm-inline-icon-btn"
                aria-label="Close"
                onClick={() => setDeleteAccountUser(null)}
              >
                ✕
              </button>
            </div>
            <p>
              Delete account <strong>{deleteAccountUser.name}</strong> ({deleteAccountUser.email})?
            </p>
            <div className="ttm-modal-actions">
              <button
                type="button"
                className="gh-btn"
                onClick={() => setDeleteAccountUser(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="gh-btn gh-btn-danger"
                disabled={busy}
                onClick={() => {
                  const target = deleteAccountUser;
                  setDeleteAccountUser(null);
                  runAction(async () => {
                    await apiFetch(`/api/auth/users/${target.id}`, { method: 'DELETE' });
                    return `Deleted account: ${target.name}`;
                  });
                }}
              >
                Delete account
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Project Settings Modal (.ttm-modal.glass) */}
      {projectSettingsOpen && selectedProject ? (
        <div className="ttm-modal-backdrop" onClick={() => setProjectSettingsOpen(false)}>
          <div
            className="ttm-modal glass"
            role="dialog"
            aria-modal="true"
            aria-labelledby="project-settings-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ttm-modal-head">
              <h2 id="project-settings-modal-title">Project settings</h2>
              <button
                type="button"
                className="ttm-inline-icon-btn"
                aria-label="Close"
                onClick={() => setProjectSettingsOpen(false)}
              >
                ✕
              </button>
            </div>
            <form
              className="gh-form"
              onSubmit={(e) => {
                e.preventDefault();
                setProjectSettingsOpen(false);
                runAction(async () => {
                  await apiFetch(`/api/projects/${selectedProject.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify(projectForm),
                  });
                  return 'Project updated';
                });
              }}
            >
              <label htmlFor="edit-project-name">Project name</label>
              <input
                id="edit-project-name"
                value={projectForm.name}
                onChange={(e) => setProjectForm((f) => ({ ...f, name: e.target.value }))}
                required
              />
              <label htmlFor="edit-project-desc">Description</label>
              <textarea
                id="edit-project-desc"
                rows={2}
                value={projectForm.description}
                onChange={(e) => setProjectForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Description"
              />
              <div className="ttm-modal-actions">
                <button
                  type="button"
                  className="gh-btn gh-btn-danger"
                  disabled={busy}
                  onClick={() => {
                    setProjectSettingsOpen(false);
                    setDeleteProjectConfirmOpen(true);
                  }}
                >
                  Delete project
                </button>
                <button
                  type="button"
                  className="gh-btn"
                  onClick={() => setProjectSettingsOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="gh-btn gh-btn-primary"
                  disabled={busy || projectForm.name.trim().length < 2}
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Delete Project Confirmation Modal (.ttm-modal.glass) */}
      {deleteProjectConfirmOpen && selectedProject ? (
        <div
          className="ttm-modal-backdrop"
          onClick={() => setDeleteProjectConfirmOpen(false)}
        >
          <div
            className="ttm-modal glass"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-project-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ttm-modal-head">
              <h2 id="delete-project-modal-title">Delete project</h2>
              <button
                type="button"
                className="ttm-inline-icon-btn"
                aria-label="Close"
                onClick={() => setDeleteProjectConfirmOpen(false)}
              >
                ✕
              </button>
            </div>
            <p>
              Delete <strong>{selectedProject.name}</strong> and all of its tasks?
            </p>
            <div className="ttm-modal-actions">
              <button
                type="button"
                className="gh-btn"
                onClick={() => setDeleteProjectConfirmOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="gh-btn gh-btn-danger"
                disabled={busy}
                onClick={() => {
                  const projId = selectedProject.id;
                  setDeleteProjectConfirmOpen(false);
                  runAction(async () => {
                    await apiFetch(`/api/projects/${projId}`, { method: 'DELETE' });
                    setSelectedProjectId('');
                    setProjectForm({ name: '', description: '' });
                    return 'Project deleted';
                  });
                }}
              >
                Delete project
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Settings Modal (.ttm-modal.glass) */}
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        theme={theme}
        onToggleTheme={toggleTheme}
        defaultMineOnly={defaultMineOnly}
        onToggleDefaultMineOnly={() => {
          setDefaultMineOnly((prev) => {
            const next = !prev;
            localStorage.setItem(MINE_ONLY_PREF_KEY, String(next));
            setMineOnly(next);
            return next;
          });
        }}
        user={user}
        activeRole={activeRouteRole}
      />

      {/* Notifications Modal (.ttm-modal.glass) */}
      <NotificationsModal
        open={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        notifications={notificationsQuery.data?.notifications ?? []}
        unreadCount={notificationsQuery.data?.unreadCount ?? 0}
        busy={markNotifReadMutation.isPending || markAllNotifReadMutation.isPending}
        onMarkRead={(id) => markNotifReadMutation.mutate(id)}
        onMarkAllRead={() => markAllNotifReadMutation.mutate()}
        onOpenTask={(taskId) => {
          const found = tasks.find((t) => t.id === taskId);
          if (found) openTaskDrawer(found);
        }}
      />

      {/* Task Details Drawer (.kb-drawer.glass) */}
      <TaskDrawer
        openTask={openTask}
        onChangeTask={setTaskDraft}
        onClose={() => openTaskDrawer(null)}
        canManageProject={openTask ? canManageTask(openTask) : false}
        isGlobalAdmin={isGlobalAdmin}
        currentUserId={user?.id}
        members={drawerMembers}
        busy={busy}
        runAction={runAction}
        syncOpenTask={syncOpenTask}
      />
    </main>
  );
}
