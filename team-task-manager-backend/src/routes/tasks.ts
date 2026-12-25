import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';

import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import { Project } from '../models/Project.js';
import { Task, type TaskStatus } from '../models/Task.js';
import { User } from '../models/User.js';
import {
  canAccessProject,
  canManageProject,
  getUserScope,
  type UserScope,
} from './projects.js';

const router = Router();

const statusInputSchema = z.enum(['pending', 'todo', 'in_progress', 'completed', 'done']);
const prioritySchema = z.enum(['low', 'medium', 'high', 'urgent']);

function normalizeStatus(status: z.infer<typeof statusInputSchema>): TaskStatus {
  if (status === 'pending') return 'todo';
  if (status === 'completed') return 'done';
  return status;
}

function statusForClient(status: string) {
  if (status === 'todo') return 'pending';
  if (status === 'done') return 'completed';
  return status;
}

function canManageTask(scope: UserScope, project: any, task: any) {
  if (!canAccessProject(scope, project)) return false;
  if (scope.role === 'super_admin') return true;
  if (scope.role === 'admin') return canManageProject(scope, project);
  return (
    canManageProject(scope, project) ||
    task.assigneeId?.toString() === scope.userId ||
    task.createdBy?.toString() === scope.userId
  );
}

async function resolveAndSyncAssignee(project: any, assigneeId: string) {
  if (!mongoose.isValidObjectId(assigneeId)) {
    return { ok: false as const, status: 400, message: 'Invalid assigneeId' };
  }

  const isMember = (project.members ?? []).some((m: any) => m.userId.toString() === assigneeId);
  if (isMember) {
    return { ok: true as const, oid: new mongoose.Types.ObjectId(assigneeId) };
  }

  if (project.groupId) {
    const candidate = await User.findById(assigneeId)
      .select('_id role organizationId groupId')
      .lean();
    const sameOrg =
      !project.organizationId ||
      Boolean(candidate?.organizationId && candidate.organizationId.equals(project.organizationId));
    if (
      candidate &&
      candidate.role === 'employee' &&
      candidate.groupId?.equals(project.groupId) &&
      sameOrg
    ) {
      project.members.push({ userId: candidate._id, role: 'member' });
      await project.save();
      return { ok: true as const, oid: candidate._id };
    }
  }

  return { ok: false as const, status: 400, message: 'Assignee must be a project member' };
}

function serializeTask(task: any) {
  const assignee = task.assigneeId;
  const project = task.projectId;
  const hasAssigneeDoc = typeof assignee === 'object' && assignee !== null && assignee._id;
  const hasProjectDoc = typeof project === 'object' && project !== null && project._id;

  return {
    id: task._id.toString(),
    projectId: hasProjectDoc ? project._id.toString() : task.projectId?.toString(),
    projectName: hasProjectDoc ? project.name : undefined,
    title: task.title,
    description: task.description ?? '',
    priority: task.priority ?? 'medium',
    status: statusForClient(task.status),
    tags: Array.isArray(task.tags) ? task.tags : [],
    subtasks: Array.isArray(task.subtasks)
      ? task.subtasks.map((st: any) => ({
          id: st._id?.toString(),
          title: st.title,
          completed: Boolean(st.completed),
        }))
      : [],
    comments: Array.isArray(task.comments)
      ? task.comments.map((cm: any) => ({
          id: cm._id?.toString(),
          authorId: cm.authorId?.toString(),
          authorName: cm.authorName,
          body: cm.body,
          createdAt: cm.createdAt ? new Date(cm.createdAt).toISOString() : undefined,
        }))
      : [],
    dueDate: task.dueDate ? new Date(task.dueDate).toISOString() : undefined,
    assigneeId: assignee ? (hasAssigneeDoc ? assignee._id.toString() : assignee.toString()) : undefined,
    assigneeName: hasAssigneeDoc ? assignee.name : undefined,
    assigneeEmail: hasAssigneeDoc ? assignee.email : undefined,
    createdBy: task.createdBy?.toString(),
    createdAt: task.createdAt ? new Date(task.createdAt).toISOString() : undefined,
    updatedAt: task.updatedAt ? new Date(task.updatedAt).toISOString() : undefined,
  };
}

