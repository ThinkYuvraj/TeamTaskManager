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

export type ITaskActivity = {
  _id?: mongoose.Types.ObjectId;
  actorId: mongoose.Types.ObjectId;
  actorName: string;
  action: string;
  detail: string;
  createdAt?: Date;
};

export type ITaskProofOfDone = {
  label: string;
  url?: string;
  note?: string;
  submittedBy: mongoose.Types.ObjectId;
  submittedByName: string;
  submittedAt: Date;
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
  activity?: ITaskActivity[];
  proofOfDone?: ITaskProofOfDone;
  dueDate?: Date;
  assigneeId?: mongoose.Types.ObjectId;
  createdBy: mongoose.Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
};

const ActivitySchema = new Schema<ITaskActivity>(
  {
    actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    actorName: { type: String, required: true, trim: true, maxlength: 120 },
    action: { type: String, required: true, trim: true, maxlength: 80 },
    detail: { type: String, required: true, trim: true, maxlength: 400 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const ProofOfDoneSchema = new Schema<ITaskProofOfDone>(
  {
    label: { type: String, required: true, trim: true, maxlength: 120 },
    url: { type: String, required: false, trim: true, maxlength: 500 },
    note: { type: String, required: false, trim: true, maxlength: 1000 },
    submittedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    submittedByName: { type: String, required: true, trim: true, maxlength: 120 },
    submittedAt: { type: Date, required: true, default: Date.now },
  },
  { _id: false }
);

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
    activity: { type: [ActivitySchema], default: [] },
    proofOfDone: { type: ProofOfDoneSchema, required: false },
    dueDate: { type: Date, required: false },
    assigneeId: { type: Schema.Types.ObjectId, ref: 'User', required: false },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

export const Task =
  (mongoose.models.Task as Model<ITask> | undefined) ?? mongoose.model<ITask>('Task', TaskSchema);
