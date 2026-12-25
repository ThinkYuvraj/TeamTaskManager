import type { AppNotification } from '../types';

type NotificationsModalProps = {
  open: boolean;
  onClose: () => void;
  notifications: AppNotification[];
  unreadCount: number;
  busy: boolean;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onOpenTask: (taskId: string) => void;
};

export default function NotificationsModal({
  open,
  onClose,
  notifications,
  unreadCount,
  busy,
  onMarkRead,
  onMarkAllRead,
  onOpenTask,
}: NotificationsModalProps) {
  if (!open) return null;

  return (
    <div className="ttm-modal-backdrop" onClick={onClose}>
      <div
        className="ttm-modal glass"
        role="dialog"
        aria-modal="true"
        aria-labelledby="notifications-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ttm-modal-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <h2 id="notifications-modal-title">Notifications</h2>
            {unreadCount > 0 ? <span className="ttm-badge">{unreadCount} unread</span> : null}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {unreadCount > 0 ? (
              <button
                type="button"
                className="ttm-inline-icon-btn"
                disabled={busy}
                onClick={onMarkAllRead}
              >
                Mark all read
              </button>
            ) : null}
            <button
              type="button"
              className="ttm-inline-icon-btn"
              aria-label="Close notifications"
              onClick={onClose}
            >
              ✕
            </button>
          </div>
        </div>

        <div className="ttm-notif-list">
          {notifications.length === 0 ? (
            <div className="gh-empty">You are all caught up. Updates, assignments, and comments will appear here.</div>
          ) : (
            notifications.map((notif) => (
              <button
                key={notif.id}
                type="button"
                className={`ttm-notif-item ${notif.read ? '' : 'is-unread'}`}
                onClick={() => {
                  if (!notif.read) onMarkRead(notif.id);
                  if (notif.taskId) {
                    onOpenTask(notif.taskId);
                    onClose();
                  }
                }}
              >
                <div className="ttm-notif-head">
                  <strong>{notif.title}</strong>
                  <span className="ttm-notif-time">
                    {notif.createdAt ? new Date(notif.createdAt).toLocaleString() : ''}
                  </span>
                </div>
                <p>{notif.body}</p>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