async function getAccessibleProjects(scope: UserScope) {
  const oid = new mongoose.Types.ObjectId(scope.userId);
  let query: Record<string, unknown>;

  if (scope.role === 'super_admin') {
    query = { archived: { $ne: true } };
  } else if (scope.role === 'admin') {
    if (scope.organizationId) {
      query = {
        archived: { $ne: true },
        $or: [{ organizationId: scope.organizationId }, { 'members.userId': oid }],
      };
    } else {
      query = {
        archived: { $ne: true },
        $or: [{ 'members.userId': oid }, { organizationId: null }, { organizationId: { $exists: false } }],
      };
    }
  } else {
    query = {
      archived: { $ne: true },
      $or: [
        { 'members.userId': oid },
        ...(scope.groupId && scope.organizationId
          ? [{ organizationId: scope.organizationId, groupId: scope.groupId }]
          : []),
      ],
    };
  }

  return Project.find(query).select('_id name members organizationId groupId').lean();
}

router.get('/dashboard', requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.authUser!.userId;
  if (!mongoose.isValidObjectId(userId)) return res.status(401).json({ message: 'Invalid token subject' });

  const scope = await getUserScope(req.authUser!);
  const projects = await getAccessibleProjects(scope);
  const projectIds = projects.map((p) => p._id);

  const tasks = await Task.find({ projectId: { $in: projectIds } })
    .populate('assigneeId', 'name email role')
    .populate('projectId', 'name')
    .sort({ updatedAt: -1, dueDate: 1 })
    .lean();

  const serializedTasks = tasks.map(serializeTask);
  const completedTasks = serializedTasks.filter((t) => t.status === 'completed').length;
  const pendingTasks = serializedTasks.filter((t) => t.status === 'pending').length;
  const inProgressTasks = serializedTasks.filter((t) => t.status === 'in_progress').length;
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const overdueTasks = serializedTasks.filter(
    (t) => t.status !== 'completed' && Boolean(t.dueDate) && new Date(t.dueDate!) < startOfToday
  ).length;

  const teamProgress = projects.map((project) => {
    const projectTasks = serializedTasks.filter((task) => task.projectId === project._id.toString());
    const done = projectTasks.filter((task) => task.status === 'completed').length;
    return {
      projectId: project._id.toString(),
      projectName: project.name,
      totalTasks: projectTasks.length,
      completedTasks: done,
      progress: projectTasks.length ? Math.round((done / projectTasks.length) * 100) : 0,
      membersCount: project.members?.length ?? 0,
    };
  });

  return res.json({
    summary: {
      totalProjects: projects.length,
      totalTasks: serializedTasks.length,
      completedTasks,
      pendingTasks,
      inProgressTasks,
      overdueTasks,
    },
    tasks: serializedTasks,
    recentActivity: serializedTasks.slice(0, 8).map((task) => ({
      id: task.id,
      label: `${task.title} updated`,
      projectName: task.projectName,
      at: task.updatedAt ?? task.createdAt,
    })),
    teamProgress,
  });
});

router.get('/', requireAuth, async (req: AuthedRequest, res) => {
  const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
  if (!projectId || !mongoose.isValidObjectId(projectId)) return res.status(400).json({ message: 'Invalid projectId' });
  if (!mongoose.isValidObjectId(req.authUser!.userId)) return res.status(401).json({ message: 'Invalid token subject' });

  const project = await Project.findById(projectId);
  if (!project) return res.status(404).json({ message: 'Project not found' });

  const scope = await getUserScope(req.authUser!);
  if (!canAccessProject(scope, project)) return res.status(403).json({ message: 'Not a project member' });

  const tasks = await Task.find({ projectId })
    .populate('assigneeId', 'name email role')
    .populate('projectId', 'name')
    .sort({ updatedAt: -1 })
    .lean();

  return res.json({ tasks: tasks.map(serializeTask) });
});

