import crypto from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import mongoose from 'mongoose';

import { User, type UserRole } from '../models/User.js';
import { Organization } from '../models/Organization.js';
import { Group } from '../models/Group.js';
import { Project } from '../models/Project.js';
import { Task } from '../models/Task.js';
import { Ticket } from '../models/Ticket.js';
import { requireAdmin, requireAuth, requireSuperAdmin, type AuthedRequest } from '../middleware/auth.js';
import { signAuthToken } from '../lib/jwt.js';

const router = Router();

const signupSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(200),
  password: z.string().min(6).max(200),
  portal: z.enum(['employee', 'admin', 'super_admin']).optional(),
  organizationName: z.string().trim().max(120).optional(),
});

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const updateRoleSchema = z.object({
  role: z.enum(['super_admin', 'admin', 'employee']),
});

function normalizeUserRole(role: string): UserRole {
  if (role === 'super_admin' || role === 'admin' || role === 'employee') return role;
  return 'employee';
}

export async function serializeUsers(users: any[]) {
  if (!users.length) return [];

  const orgIds = Array.from(
    new Set(users.map((u) => u.organizationId?.toString()).filter((id): id is string => Boolean(id)))
  );
  const groupIds = Array.from(
    new Set(users.map((u) => u.groupId?.toString()).filter((id): id is string => Boolean(id)))
  );

  const [orgs, groups] = await Promise.all([
    orgIds.length ? Organization.find({ _id: { $in: orgIds } }).select('_id name').lean() : Promise.resolve([]),
    groupIds.length ? Group.find({ _id: { $in: groupIds } }).select('_id name').lean() : Promise.resolve([]),
  ]);

  const orgNameById = new Map(orgs.map((o) => [o._id.toString(), o.name]));
  const groupNameById = new Map(groups.map((g) => [g._id.toString(), g.name]));

  return users.map((user) => {
    const organizationId = user.organizationId ? user.organizationId.toString() : null;
    const groupId = user.groupId ? user.groupId.toString() : null;
    return {
      id: user._id.toString(),
      email: user.email,
      name: user.name,
      role: normalizeUserRole(user.role),
      authProvider: user.authProvider === 'google' ? 'google' : 'local',
      organizationId,
      organizationName: organizationId ? orgNameById.get(organizationId) ?? null : null,
      groupId,
      groupName: groupId ? groupNameById.get(groupId) ?? null : null,
      createdAt: user.createdAt ? new Date(user.createdAt).toISOString() : undefined,
      ...(user.jobTitle ? { jobTitle: user.jobTitle } : {}),
    };
  });
}

export async function serializeUser(user: any) {
  const [serialized] = await serializeUsers([user]);
  return serialized;
}

const loginSchema = z.object({
  email: z.string().trim().email().max(200),
  password: z.string().min(6).max(200),
});

router.post('/signup', async (req, res) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid input' });

  const { name, password, portal } = parsed.data;
  if (portal === 'super_admin') {
    return res.status(403).json({ message: 'Super Admin self-registration is not allowed' });
  }

  const organizationName = parsed.data.organizationName?.trim() || undefined;
  if (organizationName && organizationName.length < 2) {
    return res.status(400).json({ message: 'Organization name must be at least 2 characters' });
  }

  const email = parsed.data.email.toLowerCase();

  const existing = await User.findOne({ email }).lean();
  if (existing) return res.status(409).json({ message: 'Email already in use' });

  // First user to sign up without portal becomes super_admin. Otherwise respect portal ('admin' | 'employee').
  const userCount = await User.countDocuments({});
  const role: UserRole = !portal
    ? userCount === 0
      ? 'super_admin'
      : 'employee'
    : portal === 'admin'
      ? 'admin'
      : 'employee';

  if (role === 'admin' && organizationName) {
    const existingOrg = await Organization.findOne({
      name: { $regex: new RegExp(`^${escapeRegex(organizationName)}$`, 'i') },
    }).lean();
    if (existingOrg) {
      return res.status(409).json({ message: 'An organization with this name already exists' });
    }
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await User.create({
    name,
    email,
    passwordHash,
    role,
    authProvider: 'local',
  });

  if (role === 'admin' && organizationName) {
    const org = await Organization.create({
      name: organizationName,
      status: 'active',
      leaderId: user._id,
      createdBy: user._id,
    });
    user.organizationId = org._id;
    await user.save();
  }

  const token = signAuthToken({
    userId: user._id.toString(),
    role: user.role,
    email: user.email,
    name: user.name,
  });

  return res.status(201).json({
    token,
    user: await serializeUser(user),
  });
});

