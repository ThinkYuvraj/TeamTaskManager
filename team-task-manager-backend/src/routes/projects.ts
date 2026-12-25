import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';

import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import { Group } from '../models/Group.js';
import { Organization } from '../models/Organization.js';
import { Project } from '../models/Project.js';
import { Task } from '../models/Task.js';
import { User, type UserRole } from '../models/User.js';

const router = Router();

const projectRoleSchema = z.enum(['admin', 'member']);

export type UserScope = {
  userId: string;
  role: UserRole;
  organizationId?: mongoose.Types.ObjectId | null;
  groupId?: mongoose.Types.ObjectId | null;
};

export async function getUserScope(authUser: { userId: string; role: UserRole }): Promise<UserScope> {
  if (authUser.role === 'super_admin') {
    return { userId: authUser.userId, role: authUser.role };
  }
  const dbUser = await User.findById(authUser.userId).select('organizationId groupId role').lean();
  return {
    userId: authUser.userId,
    role: authUser.role,
    organizationId: dbUser?.organizationId ?? null,
    groupId: dbUser?.groupId ?? null,
  };
}

export function isProjectMember(project: { members?: { userId: mongoose.Types.ObjectId; role: 'admin' | 'member' }[] }, userId: string) {
  return (project.members ?? []).some((m) => m.userId.toString() === userId);
}

export function getMemberRole(project: { members?: { userId: mongoose.Types.ObjectId; role: 'admin' | 'member' }[] }, userId: string) {
  return (project.members ?? []).find((m) => m.userId.toString() === userId)?.role;
}

export function canAccessProject(scope: UserScope, project: any) {
  if (scope.role === 'super_admin') return true;
  if (scope.role === 'admin') {
    if (scope.organizationId) {
      return (
        Boolean(project.organizationId && project.organizationId.equals(scope.organizationId)) ||
        isProjectMember(project, scope.userId)
      );
    }
    return !project.organizationId || isProjectMember(project, scope.userId);
  }

  if (isProjectMember(project, scope.userId)) return true;
  if (scope.groupId && scope.organizationId) {
    return Boolean(
      project.groupId &&
      project.organizationId &&
      project.groupId.equals(scope.groupId) &&
      project.organizationId.equals(scope.organizationId)
    );
  }
  return false;
}

export function canManageProject(scope: UserScope, project: any) {
  if (scope.role === 'super_admin') return true;
  if (scope.role === 'admin') return canAccessProject(scope, project);
  return getMemberRole(project, scope.userId) === 'admin';
}

function isValidUserId(userId: string) {
  return mongoose.isValidObjectId(userId);
}

function serializeMember(member: any) {
  const user = member.userId;
  const hasUserDoc = typeof user === 'object' && user !== null && user._id;
  const userId = hasUserDoc ? user._id.toString() : member.userId?.toString();

  return {
    userId,
    role: member.role,
    name: hasUserDoc ? user.name : undefined,
    email: hasUserDoc ? user.email : undefined,
  };
}

async function serializeProjects(projects: any[]) {
  if (!projects.length) return [];

  const orgIds = Array.from(
    new Set(projects.map((p) => p.organizationId?.toString()).filter((id): id is string => Boolean(id)))
  );
  const groupIds = Array.from(
    new Set(projects.map((p) => p.groupId?.toString()).filter((id): id is string => Boolean(id)))
  );

  const [orgs, groups] = await Promise.all([
    orgIds.length ? Organization.find({ _id: { $in: orgIds } }).select('_id name').lean() : Promise.resolve([]),
    groupIds.length ? Group.find({ _id: { $in: groupIds } }).select('_id name').lean() : Promise.resolve([]),
  ]);

  const orgNameMap = new Map(orgs.map((o) => [o._id.toString(), o.name]));
  const groupNameMap = new Map(groups.map((g) => [g._id.toString(), g.name]));

  return projects.map((project) => {
    const organizationId = project.organizationId ? project.organizationId.toString() : null;
    const groupId = project.groupId ? project.groupId.toString() : null;
    return {
      id: project._id.toString(),
      name: project.name,
      description: project.description ?? '',
      organizationId,
      organizationName: organizationId ? orgNameMap.get(organizationId) ?? null : null,
      groupId,
      groupName: groupId ? groupNameMap.get(groupId) ?? null : null,
      createdBy: project.createdBy?.toString(),
      members: (project.members ?? []).map(serializeMember),
      membersCount: project.members?.length ?? 0,
      archived: Boolean(project.archived),
      createdAt: project.createdAt ? new Date(project.createdAt).toISOString() : undefined,
      updatedAt: project.updatedAt ? new Date(project.updatedAt).toISOString() : undefined,
    };
  });
}