const createSchema = z.object({
  title: z.string().min(2).max(200),
  description: z.string().max(2000).optional().nullable(),
  projectId: z.string().min(1),
  priority: prioritySchema.default('medium'),
  status: statusInputSchema.default('pending'),
  tags: z.array(z.string().trim().min(1).max(32)).max(10).optional(),
  dueDate: z.string().datetime().optional().nullable(),
  assigneeId: z.string().min(1).optional().nullable(),
});

router.post('/', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid input' });

  const { title, projectId, description, priority, status, tags, dueDate, assigneeId } = parsed.data;
  if (!mongoose.isValidObjectId(projectId)) return res.status(400).json({ message: 'Invalid projectId' });
  if (!mongoose.isValidObjectId(req.authUser!.userId)) return res.status(401).json({ message: 'Invalid token subject' });

  const project = await Project.findById(projectId);
  if (!project) return res.status(404).json({ message: 'Project not found' });

  const scope = await getUserScope(req.authUser!);
  if (!canAccessProject(scope, project)) return res.status(403).json({ message: 'Not a project member' });
  if (!canManageProject(scope, project)) return res.status(403).json({ message: 'Only project admins can create tasks' });

  let due: Date | undefined;
  if (dueDate) due = new Date(dueDate);
  if (due && Number.isNaN(due.getTime())) return res.status(400).json({ message: 'Invalid dueDate' });

  let assignee: mongoose.Types.ObjectId | undefined;
  if (assigneeId) {
    const resolved = await resolveAndSyncAssignee(project, assigneeId);
    if (!resolved.ok) return res.status(resolved.status).json({ message: resolved.message });
    assignee = resolved.oid;
  }

  const task = await Task.create({
    projectId: new mongoose.Types.ObjectId(projectId),
    title,
    description: description ?? undefined,
    priority,
    status: normalizeStatus(status),
    tags: tags ?? [],
    dueDate: due,
    assigneeId: assignee,
    createdBy: new mongoose.Types.ObjectId(req.authUser!.userId),
  });

  const populated = await Task.findById(task._id).populate('assigneeId', 'name email role').populate('projectId', 'name').lean();
  return res.status(201).json({ task: serializeTask(populated) });
});

const updateSchema = z.object({
  title: z.string().min(2).max(200).optional(),
  description: z.string().max(2000).optional().nullable(),
  priority: prioritySchema.optional(),
  status: statusInputSchema.optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(10).optional(),
  dueDate: z.string().datetime().optional().nullable(),
  assigneeId: z.string().min(1).optional().nullable(),
});

router.patch('/:taskId', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid input' });

  const { taskId } = req.params;
  if (!mongoose.isValidObjectId(taskId)) return res.status(400).json({ message: 'Invalid taskId' });
  if (!mongoose.isValidObjectId(req.authUser!.userId)) return res.status(401).json({ message: 'Invalid token subject' });

  const task = await Task.findById(taskId);
  if (!task) return res.status(404).json({ message: 'Task not found' });

  const project = await Project.findById(task.projectId);
  if (!project) return res.status(404).json({ message: 'Project not found' });

  const scope = await getUserScope(req.authUser!);
  if (!canManageTask(scope, project, task)) return res.status(403).json({ message: 'Not allowed to update this task' });

  const isProjectAdmin = canManageProject(scope, project);
  const { title, description, priority, status, tags, dueDate, assigneeId } = parsed.data;

  if (!isProjectAdmin && (title !== undefined || description !== undefined || priority !== undefined || tags !== undefined || dueDate !== undefined || assigneeId !== undefined)) {
    return res.status(403).json({ message: 'Only project admins can edit task details' });
  }

  if (title !== undefined) task.title = title;
  if (description !== undefined) task.description = description ?? undefined;
  if (priority !== undefined) task.priority = priority;
  if (status !== undefined) task.status = normalizeStatus(status);
  if (tags !== undefined) task.tags = Array.from(new Set(tags.map((tag) => tag.trim()).filter(Boolean)));
  if (dueDate !== undefined) {
    if (dueDate === null) task.dueDate = undefined;
    else {
      const d = new Date(dueDate);
      if (Number.isNaN(d.getTime())) return res.status(400).json({ message: 'Invalid dueDate' });
      task.dueDate = d;
    }
  }
  if (assigneeId !== undefined) {
    if (assigneeId === null) task.assigneeId = undefined;
    else {
      const resolved = await resolveAndSyncAssignee(project, assigneeId);
      if (!resolved.ok) return res.status(resolved.status).json({ message: resolved.message });
      task.assigneeId = resolved.oid;
    }
  }

  await task.save();

  const populated = await Task.findById(task._id).populate('assigneeId', 'name email role').populate('projectId', 'name').lean();
  return res.json({ task: serializeTask(populated) });
});

