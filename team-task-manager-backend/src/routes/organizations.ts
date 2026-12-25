import { Router } from 'express';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { z } from 'zod';

import { requireAuth, requireSuperAdmin, type AuthedRequest } from '../middleware/auth.js';
import { Organization } from '../models/Organization.js';
import { Group } from '../models/Group.js';
import { User } from '../models/User.js';
import { Project } from '../models/Project.js';
import { Ticket } from '../models/Ticket.js';
import { serializeUser } from './auth.js';

const router = Router();

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function serializeOrganizations(orgs: any[]) {
  if (!orgs.length) return [];

  const orgIds = orgs.map((o) => o._id);
  const leaderIds = Array.from(
    new Set(orgs.map((o) => o.leaderId?.toString()).filter((id): id is string => Boolean(id)))
  );

  const [leaders, groupCounts, userCounts] = await Promise.all([
    leaderIds.length
      ? User.find({ _id: { $in: leaderIds } }).select('_id name email role').lean()
      : Promise.resolve([]),
    Group.aggregate([
      { $match: { organizationId: { $in: orgIds } } },
      { $group: { _id: '$organizationId', count: { $sum: 1 } } },
    ]),
    User.aggregate([
      { $match: { organizationId: { $in: orgIds }, role: { $ne: 'super_admin' } } },
      { $group: { _id: '$organizationId', count: { $sum: 1 } } },
    ]),
  ]);

  const leaderMap = new Map(leaders.map((l) => [l._id.toString(), l]));
  const groupCountMap = new Map(groupCounts.map((g: any) => [g._id.toString(), g.count as number]));
  const userCountMap = new Map(userCounts.map((u: any) => [u._id.toString(), u.count as number]));

  return orgs.map((org) => {
    const id = org._id.toString();
    const leaderId = org.leaderId ? org.leaderId.toString() : null;
    const leader = leaderId ? leaderMap.get(leaderId) : undefined;
    return {
      id,
      name: org.name,
      description: org.description ?? '',
      status: org.status ?? 'active',
      leaderId,
      leaderName: leader?.name ?? null,
      leaderEmail: leader?.email ?? null,
      groupsCount: groupCountMap.get(id) ?? 0,
      employeesCount: userCountMap.get(id) ?? 0,
      createdBy: org.createdBy?.toString(),
      createdAt: org.createdAt ? new Date(org.createdAt).toISOString() : undefined,
      updatedAt: org.updatedAt ? new Date(org.updatedAt).toISOString() : undefined,
    };
  });
}

async function serializeOrganization(org: any) {
  const [serialized] = await serializeOrganizations([org]);
  return serialized;
}

export async function assignOrgLeader(orgId: mongoose.Types.ObjectId, targetUserId: mongoose.Types.ObjectId) {
  const targetUser = await User.findById(targetUserId);
  if (!targetUser) {
    return { ok: false as const, status: 404, message: 'User not found' };
  }
  if (targetUser.role === 'super_admin') {
    return { ok: false as const, status: 400, message: 'Super Admin cannot be assigned as an organization Team Leader' };
  }

  // Clear leaderId on any other organization currently led by this user
  await Organization.updateMany(
    { _id: { $ne: orgId }, leaderId: targetUser._id },
    { $unset: { leaderId: '' } }
  );

  // Set leaderId on this organization
  const updatedOrg = await Organization.findByIdAndUpdate(
    orgId,
    { $set: { leaderId: targetUser._id } },
    { new: true }
  ).lean();

  // Promote user to admin in this org and clear any stale groupId
  const updatedUser = await User.findByIdAndUpdate(
    targetUser._id,
    { $set: { role: 'admin', organizationId: orgId }, $unset: { groupId: '' } },
    { new: true }
  ).lean();

  return { ok: true as const, org: updatedOrg, user: updatedUser };
}