async function serializeProject(project: any) {
  const [serialized] = await serializeProjects([project]);
  return serialized;
}

async function resolveUser(value: string) {
  if (mongoose.isValidObjectId(value)) {
    return User.findById(value).select('_id organizationId groupId role').lean();
  }
  return User.findOne({ email: value.toLowerCase().trim() }).select('_id organizationId groupId role').lean();
}

const createProjectSchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().max(1000).optional().nullable(),
  organizationId: z.string().min(1).optional().nullable(),
  groupId: z.string().min(1).optional().nullable(),
  members: z.array(z.object({ userId: z.string().min(1), role: projectRoleSchema.default('member') })).optional(),
  memberIds: z.array(z.string().min(1)).optional(),
});

router.post('/', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = createProjectSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid input' });
  if (!isValidUserId(req.authUser!.userId)) return res.status(401).json({ message: 'Invalid token subject' });

  const scope = await getUserScope(req.authUser!);

  let resolvedOrgId: mongoose.Types.ObjectId | undefined;
  let resolvedGroupId: mongoose.Types.ObjectId | undefined;

  if (scope.role === 'admin') {
    if (scope.organizationId) {
      if (parsed.data.organizationId) {
        if (!mongoose.isValidObjectId(parsed.data.organizationId)) {
          return res.status(400).json({ message: 'Invalid organizationId' });
        }
        if (!scope.organizationId.equals(parsed.data.organizationId)) {
          return res.status(403).json({ message: 'Cannot create project in another organization' });
        }
      }
      resolvedOrgId = scope.organizationId;
    } else if (parsed.data.organizationId) {
      return res.status(403).json({ message: 'Unassigned admin cannot create project inside an organization' });
    }
  } else if (scope.role === 'employee') {
    if (scope.organizationId) {
      if (parsed.data.organizationId) {
        if (!mongoose.isValidObjectId(parsed.data.organizationId)) {
          return res.status(400).json({ message: 'Invalid organizationId' });
        }
        if (!scope.organizationId.equals(parsed.data.organizationId)) {
          return res.status(403).json({ message: 'Cannot create project in another organization' });
        }
      }
      resolvedOrgId = scope.organizationId;
    } else if (parsed.data.organizationId) {
      return res.status(403).json({ message: 'Cannot create project in an organization you do not belong to' });
    }
  } else if (parsed.data.organizationId) {
    if (!mongoose.isValidObjectId(parsed.data.organizationId)) {
      return res.status(400).json({ message: 'Invalid organizationId' });
    }
    const org = await Organization.findById(parsed.data.organizationId).lean();
    if (!org) return res.status(404).json({ message: 'Organization not found' });
    resolvedOrgId = org._id;
  }

  if (parsed.data.groupId) {
    if (!mongoose.isValidObjectId(parsed.data.groupId)) {
      return res.status(400).json({ message: 'Invalid groupId' });
    }
    const group = await Group.findById(parsed.data.groupId).lean();
    if (!group) return res.status(404).json({ message: 'Group not found' });

    if (resolvedOrgId) {
      if (!group.organizationId.equals(resolvedOrgId)) {
        return res.status(403).json({ message: 'Group does not belong to the project organization' });
      }
    } else if (scope.role === 'super_admin') {
      resolvedOrgId = group.organizationId;
    } else {
      return res.status(403).json({ message: 'Cannot link project to a group outside your organization' });
    }
    resolvedGroupId = group._id;
  }

  const membersInput = [
    ...(parsed.data.members ?? []),
    ...(parsed.data.memberIds ?? []).map((userId) => ({ userId, role: 'member' as const })),
  ];

  const members = new Map<string, { userId: mongoose.Types.ObjectId; role: 'admin' | 'member' }>();
  members.set(req.authUser!.userId, { userId: new mongoose.Types.ObjectId(req.authUser!.userId), role: 'admin' });

  for (const member of membersInput) {
    const resolved = await resolveUser(member.userId);
    if (!resolved) return res.status(400).json({ message: `User not found: ${member.userId}` });
    if (
      resolvedOrgId &&
      resolved.organizationId &&
      !resolved.organizationId.equals(resolvedOrgId) &&
      scope.role !== 'super_admin'
    ) {
      return res.status(403).json({ message: 'Cannot add members from another organization' });
    }
    if (resolved._id.toString() !== req.authUser!.userId) {
      members.set(resolved._id.toString(), { userId: resolved._id, role: member.role });
    }
  }

  if (resolvedGroupId && resolvedOrgId) {
    const groupEmployees = await User.find({
      groupId: resolvedGroupId,
      organizationId: resolvedOrgId,
      role: 'employee',
    })
      .select('_id')
      .lean();
    for (const emp of groupEmployees) {
      const idStr = emp._id.toString();
      if (!members.has(idStr)) {
        members.set(idStr, { userId: emp._id, role: 'member' });
      }
    }
  }

  const project = await Project.create({
    name: parsed.data.name,
    description: parsed.data.description ?? undefined,
    organizationId: resolvedOrgId,
    groupId: resolvedGroupId,
    createdBy: new mongoose.Types.ObjectId(req.authUser!.userId),
    members: Array.from(members.values()),
  });

  const populated = await Project.findById(project._id).populate('members.userId', 'name email role').lean();
  return res.status(201).json({ project: await serializeProject(populated) });
});

