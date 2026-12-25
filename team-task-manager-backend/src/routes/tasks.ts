import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';

import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import { Project } from '../models/Project.js';
import { Group, type IGroupProofRequirement } from '../models/Group.js';
import { Task, type TaskStatus } from '../models/Task.js';
import { User } from '../models/User.js';
import { createNotifications } from './notifications.js';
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

function serializeTask(task: any, proofRequirement?: IGroupProofRequirement | null) {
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
    activity: Array.isArray(task.activity)
      ? [...task.activity]
          .sort((a: any, b: any) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime())
          .map((act: any) => ({
            id: act._id?.toString(),
            actorId: act.actorId?.toString(),
            actorName: act.actorName,
            action: act.action,
            detail: act.detail,
            createdAt: act.createdAt ? new Date(act.createdAt).toISOString() : undefined,
          }))
      : [],
    proofOfDone: task.proofOfDone
      ? {
          label: task.proofOfDone.label,
          url: task.proofOfDone.url ?? undefined,
          note: task.proofOfDone.note ?? undefined,
          submittedBy: task.proofOfDone.submittedBy?.toString(),
          submittedByName: task.proofOfDone.submittedByName,
          submittedAt: task.proofOfDone.submittedAt
            ? new Date(task.proofOfDone.submittedAt).toISOString()
            : undefined,
        }
      : undefined,
    proofRequirement: proofRequirement
      ? {
          enabled: Boolean(proofRequirement.enabled),
          label: proofRequirement.label || 'Evidence link or note',
          type: proofRequirement.type || 'any',
        }
      : undefined,
    dueDate: task.dueDate ? new Date(task.dueDate).toISOString() : undefined,
    assigneeId: assignee ? (hasAssigneeDoc ? assignee._id.toString() : assignee.toString()) : undefined,
    assigneeName: hasAssigneeDoc ? assignee.name : undefined,
    assigneeEmail: hasAssigneeDoc ? assignee.email : undefined,
    createdBy: task.createdBy?.toString(),
    createdAt: task.createdAt ? new Date(task.createdAt).toISOString() : undefined,
    updatedAt: task.updatedAt ? new Date(task.updatedAt).toISOString() : undefined,
  };
}

function appendActivity(
  task: any,
  authUser: { userId: string; name?: string; email: string },
  action: string,
  detail: string
) {
  task.activity = task.activity ?? [];
  task.activity.push({
    actorId: new mongoose.Types.ObjectId(authUser.userId),
    actorName: authUser.name || authUser.email,
    action,
    detail: detail.slice(0, 400),
    createdAt: new Date(),
  });
  if (task.activity.length > 60) {
    task.activity = task.activity.slice(-60);
  }
}

function isProofSatisfied(
  req: IGroupProofRequirement,
  proof?: { url?: string; note?: string } | null
) {
  if (!req.enabled) return true;
  if (!proof) return false;
  const hasUrl = Boolean(proof.url && proof.url.trim().length > 4);
  const hasNote = Boolean(proof.note && proof.note.trim().length > 2);
  if (req.type === 'url') return hasUrl;
  if (req.type === 'note') return hasNote;
  return hasUrl || hasNote;
}

async function getProofRequirementForProject(project: any): Promise<IGroupProofRequirement | null> {
  if (!project?.groupId) return null;
  const group = await Group.findById(project.groupId).select('proofRequirement').lean();
  if (!group?.proofRequirement?.enabled) return null;
  return {
    enabled: true,
    label: group.proofRequirement.label || 'Evidence link or note',
    type: group.proofRequirement.type || 'any',
  };
}

async function getProofRequirementMap(projects: any[]) {
  const groupIds = Array.from(
    new Set(projects.map((p) => p.groupId?.toString()).filter((id): id is string => Boolean(id)))
  );
  const map = new Map<string, IGroupProofRequirement>();
  if (!groupIds.length) return map;
  const groups = await Group.find({ _id: { $in: groupIds } }).select('_id proofRequirement').lean();
  const groupReqMap = new Map<string, IGroupProofRequirement>();
  for (const g of groups) {
    if (g.proofRequirement?.enabled) {
      groupReqMap.set(g._id.toString(), {
        enabled: true,
        label: g.proofRequirement.label || 'Evidence link or note',
        type: g.proofRequirement.type || 'any',
      });
    }
  }
  for (const p of projects) {
    const gid = p.groupId?.toString();
    if (gid && groupReqMap.has(gid)) {
      map.set(p._id.toString(), groupReqMap.get(gid)!);
    }
  }
  return map;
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

  const proofReqMap = await getProofRequirementMap(projects);
  const serializedTasks = tasks.map((t) => {
    const pid =
      typeof t.projectId === 'object' && t.projectId !== null && (t.projectId as any)._id
        ? (t.projectId as any)._id.toString()
        : t.projectId?.toString();
    return serializeTask(t, pid ? proofReqMap.get(pid) : undefined);
  });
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

  const proofReq = await getProofRequirementForProject(project);
  return res.json({ tasks: tasks.map((t) => serializeTask(t, proofReq)) });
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

  const actorName = req.authUser!.name || req.authUser!.email;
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
    activity: [
      {
        actorId: new mongoose.Types.ObjectId(req.authUser!.userId),
        actorName,
        action: 'created',
        detail: `${actorName} created this task`,
        createdAt: new Date(),
      },
    ],
  });

  if (assignee && assignee.toString() !== req.authUser!.userId) {
    await createNotifications([
      {
        userId: assignee,
        type: 'assignment',
        title: `Assigned: ${title}`,
        body: `${actorName} assigned you to "${title}" in ${project.name}.`,
        taskId: task._id,
        projectId: project._id,
      },
    ]);
  }

  const proofReq = await getProofRequirementForProject(project);
  const populated = await Task.findById(task._id).populate('assigneeId', 'name email role').populate('projectId', 'name').lean();
  return res.status(201).json({ task: serializeTask(populated, proofReq) });
});

