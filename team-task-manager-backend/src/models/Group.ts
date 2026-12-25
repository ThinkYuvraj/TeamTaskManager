import mongoose, { Schema, type Model } from 'mongoose';

export type IGroup = {
  organizationId: mongoose.Types.ObjectId;
  name: string;
  description?: string;
  leadId?: mongoose.Types.ObjectId;
  createdBy: mongoose.Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
};

const GroupSchema = new Schema<IGroup>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    description: { type: String, required: false, trim: true, maxlength: 1000 },
    leadId: { type: Schema.Types.ObjectId, ref: 'User', required: false },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

GroupSchema.index({ organizationId: 1, name: 1 }, { unique: true });

export const Group =
  (mongoose.models.Group as Model<IGroup> | undefined) ??
  mongoose.model<IGroup>('Group', GroupSchema);
