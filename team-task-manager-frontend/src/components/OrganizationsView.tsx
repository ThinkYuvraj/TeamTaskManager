import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch, getErrorMessage } from '../frontend-api';
import { queryKeys } from '../lib/queryKeys';
import type { Organization, OrganizationStatus, UserOption } from '../types';

type OrganizationsViewProps = {
  userId?: string;
  organizations: Organization[];
  users: UserOption[];
  createOpen: boolean;
  onCloseCreate: () => void;
  onOpenCreate: () => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
};

type LeaderMode = 'none' | 'create' | 'existing';

export default function OrganizationsView({
  userId,
  organizations,
  users,
  createOpen,
  onCloseCreate,
  onOpenCreate,
  onSuccess,
  onError,
}: OrganizationsViewProps) {
  const queryClient = useQueryClient();

  const [createForm, setCreateForm] = useState({
    name: '',
    description: '',
    status: 'active' as OrganizationStatus,
    leaderMode: 'none' as LeaderMode,
    leaderId: '',
    leaderName: '',
    leaderEmail: '',
    leaderPassword: '',
  });

  const [editingOrg, setEditingOrg] = useState<Organization | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    description: '',
    status: 'active' as OrganizationStatus,
  });

  const [leaderOrg, setLeaderOrg] = useState<Organization | null>(null);
  const [assignLeaderMode, setAssignLeaderMode] = useState<'existing' | 'create'>('create');
  const [assignLeaderUserId, setAssignLeaderUserId] = useState('');
  const [newLeaderForm, setNewLeaderForm] = useState({ name: '', email: '', password: '' });

  const [deletingOrg, setDeletingOrg] = useState<Organization | null>(null);

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.organizations(userId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.users(userId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.groups(userId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.projects(userId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(userId) }),
    ]);
  };

  const createOrgMutation = useMutation({
    mutationFn: async () => {
      const payload: Record<string, unknown> = {
        name: createForm.name.trim(),
        description: createForm.description.trim() || undefined,
        status: createForm.status,
      };
      if (createForm.leaderMode === 'existing' && createForm.leaderId) {
        payload.leaderId = createForm.leaderId;
      } else if (createForm.leaderMode === 'create') {
        payload.createLeader = {
          name: createForm.leaderName.trim(),
          email: createForm.leaderEmail.trim(),
          password: createForm.leaderPassword,
        };
      }
      return apiFetch<{ organization: Organization }>('/api/organizations', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: async (res) => {
      await invalidateAll();
      setCreateForm({
        name: '',
        description: '',
        status: 'active',
        leaderMode: 'none',
        leaderId: '',
        leaderName: '',
        leaderEmail: '',
        leaderPassword: '',
      });
      onCloseCreate();
      onSuccess(`Organization created: ${res.organization.name}`);
    },
    onError: (e: unknown) => onError(getErrorMessage(e, 'Failed to create organization')),
  });

  const updateOrgMutation = useMutation({
    mutationFn: async () => {
      if (!editingOrg) throw new Error('No organization selected');
      return apiFetch<{ organization: Organization }>(`/api/organizations/${editingOrg.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editForm.name.trim(),
          description: editForm.description.trim() || null,
          status: editForm.status,
        }),
      });
    },
    onSuccess: async (res) => {
      await invalidateAll();
      setEditingOrg(null);
      onSuccess(`Updated organization: ${res.organization.name}`);
    },
    onError: (e: unknown) => onError(getErrorMessage(e, 'Failed to update organization')),
  });

  const assignLeaderMutation = useMutation({
    mutationFn: async () => {
      if (!leaderOrg) throw new Error('No organization selected');
      const payload =
        assignLeaderMode === 'existing'
          ? { userId: assignLeaderUserId }
          : {
              name: newLeaderForm.name.trim(),
              email: newLeaderForm.email.trim(),
              password: newLeaderForm.password,
            };
      return apiFetch<{ organization: Organization }>(`/api/organizations/${leaderOrg.id}/leader`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: async (res) => {
      await invalidateAll();
      setLeaderOrg(null);
      setAssignLeaderUserId('');
      setNewLeaderForm({ name: '', email: '', password: '' });
      onSuccess(`Assigned Team Leader for ${res.organization.name}`);
    },
    onError: (e: unknown) => onError(getErrorMessage(e, 'Failed to assign Team Leader')),
  });

  const unassignLeaderMutation = useMutation({
    mutationFn: async (org: Organization) =>
      apiFetch<{ organization: Organization }>(`/api/organizations/${org.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ leaderId: null }),
      }),
    onSuccess: async (res) => {
      await invalidateAll();
      onSuccess(`Removed Team Leader from ${res.organization.name}`);
    },
    onError: (e: unknown) => onError(getErrorMessage(e, 'Failed to unassign Team Leader')),
  });

  const deleteOrgMutation = useMutation({
    mutationFn: async (org: Organization) =>
      apiFetch<{ ok: boolean }>(`/api/organizations/${org.id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      const deletedName = deletingOrg?.name ?? 'organization';
      await invalidateAll();
      setDeletingOrg(null);
      onSuccess(`Deleted organization: ${deletedName}`);
    },
    onError: (e: unknown) => onError(getErrorMessage(e, 'Failed to delete organization')),
  });

  const eligibleLeaderUsers = users.filter((u) => u.role !== 'super_admin');
  const busy =
    createOrgMutation.isPending ||
    updateOrgMutation.isPending ||
    assignLeaderMutation.isPending ||
    unassignLeaderMutation.isPending ||
    deleteOrgMutation.isPending;

  const canSubmitCreate =
    createForm.name.trim().length >= 2 &&
    (createForm.leaderMode === 'none' ||
      (createForm.leaderMode === 'existing' && Boolean(createForm.leaderId)) ||
      (createForm.leaderMode === 'create' &&
        createForm.leaderName.trim().length >= 2 &&
        createForm.leaderEmail.includes('@') &&
        createForm.leaderPassword.length >= 6));

  return (
    <div aria-label="Organizations management">
      {organizations.length === 0 ? (
        <section className="gh-panel">
          <div className="gh-empty">
            <p>No organizations created yet. Create your first organization and assign a Team Leader (Admin).</p>
            <div style={{ marginTop: '12px' }}>
              <button type="button" className="gh-btn gh-btn-primary" onClick={onOpenCreate}>
                New organization
              </button>
            </div>
          </div>
        </section>
      ) : (
        <div className="ttm-org-grid">
          {organizations.map((org) => (
            <article key={org.id} className="ttm-org-card gh-panel">
              <div className="ttm-ticket-head">
                <div>
                  <h3 className="ttm-ticket-title">{org.name}</h3>
                  {org.description ? <p className="ttm-muted">{org.description}</p> : null}
                </div>
                <span className={`ttm-badge ${org.status === 'active' ? 'ttm-status-done' : 'ttm-priority-low'}`}>
                  {org.status === 'active' ? 'Active' : 'Inactive'}
                </span>
              </div>

              <div className="ttm-org-meta">
                <span className="ttm-badge">
                  Team Leader: {org.leaderName ? `${org.leaderName} (${org.leaderEmail})` : 'Unassigned'}
                </span>
                <span className="ttm-badge">{org.groupsCount} Groups</span>
                <span className="ttm-badge">{org.employeesCount} Members</span>
              </div>

              <div className="ttm-org-actions">
                <button
                  type="button"
                  className="gh-btn"
                  disabled={busy}
                  onClick={() => {
                    setEditingOrg(org);
                    setEditForm({
                      name: org.name,
                      description: org.description ?? '',
                      status: org.status,
                    });
                  }}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="gh-btn gh-btn-primary"
                  disabled={busy}
                  onClick={() => {
                    setLeaderOrg(org);
                    setAssignLeaderMode(org.leaderId ? 'existing' : 'create');
                    setAssignLeaderUserId(org.leaderId ?? '');
                    setNewLeaderForm({ name: '', email: '', password: '' });
                  }}
                >
                  {org.leaderId ? 'Change leader' : 'Assign leader'}
                </button>
                {org.leaderId ? (
                  <button
                    type="button"
                    className="gh-btn"
                    disabled={busy}
                    onClick={() => unassignLeaderMutation.mutate(org)}
                  >
                    Unassign leader
                  </button>
                ) : null}
                <button
                  type="button"
                  className="gh-btn gh-btn-danger"
                  disabled={busy}
                  onClick={() => setDeletingOrg(org)}
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {createOpen ? (
        <div className="ttm-modal-backdrop" onClick={onCloseCreate}>
          <div
            className="ttm-modal glass"
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-org-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ttm-modal-head">
              <h2 id="create-org-modal-title">New organization</h2>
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
                createOrgMutation.mutate();
              }}
            >
              <label htmlFor="org-create-name">Organization name</label>
              <input
                id="org-create-name"
                value={createForm.name}
                onChange={(e) => setCreateForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Acme Engineering"
                required
              />

              <label htmlFor="org-create-desc">Description</label>
              <textarea
                id="org-create-desc"
                rows={2}
                value={createForm.description}
                onChange={(e) => setCreateForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Optional organization summary"
              />

              <label htmlFor="org-create-status">Status</label>
              <select
                id="org-create-status"
                value={createForm.status}
                onChange={(e) =>
                  setCreateForm((f) => ({ ...f, status: e.target.value as OrganizationStatus }))
                }
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>

              <label htmlFor="org-leader-mode">Team Leader (Admin)</label>
              <select
                id="org-leader-mode"
                value={createForm.leaderMode}
                onChange={(e) =>
                  setCreateForm((f) => ({ ...f, leaderMode: e.target.value as LeaderMode }))
                }
              >
                <option value="none">Assign later</option>
                <option value="create">Create new Team Leader account</option>
                <option value="existing">Assign existing user as Team Leader</option>
              </select>

              {createForm.leaderMode === 'existing' ? (
                <>
                  <label htmlFor="org-existing-leader">Select user</label>
                  <select
                    id="org-existing-leader"
                    value={createForm.leaderId}
                    onChange={(e) => setCreateForm((f) => ({ ...f, leaderId: e.target.value }))}
                  >
                    <option value="">Choose user</option>
                    {eligibleLeaderUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.email})
                      </option>
                    ))}
                  </select>
                </>
              ) : null}

              {createForm.leaderMode === 'create' ? (
                <>
                  <label htmlFor="org-leader-name">Leader full name</label>
                  <input
                    id="org-leader-name"
                    value={createForm.leaderName}
                    onChange={(e) => setCreateForm((f) => ({ ...f, leaderName: e.target.value }))}
                    placeholder="Leader name"
                  />
                  <label htmlFor="org-leader-email">Leader email</label>
                  <input
                    id="org-leader-email"
                    type="email"
                    value={createForm.leaderEmail}
                    onChange={(e) => setCreateForm((f) => ({ ...f, leaderEmail: e.target.value }))}
                    placeholder="leader@company.com"
                  />
                  <label htmlFor="org-leader-password">Leader password (min 6 chars)</label>
                  <input
                    id="org-leader-password"
                    type="password"
                    value={createForm.leaderPassword}
                    onChange={(e) =>
                      setCreateForm((f) => ({ ...f, leaderPassword: e.target.value }))
                    }
                    placeholder="Temporary password"
                  />
                </>
              ) : null}

              <div className="ttm-modal-actions">
                <button type="button" className="gh-btn" onClick={onCloseCreate}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="gh-btn gh-btn-primary"
                  disabled={busy || !canSubmitCreate}
                >
                  {createOrgMutation.isPending ? 'Creating...' : 'Create organization'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {editingOrg ? (
        <div className="ttm-modal-backdrop" onClick={() => setEditingOrg(null)}>
          <div
            className="ttm-modal glass"
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-org-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ttm-modal-head">
              <h2 id="edit-org-modal-title">Edit organization</h2>
              <button
                type="button"
                className="ttm-inline-icon-btn"
                aria-label="Close"
                onClick={() => setEditingOrg(null)}
              >
                ✕
              </button>
            </div>
            <form
              className="gh-form"
              onSubmit={(e) => {
                e.preventDefault();
                updateOrgMutation.mutate();
              }}
            >
              <label htmlFor="org-edit-name">Organization name</label>
              <input
                id="org-edit-name"
                value={editForm.name}
                onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                required
              />
              <label htmlFor="org-edit-desc">Description</label>
              <textarea
                id="org-edit-desc"
                rows={2}
                value={editForm.description}
                onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
              />
              <label htmlFor="org-edit-status">Status</label>
              <select
                id="org-edit-status"
                value={editForm.status}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, status: e.target.value as OrganizationStatus }))
                }
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
              <div className="ttm-modal-actions">
                <button type="button" className="gh-btn" onClick={() => setEditingOrg(null)}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="gh-btn gh-btn-primary"
                  disabled={busy || editForm.name.trim().length < 2}
                >
                  Save changes
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {leaderOrg ? (
        <div className="ttm-modal-backdrop" onClick={() => setLeaderOrg(null)}>
          <div
            className="ttm-modal glass"
            role="dialog"
            aria-modal="true"
            aria-labelledby="assign-leader-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ttm-modal-head">
              <h2 id="assign-leader-modal-title">Team Leader for {leaderOrg.name}</h2>
              <button
                type="button"
                className="ttm-inline-icon-btn"
                aria-label="Close"
                onClick={() => setLeaderOrg(null)}
              >
                ✕
              </button>
            </div>
            <form
              className="gh-form"
              onSubmit={(e) => {
                e.preventDefault();
                assignLeaderMutation.mutate();
              }}
            >
              <label htmlFor="assign-leader-mode">Assignment method</label>
              <select
                id="assign-leader-mode"
                value={assignLeaderMode}
                onChange={(e) => setAssignLeaderMode(e.target.value as 'existing' | 'create')}
              >
                <option value="create">Create new Team Leader (Admin)</option>
                <option value="existing">Assign existing user</option>
              </select>

              {assignLeaderMode === 'existing' ? (
                <>
                  <label htmlFor="assign-leader-user">User</label>
                  <select
                    id="assign-leader-user"
                    value={assignLeaderUserId}
                    onChange={(e) => setAssignLeaderUserId(e.target.value)}
                  >
                    <option value="">Choose user</option>
                    {eligibleLeaderUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.email})
                      </option>
                    ))}
                  </select>
                </>
              ) : (
                <>
                  <label htmlFor="assign-new-leader-name">Full name</label>
                  <input
                    id="assign-new-leader-name"
                    value={newLeaderForm.name}
                    onChange={(e) => setNewLeaderForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Leader full name"
                  />
                  <label htmlFor="assign-new-leader-email">Email</label>
                  <input
                    id="assign-new-leader-email"
                    type="email"
                    value={newLeaderForm.email}
                    onChange={(e) => setNewLeaderForm((f) => ({ ...f, email: e.target.value }))}
                    placeholder="leader@company.com"
                  />
                  <label htmlFor="assign-new-leader-pw">Password (min 6 chars)</label>
                  <input
                    id="assign-new-leader-pw"
                    type="password"
                    value={newLeaderForm.password}
                    onChange={(e) =>
                      setNewLeaderForm((f) => ({ ...f, password: e.target.value }))
                    }
                    placeholder="Password"
                  />
                </>
              )}

              <div className="ttm-modal-actions">
                <button type="button" className="gh-btn" onClick={() => setLeaderOrg(null)}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="gh-btn gh-btn-primary"
                  disabled={
                    busy ||
                    (assignLeaderMode === 'existing'
                      ? !assignLeaderUserId
                      : newLeaderForm.name.trim().length < 2 ||
                        !newLeaderForm.email.includes('@') ||
                        newLeaderForm.password.length < 6)
                  }
                >
                  Save Team Leader
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {deletingOrg ? (
        <div className="ttm-modal-backdrop" onClick={() => setDeletingOrg(null)}>
          <div
            className="ttm-modal glass"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-org-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ttm-modal-head">
              <h2 id="delete-org-modal-title">Delete organization</h2>
              <button
                type="button"
                className="ttm-inline-icon-btn"
                aria-label="Close"
                onClick={() => setDeletingOrg(null)}
              >
                ✕
              </button>
            </div>
            <p>
              Delete <strong>{deletingOrg.name}</strong>? All department groups in this organization will be deleted and members will be unassigned.
            </p>
            <div className="ttm-modal-actions">
              <button type="button" className="gh-btn" onClick={() => setDeletingOrg(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="gh-btn gh-btn-danger"
                disabled={busy}
                onClick={() => deleteOrgMutation.mutate(deletingOrg)}
              >
                Delete organization
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