router.get('/', requireAuth, async (req: AuthedRequest, res) => {
  const authUser = req.authUser!;
  if (!mongoose.isValidObjectId(authUser.userId)) return res.status(401).json({ message: 'Invalid token subject' });

  if (authUser.role === 'super_admin') {
    const orgs = await Organization.find({}).sort({ updatedAt: -1 }).lean();
    return res.json({ organizations: await serializeOrganizations(orgs) });
  }

  const dbUser = await User.findById(authUser.userId).select('organizationId').lean();
  if (!dbUser?.organizationId) {
    return res.json({ organizations: [] });
  }

  const ownOrg = await Organization.findById(dbUser.organizationId).lean();
  return res.json({
    organizations: ownOrg ? await serializeOrganizations([ownOrg]) : [],
  });
});

const createLeaderPayloadSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(200),
  password: z.string().min(6).max(200),
});

const createOrgSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional().nullable(),
  status: z.enum(['active', 'inactive']).default('active'),
  leaderId: z.string().min(1).optional().nullable(),
  createLeader: createLeaderPayloadSchema.optional(),
});

router.post('/', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res) => {
  const parsed = createOrgSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid input' });
  if (!mongoose.isValidObjectId(req.authUser!.userId)) return res.status(401).json({ message: 'Invalid token subject' });

  const { name, description, status, leaderId, createLeader } = parsed.data;

  const existingOrg = await Organization.findOne({
    name: { $regex: new RegExp(`^${escapeRegex(name)}$`, 'i') },
  }).lean();
  if (existingOrg) {
    return res.status(409).json({ message: 'An organization with this name already exists' });
  }

  if (createLeader) {
    const email = createLeader.email.toLowerCase();
    const existingEmail = await User.findOne({ email }).lean();
    if (existingEmail) {
      return res.status(409).json({ message: 'Leader email already in use' });
    }
  } else if (leaderId) {
    if (!mongoose.isValidObjectId(leaderId)) {
      return res.status(400).json({ message: 'Invalid leaderId' });
    }
    const existingLeader = await User.findById(leaderId).lean();
    if (!existingLeader) {
      return res.status(404).json({ message: 'Leader user not found' });
    }
    if (existingLeader.role === 'super_admin') {
      return res.status(400).json({ message: 'Super Admin cannot be assigned as an organization Team Leader' });
    }
  }

  const org = await Organization.create({
    name,
    description: description ?? undefined,
    status,
    createdBy: new mongoose.Types.ObjectId(req.authUser!.userId),
  });

  if (createLeader) {
    const email = createLeader.email.toLowerCase();
    const passwordHash = await bcrypt.hash(createLeader.password, 10);
    const createdLeader = await User.create({
      name: createLeader.name,
      email,
      passwordHash,
      role: 'admin',
      organizationId: org._id,
    });
    org.leaderId = createdLeader._id;
    await org.save();
  } else if (leaderId) {
    await assignOrgLeader(org._id, new mongoose.Types.ObjectId(leaderId));
  }

  const freshOrg = await Organization.findById(org._id).lean();
  return res.status(201).json({ organization: await serializeOrganization(freshOrg) });
});

const updateOrgSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  status: z.enum(['active', 'inactive']).optional(),
  leaderId: z.string().min(1).optional().nullable(),
});

