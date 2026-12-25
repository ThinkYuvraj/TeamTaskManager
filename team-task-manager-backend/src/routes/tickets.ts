import crypto from 'node:crypto';
import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';

import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import { Group } from '../models/Group.js';
import { Organization } from '../models/Organization.js';
import { Ticket } from '../models/Ticket.js';
import { User } from '../models/User.js';
import { getUserScope, type UserScope } from './projects.js';

const router = Router();

const ticketStatusSchema = z.enum(['open', 'in_progress', 'resolved', 'closed']);
const ticketPrioritySchema = z.enum(['low', 'medium', 'high', 'urgent']);
const ticketCategorySchema = z.enum(['bug', 'access', 'blocker', 'hardware', 'hr', 'other']);
const ticketTargetLevelSchema = z.enum(['employee', 'admin', 'super_admin']);

function generateTicketNumber() {
  const timePart = Date.now().toString(36).slice(-4).toUpperCase();
  const randPart = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `TKT-${timePart}-${randPart}`;
}

function canViewTicket(scope: UserScope, ticket: any) {
  if (scope.role === 'super_admin') return true;
  const isCreator = ticket.createdBy?.toString() === scope.userId;
  const isAssignee = ticket.assignedTo?.toString() === scope.userId;
  if (scope.role === 'admin') {
    if (scope.organizationId && ticket.organizationId && ticket.organizationId.equals(scope.organizationId)) {
      return true;
    }
    return isCreator || isAssignee;
  }
  return isCreator || isAssignee;
}

async function serializeTickets(tickets: any[]) {
  if (!tickets.length) return [];

  const orgIds = Array.from(
    new Set(tickets.map((t) => t.organizationId?.toString()).filter((id): id is string => Boolean(id)))
  );
  const groupIds = Array.from(
    new Set(tickets.map((t) => t.groupId?.toString()).filter((id): id is string => Boolean(id)))
  );
  const userIds = Array.from(
    new Set(
      tickets
        .flatMap((t) => [t.createdBy?.toString(), t.assignedTo?.toString()])
        .filter((id): id is string => Boolean(id))
    )
  );

  const [orgs, groups, users] = await Promise.all([
    orgIds.length ? Organization.find({ _id: { $in: orgIds } }).select('_id name').lean() : Promise.resolve([]),
    groupIds.length ? Group.find({ _id: { $in: groupIds } }).select('_id name').lean() : Promise.resolve([]),
    userIds.length ? User.find({ _id: { $in: userIds } }).select('_id name email role').lean() : Promise.resolve([]),
  ]);

  const orgMap = new Map(orgs.map((o) => [o._id.toString(), o.name]));
  const groupMap = new Map(groups.map((g) => [g._id.toString(), g.name]));
  const userMap = new Map(users.map((u) => [u._id.toString(), u]));

  return tickets.map((ticket) => {
    const orgId = ticket.organizationId ? ticket.organizationId.toString() : null;
    const groupId = ticket.groupId ? ticket.groupId.toString() : null;
    const createdBy = ticket.createdBy?.toString() ?? '';
    const assignedTo = ticket.assignedTo ? ticket.assignedTo.toString() : null;
    const creator = userMap.get(createdBy);
    const assignee = assignedTo ? userMap.get(assignedTo) : undefined;

    return {
      id: ticket._id.toString(),
      ticketNumber: ticket.ticketNumber,
      title: ticket.title,
      description: ticket.description,
      category: ticket.category,
      priority: ticket.priority,
      status: ticket.status,
      targetLevel: ticket.targetLevel,
      organizationId: orgId,
      organizationName: orgId ? orgMap.get(orgId) ?? null : null,
      groupId,
      groupName: groupId ? groupMap.get(groupId) ?? null : null,
      createdBy,
      createdByName: creator?.name ?? null,
      createdByRole: ticket.createdByRole,
      assignedTo,
      assignedToName: assignee?.name ?? null,
      assignedToEmail: assignee?.email ?? null,
      comments: Array.isArray(ticket.comments)
        ? ticket.comments.map((cm: any) => ({
            id: cm._id?.toString(),
            authorId: cm.authorId?.toString(),
            authorName: cm.authorName,
            authorRole: cm.authorRole,
            body: cm.body,
            createdAt: cm.createdAt ? new Date(cm.createdAt).toISOString() : undefined,
          }))
        : [],
      createdAt: ticket.createdAt ? new Date(ticket.createdAt).toISOString() : undefined,
      updatedAt: ticket.updatedAt ? new Date(ticket.updatedAt).toISOString() : undefined,
    };
  });
}

async function serializeTicket(ticket: any) {
  const [serialized] = await serializeTickets([ticket]);
  return serialized;
}

