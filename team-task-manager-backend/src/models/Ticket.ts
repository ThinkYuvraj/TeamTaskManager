import mongoose, { Schema, type Model } from 'mongoose';

import type { UserRole } from './User.js';

export type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
export type TicketPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TicketCategory = 'bug' | 'access' | 'blocker' | 'hardware' | 'hr' | 'other';
export type TicketTargetLevel = 'employee' | 'admin' | 'super_admin';

export type ITicketComment = {
  _id?: mongoose.Types.ObjectId;
  authorId: mongoose.Types.ObjectId;
  authorName: string;
  authorRole: UserRole;
  body: string;
  createdAt?: Date;
};

export type ITicket = {
  ticketNumber: string;
  title: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  targetLevel: TicketTargetLevel;
  organizationId?: mongoose.Types.ObjectId;
  groupId?: mongoose.Types.ObjectId;
  createdBy: mongoose.Types.ObjectId;
  createdByRole: UserRole;
  assignedTo?: mongoose.Types.ObjectId;
  comments: ITicketComment[];
  createdAt?: Date;
  updatedAt?: Date;
};

const TicketCommentSchema = new Schema<ITicketComment>(
  {
    authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    authorName: { type: String, required: true, trim: true, maxlength: 120 },
    authorRole: { type: String, enum: ['super_admin', 'admin', 'employee'], required: true },
    body: { type: String, required: true, trim: true, maxlength: 2000 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const TicketSchema = new Schema<ITicket>(
  {
    ticketNumber: { type: String, required: true, unique: true, trim: true, index: true },
    title: { type: String, required: true, trim: true, minlength: 2, maxlength: 200 },
    description: { type: String, required: true, trim: true, minlength: 2, maxlength: 4000 },
    category: {
      type: String,
      enum: ['bug', 'access', 'blocker', 'hardware', 'hr', 'other'],
      required: true,
      default: 'other',
    },
    priority: {
      type: String,
      enum: ['low', 'medium', 'high', 'urgent'],
      required: true,
      default: 'medium',
    },
    status: {
      type: String,
      enum: ['open', 'in_progress', 'resolved', 'closed'],
      required: true,
      default: 'open',
      index: true,
    },
    targetLevel: {
      type: String,
      enum: ['employee', 'admin', 'super_admin'],
      required: true,
      default: 'admin',
      index: true,
    },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: false, index: true },
    groupId: { type: Schema.Types.ObjectId, ref: 'Group', required: false, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    createdByRole: { type: String, enum: ['super_admin', 'admin', 'employee'], required: true },
    assignedTo: { type: Schema.Types.ObjectId, ref: 'User', required: false, index: true },
    comments: { type: [TicketCommentSchema], default: [] },
  },
  { timestamps: true }
);

export const Ticket =
  (mongoose.models.Ticket as Model<ITicket> | undefined) ??
  mongoose.model<ITicket>('Ticket', TicketSchema);