router.delete('/:taskId', requireAuth, async (req: AuthedRequest, res) => {
  const { taskId } = req.params;
  if (!mongoose.isValidObjectId(taskId)) return res.status(400).json({ message: 'Invalid taskId' });
  if (!mongoose.isValidObjectId(req.authUser!.userId)) return res.status(401).json({ message: 'Invalid token subject' });

  const task = await Task.findById(taskId);
  if (!task) return res.status(404).json({ message: 'Task not found' });

  const project = await Project.findById(task.projectId);
  if (!project) return res.status(404).json({ message: 'Project not found' });

  const scope = await getUserScope(req.authUser!);
  if (!canManageProject(scope, project)) return res.status(403).json({ message: 'Only project admins can delete tasks' });

  await task.deleteOne();
  return res.json({ ok: true });
});

// --- Subtasks / Checklists ---
router.post('/:taskId/subtasks', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = z.object({ title: z.string().trim().min(1).max(200) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid subtask title' });

  const { taskId } = req.params;
  if (!mongoose.isValidObjectId(taskId)) return res.status(400).json({ message: 'Invalid taskId' });
  if (!mongoose.isValidObjectId(req.authUser!.userId)) return res.status(401).json({ message: 'Invalid token subject' });

  const task = await Task.findById(taskId);
  if (!task) return res.status(404).json({ message: 'Task not found' });
  const project = await Project.findById(task.projectId);
  if (!project) return res.status(404).json({ message: 'Project not found' });

  const scope = await getUserScope(req.authUser!);
  if (!canAccessProject(scope, project)) {
    return res.status(403).json({ message: 'Not a project member' });
  }

  task.subtasks = task.subtasks ?? [];
  task.subtasks.push({ title: parsed.data.title, completed: false });
  await task.save();

  const populated = await Task.findById(task._id).populate('assigneeId', 'name email role').populate('projectId', 'name').lean();
  return res.status(201).json({ task: serializeTask(populated) });
});

router.patch('/:taskId/subtasks/:subtaskId', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = z.object({
    title: z.string().trim().min(1).max(200).optional(),
    completed: z.boolean().optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid subtask update' });

  const { taskId, subtaskId } = req.params;
  if (!mongoose.isValidObjectId(taskId) || !mongoose.isValidObjectId(subtaskId)) {
    return res.status(400).json({ message: 'Invalid id' });
  }
  if (!mongoose.isValidObjectId(req.authUser!.userId)) return res.status(401).json({ message: 'Invalid token subject' });

  const task = await Task.findById(taskId);
  if (!task) return res.status(404).json({ message: 'Task not found' });
  const project = await Project.findById(task.projectId);
  if (!project) return res.status(404).json({ message: 'Project not found' });

  const scope = await getUserScope(req.authUser!);
  if (!canAccessProject(scope, project)) {
    return res.status(403).json({ message: 'Not a project member' });
  }

  const subtask = (task.subtasks ?? []).find((st) => st._id?.toString() === subtaskId);
  if (!subtask) return res.status(404).json({ message: 'Subtask not found' });

  if (parsed.data.title !== undefined) subtask.title = parsed.data.title;
  if (parsed.data.completed !== undefined) subtask.completed = parsed.data.completed;
  await task.save();

  const populated = await Task.findById(task._id).populate('assigneeId', 'name email role').populate('projectId', 'name').lean();
  return res.json({ task: serializeTask(populated) });
});

router.delete('/:taskId/subtasks/:subtaskId', requireAuth, async (req: AuthedRequest, res) => {
  const { taskId, subtaskId } = req.params;
  if (!mongoose.isValidObjectId(taskId) || !mongoose.isValidObjectId(subtaskId)) {
    return res.status(400).json({ message: 'Invalid id' });
  }
  if (!mongoose.isValidObjectId(req.authUser!.userId)) return res.status(401).json({ message: 'Invalid token subject' });

  const task = await Task.findById(taskId);
  if (!task) return res.status(404).json({ message: 'Task not found' });
  const project = await Project.findById(task.projectId);
  if (!project) return res.status(404).json({ message: 'Project not found' });

  const scope = await getUserScope(req.authUser!);
  if (!canManageTask(scope, project, task)) {
    return res.status(403).json({ message: 'Not allowed to remove subtask' });
  }

  task.subtasks = (task.subtasks ?? []).filter((st) => st._id?.toString() !== subtaskId);
  await task.save();

  const populated = await Task.findById(task._id).populate('assigneeId', 'name email role').populate('projectId', 'name').lean();
  return res.json({ task: serializeTask(populated) });
});

// --- Comments ---
router.post('/:taskId/comments', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = z.object({ body: z.string().trim().min(1).max(1000) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Comment cannot be empty' });

  const { taskId } = req.params;
  if (!mongoose.isValidObjectId(taskId)) return res.status(400).json({ message: 'Invalid taskId' });
  if (!mongoose.isValidObjectId(req.authUser!.userId)) return res.status(401).json({ message: 'Invalid token subject' });

  const task = await Task.findById(taskId);
  if (!task) return res.status(404).json({ message: 'Task not found' });
  const project = await Project.findById(task.projectId);
  if (!project) return res.status(404).json({ message: 'Project not found' });

  const scope = await getUserScope(req.authUser!);
  if (!canAccessProject(scope, project)) {
    return res.status(403).json({ message: 'Not a project member' });
  }

  task.comments = task.comments ?? [];
  task.comments.push({
    authorId: new mongoose.Types.ObjectId(req.authUser!.userId),
    authorName: req.authUser!.name || req.authUser!.email,
    body: parsed.data.body,
    createdAt: new Date(),
  });
  await task.save();

  const populated = await Task.findById(task._id).populate('assigneeId', 'name email role').populate('projectId', 'name').lean();
  return res.status(201).json({ task: serializeTask(populated) });
});

router.delete('/:taskId/comments/:commentId', requireAuth, async (req: AuthedRequest, res) => {
  const { taskId, commentId } = req.params;
  if (!mongoose.isValidObjectId(taskId) || !mongoose.isValidObjectId(commentId)) {
    return res.status(400).json({ message: 'Invalid id' });
  }
  if (!mongoose.isValidObjectId(req.authUser!.userId)) return res.status(401).json({ message: 'Invalid token subject' });

  const task = await Task.findById(taskId);
  if (!task) return res.status(404).json({ message: 'Task not found' });
  const project = await Project.findById(task.projectId);
  if (!project) return res.status(404).json({ message: 'Project not found' });

  const scope = await getUserScope(req.authUser!);
  if (!canAccessProject(scope, project)) {
    return res.status(403).json({ message: 'Not a project member' });
  }

  const comment = (task.comments ?? []).find((cm) => cm._id?.toString() === commentId);
  if (!comment) return res.status(404).json({ message: 'Comment not found' });

  const isProjectAdmin = canManageProject(scope, project);
  if (!isProjectAdmin && comment.authorId.toString() !== req.authUser!.userId) {
    return res.status(403).json({ message: 'Not allowed to delete this comment' });
  }

  task.comments = (task.comments ?? []).filter((cm) => cm._id?.toString() !== commentId);
  await task.save();

  const populated = await Task.findById(task._id).populate('assigneeId', 'name email role').populate('projectId', 'name').lean();
  return res.json({ task: serializeTask(populated) });
});

export default router;
