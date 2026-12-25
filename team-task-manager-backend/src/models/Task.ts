import mongoose, { Schema, type Model } from 'mongoose';

export type TaskStatus = 'todo' | 'in_progress' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export type ITaskSubtask = {
  _id?: mongoose.Types.ObjectId;
  title: string;
  completed: boolean;
};

export type ITaskComment = {
  _id?: mongoose.Types.ObjectId;
  authorId: mongoose.Types.ObjectId;
  authorName: string;
  body: string;
  createdAt?: Date;
};

export type ITask = {
  projectId: mongoose.Types.ObjectId;
  title: string;
  description?: string;
  priority: TaskPriority;
  status: TaskStatus;
  tags?: string[];
  subtasks?: ITaskSubtask[];
  comments?: ITaskComment[];
  dueDate?: Date;
  assigneeId?: mongoose.Types.ObjectId;
  createdBy: mongoose.Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
};

const SubtaskSchema = new Schema<ITaskSubtask>(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    completed: { type: Boolean, required: true, default: false },
  },
  { _id: true }
);

const CommentSchema = new Schema<ITaskComment>(
  {
    authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    authorName: { type: String, required: true, trim: true, maxlength: 120 },
    body: { type: String, required: true, trim: true, maxlength: 1000 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const TaskSchema = new Schema<ITask>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, required: false, trim: true, maxlength: 2000 },
    priority: { type: String, enum: ['low', 'medium', 'high', 'urgent'], required: true, default: 'medium' },
    status: { type: String, enum: ['todo', 'in_progress', 'done'], required: true, default: 'todo' },
    tags: { type: [String], default: [] },
    subtasks: { type: [SubtaskSchema], default: [] },
    comments: { type: [CommentSchema], default: [] },
    dueDate: { type: Date, required: false },
    assigneeId: { type: Schema.Types.ObjectId, ref: 'User', required: false },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

export const Task =
  (mongoose.models.Task as Model<ITask> | undefined) ?? mongoose.model<ITask>('Task', TaskSchema);