router.patch('/:orgId', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res) => {
  const { orgId } = req.params;
  if (!mongoose.isValidObjectId(orgId)) return res.status(400).json({ message: 'Invalid organization ID' });

  const parsed = updateOrgSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid input' });

  const org = await Organization.findById(orgId);
  if (!org) return res.status(404).json({ message: 'Organization not found' });

  if (parsed.data.name !== undefined) {
    const dup = await Organization.findOne({
      _id: { $ne: org._id },
      name: { $regex: new RegExp(`^${escapeRegex(parsed.data.name)}$`, 'i') },
    }).lean();
    if (dup) return res.status(409).json({ message: 'An organization with this name already exists' });
    org.name = parsed.data.name;
  }

  if (parsed.data.description !== undefined) {
    org.description = parsed.data.description ?? undefined;
  }

  if (parsed.data.status !== undefined) {
    org.status = parsed.data.status;
  }

  if (parsed.data.leaderId === null) {
    org.leaderId = undefined;
  }

  await org.save();

  if (typeof parsed.data.leaderId === 'string') {
    if (!mongoose.isValidObjectId(parsed.data.leaderId)) {
      return res.status(400).json({ message: 'Invalid leaderId' });
    }
    const result = await assignOrgLeader(org._id, new mongoose.Types.ObjectId(parsed.data.leaderId));
    if (!result.ok) return res.status(result.status).json({ message: result.message });
  }

  const freshOrg = await Organization.findById(org._id).lean();
  return res.json({ organization: await serializeOrganization(freshOrg) });
});

const assignLeaderSchema = z.union([
  z.object({ userId: z.string().min(1) }),
  createLeaderPayloadSchema,
]);

router.post('/:orgId/leader', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res) => {
  const { orgId } = req.params;
  if (!mongoose.isValidObjectId(orgId)) return res.status(400).json({ message: 'Invalid organization ID' });

  const parsed = assignLeaderSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid input' });

  const org = await Organization.findById(orgId);
  if (!org) return res.status(404).json({ message: 'Organization not found' });

  if ('userId' in parsed.data) {
    if (!mongoose.isValidObjectId(parsed.data.userId)) {
      return res.status(400).json({ message: 'Invalid userId' });
    }
    const result = await assignOrgLeader(org._id, new mongoose.Types.ObjectId(parsed.data.userId));
    if (!result.ok) return res.status(result.status).json({ message: result.message });

    return res.json({
      organization: await serializeOrganization(result.org),
      leader: await serializeUser(result.user),
    });
  }

  const email = parsed.data.email.toLowerCase();
  const existingEmail = await User.findOne({ email }).lean();
  if (existingEmail) return res.status(409).json({ message: 'Email already in use' });

  const passwordHash = await bcrypt.hash(parsed.data.password, 10);
  const createdLeader = await User.create({
    name: parsed.data.name,
    email,
    passwordHash,
    role: 'admin',
    organizationId: org._id,
  });

  const result = await assignOrgLeader(org._id, createdLeader._id);
  if (!result.ok) return res.status(result.status).json({ message: result.message });

  return res.json({
    organization: await serializeOrganization(result.org),
    leader: await serializeUser(result.user),
  });
});

router.delete('/:orgId', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res) => {
  const { orgId } = req.params;
  if (!mongoose.isValidObjectId(orgId)) return res.status(400).json({ message: 'Invalid organization ID' });

  const org = await Organization.findById(orgId);
  if (!org) return res.status(404).json({ message: 'Organization not found' });

  const orgGroups = await Group.find({ organizationId: org._id }).select('_id').lean();
  const orgGroupIds = orgGroups.map((g) => g._id);

  await Promise.all([
    Group.deleteMany({ organizationId: org._id }),
    User.updateMany(
      { $or: [{ organizationId: org._id }, ...(orgGroupIds.length ? [{ groupId: { $in: orgGroupIds } }] : [])] },
      { $unset: { organizationId: '', groupId: '' } }
    ),
    Project.updateMany(
      { $or: [{ organizationId: org._id }, ...(orgGroupIds.length ? [{ groupId: { $in: orgGroupIds } }] : [])] },
      { $unset: { organizationId: '', groupId: '' } }
    ),
    Ticket.updateMany(
      { $or: [{ organizationId: org._id }, ...(orgGroupIds.length ? [{ groupId: { $in: orgGroupIds } }] : [])] },
      { $unset: { organizationId: '', groupId: '' } }
    ),
  ]);

  await org.deleteOne();
  return res.json({ ok: true });
});

export default router;
