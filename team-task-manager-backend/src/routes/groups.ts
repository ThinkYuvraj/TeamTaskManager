import { Router } from 'express';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { z } from 'zod';

import { requireAdmin, requireAuth, type AuthedRequest } from '../middleware/auth.js';
import { Group } from '../models/Group.js';
import { Organization } from '../models/Organization.js';
import { Project } from '../models/Project.js';
import { Ticket } from '../models/Ticket.js';
import { User } from '../models/User.js';
import { serializeUser } from './auth.js';

const router = Router();

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function serializeGroups(groups: any[]) {
  if (!groups.length) return [];

  const orgIds = Array.from(
    new Set(groups.map((g) => g.organizationId?.toString()).filter((id): id is string => Boolean(id)))
  );
  const groupIds = groups.map((g) => g._id);

  const [orgs, employees] = await Promise.all([
    orgIds.length ? Organization.find({ _id: { $in: orgIds } }).select('_id name').lean() : Promise.resolve([]),
    User.find({ groupId: { $in: groupIds } })
      .select('_id name email role groupId organizationId jobTitle')
      .sort({ name: 1 })
      .lean(),
  ]);

  const orgNameById = new Map(orgs.map((o) => [o._id.toString(), o.name]));
  const employeesByGroup = new Map<string, any[]>();

  for (const emp of employees) {
    const gid = emp.groupId?.toString();
    if (!gid) continue;
    const list = employeesByGroup.get(gid) ?? [];
    list.push({
      id: emp._id.toString(),
      name: emp.name,
      email: emp.email,
      role: emp.role,
      groupId: gid,
      organizationId: emp.organizationId?.toString() ?? null,
      ...(emp.jobTitle ? { jobTitle: emp.jobTitle } : {}),
    });
    employeesByGroup.set(gid, list);
  }

  return groups.map((group) => {
    const id = group._id.toString();
    const orgId = group.organizationId?.toString() ?? '';
    const groupEmployees = employeesByGroup.get(id) ?? [];
    return {
      id,
      name: group.name,
      description: group.description ?? '',
      organizationId: orgId,
      organizationName: orgNameById.get(orgId) ?? null,
      leadId: group.leadId ? group.leadId.toString() : null,
      proofRequirement: group.proofRequirement
        ? {
            enabled: Boolean(group.proofRequirement.enabled),
            label: group.proofRequirement.label || 'Evidence link or note',
            type: group.proofRequirement.type || 'any',
          }
        : { enabled: false, label: 'Evidence link or note', type: 'any' },
      employeesCount: groupEmployees.length,
      employees: groupEmployees,
      createdBy: group.createdBy?.toString(),
      createdAt: group.createdAt ? new Date(group.createdAt).toISOString() : undefined,
      updatedAt: group.updatedAt ? new Date(group.updatedAt).toISOString() : undefined,
    };
  });
}

async function serializeGroup(group: any) {
  const [serialized] = await serializeGroups([group]);
  return serialized;
}

router.get('/', requireAuth, async (req: AuthedRequest, res) => {
  const authUser = req.authUser!;
  if (!mongoose.isValidObjectId(authUser.userId)) return res.status(401).json({ message: 'Invalid token subject' });

  const orgIdParam = typeof req.query.organizationId === 'string' ? req.query.organizationId.trim() : '';
  if (orgIdParam && !mongoose.isValidObjectId(orgIdParam)) {
    return res.status(400).json({ message: 'Invalid organizationId' });
  }

  if (authUser.role === 'super_admin') {
    const filter = orgIdParam ? { organizationId: new mongoose.Types.ObjectId(orgIdParam) } : {};
    const groups = await Group.find(filter).sort({ name: 1 }).lean();
    return res.json({ groups: await serializeGroups(groups) });
  }

  if (authUser.role === 'admin') {
    const adminUser = await User.findById(authUser.userId).select('organizationId').lean();
    if (!adminUser?.organizationId) {
      return res.json({ groups: [] });
    }
    if (orgIdParam && !adminUser.organizationId.equals(orgIdParam)) {
      return res.json({ groups: [] });
    }
    const groups = await Group.find({ organizationId: adminUser.organizationId }).sort({ name: 1 }).lean();
    return res.json({ groups: await serializeGroups(groups) });
  }

  const empUser = await User.findById(authUser.userId).select('organizationId groupId').lean();
  if (!empUser?.groupId || !empUser?.organizationId) {
    return res.json({ groups: [] });
  }
  const ownGroup = await Group.findOne({
    _id: empUser.groupId,
    organizationId: empUser.organizationId,
  }).lean();
  return res.json({ groups: ownGroup ? await serializeGroups([ownGroup]) : [] });
});

