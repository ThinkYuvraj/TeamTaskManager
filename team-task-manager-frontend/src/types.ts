export type Theme = 'light' | 'dark';

export type Role = 'super_admin' | 'admin' | 'employee';

export type ProjectRole = 'admin' | 'member';

export type TaskStatus = 'pending' | 'in_progress' | 'completed';

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export type DashboardView =
  | 'board'
  | 'tasks'
  | 'status'
  | 'overdue'
  | 'teams'
  | 'organizations'
  | 'groups'
  | 'tickets';

export type UserOption = {
  id: string;
  name: string;
  email: string;
  role: Role;
  authProvider?: 'local' | 'google';
  organizationId?: string | null;
  organizationName?: string | null;
  groupId?: string | null;
  groupName?: string | null;
  jobTitle?: string;
  createdAt?: string;
};

export type ProjectMember = {
  userId: string;
  name?: string;
  email?: string;
  role: ProjectRole;
};

export type Project = {
  id: string;
  name: string;
  description?: string;
  organizationId?: string | null;
  organizationName?: string | null;
  groupId?: string | null;
  groupName?: string | null;
  members: ProjectMember[];
  membersCount: number;
  createdAt?: string;
  updatedAt?: string;
};

export type TaskSubtask = {
  id: string;
  title: string;
  completed: boolean;
};

export type TaskComment = {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  createdAt?: string;
};

export type Task = {
  id: string;
  projectId: string;
  projectName?: string;
  title: string;
  description?: string;
  priority: TaskPriority;
  status: TaskStatus;
  tags?: string[];
  subtasks?: TaskSubtask[];
  comments?: TaskComment[];
  dueDate?: string;
  assigneeId?: string;
  assigneeName?: string;
  assigneeEmail?: string;
  updatedAt?: string;
};

export type DashboardPayload = {
  summary: {
    totalProjects: number;
    totalTasks: number;
    completedTasks: number;
    pendingTasks: number;
    inProgressTasks: number;
    overdueTasks: number;
  };
  tasks: Task[];
  recentActivity: { id: string; label: string; projectName?: string; at?: string }[];
  teamProgress: {
    projectId: string;
    projectName: string;
    totalTasks: number;
    completedTasks: number;
    progress: number;
    membersCount: number;
  }[];
};

export type OrganizationStatus = 'active' | 'inactive';

export type Organization = {
  id: string;
  name: string;
  description?: string;
  status: OrganizationStatus;
  leaderId?: string | null;
  leaderName?: string | null;
  leaderEmail?: string | null;
  groupsCount: number;
  employeesCount: number;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
};

export type GroupEmployee = {
  id: string;
  name: string;
  email: string;
  role: Role;
  groupId?: string | null;
  organizationId?: string | null;
  jobTitle?: string;
};

export type Group = {
  id: string;
  name: string;
  description?: string;
  organizationId: string;
  organizationName?: string | null;
  leadId?: string | null;
  employeesCount: number;
  employees: GroupEmployee[];
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
};

export type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
export type TicketPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TicketCategory = 'bug' | 'access' | 'blocker' | 'hardware' | 'hr' | 'other';
export type TicketTargetLevel = 'employee' | 'admin' | 'super_admin';

export type TicketComment = {
  id?: string;
  authorId?: string;
  authorName: string;
  authorRole: Role;
  body: string;
  createdAt?: string;
};

export type Ticket = {
  id: string;
  ticketNumber: string;
  title: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  targetLevel: TicketTargetLevel;
  organizationId?: string | null;
  organizationName?: string | null;
  groupId?: string | null;
  groupName?: string | null;
  createdBy: string;
  createdByName?: string | null;
  createdByRole: Role;
  assignedTo?: string | null;
  assignedToName?: string | null;
  assignedToEmail?: string | null;
  comments: TicketComment[];
  createdAt?: string;
  updatedAt?: string;
};