router.get('/', requireAuth, async (req: AuthedRequest, res) => {
  const authUser = req.authUser!;
  if (!mongoose.isValidObjectId(authUser.userId)) return res.status(401).json({ message: 'Invalid token subject' });

  const statusParam = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const priorityParam = typeof req.query.priority === 'string' ? req.query.priority.trim() : '';
  const orgIdParam = typeof req.query.organizationId === 'string' ? req.query.organizationId.trim() : '';
  const groupIdParam = typeof req.query.groupId === 'string' ? req.query.groupId.trim() : '';
  const targetLevelParam = typeof req.query.targetLevel === 'string' ? req.query.targetLevel.trim() : '';
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

  if (statusParam && !ticketStatusSchema.safeParse(statusParam).success) {
    return res.status(400).json({ message: 'Invalid status filter' });
  }
  if (priorityParam && !ticketPrioritySchema.safeParse(priorityParam).success) {
    return res.status(400).json({ message: 'Invalid priority filter' });
  }
  if (targetLevelParam && !ticketTargetLevelSchema.safeParse(targetLevelParam).success) {
    return res.status(400).json({ message: 'Invalid targetLevel filter' });
  }
  if (orgIdParam && !mongoose.isValidObjectId(orgIdParam)) {
    return res.status(400).json({ message: 'Invalid organizationId' });
  }
  if (groupIdParam && !mongoose.isValidObjectId(groupIdParam)) {
    return res.status(400).json({ message: 'Invalid groupId' });
  }

  const scope = await getUserScope(authUser);
  const oid = new mongoose.Types.ObjectId(scope.userId);
  const conditions: Record<string, unknown>[] = [];

  if (scope.role === 'admin') {
    if (scope.organizationId) {
      conditions.push({
        $or: [{ organizationId: scope.organizationId }, { createdBy: oid }, { assignedTo: oid }],
      });
    } else {
      conditions.push({
        $or: [{ createdBy: oid }, { assignedTo: oid }],
      });
    }
  } else if (scope.role === 'employee') {
    conditions.push({
      $or: [{ createdBy: oid }, { assignedTo: oid }],
    });
  }

  if (statusParam) conditions.push({ status: statusParam });
  if (priorityParam) conditions.push({ priority: priorityParam });
  if (targetLevelParam) conditions.push({ targetLevel: targetLevelParam });
  if (orgIdParam) conditions.push({ organizationId: new mongoose.Types.ObjectId(orgIdParam) });
  if (groupIdParam) conditions.push({ groupId: new mongoose.Types.ObjectId(groupIdParam) });
  if (q) {
    conditions.push({
      $or: [
        { ticketNumber: { $regex: q, $options: 'i' } },
        { title: { $regex: q, $options: 'i' } },
        { description: { $regex: q, $options: 'i' } },
      ],
    });
  }

  const filter = conditions.length ? { $and: conditions } : {};
  const tickets = await Ticket.find(filter).sort({ updatedAt: -1 }).limit(200).lean();

  return res.json({ tickets: await serializeTickets(tickets) });
});

const createTicketSchema = z.object({
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().min(2).max(4000),
  category: ticketCategorySchema.default('other'),
  priority: ticketPrioritySchema.default('medium'),
  targetLevel: ticketTargetLevelSchema.optional(),
  organizationId: z.string().min(1).optional().nullable(),
  groupId: z.string().min(1).optional().nullable(),
  assignedTo: z.string().min(1).optional().nullable(),
});