const proofRequirementSchema = z.object({
  enabled: z.boolean(),
  label: z.string().trim().min(2).max(120).default('Evidence link or note'),
  type: z.enum(['url', 'note', 'any']).default('any'),
});

const createGroupSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional().nullable(),
  organizationId: z.string().min(1).optional(),
  proofRequirement: proofRequirementSchema.optional(),
});

router.post('/', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const parsed = createGroupSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid input' });
  if (!mongoose.isValidObjectId(req.authUser!.userId)) return res.status(401).json({ message: 'Invalid token subject' });

  let resolvedOrgId: mongoose.Types.ObjectId;

  if (req.authUser!.role === 'admin') {
    const adminUser = await User.findById(req.authUser!.userId).select('organizationId').lean();
    if (!adminUser?.organizationId) {
      return res.status(400).json({ message: 'Admin must be assigned to an organization before creating groups' });
    }
    if (parsed.data.organizationId) {
      if (!mongoose.isValidObjectId(parsed.data.organizationId)) {
        return res.status(400).json({ message: 'Invalid organizationId' });
      }
      if (!adminUser.organizationId.equals(parsed.data.organizationId)) {
        return res.status(403).json({ message: 'Cannot create groups in another organization' });
      }
    }
    resolvedOrgId = adminUser.organizationId;
  } else {
    if (!parsed.data.organizationId || !mongoose.isValidObjectId(parsed.data.organizationId)) {
      return res.status(400).json({ message: 'Valid organizationId is required' });
    }
    const org = await Organization.findById(parsed.data.organizationId).lean();
    if (!org) return res.status(404).json({ message: 'Organization not found' });
    resolvedOrgId = org._id;
  }

  const dup = await Group.findOne({
    organizationId: resolvedOrgId,
    name: { $regex: new RegExp(`^${escapeRegex(parsed.data.name)}$`, 'i') },
  }).lean();
  if (dup) {
    return res.status(409).json({ message: 'A group with this name already exists in this organization' });
  }

  const created = await Group.create({
    organizationId: resolvedOrgId,
    name: parsed.data.name,
    description: parsed.data.description ?? undefined,
    ...(parsed.data.proofRequirement ? { proofRequirement: parsed.data.proofRequirement } : {}),
    createdBy: new mongoose.Types.ObjectId(req.authUser!.userId),
  });

  return res.status(201).json({ group: await serializeGroup(created) });
});

const updateGroupSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  leadId: z.string().min(1).optional().nullable(),
  proofRequirement: proofRequirementSchema.optional(),
});

router.patch('/:groupId', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const { groupId } = req.params;
  if (!mongoose.isValidObjectId(groupId)) return res.status(400).json({ message: 'Invalid group ID' });

  const parsed = updateGroupSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid input' });

  const group = await Group.findById(groupId);
  if (!group) return res.status(404).json({ message: 'Group not found' });

  if (req.authUser!.role === 'admin') {
    const adminUser = await User.findById(req.authUser!.userId).select('organizationId').lean();
    if (!adminUser?.organizationId || !group.organizationId.equals(adminUser.organizationId)) {
      return res.status(403).json({ message: 'Cannot modify groups outside your organization' });
    }
  }

  if (parsed.data.name !== undefined) {
    const dup = await Group.findOne({
      _id: { $ne: group._id },
      organizationId: group.organizationId,
      name: { $regex: new RegExp(`^${escapeRegex(parsed.data.name)}$`, 'i') },
    }).lean();
    if (dup) {
      return res.status(409).json({ message: 'A group with this name already exists in this organization' });
    }
    group.name = parsed.data.name;
  }

  if (parsed.data.description !== undefined) {
    group.description = parsed.data.description ?? undefined;
  }

  if (parsed.data.proofRequirement !== undefined) {
    group.proofRequirement = parsed.data.proofRequirement;
  }

  if (parsed.data.leadId === null) {
    group.leadId = undefined;
  } else if (typeof parsed.data.leadId === 'string') {
    if (!mongoose.isValidObjectId(parsed.data.leadId)) {
      return res.status(400).json({ message: 'Invalid leadId' });
    }
    const leadUser = await User.findById(parsed.data.leadId).select('organizationId').lean();
    if (!leadUser) return res.status(404).json({ message: 'Lead user not found' });
    if (!leadUser.organizationId || !leadUser.organizationId.equals(group.organizationId)) {
      return res.status(403).json({ message: 'Group lead must belong to the same organization' });
    }
    group.leadId = leadUser._id;
  }

  await group.save();
  return res.json({ group: await serializeGroup(group) });
});

