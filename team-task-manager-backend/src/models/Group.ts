import mongoose, { Schema, type Model } from 'mongoose';

export type ProofRequirementType = 'url' | 'note' | 'any';

export type IGroupProofRequirement = {
  enabled: boolean;
  label: string;
  type: ProofRequirementType;
};

export type IGroup = {
  organizationId: mongoose.Types.ObjectId;
  name: string;
  description?: string;
  leadId?: mongoose.Types.ObjectId;
  proofRequirement?: IGroupProofRequirement;
  createdBy: mongoose.Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
};

const ProofRequirementSchema = new Schema<IGroupProofRequirement>(
  {
    enabled: { type: Boolean, required: true, default: false },
    label: { type: String, required: true, trim: true, maxlength: 120, default: 'Evidence link or note' },
    type: { type: String, enum: ['url', 'note', 'any'], required: true, default: 'any' },
  },
  { _id: false }
);

const GroupSchema = new Schema<IGroup>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    description: { type: String, required: false, trim: true, maxlength: 1000 },
    leadId: { type: Schema.Types.ObjectId, ref: 'User', required: false },
    proofRequirement: { type: ProofRequirementSchema, required: false },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

GroupSchema.index({ organizationId: 1, name: 1 }, { unique: true });

export const Group =
  (mongoose.models.Group as Model<IGroup> | undefined) ??
  mongoose.model<IGroup>('Group', GroupSchema);