router.post('/', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = createTicketSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid input' });
  if (!mongoose.isValidObjectId(req.authUser!.userId)) return res.status(401).json({ message: 'Invalid token subject' });

  const dbUser = await User.findById(req.authUser!.userId).select('role organizationId groupId').lean();
  if (!dbUser) return res.status(404).json({ message: 'User not found' });

  const role = dbUser.role;
  let resolvedOrgId: mongoose.Types.ObjectId | undefined;
  let resolvedGroupId: mongoose.Types.ObjectId | undefined;

  if (role !== 'super_admin') {
    if (parsed.data.organizationId) {
      if (!mongoose.isValidObjectId(parsed.data.organizationId)) {
        return res.status(400).json({ message: 'Invalid organizationId' });
      }
      if (!dbUser.organizationId || !dbUser.organizationId.equals(parsed.data.organizationId)) {
        return res.status(403).json({ message: 'Cannot create ticket for another organization' });
      }
    }
    resolvedOrgId = dbUser.organizationId ?? undefined;
  } else if (parsed.data.organizationId) {
    if (!mongoose.isValidObjectId(parsed.data.organizationId)) {
      return res.status(400).json({ message: 'Invalid organizationId' });
    }
    const org = await Organization.findById(parsed.data.organizationId).lean();
    if (!org) return res.status(404).json({ message: 'Organization not found' });
    resolvedOrgId = org._id;
  }

  if (role === 'employee') {
    if (parsed.data.groupId) {
      if (!mongoose.isValidObjectId(parsed.data.groupId)) {
        return res.status(400).json({ message: 'Invalid groupId' });
      }
      if (!dbUser.groupId || !dbUser.groupId.equals(parsed.data.groupId)) {
        return res.status(403).json({ message: 'Employees can only raise tickets within their assigned group' });
      }
    }
    resolvedGroupId = dbUser.groupId ?? undefined;
  } else if (parsed.data.groupId) {
    if (!mongoose.isValidObjectId(parsed.data.groupId)) {
      return res.status(400).json({ message: 'Invalid groupId' });
    }
    const group = await Group.findById(parsed.data.groupId).lean();
    if (!group) return res.status(404).json({ message: 'Group not found' });
    if (resolvedOrgId && !group.organizationId.equals(resolvedOrgId)) {
      return res.status(403).json({ message: 'Group does not belong to the ticket organization' });
    }
    if (!resolvedOrgId) {
      resolvedOrgId = group.organizationId;
    }
    resolvedGroupId = group._id;
  } else if (role === 'admin') {
    resolvedGroupId = dbUser.groupId ?? undefined;
  }

  const defaultTargetLevel =
    role === 'employee' ? 'admin' : role === 'admin' ? 'super_admin' : 'admin';
  const targetLevel = parsed.data.targetLevel ?? defaultTargetLevel;

  if (role === 'employee' && targetLevel === 'employee') {
    return res.status(400).json({ message: 'Employees must target Admin or Super Admin when raising a ticket' });
  }

  let resolvedAssignedTo: mongoose.Types.ObjectId | undefined;
  if (parsed.data.assignedTo) {
    if (!mongoose.isValidObjectId(parsed.data.assignedTo)) {
      return res.status(400).json({ message: 'Invalid assignedTo user ID' });
    }
    const assignee = await User.findById(parsed.data.assignedTo).select('_id role organizationId').lean();
    if (!assignee) return res.status(404).json({ message: 'Assignee user not found' });

    if (role !== 'super_admin') {
      const isSuperAdminEscalation = targetLevel === 'super_admin' && assignee.role === 'super_admin';
      const isSameOrg = Boolean(
        resolvedOrgId && assignee.organizationId && assignee.organizationId.equals(resolvedOrgId)
      );
      if (!isSuperAdminEscalation && !isSameOrg) {
        return res.status(403).json({
          message: 'Assignee must belong to your organization or be a Super Admin for escalation',
        });
      }
    }
    resolvedAssignedTo = assignee._id;
  } else if (role === 'employee' && targetLevel === 'admin' && resolvedOrgId) {
    const org = await Organization.findById(resolvedOrgId).select('leaderId').lean();
    if (org?.leaderId) {
      resolvedAssignedTo = org.leaderId;
    }
  }

  let created: any = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      created = await Ticket.create({
        ticketNumber: generateTicketNumber(),
        title: parsed.data.title,
        description: parsed.data.description,
        category: parsed.data.category,
        priority: parsed.data.priority,
        status: 'open',
        targetLevel,
        organizationId: resolvedOrgId,
        groupId: resolvedGroupId,
        createdBy: dbUser._id,
        createdByRole: role,
        assignedTo: resolvedAssignedTo,
      });
      break;
    } catch (err: any) {
      if (err?.code === 11000 && attempt < 3) continue;
      throw err;
    }
  }

  return res.status(201).json({ ticket: await serializeTicket(created) });
});

const updateTicketSchema = z.object({
  status: ticketStatusSchema.optional(),
  priority: ticketPrioritySchema.optional(),
  category: ticketCategorySchema.optional(),
  targetLevel: ticketTargetLevelSchema.optional(),
  assignedTo: z.string().min(1).optional().nullable(),
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().min(2).max(4000).optional(),
});

