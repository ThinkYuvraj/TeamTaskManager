import { Router } from 'express';
import mongoose from 'mongoose';

import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import { Notification, type NotificationType } from '../models/Notification.js';

const router = Router();

export async function createNotifications(
  items: {
    userId: mongoose.Types.ObjectId | string;
    type: NotificationType;
    title: string;
    body: string;
    taskId?: mongoose.Types.ObjectId | string;
    projectId?: mongoose.Types.ObjectId | string;
  }[]
) {
  if (!items.length) return;
  try {
    await Notification.insertMany(
      items.map((item) => ({
        userId: new mongoose.Types.ObjectId(item.userId.toString()),
        type: item.type,
        title: item.title.slice(0, 160),
        body: item.body.slice(0, 400),
        ...(item.taskId ? { taskId: new mongoose.Types.ObjectId(item.taskId.toString()) } : {}),
        ...(item.projectId ? { projectId: new mongoose.Types.ObjectId(item.projectId.toString()) } : {}),
        read: false,
      })),
      { ordered: false }
    );
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('Notification insert error:', err);
  }
}

function serializeNotification(doc: any) {
  return {
    id: doc._id.toString(),
    type: doc.type,
    title: doc.title,
    body: doc.body,
    taskId: doc.taskId ? doc.taskId.toString() : undefined,
    projectId: doc.projectId ? doc.projectId.toString() : undefined,
    read: Boolean(doc.read),
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
  };
}

router.get('/', requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.authUser!.userId;
  if (!mongoose.isValidObjectId(userId)) {
    return res.status(401).json({ message: 'Invalid token subject' });
  }
  const oid = new mongoose.Types.ObjectId(userId);
  const [docs, unreadCount] = await Promise.all([
    Notification.find({ userId: oid }).sort({ createdAt: -1 }).limit(30).lean(),
    Notification.countDocuments({ userId: oid, read: false }),
  ]);

  return res.json({
    notifications: docs.map(serializeNotification),
    unreadCount,
  });
});

router.patch('/read-all', requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.authUser!.userId;
  if (!mongoose.isValidObjectId(userId)) {
    return res.status(401).json({ message: 'Invalid token subject' });
  }
  await Notification.updateMany(
    { userId: new mongoose.Types.ObjectId(userId), read: false },
    { $set: { read: true } }
  );
  return res.json({ ok: true });
});

router.patch('/:notificationId/read', requireAuth, async (req: AuthedRequest, res) => {
  const { notificationId } = req.params;
  if (!mongoose.isValidObjectId(notificationId)) {
    return res.status(400).json({ message: 'Invalid notification ID' });
  }
  const userId = req.authUser!.userId;
  if (!mongoose.isValidObjectId(userId)) {
    return res.status(401).json({ message: 'Invalid token subject' });
  }
  const doc = await Notification.findOneAndUpdate(
    {
      _id: new mongoose.Types.ObjectId(notificationId),
      userId: new mongoose.Types.ObjectId(userId),
    },
    { $set: { read: true } },
    { new: true }
  ).lean();

  if (!doc) return res.status(404).json({ message: 'Notification not found' });
  return res.json({ notification: serializeNotification(doc) });
});

export default router;
