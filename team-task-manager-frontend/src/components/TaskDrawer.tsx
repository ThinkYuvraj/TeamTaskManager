import { useState } from 'react';
import { apiFetch } from '../frontend-api';
import type { ProjectMember, Task, TaskPriority, TaskStatus } from '../types';

type TaskDrawerProps = {
  openTask: Task | null;
  onChangeTask: (task: Task) => void;
  onClose: () => void;
  canManageProject: boolean;
  isGlobalAdmin: boolean;
  currentUserId?: string;
  members: ProjectMember[];
  busy: boolean;
  runAction: (action: () => Promise<string>) => void;
  syncOpenTask: (updated: Task) => void;
};

function toDateInput(value?: string) {
  if (!value) return '';
  return value.slice(0, 10);
}

function toIsoDate(value: string) {
  if (!value) return null;
  return new Date(`${value}T12:00:00.000Z`).toISOString();
}

export default function TaskDrawer({
  openTask,
  onChangeTask,
  onClose,
  canManageProject,
  isGlobalAdmin,
  currentUserId,
  members,
  busy,
  runAction,
  syncOpenTask,
}: TaskDrawerProps) {
  const [newTagInput, setNewTagInput] = useState('');
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [newCommentBody, setNewCommentBody] = useState('');
  const [proofUrl, setProofUrl] = useState('');
  const [proofNote, setProofNote] = useState('');

  if (!openTask) return null;

  const proofReq = openTask.proofRequirement;
  const submittedProof = openTask.proofOfDone;

  const submitProof = () => {
    const url = proofUrl.trim();
    const note = proofNote.trim();
    if (!url && !note) return;
    runAction(async () => {
      const res = await apiFetch<{ task: Task }>(`/api/tasks/${openTask.id}/proof`, {
        method: 'POST',
        body: JSON.stringify({ url: url || undefined, note: note || undefined }),
      });
      syncOpenTask(res.task);
      setProofUrl('');
      setProofNote('');
      return 'Proof of done submitted';
    });
  };

  const addTag = () => {
    const trimmed = newTagInput.trim();
    if (!trimmed) return;
    const next = Array.from(new Set([...(openTask.tags ?? []), trimmed]));
    onChangeTask({ ...openTask, tags: next });
    setNewTagInput('');
  };

  const addSubtask = () => {
    const title = newSubtaskTitle.trim();
    if (!title) return;
    setNewSubtaskTitle('');
    runAction(async () => {
      const res = await apiFetch<{ task: Task }>(`/api/tasks/${openTask.id}/subtasks`, {
        method: 'POST',
        body: JSON.stringify({ title }),
      });
      syncOpenTask(res.task);
      return 'Checklist item added';
    });
  };

  const postComment = () => {
    const body = newCommentBody.trim();
    if (!body) return;
    setNewCommentBody('');
    runAction(async () => {
      const res = await apiFetch<{ task: Task }>(`/api/tasks/${openTask.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body }),
      });
      syncOpenTask(res.task);
      return 'Comment posted';
    });
  };

  return (
    <div className="kb-overlay" onClick={onClose}>
      <div
        className="kb-drawer glass"
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-drawer-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="kb-drawer-head">
          <h2 id="task-drawer-title">Task details</h2>
          <button
            className="ttm-inline-icon-btn"
            type="button"
            aria-label="Close"
            onClick={onClose}
          >
            Close
          </button>
        </div>

        <label htmlFor="drawer-task-title">Title</label>
        <input
          id="drawer-task-title"
          value={openTask.title}
          disabled={!canManageProject}
          onChange={(e) => onChangeTask({ ...openTask, title: e.target.value })}
        />

        <label htmlFor="drawer-task-desc">Description</label>
        <textarea
          id="drawer-task-desc"
          rows={3}
          value={openTask.description ?? ''}
          disabled={!canManageProject}
          onChange={(e) => onChangeTask({ ...openTask, description: e.target.value })}
        />

        <div className="kb-drawer-grid">
          <div>
            <label htmlFor="drawer-task-status">Status</label>
            <select
              id="drawer-task-status"
              value={openTask.status}
              onChange={(e) => onChangeTask({ ...openTask, status: e.target.value as TaskStatus })}
            >
              <option value="pending">To Do</option>
              <option value="in_progress">In Progress</option>
              <option value="completed">Done</option>
            </select>
          </div>
          <div>
            <label htmlFor="drawer-task-priority">Priority</label>
            <select
              id="drawer-task-priority"
              value={openTask.priority}
              disabled={!canManageProject}
              onChange={(e) => onChangeTask({ ...openTask, priority: e.target.value as TaskPriority })}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
          </div>
          <div>
            <label htmlFor="drawer-task-assignee">Assignee</label>
            <select
              id="drawer-task-assignee"
              value={openTask.assigneeId ?? ''}
              disabled={!canManageProject}
              onChange={(e) => onChangeTask({ ...openTask, assigneeId: e.target.value || undefined })}
            >
              <option value="">Unassigned</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name ?? m.email}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="drawer-task-due">Due date</label>
            <input
              id="drawer-task-due"
              type="date"
              value={toDateInput(openTask.dueDate)}
              disabled={!canManageProject}
              onChange={(e) => onChangeTask({ ...openTask, dueDate: e.target.value || undefined })}
            />
          </div>
        </div>

        <div className="kb-section">
          <div className="kb-section-head">
            <label>Tags</label>
          </div>
          <div className="kb-tags">
            {(openTask.tags ?? []).map((tag) => (
              <span key={tag} className="gh-tag">
                {tag}
                {canManageProject ? (
                  <button
                    type="button"
                    className="ttm-inline-icon-btn"
                    aria-label={`Remove tag ${tag}`}
                    onClick={() =>
                      onChangeTask({
                        ...openTask,
                        tags: (openTask.tags ?? []).filter((t) => t !== tag),
                      })
                    }
                  >
                    ×
                  </button>
                ) : null}
              </span>
            ))}
            {(openTask.tags ?? []).length === 0 ? <span className="ttm-muted">No tags yet</span> : null}
          </div>
          {canManageProject ? (
            <div className="kb-inline-add">
              <input
                value={newTagInput}
                placeholder="Add tag (e.g. frontend, bug)"
                onChange={(e) => setNewTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newTagInput.trim()) {
                    e.preventDefault();
                    addTag();
                  }
                }}
              />
              <button className="gh-btn" type="button" onClick={addTag}>
                Add
              </button>
            </div>
          ) : null}
        </div>

        <div className="kb-drawer-actions">
          <button
            className="gh-btn gh-btn-primary"
            disabled={busy || openTask.title.trim().length < 2}
            type="button"
            onClick={() =>
              runAction(async () => {
                const payload = canManageProject
                  ? {
                      title: openTask.title,
                      description: openTask.description,
                      status: openTask.status,
                      priority: openTask.priority,
                      tags: openTask.tags ?? [],
                      assigneeId: openTask.assigneeId || null,
                      dueDate: openTask.dueDate ? toIsoDate(toDateInput(openTask.dueDate)) : null,
                    }
                  : { status: openTask.status };
                const res = await apiFetch<{ task: Task }>(`/api/tasks/${openTask.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify(payload),
                });
                syncOpenTask(res.task);
                return 'Task updated';
              })
            }
          >
            Save changes
          </button>
          {canManageProject ? (
            <button
              className="gh-btn gh-btn-danger"
              disabled={busy}
              type="button"
              onClick={() =>
                runAction(async () => {
                  await apiFetch(`/api/tasks/${openTask.id}`, { method: 'DELETE' });
                  onClose();
                  return 'Task deleted';
                })
              }
            >
              Delete
            </button>
          ) : null}
        </div>

        <div className="kb-section">
          <div className="kb-section-head">
            <label>
              Checklist ({(openTask.subtasks ?? []).filter((s) => s.completed).length}/
              {(openTask.subtasks ?? []).length})
            </label>
          </div>
          <div className="kb-subtasks">
            {(openTask.subtasks ?? []).map((st) => (
              <div key={st.id} className="kb-subtask-row">
                <label className="kb-check">
                  <input
                    type="checkbox"
                    checked={st.completed}
                    disabled={busy}
                    onChange={() =>
                      runAction(async () => {
                        const res = await apiFetch<{ task: Task }>(
                          `/api/tasks/${openTask.id}/subtasks/${st.id}`,
                          {
                            method: 'PATCH',
                            body: JSON.stringify({ completed: !st.completed }),
                          }
                        );
                        syncOpenTask(res.task);
                        return st.completed ? 'Subtask reopened' : 'Subtask completed';
                      })
                    }
                  />
                  <span className={st.completed ? 'kb-done-text' : ''}>{st.title}</span>
                </label>
                <button
                  className="ttm-inline-icon-btn"
                  type="button"
                  aria-label={`Remove subtask ${st.title}`}
                  disabled={busy}
                  onClick={() =>
                    runAction(async () => {
                      const res = await apiFetch<{ task: Task }>(
                        `/api/tasks/${openTask.id}/subtasks/${st.id}`,
                        { method: 'DELETE' }
                      );
                      syncOpenTask(res.task);
                      return 'Subtask removed';
                    })
                  }
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <div className="kb-inline-add">
            <input
              value={newSubtaskTitle}
              placeholder="Add checklist item..."
              onChange={(e) => setNewSubtaskTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newSubtaskTitle.trim()) {
                  e.preventDefault();
                  addSubtask();
                }
              }}
            />
            <button
              className="gh-btn"
              type="button"
              disabled={busy || !newSubtaskTitle.trim()}
              onClick={addSubtask}
            >
              Add
            </button>
          </div>
        </div>

        <div className="kb-section">
          <div className="kb-section-head">
            <label>
              Proof of done{proofReq?.enabled ? ` · Required (${proofReq.label})` : ''}
            </label>
            {submittedProof ? (
              <span className="ttm-badge">Submitted</span>
            ) : proofReq?.enabled ? (
              <span className="gh-label gh-label-urgent">Required</span>
            ) : null}
          </div>
          {submittedProof ? (
            <div className="kb-proof-card">
              <strong>{submittedProof.label}</strong>
              {submittedProof.url ? (
                <a href={submittedProof.url} target="_blank" rel="noreferrer">
                  {submittedProof.url}
                </a>
              ) : null}
              {submittedProof.note ? <p>{submittedProof.note}</p> : null}
              <span className="ttm-muted">
                Submitted by {submittedProof.submittedByName || 'Member'}
                {submittedProof.submittedAt
                  ? ` · ${new Date(submittedProof.submittedAt).toLocaleString()}`
                  : ''}
              </span>
            </div>
          ) : (
            <div className="ttm-muted">
              {proofReq?.enabled
                ? `Submit ${proofReq.label} before marking this task Done.`
                : 'Attach optional evidence (PR link, invoice URL, or completion note).'}
            </div>
          )}
          <div className="kb-proof-form">
            <input
              type="url"
              value={proofUrl}
              placeholder={
                proofReq?.label ? `${proofReq.label} (https://...)` : 'Evidence URL (https://...)'
              }
              onChange={(e) => setProofUrl(e.target.value)}
            />
            <input
              type="text"
              value={proofNote}
              placeholder="Optional evidence note..."
              onChange={(e) => setProofNote(e.target.value)}
            />
            <button
              type="button"
              className="gh-btn"
              disabled={busy || (!proofUrl.trim() && !proofNote.trim())}
              onClick={submitProof}
            >
              {submittedProof ? 'Update proof' : 'Submit proof'}
            </button>
          </div>
        </div>

        <div className="kb-section">
          <div className="kb-section-head">
            <label>Comments ({(openTask.comments ?? []).length})</label>
          </div>
          <div className="kb-comments">
            {(openTask.comments ?? []).length === 0 ? (
              <div className="ttm-muted">No comments yet. Start a discussion below.</div>
            ) : (
              (openTask.comments ?? []).map((cm) => (
                <div key={cm.id} className="kb-comment">
                  <div className="kb-comment-head">
                    <strong>{cm.authorName}</strong>
                    <span>{cm.createdAt ? new Date(cm.createdAt).toLocaleString() : ''}</span>
                    {isGlobalAdmin || cm.authorId === currentUserId ? (
                      <button
                        className="ttm-inline-icon-btn"
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction(async () => {
                            const res = await apiFetch<{ task: Task }>(
                              `/api/tasks/${openTask.id}/comments/${cm.id}`,
                              { method: 'DELETE' }
                            );
                            syncOpenTask(res.task);
                            return 'Comment deleted';
                          })
                        }
                      >
                        Delete
                      </button>
                    ) : null}
                  </div>
                  <p>{cm.body}</p>
                </div>
              ))
            )}
          </div>
          <div className="kb-comment-compose">
            <textarea
              rows={2}
              value={newCommentBody}
              placeholder="Write a comment..."
              onChange={(e) => setNewCommentBody(e.target.value)}
            />
            <button
              className="gh-btn gh-btn-primary"
              type="button"
              disabled={busy || !newCommentBody.trim()}
              onClick={postComment}
            >
              Post comment
            </button>
          </div>
        </div>

        <div className="kb-section">
          <div className="kb-section-head">
            <label>Activity history ({(openTask.activity ?? []).length})</label>
          </div>
          <div className="kb-activity-list">
            {(openTask.activity ?? []).length === 0 ? (
              <div className="ttm-muted">No activity recorded yet.</div>
            ) : (
              (openTask.activity ?? []).map((act) => (
                <div key={act.id} className="kb-activity-item">
                  <span className="kb-activity-dot" aria-hidden="true" />
                  <div>
                    <p>{act.detail}</p>
                    <span>{act.createdAt ? new Date(act.createdAt).toLocaleString() : ''}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
