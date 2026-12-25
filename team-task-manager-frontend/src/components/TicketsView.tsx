import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { User } from '../auth/AuthContext';
import { apiFetch, getErrorMessage } from '../frontend-api';
import { queryKeys } from '../lib/queryKeys';
import type {
  Group,
  Organization,
  Role,
  Ticket,
  TicketCategory,
  TicketPriority,
  TicketStatus,
  TicketTargetLevel,
  UserOption,
} from '../types';

type TicketsViewProps = {
  user: User | null;
  activeRole: Role;
  tickets: Ticket[];
  organizations: Organization[];
  groups: Group[];
  users: UserOption[];
  createOpen: boolean;
  onCloseCreate: () => void;
  onOpenCreate: () => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
};

function formatLabel(value: string) {
  return value.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function TicketsView({
  user,
  activeRole,
  tickets,
  organizations,
  groups,
  users,
  createOpen,
  onCloseCreate,
  onOpenCreate,
  onSuccess,
  onError,
}: TicketsViewProps) {
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | TicketStatus>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TicketPriority>('all');
  const [targetFilter, setTargetFilter] = useState<'all' | TicketTargetLevel>('all');

  const defaultTarget: TicketTargetLevel =
    activeRole === 'employee' ? 'admin' : activeRole === 'admin' ? 'super_admin' : 'admin';

  const [createForm, setCreateForm] = useState({
    title: '',
    description: '',
    category: 'bug' as TicketCategory,
    priority: 'medium' as TicketPriority,
    targetLevel: defaultTarget as TicketTargetLevel,
    organizationId: '',
    groupId: '',
    assignedTo: '',
  });

  const [activeTicket, setActiveTicket] = useState<Ticket | null>(null);
  const [commentBody, setCommentBody] = useState('');

  const invalidateTickets = async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.tickets(user?.id) });
  };

  const createTicketMutation = useMutation({
    mutationFn: async () =>
      apiFetch<{ ticket: Ticket }>('/api/tickets', {
        method: 'POST',
        body: JSON.stringify({
          title: createForm.title.trim(),
          description: createForm.description.trim(),
          category: createForm.category,
          priority: createForm.priority,
          targetLevel: createForm.targetLevel,
          ...(activeRole === 'super_admin' && createForm.organizationId
            ? { organizationId: createForm.organizationId }
            : {}),
          ...(activeRole !== 'employee' && createForm.groupId
            ? { groupId: createForm.groupId }
            : {}),
          ...(createForm.assignedTo ? { assignedTo: createForm.assignedTo } : {}),
        }),
      }),
    onSuccess: async (res) => {
      await invalidateTickets();
      setCreateForm({
        title: '',
        description: '',
        category: 'bug',
        priority: 'medium',
        targetLevel: defaultTarget,
        organizationId: '',
        groupId: '',
        assignedTo: '',
      });
      onCloseCreate();
      onSuccess(`Ticket raised: ${res.ticket.ticketNumber}`);
    },
    onError: (e: unknown) => onError(getErrorMessage(e, 'Failed to raise ticket')),
  });

  const updateTicketMutation = useMutation({
    mutationFn: async ({
      ticketId,
      payload,
    }: {
      ticketId: string;
      payload: Record<string, unknown>;
    }) =>
      apiFetch<{ ticket: Ticket }>(`/api/tickets/${ticketId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: async (res) => {
      await invalidateTickets();
      setActiveTicket(res.ticket);
      onSuccess(`Ticket updated: ${res.ticket.ticketNumber}`);
    },
    onError: (e: unknown) => onError(getErrorMessage(e, 'Failed to update ticket')),
  });

  const commentMutation = useMutation({
    mutationFn: async ({ ticketId, body }: { ticketId: string; body: string }) =>
      apiFetch<{ ticket: Ticket }>(`/api/tickets/${ticketId}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body }),
      }),
    onSuccess: async (res) => {
      await invalidateTickets();
      setActiveTicket(res.ticket);
      setCommentBody('');
      onSuccess('Comment posted');
    },
    onError: (e: unknown) => onError(getErrorMessage(e, 'Failed to post comment')),
  });

  const deleteTicketMutation = useMutation({
    mutationFn: async (ticketId: string) =>
      apiFetch<{ ok: boolean }>(`/api/tickets/${ticketId}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await invalidateTickets();
      setActiveTicket(null);
      onSuccess('Ticket deleted');
    },
    onError: (e: unknown) => onError(getErrorMessage(e, 'Failed to delete ticket')),
  });

  const filteredTickets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      const matchesSearch =
        !q ||
        [t.ticketNumber, t.title, t.description, t.createdByName, t.organizationName, t.groupName]
          .filter(Boolean)
          .some((val) => val!.toLowerCase().includes(q));
      const matchesStatus = statusFilter === 'all' || t.status === statusFilter;
      const matchesPriority = priorityFilter === 'all' || t.priority === priorityFilter;
      const matchesTarget = targetFilter === 'all' || t.targetLevel === targetFilter;
      return matchesSearch && matchesStatus && matchesPriority && matchesTarget;
    });
  }, [tickets, search, statusFilter, priorityFilter, targetFilter]);

  const busy =
    createTicketMutation.isPending ||
    updateTicketMutation.isPending ||
    commentMutation.isPending ||
    deleteTicketMutation.isPending;

  const canDeleteActive =
    activeTicket &&
    (activeRole === 'super_admin' ||
      activeRole === 'admin' ||
      (activeTicket.createdBy === user?.id && activeTicket.status === 'open'));

  const availableGroupsForCreate =
    activeRole === 'super_admin' && createForm.organizationId
      ? groups.filter((g) => g.organizationId === createForm.organizationId)
      : groups;

  return (
    <section className="gh-panel" aria-label="Support and escalation tickets">
      <div className="ttm-tickets-toolbar">
        <div className="ttm-tickets-filters">
          <input
            aria-label="Search tickets"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by ticket #, title, or description"
          />
          <select
            aria-label="Filter by ticket status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | TicketStatus)}
          >
            <option value="all">All statuses</option>
            <option value="open">Open</option>
            <option value="in_progress">In Progress</option>
            <option value="resolved">Resolved</option>
            <option value="closed">Closed</option>
          </select>
          <select
            aria-label="Filter by ticket priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as 'all' | TicketPriority)}
          >
            <option value="all">All priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <select
            aria-label="Filter by target level"
            value={targetFilter}
            onChange={(e) => setTargetFilter(e.target.value as 'all' | TicketTargetLevel)}
          >
            <option value="all">All levels</option>
            <option value="super_admin">Super Admin</option>
            <option value="admin">Admin</option>
            <option value="employee">Employee</option>
          </select>
        </div>
      </div>

      {filteredTickets.length === 0 ? (
        <div className="ttm-tickets-empty">
          <p>No tickets match your current filters.</p>
          <div style={{ marginTop: '12px' }}>
            <button type="button" className="gh-btn gh-btn-primary" onClick={onOpenCreate}>
              Raise ticket
            </button>
          </div>
        </div>
      ) : (
        <div className="ttm-ticket-list">
          {filteredTickets.map((ticket) => (
            <button
              key={ticket.id}
              type="button"
              className="ttm-ticket-card"
              onClick={() => setActiveTicket(ticket)}
            >
              <div className="ttm-ticket-head">
                <div>
                  <div className="ttm-ticket-title">
                    {ticket.ticketNumber} · {ticket.title}
                  </div>
                </div>
                <div className="ttm-org-meta">
                  <span className={`ttm-badge ttm-status-${ticket.status}`}>
                    {formatLabel(ticket.status)}
                  </span>
                  <span className={`ttm-badge ttm-priority-${ticket.priority}`}>
                    {formatLabel(ticket.priority)}
                  </span>
                </div>
              </div>
              <div className="ttm-ticket-meta">
                <span>Target: {formatLabel(ticket.targetLevel)}</span>
                <span>Category: {formatLabel(ticket.category)}</span>
                {ticket.organizationName ? <span>Org: {ticket.organizationName}</span> : null}
                {ticket.groupName ? <span>Group: {ticket.groupName}</span> : null}
                <span>By: {ticket.createdByName || 'User'}</span>
                {ticket.assignedToName ? <span>Assignee: {ticket.assignedToName}</span> : null}
                <span>{ticket.comments.length} comments</span>
              </div>
            </button>
          ))}
        </div>
      )}

      {createOpen ? (
        <div className="ttm-modal-backdrop" onClick={onCloseCreate}>
          <div
            className="ttm-modal glass"
            role="dialog"
            aria-modal="true"
            aria-labelledby="raise-ticket-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ttm-modal-head">
              <h2 id="raise-ticket-modal-title">Raise ticket</h2>
              <button
                type="button"
                className="ttm-inline-icon-btn"
                aria-label="Close"
                onClick={onCloseCreate}
              >
                ✕
              </button>
            </div>
            <form
              className="gh-form"
              onSubmit={(e) => {
                e.preventDefault();
                createTicketMutation.mutate();
              }}
            >
              <label htmlFor="ticket-create-title">Title</label>
              <input
                id="ticket-create-title"
                value={createForm.title}
                onChange={(e) => setCreateForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="Brief summary of the issue or request"
                required
              />

              <label htmlFor="ticket-create-desc">Description</label>
              <textarea
                id="ticket-create-desc"
                rows={3}
                value={createForm.description}
                onChange={(e) => setCreateForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Provide full details, steps, or blockers"
                required
              />

              <div className="gh-composer-pair">
                <div>
                  <label htmlFor="ticket-create-category">Category</label>
                  <select
                    id="ticket-create-category"
                    value={createForm.category}
                    onChange={(e) =>
                      setCreateForm((f) => ({ ...f, category: e.target.value as TicketCategory }))
                    }
                  >
                    <option value="bug">Bug</option>
                    <option value="access">Access</option>
                    <option value="blocker">Blocker</option>
                    <option value="hardware">Hardware</option>
                    <option value="hr">HR</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="ticket-create-priority">Priority</label>
                  <select
                    id="ticket-create-priority"
                    value={createForm.priority}
                    onChange={(e) =>
                      setCreateForm((f) => ({ ...f, priority: e.target.value as TicketPriority }))
                    }
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
              </div>

              <div className="gh-composer-pair">
                <div>
                  <label htmlFor="ticket-create-target">Target escalation level</label>
                  <select
                    id="ticket-create-target"
                    value={createForm.targetLevel}
                    onChange={(e) =>
                      setCreateForm((f) => ({
                        ...f,
                        targetLevel: e.target.value as TicketTargetLevel,
                      }))
                    }
                  >
                    {activeRole !== 'employee' ? (
                      <option value="employee">Employee</option>
                    ) : null}
                    <option value="admin">Admin (Team Leader)</option>
                    <option value="super_admin">Super Admin</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="ticket-create-assignee">Assignee (optional)</label>
                  <select
                    id="ticket-create-assignee"
                    value={createForm.assignedTo}
                    onChange={(e) =>
                      setCreateForm((f) => ({ ...f, assignedTo: e.target.value }))
                    }
                  >
                    <option value="">Auto / Unassigned</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({formatLabel(u.role)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {activeRole === 'super_admin' && organizations.length > 0 ? (
                <div className="gh-composer-pair">
                  <div>
                    <label htmlFor="ticket-create-org">Organization (optional)</label>
                    <select
                      id="ticket-create-org"
                      value={createForm.organizationId}
                      onChange={(e) =>
                        setCreateForm((f) => ({
                          ...f,
                          organizationId: e.target.value,
                          groupId: '',
                        }))
                      }
                    >
                      <option value="">Global / Unscoped</option>
                      {organizations.map((org) => (
                        <option key={org.id} value={org.id}>
                          {org.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="ticket-create-group">Group (optional)</label>
                    <select
                      id="ticket-create-group"
                      value={createForm.groupId}
                      onChange={(e) =>
                        setCreateForm((f) => ({ ...f, groupId: e.target.value }))
                      }
                    >
                      <option value="">None</option>
                      {availableGroupsForCreate.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ) : null}

              <div className="ttm-modal-actions">
                <button type="button" className="gh-btn" onClick={onCloseCreate}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="gh-btn gh-btn-primary"
                  disabled={
                    busy ||
                    createForm.title.trim().length < 2 ||
                    createForm.description.trim().length < 2
                  }
                >
                  {createTicketMutation.isPending ? 'Submitting...' : 'Submit ticket'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {activeTicket ? (
        <div className="kb-overlay" onClick={() => setActiveTicket(null)}>
          <div
            className="kb-drawer glass"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ticket-drawer-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="kb-drawer-head">
              <h2 id="ticket-drawer-title">{activeTicket.ticketNumber}</h2>
              <button
                type="button"
                className="ttm-inline-icon-btn"
                aria-label="Close"
                onClick={() => setActiveTicket(null)}
              >
                Close
              </button>
            </div>

            <div className="ttm-org-meta" style={{ marginBottom: '12px' }}>
              <span className={`ttm-badge ttm-status-${activeTicket.status}`}>
                {formatLabel(activeTicket.status)}
              </span>
              <span className={`ttm-badge ttm-priority-${activeTicket.priority}`}>
                {formatLabel(activeTicket.priority)}
              </span>
              <span className="ttm-badge">{formatLabel(activeTicket.category)}</span>
              {activeTicket.organizationName ? (
                <span className="ttm-badge">{activeTicket.organizationName}</span>
              ) : null}
              {activeTicket.groupName ? (
                <span className="ttm-badge">{activeTicket.groupName}</span>
              ) : null}
            </div>

            <label htmlFor="ticket-detail-title">Title</label>
            <input
              id="ticket-detail-title"
              value={activeTicket.title}
              disabled={activeRole === 'employee' && (activeTicket.createdBy !== user?.id || activeTicket.status !== 'open')}
              onChange={(e) => setActiveTicket({ ...activeTicket, title: e.target.value })}
            />

            <label htmlFor="ticket-detail-desc">Description</label>
            <textarea
              id="ticket-detail-desc"
              rows={3}
              value={activeTicket.description}
              disabled={activeRole === 'employee' && (activeTicket.createdBy !== user?.id || activeTicket.status !== 'open')}
              onChange={(e) => setActiveTicket({ ...activeTicket, description: e.target.value })}
            />

            <div className="kb-drawer-grid">
              <div>
                <label htmlFor="ticket-detail-status">Status</label>
                <select
                  id="ticket-detail-status"
                  value={activeTicket.status}
                  onChange={(e) =>
                    setActiveTicket({ ...activeTicket, status: e.target.value as TicketStatus })
                  }
                >
                  <option value="open">Open</option>
                  <option value="in_progress">In Progress</option>
                  <option value="resolved">Resolved</option>
                  <option value="closed">Closed</option>
                </select>
              </div>
              <div>
                <label htmlFor="ticket-detail-priority">Priority</label>
                <select
                  id="ticket-detail-priority"
                  value={activeTicket.priority}
                  disabled={activeRole === 'employee' && (activeTicket.createdBy !== user?.id || activeTicket.status !== 'open')}
                  onChange={(e) =>
                    setActiveTicket({ ...activeTicket, priority: e.target.value as TicketPriority })
                  }
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
              <div>
                <label htmlFor="ticket-detail-target">Target level</label>
                <select
                  id="ticket-detail-target"
                  value={activeTicket.targetLevel}
                  disabled={activeRole === 'employee' && activeTicket.createdBy !== user?.id}
                  onChange={(e) =>
                    setActiveTicket({
                      ...activeTicket,
                      targetLevel: e.target.value as TicketTargetLevel,
                    })
                  }
                >
                  {activeRole !== 'employee' ? (
                    <option value="employee">Employee</option>
                  ) : null}
                  <option value="admin">Admin</option>
                  <option value="super_admin">Super Admin</option>
                </select>
              </div>
              <div>
                <label htmlFor="ticket-detail-assignee">Assignee</label>
                <select
                  id="ticket-detail-assignee"
                  value={activeTicket.assignedTo ?? ''}
                  disabled={activeRole === 'employee' && activeTicket.createdBy !== user?.id}
                  onChange={(e) =>
                    setActiveTicket({ ...activeTicket, assignedTo: e.target.value || null })
                  }
                >
                  <option value="">Unassigned</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({formatLabel(u.role)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="kb-drawer-actions">
              <button
                type="button"
                className="gh-btn gh-btn-primary"
                disabled={busy}
                onClick={() => {
                  const isEmpRestricted =
                    activeRole === 'employee' &&
                    (activeTicket.createdBy !== user?.id || activeTicket.status !== 'open');
                  const payload: Record<string, unknown> = {
                    status: activeTicket.status,
                  };
                  if (!isEmpRestricted) {
                    payload.title = activeTicket.title.trim();
                    payload.description = activeTicket.description.trim();
                    payload.priority = activeTicket.priority;
                  }
                  if (activeRole !== 'employee' || activeTicket.createdBy === user?.id) {
                    payload.targetLevel = activeTicket.targetLevel;
                    payload.assignedTo = activeTicket.assignedTo || null;
                  }
                  updateTicketMutation.mutate({ ticketId: activeTicket.id, payload });
                }}
              >
                Save ticket
              </button>

              {activeTicket.targetLevel !== 'super_admin' &&
              (activeRole !== 'employee' || activeTicket.createdBy === user?.id) ? (
                <button
                  type="button"
                  className="gh-btn"
                  disabled={busy}
                  onClick={() =>
                    updateTicketMutation.mutate({
                      ticketId: activeTicket.id,
                      payload: { targetLevel: 'super_admin' },
                    })
                  }
                >
                  Escalate to Super Admin
                </button>
              ) : null}

              {canDeleteActive ? (
                <button
                  type="button"
                  className="gh-btn gh-btn-danger"
                  disabled={busy}
                  onClick={() => deleteTicketMutation.mutate(activeTicket.id)}
                >
                  Delete
                </button>
              ) : null}
            </div>

            <div className="kb-section">
              <div className="kb-section-head">
                <label>Comments ({activeTicket.comments.length})</label>
              </div>
              <div className="kb-comments">
                {activeTicket.comments.length === 0 ? (
                  <div className="ttm-muted">No comments yet.</div>
                ) : (
                  activeTicket.comments.map((cm, idx) => (
                    <div key={cm.id ?? idx} className="kb-comment">
                      <div className="kb-comment-head">
                        <strong>{cm.authorName}</strong>
                        <span>
                          {formatLabel(cm.authorRole)}
                          {cm.createdAt ? ` · ${new Date(cm.createdAt).toLocaleString()}` : ''}
                        </span>
                      </div>
                      <p>{cm.body}</p>
                    </div>
                  ))
                )}
              </div>
              <div className="kb-comment-compose">
                <textarea
                  rows={2}
                  value={commentBody}
                  placeholder="Write an update or reply..."
                  onChange={(e) => setCommentBody(e.target.value)}
                />
                <button
                  type="button"
                  className="gh-btn gh-btn-primary"
                  disabled={busy || !commentBody.trim()}
                  onClick={() =>
                    commentMutation.mutate({
                      ticketId: activeTicket.id,
                      body: commentBody.trim(),
                    })
                  }
                >
                  Post comment
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