router.get('/', requireAuth, async (req: AuthedRequest, res) => {
  const myRaw = req.query.my;
  const my = myRaw === 'true' || (Array.isArray(myRaw) ? myRaw[0] === 'true' : false);

  if (!isValidUserId(req.authUser!.userId)) return res.status(401).json({ message: 'Invalid token subject' });

  const scope = await getUserScope(req.authUser!);
  const oid = new mongoose.Types.ObjectId(scope.userId);

  let query: Record<string, unknown>;
  if (my) {
    query = { 'members.userId': oid, archived: { $ne: true } };
  } else if (scope.role === 'super_admin') {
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

  const projects = await Project.find(query)
    .populate('members.userId', 'name email role')
    .sort({ updatedAt: -1 })
    .lean();

  return res.json({ projects: await serializeProjects(projects) });
});

router.patch('/:projectId', requireAuth, async (req: AuthedRequest, res) => {
  const schema = z.object({
    name: z.string().min(2).max(120).optional(),
    description: z.string().max(1000).optional().nullable(),
    groupId: z.string().min(1).optional().nullable(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid input' });

  const { projectId } = req.params;
  if (!mongoose.isValidObjectId(projectId)) return res.status(400).json({ message: 'Invalid projectId' });

  const project = await Project.findById(projectId);
  if (!project) return res.status(404).json({ message: 'Project not found' });

  const scope = await getUserScope(req.authUser!);
  if (!canManageProject(scope, project)) return res.status(403).json({ message: 'Project admin access required' });

  if (parsed.data.name !== undefined) project.name = parsed.data.name;
  if (parsed.data.description !== undefined) project.description = parsed.data.description ?? undefined;

  if (parsed.data.groupId === null) {
    project.groupId = undefined;
  } else if (typeof parsed.data.groupId === 'string') {
    if (!mongoose.isValidObjectId(parsed.data.groupId)) {
      return res.status(400).json({ message: 'Invalid groupId' });
    }
    const group = await Group.findById(parsed.data.groupId).lean();
    if (!group) return res.status(404).json({ message: 'Group not found' });
    if (project.organizationId && !group.organizationId.equals(project.organizationId)) {
      return res.status(403).json({ message: 'Group does not belong to the project organization' });
    }
    if (!project.organizationId) {
      if (scope.role === 'admin' && !scope.organizationId) {
        return res.status(403).json({ message: 'Cannot link unscoped project to an organization group' });
      }
      project.organizationId = group.organizationId;
    }
    project.groupId = group._id;
  }

  await project.save();
  const populated = await Project.findById(project._id).populate('members.userId', 'name email role').lean();
  return res.json({ project: await serializeProject(populated) });
});

router.delete('/:projectId', requireAuth, async (req: AuthedRequest, res) => {
  const { projectId } = req.params;
  if (!mongoose.isValidObjectId(projectId)) return res.status(400).json({ message: 'Invalid projectId' });

  const project = await Project.findById(projectId);
  if (!project) return res.status(404).json({ message: 'Project not found' });

  const scope = await getUserScope(req.authUser!);
  if (!canManageProject(scope, project)) return res.status(403).json({ message: 'Project admin access required' });

  await Task.deleteMany({ projectId: project._id });
  await project.deleteOne();

  return res.json({ ok: true });
});

const memberSchema = z.object({
  userId: z.string().min(1).optional(),
  email: z.string().email().optional(),
  role: projectRoleSchema.default('member'),
}).refine((value) => value.userId || value.email, { message: 'userId or email is required' });

router.post('/:projectId/members', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = memberSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid input' });

  const { projectId } = req.params;
  if (!mongoose.isValidObjectId(projectId)) return res.status(400).json({ message: 'Invalid projectId' });

  const project = await Project.findById(projectId);
  if (!project) return res.status(404).json({ message: 'Project not found' });

  const scope = await getUserScope(req.authUser!);
  if (!canManageProject(scope, project)) return res.status(403).json({ message: 'Project admin access required' });

  const resolved = await resolveUser(parsed.data.userId ?? parsed.data.email!);
  if (!resolved) return res.status(404).json({ message: 'User not found' });

  if (
    project.organizationId &&
    resolved.organizationId &&
    !resolved.organizationId.equals(project.organizationId) &&
    scope.role !== 'super_admin'
  ) {
    return res.status(403).json({ message: 'Cannot add user from another organization to this project' });
  }

  const existing = project.members.find((m) => m.userId.toString() === resolved._id.toString());
  if (existing) existing.role = parsed.data.role;
  else project.members.push({ userId: resolved._id, role: parsed.data.role });

  await project.save();
  const populated = await Project.findById(project._id).populate('members.userId', 'name email role').lean();
  return res.json({ project: await serializeProject(populated) });
});

router.patch('/:projectId/members/:userId', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = z.object({ role: projectRoleSchema }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid input' });

  const { projectId, userId } = req.params;
  if (!mongoose.isValidObjectId(projectId) || !mongoose.isValidObjectId(userId)) return res.status(400).json({ message: 'Invalid id' });

  const project = await Project.findById(projectId);
  if (!project) return res.status(404).json({ message: 'Project not found' });

  const scope = await getUserScope(req.authUser!);
  if (!canManageProject(scope, project)) return res.status(403).json({ message: 'Project admin access required' });

  const member = project.members.find((m) => m.userId.toString() === userId);
  if (!member) return res.status(404).json({ message: 'Member not found' });

  member.role = parsed.data.role;
  await project.save();
  const populated = await Project.findById(project._id).populate('members.userId', 'name email role').lean();
  return res.json({ project: await serializeProject(populated) });
});

router.delete('/:projectId/members/:userId', requireAuth, async (req: AuthedRequest, res) => {
  const { projectId, userId } = req.params;
  if (!mongoose.isValidObjectId(projectId) || !mongoose.isValidObjectId(userId)) return res.status(400).json({ message: 'Invalid id' });

  const project = await Project.findById(projectId);
  if (!project) return res.status(404).json({ message: 'Project not found' });

  const scope = await getUserScope(req.authUser!);
  if (!canManageProject(scope, project)) return res.status(403).json({ message: 'Project admin access required' });
  if (project.createdBy.toString() === userId) return res.status(400).json({ message: 'Project creator cannot be removed' });

  project.members = project.members.filter((m) => m.userId.toString() !== userId);
  await Task.updateMany({ projectId: project._id, assigneeId: new mongoose.Types.ObjectId(userId) }, { $unset: { assigneeId: '' } });
  await project.save();

  const populated = await Project.findById(project._id).populate('members.userId', 'name email role').lean();
  return res.json({ project: await serializeProject(populated) });
});

export default router;