const proofOfDoneInputSchema = z.object({
  url: z.string().trim().max(500).optional().nullable(),
  note: z.string().trim().max(1000).optional().nullable(),
});

const updateSchema = z.object({
  title: z.string().min(2).max(200).optional(),
  description: z.string().max(2000).optional().nullable(),
  priority: prioritySchema.optional(),
  status: statusInputSchema.optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(10).optional(),
  dueDate: z.string().datetime().optional().nullable(),
  assigneeId: z.string().min(1).optional().nullable(),
  proofOfDone: proofOfDoneInputSchema.optional(),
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
  const { title, description, priority, status, tags, dueDate, assigneeId, proofOfDone } = parsed.data;

  if (!isProjectAdmin && (title !== undefined || description !== undefined || priority !== undefined || tags !== undefined || dueDate !== undefined || assigneeId !== undefined)) {
    return res.status(403).json({ message: 'Only project admins can edit task details' });
  }

  const prevStatus = task.status;
  const prevAssigneeId = task.assigneeId?.toString();
  const prevPriority = task.priority;
  const actorName = req.authUser!.name || req.authUser!.email;
  const proofReq = await getProofRequirementForProject(project);

  if (proofOfDone) {
    task.proofOfDone = {
      label: proofReq?.label || 'Evidence link or note',
      url: proofOfDone.url?.trim() || undefined,
      note: proofOfDone.note?.trim() || undefined,
      submittedBy: new mongoose.Types.ObjectId(req.authUser!.userId),
      submittedByName: actorName,
      submittedAt: new Date(),
    };
    appendActivity(
      task,
      req.authUser!,
      'proof_submitted',
      `${actorName} submitted proof of done (${task.proofOfDone.label})`
    );
  }

  if (title !== undefined && title !== task.title) {
    task.title = title;
    appendActivity(task, req.authUser!, 'updated', `${actorName} renamed task to "${title}"`);
  }
  if (description !== undefined) task.description = description ?? undefined;
  if (priority !== undefined && priority !== prevPriority) {
    task.priority = priority;
    appendActivity(task, req.authUser!, 'priority', `${actorName} changed priority from ${prevPriority} to ${priority}`);
  }
  if (status !== undefined) {
    const nextStatus = normalizeStatus(status);
    if (nextStatus === 'done' && proofReq?.enabled && !isProofSatisfied(proofReq, task.proofOfDone)) {
      const hint =
        proofReq.type === 'url'
          ? 'a link URL'
          : proofReq.type === 'note'
          ? 'a written note'
          : 'a link URL or note';
      return res.status(400).json({
        message: `Proof of done required before completing: ${proofReq.label} (provide ${hint}).`,
      });
    }
    if (nextStatus !== prevStatus) {
      task.status = nextStatus;
      appendActivity(
        task,
        req.authUser!,
        'status',
        `${actorName} moved task from ${statusForClient(prevStatus)} to ${statusForClient(nextStatus)}`
      );
    }
  }
  if (tags !== undefined) task.tags = Array.from(new Set(tags.map((tag) => tag.trim()).filter(Boolean)));
  if (dueDate !== undefined) {
    if (dueDate === null) {
      task.dueDate = undefined;
      appendActivity(task, req.authUser!, 'due_date', `${actorName} cleared due date`);
    } else {
      const d = new Date(dueDate);
      if (Number.isNaN(d.getTime())) return res.status(400).json({ message: 'Invalid dueDate' });
      task.dueDate = d;
      appendActivity(task, req.authUser!, 'due_date', `${actorName} set due date to ${d.toLocaleDateString()}`);
    }
  }
  let newlyAssignedId: string | undefined;
  if (assigneeId !== undefined) {
    if (assigneeId === null) {
      task.assigneeId = undefined;
      if (prevAssigneeId) {
        appendActivity(task, req.authUser!, 'assignee', `${actorName} unassigned this task`);
      }
    } else {
      const resolved = await resolveAndSyncAssignee(project, assigneeId);
      if (!resolved.ok) return res.status(resolved.status).json({ message: resolved.message });
      task.assigneeId = resolved.oid;
      if (resolved.oid.toString() !== prevAssigneeId) {
        newlyAssignedId = resolved.oid.toString();
        const assigneeDoc = await User.findById(resolved.oid).select('name email').lean();
        appendActivity(
          task,
          req.authUser!,
          'assignee',
          `${actorName} assigned task to ${assigneeDoc?.name || assigneeDoc?.email || 'a member'}`
        );
      }
    }
  }

  await task.save();

  const notifications: Parameters<typeof createNotifications>[0] = [];
  if (newlyAssignedId && newlyAssignedId !== req.authUser!.userId) {
    notifications.push({
      userId: newlyAssignedId,
      type: 'assignment',
      title: `Assigned: ${task.title}`,
      body: `${actorName} assigned you to "${task.title}" in ${project.name}.`,
      taskId: task._id,
      projectId: project._id,
    });
  }
  if (task.status !== prevStatus) {
    const recipients = new Set<string>();
    if (task.assigneeId) recipients.add(task.assigneeId.toString());
    if (task.createdBy) recipients.add(task.createdBy.toString());
    recipients.delete(req.authUser!.userId);
    for (const rid of recipients) {
      notifications.push({
        userId: rid,
        type: 'status',
        title: `Status updated: ${task.title}`,
        body: `${actorName} moved "${task.title}" to ${statusForClient(task.status)}.`,
        taskId: task._id,
        projectId: project._id,
      });
    }
  }
  await createNotifications(notifications);

  const populated = await Task.findById(task._id).populate('assigneeId', 'name email role').populate('projectId', 'name').lean();
  return res.json({ task: serializeTask(populated, proofReq) });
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

// --- Proof of Done ---
router.post('/:taskId/proof', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = proofOfDoneInputSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid proof input' });
  }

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

  const proofReq = await getProofRequirementForProject(project);
  const url = parsed.data.url?.trim() || undefined;
  const note = parsed.data.note?.trim() || undefined;

  if (proofReq?.enabled && !isProofSatisfied(proofReq, { url, note })) {
    const hint =
      proofReq.type === 'url'
        ? 'a valid link URL'
        : proofReq.type === 'note'
        ? 'a written note'
        : 'a link URL or note';
    return res.status(400).json({
      message: `${proofReq.label} requires ${hint}.`,
    });
  }
  if (!url && !note) {
    return res.status(400).json({ message: 'Provide a proof link URL or note.' });
  }

  const actorName = req.authUser!.name || req.authUser!.email;
  const proofLabel = proofReq?.label || 'Evidence link or note';
  task.proofOfDone = {
    label: proofLabel,
    url,
    note,
    submittedBy: new mongoose.Types.ObjectId(req.authUser!.userId),
    submittedByName: actorName,
    submittedAt: new Date(),
  };
  appendActivity(task, req.authUser!, 'proof_submitted', `${actorName} submitted proof of done (${proofLabel})`);
  await task.save();

  const adminIds = new Set<string>(
    (project.members ?? [])
      .filter((m: any) => m.role === 'admin')
      .map((m: any) => m.userId.toString())
  );
  if (task.createdBy) adminIds.add(task.createdBy.toString());
  adminIds.delete(req.authUser!.userId);

  await createNotifications(
    Array.from(adminIds).map((uid) => ({
      userId: uid,
      type: 'proof' as const,
      title: `Proof submitted: ${task.title}`,
      body: `${actorName} submitted "${proofLabel}" for "${task.title}".`,
      taskId: task._id,
      projectId: project._id,
    }))
  );

  const populated = await Task.findById(task._id).populate('assigneeId', 'name email role').populate('projectId', 'name').lean();
  return res.json({ task: serializeTask(populated, proofReq) });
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

  const actorName = req.authUser!.name || req.authUser!.email;
  task.comments = task.comments ?? [];
  task.comments.push({
    authorId: new mongoose.Types.ObjectId(req.authUser!.userId),
    authorName: actorName,
    body: parsed.data.body,
    createdAt: new Date(),
  });
  appendActivity(task, req.authUser!, 'comment', `${actorName} commented: "${parsed.data.body.slice(0, 80)}"`);
  await task.save();

  const recipients = new Set<string>();
  if (task.assigneeId) recipients.add(task.assigneeId.toString());
  if (task.createdBy) recipients.add(task.createdBy.toString());
  recipients.delete(req.authUser!.userId);
  await createNotifications(
    Array.from(recipients).map((uid) => ({
      userId: uid,
      type: 'comment' as const,
      title: `New comment: ${task.title}`,
      body: `${actorName}: ${parsed.data.body.slice(0, 120)}`,
      taskId: task._id,
      projectId: project._id,
    }))
  );

  const proofReq = await getProofRequirementForProject(project);
  const populated = await Task.findById(task._id).populate('assigneeId', 'name email role').populate('projectId', 'name').lean();
  return res.status(201).json({ task: serializeTask(populated, proofReq) });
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