router.patch('/:ticketId', requireAuth, async (req: AuthedRequest, res) => {
  const { ticketId } = req.params;
  if (!mongoose.isValidObjectId(ticketId)) return res.status(400).json({ message: 'Invalid ticket ID' });
  if (!mongoose.isValidObjectId(req.authUser!.userId)) return res.status(401).json({ message: 'Invalid token subject' });

  const parsed = updateTicketSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid input' });

  const ticket = await Ticket.findById(ticketId);
  if (!ticket) return res.status(404).json({ message: 'Ticket not found' });

  const scope = await getUserScope(req.authUser!);
  if (!canViewTicket(scope, ticket)) {
    return res.status(403).json({ message: 'Not allowed to update this ticket' });
  }

  const isCreator = ticket.createdBy.toString() === scope.userId;
  const nextTargetLevel = parsed.data.targetLevel ?? ticket.targetLevel;

  if (scope.role === 'employee') {
    if (parsed.data.assignedTo !== undefined || parsed.data.targetLevel !== undefined) {
      if (!isCreator) {
        return res.status(403).json({ message: 'Employees cannot reassign or retarget other users’ tickets' });
      }
      if (parsed.data.targetLevel === 'employee') {
        return res.status(400).json({ message: 'Employees cannot target employee level' });
      }
    }

    const wantsContentEdit =
      parsed.data.title !== undefined ||
      parsed.data.description !== undefined ||
      parsed.data.category !== undefined ||
      parsed.data.priority !== undefined;

    if (wantsContentEdit && (!isCreator || ticket.status !== 'open')) {
      return res.status(403).json({
        message: 'Employees can only edit title, description, or category on their own open tickets',
      });
    }
  }

  if (parsed.data.assignedTo === null) {
    ticket.assignedTo = undefined;
  } else if (typeof parsed.data.assignedTo === 'string') {
    if (!mongoose.isValidObjectId(parsed.data.assignedTo)) {
      return res.status(400).json({ message: 'Invalid assignedTo user ID' });
    }
    const assignee = await User.findById(parsed.data.assignedTo).select('_id role organizationId').lean();
    if (!assignee) return res.status(404).json({ message: 'Assignee user not found' });

    if (scope.role !== 'super_admin') {
      const isSuperAdminEscalation = nextTargetLevel === 'super_admin' && assignee.role === 'super_admin';
      const isSameOrg = Boolean(
        ticket.organizationId && assignee.organizationId && assignee.organizationId.equals(ticket.organizationId)
      );
      if (!isSuperAdminEscalation && !isSameOrg) {
        return res.status(403).json({
          message: 'Assignee must belong to the ticket organization or be a Super Admin on escalation',
        });
      }
    }
    ticket.assignedTo = assignee._id;
  }

  if (parsed.data.status !== undefined) ticket.status = parsed.data.status;
  if (parsed.data.priority !== undefined) ticket.priority = parsed.data.priority;
  if (parsed.data.category !== undefined) ticket.category = parsed.data.category;
  if (parsed.data.targetLevel !== undefined) ticket.targetLevel = parsed.data.targetLevel;
  if (parsed.data.title !== undefined) ticket.title = parsed.data.title;
  if (parsed.data.description !== undefined) ticket.description = parsed.data.description;

  await ticket.save();
  return res.json({ ticket: await serializeTicket(ticket) });
});

router.post('/:ticketId/comments', requireAuth, async (req: AuthedRequest, res) => {
  const { ticketId } = req.params;
  if (!mongoose.isValidObjectId(ticketId)) return res.status(400).json({ message: 'Invalid ticket ID' });
  if (!mongoose.isValidObjectId(req.authUser!.userId)) return res.status(401).json({ message: 'Invalid token subject' });

  const parsed = z.object({ body: z.string().trim().min(1).max(2000) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Comment cannot be empty' });

  const ticket = await Ticket.findById(ticketId);
  if (!ticket) return res.status(404).json({ message: 'Ticket not found' });

  const scope = await getUserScope(req.authUser!);
  if (!canViewTicket(scope, ticket)) {
    return res.status(403).json({ message: 'Not allowed to comment on this ticket' });
  }

  ticket.comments = ticket.comments ?? [];
  ticket.comments.push({
    authorId: new mongoose.Types.ObjectId(scope.userId),
    authorName: req.authUser!.name || req.authUser!.email,
    authorRole: scope.role,
    body: parsed.data.body,
    createdAt: new Date(),
  });

  await ticket.save();
  return res.status(201).json({ ticket: await serializeTicket(ticket) });
});

router.delete('/:ticketId', requireAuth, async (req: AuthedRequest, res) => {
  const { ticketId } = req.params;
  if (!mongoose.isValidObjectId(ticketId)) return res.status(400).json({ message: 'Invalid ticket ID' });
  if (!mongoose.isValidObjectId(req.authUser!.userId)) return res.status(401).json({ message: 'Invalid token subject' });

  const ticket = await Ticket.findById(ticketId);
  if (!ticket) return res.status(404).json({ message: 'Ticket not found' });

  const scope = await getUserScope(req.authUser!);
  const isCreator = ticket.createdBy.toString() === scope.userId;

  let canDelete = false;
  if (scope.role === 'super_admin') {
    canDelete = true;
  } else if (scope.role === 'admin') {
    const sameOrg = Boolean(
      scope.organizationId && ticket.organizationId && ticket.organizationId.equals(scope.organizationId)
    );
    canDelete = sameOrg || (isCreator && ticket.status === 'open');
  } else if (scope.role === 'employee') {
    canDelete = isCreator && ticket.status === 'open';
  }

  if (!canDelete) {
    return res.status(403).json({ message: 'Not allowed to delete this ticket' });
  }

  await ticket.deleteOne();
  return res.json({ ok: true });
});

export default router;