router.delete('/:groupId', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const { groupId } = req.params;
  if (!mongoose.isValidObjectId(groupId)) return res.status(400).json({ message: 'Invalid group ID' });

  const group = await Group.findById(groupId);
  if (!group) return res.status(404).json({ message: 'Group not found' });

  if (req.authUser!.role === 'admin') {
    const adminUser = await User.findById(req.authUser!.userId).select('organizationId').lean();
    if (!adminUser?.organizationId || !group.organizationId.equals(adminUser.organizationId)) {
      return res.status(403).json({ message: 'Cannot delete groups outside your organization' });
    }
  }

  await Promise.all([
    User.updateMany({ groupId: group._id }, { $unset: { groupId: '' } }),
    Project.updateMany({ groupId: group._id }, { $unset: { groupId: '' } }),
    Ticket.updateMany({ groupId: group._id }, { $unset: { groupId: '' } }),
  ]);

  await group.deleteOne();
  return res.json({ ok: true });
});

const onboardEmployeeSchema = z.union([
  z.object({
    existingUserId: z.string().min(1),
    jobTitle: z.string().trim().max(100).optional().nullable(),
  }),
  z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(200),
    password: z.string().min(6).max(200),
    jobTitle: z.string().trim().max(100).optional().nullable(),
  }),
]);

router.post('/:groupId/employees', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const { groupId } = req.params;
  if (!mongoose.isValidObjectId(groupId)) return res.status(400).json({ message: 'Invalid group ID' });

  const parsed = onboardEmployeeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid input' });

  const group = await Group.findById(groupId);
  if (!group) return res.status(404).json({ message: 'Group not found' });

  if (req.authUser!.role === 'admin') {
    const adminUser = await User.findById(req.authUser!.userId).select('organizationId').lean();
    if (!adminUser?.organizationId || !group.organizationId.equals(adminUser.organizationId)) {
      return res.status(403).json({ message: 'Cannot onboard employees into groups outside your organization' });
    }
  }

  let employeeDoc: any;

  if ('existingUserId' in parsed.data) {
    if (!mongoose.isValidObjectId(parsed.data.existingUserId)) {
      return res.status(400).json({ message: 'Invalid existingUserId' });
    }
    const targetUser = await User.findById(parsed.data.existingUserId);
    if (!targetUser) return res.status(404).json({ message: 'User not found' });

    if (targetUser.role === 'admin' || targetUser.role === 'super_admin') {
      return res.status(400).json({ message: 'Admin or Super Admin accounts cannot be onboarded into employee groups' });
    }

    if (targetUser.organizationId && !targetUser.organizationId.equals(group.organizationId)) {
      return res.status(403).json({ message: 'Cross-organization transfer is not allowed' });
    }

    targetUser.organizationId = group.organizationId;
    targetUser.groupId = group._id;
    if (parsed.data.jobTitle !== undefined) {
      targetUser.jobTitle = parsed.data.jobTitle ?? undefined;
    }
    await targetUser.save();
    employeeDoc = targetUser;
  } else {
    const email = parsed.data.email.toLowerCase();
    const existing = await User.findOne({ email }).lean();
    if (existing) {
      return res.status(409).json({ message: 'Email already in use' });
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 10);
    employeeDoc = await User.create({
      name: parsed.data.name,
      email,
      passwordHash,
      role: 'employee',
      organizationId: group.organizationId,
      groupId: group._id,
      jobTitle: parsed.data.jobTitle ?? undefined,
    });
  }

  // Group-to-Project Sync: ensure newly onboarded employee is a member of all active projects tied to this group
  await Project.updateMany(
    {
      groupId: group._id,
      archived: { $ne: true },
      'members.userId': { $ne: employeeDoc._id },
    },
    {
      $push: { members: { userId: employeeDoc._id, role: 'member' } },
    }
  );

  return res.status(201).json({
    employee: await serializeUser(employeeDoc),
    group: await serializeGroup(group),
  });
});

router.delete('/:groupId/employees/:userId', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const { groupId, userId } = req.params;
  if (!mongoose.isValidObjectId(groupId) || !mongoose.isValidObjectId(userId)) {
    return res.status(400).json({ message: 'Invalid id' });
  }

  const group = await Group.findById(groupId);
  if (!group) return res.status(404).json({ message: 'Group not found' });

  if (req.authUser!.role === 'admin') {
    const adminUser = await User.findById(req.authUser!.userId).select('organizationId').lean();
    if (!adminUser?.organizationId || !group.organizationId.equals(adminUser.organizationId)) {
      return res.status(403).json({ message: 'Cannot manage employees outside your organization' });
    }
  }

  const targetUser = await User.findById(userId);
  if (!targetUser) return res.status(404).json({ message: 'User not found' });
  if (!targetUser.groupId || !targetUser.groupId.equals(group._id)) {
    return res.status(404).json({ message: 'Employee is not assigned to this group' });
  }

  await User.updateOne({ _id: targetUser._id }, { $unset: { groupId: '' } });

  return res.json({
    ok: true,
    group: await serializeGroup(group),
  });
});

export default router;