const googleAuthSchema = z.object({
  credential: z.string().trim().min(10),
  portal: z.enum(['employee', 'admin', 'super_admin']).default('employee'),
});

router.post('/google', async (req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  if (!clientId) {
    return res.status(503).json({
      message: 'Google Sign-In is not configured on the server',
      error: 'Google Sign-In is not configured on the server',
    });
  }

  const parsed = googleAuthSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid Google credential' });
  }

  let payload: Record<string, unknown>;
  try {
    const tokenRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(parsed.data.credential)}`
    );
    if (!tokenRes.ok) {
      return res.status(401).json({ message: 'Invalid Google credential' });
    }
    payload = (await tokenRes.json()) as Record<string, unknown>;
  } catch {
    return res.status(401).json({ message: 'Unable to verify Google credential' });
  }

  const aud = typeof payload.aud === 'string' ? payload.aud : '';
  const emailVerified = payload.email_verified === 'true' || payload.email_verified === true;
  const rawEmail = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';

  if (aud !== clientId || !emailVerified || !rawEmail) {
    return res.status(401).json({ message: 'Invalid or unverified Google token' });
  }

  const googleSub = typeof payload.sub === 'string' && payload.sub.trim() ? payload.sub.trim() : undefined;
  const googleName =
    typeof payload.name === 'string' && payload.name.trim().length >= 2
      ? payload.name.trim().slice(0, 100)
      : rawEmail.split('@')[0] || 'Google User';

  const portal = parsed.data.portal;
  const existingUser = await User.findOne({ email: rawEmail });

  if (portal === 'super_admin') {
    if (!existingUser || existingUser.role !== 'super_admin') {
      return res.status(403).json({
        message: 'Google Sign-In for Super Admin is restricted to existing Super Admin accounts',
      });
    }
    if (googleSub && !existingUser.googleSub) {
      existingUser.googleSub = googleSub;
      await existingUser.save();
    }
    const token = signAuthToken({
      userId: existingUser._id.toString(),
      role: 'super_admin',
      email: existingUser.email,
      name: existingUser.name,
    });
    return res.status(200).json({
      token,
      user: await serializeUser(existingUser),
    });
  }

  if (existingUser) {
    const normalizedRole = normalizeUserRole(existingUser.role);
    if (normalizedRole !== portal) {
      return res.status(403).json({ message: 'This account belongs to another role portal' });
    }
    if (googleSub && !existingUser.googleSub) {
      existingUser.googleSub = googleSub;
      await existingUser.save();
    }
    const token = signAuthToken({
      userId: existingUser._id.toString(),
      role: normalizedRole,
      email: existingUser.email,
      name: existingUser.name,
    });
    return res.status(200).json({
      token,
      user: await serializeUser(existingUser),
    });
  }

  const passwordHash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
  const created = await User.create({
    name: googleName,
    email: rawEmail,
    passwordHash,
    role: portal,
    authProvider: 'google',
    googleSub,
  });

  const token = signAuthToken({
    userId: created._id.toString(),
    role: portal,
    email: created.email,
    name: created.name,
  });

  return res.status(201).json({
    token,
    user: await serializeUser(created),
  });
});

router.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid input' });

  const email = parsed.data.email.toLowerCase();
  const { password } = parsed.data;

  const user = await User.findOne({ email });
  if (!user) return res.status(401).json({ message: 'Invalid email or password' });

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return res.status(401).json({ message: 'Invalid email or password' });

  const normalizedRole = normalizeUserRole(user.role);
  const token = signAuthToken({
    userId: user._id.toString(),
    role: normalizedRole,
    email: user.email,
    name: user.name,
  });

  return res.json({
    token,
    user: await serializeUser(user),
  });
});

router.get('/me', requireAuth, async (req: AuthedRequest, res) => {
  const authUser = req.authUser!;
  if (!mongoose.isValidObjectId(authUser.userId)) return res.status(401).json({ message: 'Invalid token subject' });

  // Trust DB for latest name, role, organizationId, and groupId
  const user = await User.findById(authUser.userId).lean();
  if (!user) return res.status(404).json({ message: 'User not found' });

  return res.json({
    user: await serializeUser(user),
  });
});

router.get('/users', requireAuth, async (req: AuthedRequest, res) => {
  const authUser = req.authUser!;
  if (!mongoose.isValidObjectId(authUser.userId)) return res.status(401).json({ message: 'Invalid token subject' });

  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const orgIdParam = typeof req.query.organizationId === 'string' ? req.query.organizationId.trim() : '';
  const groupIdParam = typeof req.query.groupId === 'string' ? req.query.groupId.trim() : '';
  const roleParam = typeof req.query.role === 'string' ? req.query.role.trim() : '';

  if (orgIdParam && !mongoose.isValidObjectId(orgIdParam)) {
    return res.status(400).json({ message: 'Invalid organizationId' });
  }
  if (groupIdParam && !mongoose.isValidObjectId(groupIdParam)) {
    return res.status(400).json({ message: 'Invalid groupId' });
  }
  if (roleParam && !['super_admin', 'admin', 'employee'].includes(roleParam)) {
    return res.status(400).json({ message: 'Invalid role filter' });
  }

  const conditions: Record<string, unknown>[] = [];

  if (authUser.role === 'admin') {
    const adminUser = await User.findById(authUser.userId).select('organizationId').lean();
    if (adminUser?.organizationId) {
      conditions.push({ organizationId: adminUser.organizationId });
    } else {
      conditions.push({ $or: [{ organizationId: null }, { organizationId: { $exists: false } }] });
    }
  } else if (authUser.role === 'employee') {
    const empUser = await User.findById(authUser.userId).select('_id organizationId').lean();
    if (!empUser) return res.json({ users: [] });
    if (empUser.organizationId) {
      conditions.push({ organizationId: empUser.organizationId });
    } else {
      conditions.push({ _id: empUser._id });
    }
  }

  if (orgIdParam) {
    conditions.push({ organizationId: new mongoose.Types.ObjectId(orgIdParam) });
  }
  if (groupIdParam) {
    conditions.push({ groupId: new mongoose.Types.ObjectId(groupIdParam) });
  }
  if (roleParam) {
    conditions.push({ role: roleParam });
  }
  if (q) {
    conditions.push({
      $or: [
        { email: { $regex: q, $options: 'i' } },
        { name: { $regex: q, $options: 'i' } },
      ],
    });
  }

  const filter = conditions.length > 0 ? { $and: conditions } : {};
  const users = await User.find(filter)
    .select('_id email name role authProvider organizationId groupId jobTitle createdAt')
    .sort({ createdAt: -1, name: 1 })
    .limit(100)
    .lean();

  return res.json({
    users: await serializeUsers(users),
  });
});

router.patch('/users/:userId/role', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const { userId } = req.params;
  if (!mongoose.isValidObjectId(userId)) return res.status(400).json({ message: 'Invalid user ID' });

  const parsed = updateRoleSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid role' });

  const actorRole = req.authUser!.role;
  const targetRole = parsed.data.role;

  const targetUser = await User.findById(userId);
  if (!targetUser) return res.status(404).json({ message: 'User not found' });

  if (actorRole === 'admin') {
    const adminUser = await User.findById(req.authUser!.userId).select('organizationId').lean();
    if (adminUser?.organizationId) {
      if (!targetUser.organizationId || !targetUser.organizationId.equals(adminUser.organizationId)) {
        return res.status(403).json({ message: 'Cannot manage users outside your organization' });
      }
    } else if (targetUser.organizationId) {
      return res.status(403).json({ message: 'Cannot manage users outside your organization' });
    }

    // Admins can only manage employees, never admins or super admins.
    if (targetUser.role === 'super_admin' || targetUser.role === 'admin') {
      return res.status(403).json({ message: 'Only Super Admin can manage Admin or Super Admin accounts' });
    }
    if (targetRole === 'super_admin' || targetRole === 'admin') {
      return res.status(403).json({ message: 'Only Super Admin can promote users to Admin or Super Admin' });
    }
  }

  const prevRole = targetUser.role;
  targetUser.role = targetRole;

  if (prevRole === 'admin' && targetRole !== 'admin') {
    await Organization.updateMany({ leaderId: targetUser._id }, { $unset: { leaderId: '' } });
  }

  if (targetRole === 'super_admin') {
    targetUser.organizationId = undefined;
    targetUser.groupId = undefined;
  } else if (targetRole === 'admin') {
    targetUser.groupId = undefined;
  }

  await targetUser.save();

  return res.json({
    user: await serializeUser(targetUser),
  });
});

// --- Super Admin Management Portal Endpoints ---
const createAdminSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(200),
  password: z.string().min(6).max(200),
  role: z.enum(['admin', 'employee']).default('admin'),
  organizationId: z.string().min(1).optional().nullable(),
  groupId: z.string().min(1).optional().nullable(),
  jobTitle: z.string().trim().max(100).optional().nullable(),
});

router.post('/users', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res) => {
  const parsed = createAdminSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid input' });

  const email = parsed.data.email.toLowerCase();
  const existing = await User.findOne({ email }).lean();
  if (existing) return res.status(409).json({ message: 'Email already in use' });

  let organizationId: mongoose.Types.ObjectId | undefined;
  let groupId: mongoose.Types.ObjectId | undefined;

  if (parsed.data.organizationId) {
    if (!mongoose.isValidObjectId(parsed.data.organizationId)) {
      return res.status(400).json({ message: 'Invalid organizationId' });
    }
    const org = await Organization.findById(parsed.data.organizationId).lean();
    if (!org) return res.status(404).json({ message: 'Organization not found' });
    organizationId = org._id;
  }

  if (parsed.data.groupId) {
    if (!mongoose.isValidObjectId(parsed.data.groupId)) {
      return res.status(400).json({ message: 'Invalid groupId' });
    }
    const group = await Group.findById(parsed.data.groupId).lean();
    if (!group) return res.status(404).json({ message: 'Group not found' });
    if (organizationId && !group.organizationId.equals(organizationId)) {
      return res.status(400).json({ message: 'Group does not belong to the specified organization' });
    }
    organizationId = group.organizationId;
    groupId = group._id;
  }

  const passwordHash = await bcrypt.hash(parsed.data.password, 10);
  const created = await User.create({
    name: parsed.data.name,
    email,
    passwordHash,
    role: parsed.data.role,
    organizationId,
    groupId,
    jobTitle: parsed.data.jobTitle ?? undefined,
  });

  return res.status(201).json({
    user: await serializeUser(created),
  });
});

router.patch('/users/:userId/password', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res) => {
  const { userId } = req.params;
  if (!mongoose.isValidObjectId(userId)) return res.status(400).json({ message: 'Invalid user ID' });

  const parsed = z.object({ password: z.string().min(6).max(200) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Password must be at least 6 characters' });

  const passwordHash = await bcrypt.hash(parsed.data.password, 10);
  const updated = await User.findByIdAndUpdate(userId, { passwordHash }, { new: true }).lean();
  if (!updated) return res.status(404).json({ message: 'User not found' });

  return res.json({ ok: true });
});

router.delete('/users/:userId', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res) => {
  const { userId } = req.params;
  if (!mongoose.isValidObjectId(userId)) return res.status(400).json({ message: 'Invalid user ID' });
  if (userId === req.authUser!.userId) {
    return res.status(400).json({ message: 'You cannot delete your own Super Admin account' });
  }

  const target = await User.findById(userId);
  if (!target) return res.status(404).json({ message: 'User not found' });

  const oid = new mongoose.Types.ObjectId(userId);
  await Promise.all([
    Task.updateMany({ assigneeId: oid }, { $unset: { assigneeId: '' } }),
    Project.updateMany({}, { $pull: { members: { userId: oid } } }),
    Organization.updateMany({ leaderId: oid }, { $unset: { leaderId: '' } }),
    Group.updateMany({ leadId: oid }, { $unset: { leadId: '' } }),
    Ticket.updateMany({ assignedTo: oid }, { $unset: { assignedTo: '' } }),
  ]);
  await target.deleteOne();

  return res.json({ ok: true });
});

export default router;
