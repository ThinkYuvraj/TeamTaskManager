import mongoose, { Schema, type Model } from 'mongoose';

export type OrganizationStatus = 'active' | 'inactive';

export type IOrganization = {
  name: string;
  description?: string;
  status: OrganizationStatus;
  leaderId?: mongoose.Types.ObjectId;
  createdBy: mongoose.Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
};

const OrganizationSchema = new Schema<IOrganization>(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    description: { type: String, required: false, trim: true, maxlength: 1000 },
    status: { type: String, enum: ['active', 'inactive'], required: true, default: 'active' },
    leaderId: { type: Schema.Types.ObjectId, ref: 'User', required: false, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

export const Organization =
  (mongoose.models.Organization as Model<IOrganization> | undefined) ??
  mongoose.model<IOrganization>('Organization', OrganizationSchema);
