import mongoose, { Schema, type Model } from 'mongoose';

export type NotificationType = 'assignment' | 'comment' | 'status' | 'proof';

export type INotification = {
  userId: mongoose.Types.ObjectId;
  type: NotificationType;
  title: string;
  body: string;
  taskId?: mongoose.Types.ObjectId;
  projectId?: mongoose.Types.ObjectId;
  read: boolean;
  createdAt?: Date;
  updatedAt?: Date;
};

const NotificationSchema = new Schema<INotification>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: {
      type: String,
      enum: ['assignment', 'comment', 'status', 'proof'],
      required: true,
      default: 'status',
    },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    body: { type: String, required: true, trim: true, maxlength: 400 },
    taskId: { type: Schema.Types.ObjectId, ref: 'Task', required: false },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: false },
    read: { type: Boolean, required: true, default: false, index: true },
  },
  { timestamps: true }
);

NotificationSchema.index({ userId: 1, createdAt: -1 });

export const Notification =
  (mongoose.models.Notification as Model<INotification> | undefined) ??
  mongoose.model<INotification>('Notification', NotificationSchema);
