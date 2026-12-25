import mongoose, { Schema, type Model } from 'mongoose';

export type UserRole = 'super_admin' | 'admin' | 'employee';
export type AuthProvider = 'local' | 'google';

export type IUser = {
  email: string;
  name: string;
  passwordHash: string;
  role: UserRole;
  authProvider?: AuthProvider;
  googleSub?: string;
  organizationId?: mongoose.Types.ObjectId;
  groupId?: mongoose.Types.ObjectId;
  jobTitle?: string;
  createdAt?: Date;
  updatedAt?: Date;
};

const UserSchema = new Schema<IUser>(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ['super_admin', 'admin', 'employee'], required: true, default: 'employee' },
    authProvider: { type: String, enum: ['local', 'google'], required: true, default: 'local' },
    googleSub: { type: String, required: false, trim: true, index: true, sparse: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: false, index: true },
    groupId: { type: Schema.Types.ObjectId, ref: 'Group', required: false, index: true },
    jobTitle: { type: String, required: false, trim: true, maxlength: 100 },
  },
  { timestamps: true }
);

export const User =
  (mongoose.models.User as Model<IUser> | undefined) ?? mongoose.model<IUser>('User', UserSchema);
