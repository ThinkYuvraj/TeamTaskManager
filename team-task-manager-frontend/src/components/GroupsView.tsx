import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { User } from '../auth/AuthContext';
import { apiFetch, getErrorMessage } from '../frontend-api';
import { queryKeys } from '../lib/queryKeys';
import type { Group, Organization, Role, UserOption } from '../types';

type GroupsViewProps = {
  user: User | null;
  activeRole: Role;
  groups: Group[];
  organizations: Organization[];
  users: UserOption[];
  createOpen: boolean;
  onCloseCreate: () => void;
  onOpenCreate: () => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
};

export default function GroupsView({
  user,
  activeRole,
  groups,
  organizations,
  users,
  createOpen,
  onCloseCreate,
  onOpenCreate,
  onSuccess,
  onError,
}: GroupsViewProps) {
  const queryClient = useQueryClient();
  const isSuperAdmin = activeRole === 'super_admin';
  const canManageGroups = activeRole === 'super_admin' || activeRole === 'admin';

  const [orgFilter, setOrgFilter] = useState('');
  const [createForm, setCreateForm] = useState({
    name: '',
    description: '',
    organizationId: '',
    proofEnabled: false,
    proofLabel: 'PR link',
    proofType: 'any' as 'url' | 'note' | 'any',
  });

  const [editingGroup, setEditingGroup] = useState<Group | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    description: '',
    proofEnabled: false,
    proofLabel: 'PR link',
    proofType: 'any' as 'url' | 'note' | 'any',
  });

  const [deletingGroup, setDeletingGroup] = useState<Group | null>(null);

  const [onboardGroup, setOnboardGroup] = useState<Group | null>(null);
  const [onboardMode, setOnboardMode] = useState<'create' | 'existing'>('create');
  const [onboardForm, setOnboardForm] = useState({
    name: '',
    email: '',
    password: '',
    jobTitle: '',
    existingUserId: '',
  });

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.groups(user?.id) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.users(user?.id) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.organizations(user?.id) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.projects(user?.id) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(user?.id) }),
    ]);
  };

  const createGroupMutation = useMutation({
    mutationFn: async () => {
      const resolvedOrgId = isSuperAdmin
        ? createForm.organizationId || organizations[0]?.id
        : user?.organizationId ?? undefined;
      return apiFetch<{ group: Group }>('/api/groups', {
        method: 'POST',
        body: JSON.stringify({
          name: createForm.name.trim(),
          description: createForm.description.trim() || undefined,
          ...(resolvedOrgId ? { organizationId: resolvedOrgId } : {}),
          proofRequirement: {
            enabled: createForm.proofEnabled,
            label: createForm.proofLabel.trim() || 'Evidence link or note',
            type: createForm.proofType,
          },
        }),
      });
    },
    onSuccess: async (res) => {
      await invalidateAll();
      setCreateForm({
        name: '',
        description: '',
        organizationId: '',
        proofEnabled: false,
        proofLabel: 'PR link',
        proofType: 'any',
      });
      onCloseCreate();
      onSuccess(`Department group created: ${res.group.name}`);
    },
    onError: (e: unknown) => onError(getErrorMessage(e, 'Failed to create group')),
  });

  const updateGroupMutation = useMutation({
    mutationFn: async () => {
      if (!editingGroup) throw new Error('No group selected');
      return apiFetch<{ group: Group }>(`/api/groups/${editingGroup.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editForm.name.trim(),
          description: editForm.description.trim() || null,
          proofRequirement: {
            enabled: editForm.proofEnabled,
            label: editForm.proofLabel.trim() || 'Evidence link or note',
            type: editForm.proofType,
          },
        }),
      });
    },
    onSuccess: async (res) => {
      await invalidateAll();
      setEditingGroup(null);
      onSuccess(`Updated group: ${res.group.name}`);
    },
    onError: (e: unknown) => onError(getErrorMessage(e, 'Failed to update group')),
  });

  const deleteGroupMutation = useMutation({
    mutationFn: async (group: Group) =>
      apiFetch<{ ok: boolean }>(`/api/groups/${group.id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      const deletedName = deletingGroup?.name ?? 'group';
      await invalidateAll();
      setDeletingGroup(null);
      onSuccess(`Deleted group: ${deletedName}`);
    },
    onError: (e: unknown) => onError(getErrorMessage(e, 'Failed to delete group')),
  });

  const onboardMutation = useMutation({
    mutationFn: async () => {
      if (!onboardGroup) throw new Error('No group selected');
      const payload =
        onboardMode === 'existing'
          ? {
              existingUserId: onboardForm.existingUserId,
              ...(onboardForm.jobTitle.trim() ? { jobTitle: onboardForm.jobTitle.trim() } : {}),
            }
          : {
              name: onboardForm.name.trim(),
              email: onboardForm.email.trim(),
              password: onboardForm.password,
              ...(onboardForm.jobTitle.trim() ? { jobTitle: onboardForm.jobTitle.trim() } : {}),
            };
      return apiFetch<{ employee: UserOption; group: Group }>(
        `/api/groups/${onboardGroup.id}/employees`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
    },
    onSuccess: async (res) => {
      await invalidateAll();
      setOnboardGroup(null);
      setOnboardForm({ name: '', email: '', password: '', jobTitle: '', existingUserId: '' });
      onSuccess(`Onboarded ${res.employee.name} into ${res.group.name}`);
    },
    onError: (e: unknown) => onError(getErrorMessage(e, 'Failed to onboard employee')),
  });

  const removeEmployeeMutation = useMutation({
    mutationFn: async ({ groupId, employeeId }: { groupId: string; employeeId: string }) =>
      apiFetch<{ ok: boolean }>(`/api/groups/${groupId}/employees/${employeeId}`, {
        method: 'DELETE',
      }),
    onSuccess: async () => {
      await invalidateAll();
      onSuccess('Employee removed from group');
    },
    onError: (e: unknown) => onError(getErrorMessage(e, 'Failed to remove employee from group')),
  });

  const visibleGroups =
    isSuperAdmin && orgFilter ? groups.filter((g) => g.organizationId === orgFilter) : groups;

  const busy =
    createGroupMutation.isPending ||
    updateGroupMutation.isPending ||
    deleteGroupMutation.isPending ||
    onboardMutation.isPending ||
    removeEmployeeMutation.isPending;

  if (!canManageGroups) {
    return (
      <section className="gh-panel" aria-label="My department group">
        <div className="gh-panel-head">
          <h2>My Department &amp; Organization</h2>
          <span>{user?.organizationName ?? 'Unassigned'}</span>
        </div>

        <div className="ttm-org-meta" style={{ marginBottom: '16px' }}>
          <span className="ttm-badge">
            Organization: {user?.organizationName || 'Not assigned yet'}
          </span>
          <span className="ttm-badge">
            Department Group: {user?.groupName || groups[0]?.name || 'Not assigned yet'}
          </span>
          {user?.jobTitle ? <span className="ttm-badge">{user.jobTitle}</span> : null}
        </div>

        {groups.length === 0 ? (
          <div className="gh-empty">
            You are not assigned to a department group yet. Contact your Team Leader (Admin) if you need group access.
          </div>
        ) : (
          <div className="ttm-group-grid">
            {groups.map((group) => (
              <article key={group.id} className="ttm-group-card gh-panel">
                <div className="ttm-ticket-head">
                  <div>
                    <h3 className="ttm-ticket-title">{group.name}</h3>
                    {group.description ? <p className="ttm-muted">{group.description}</p> : null}
                  </div>
                  <span className="ttm-badge">{group.employeesCount} members</span>
                </div>
                <div className="gh-member-list">
                  {group.employees.map((emp) => (
                    <div key={emp.id} className="gh-member">
                      <div className="gh-avatar">
                        {emp.name.slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <strong>{emp.name}</strong>
                        <span>{emp.email}</span>
                        {emp.jobTitle ? <small>{emp.jobTitle}</small> : null}
                      </div>
                      <span className="ttm-badge">{emp.id === user?.id ? 'You' : 'Teammate'}</span>
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    );
  }

  const eligibleExistingEmployees = onboardGroup
    ? users.filter(
        (u) =>
          u.role === 'employee' &&
          (!u.organizationId || u.organizationId === onboardGroup.organizationId) &&
          u.groupId !== onboardGroup.id
      )
    : [];

  return (
    <div aria-label="Department groups management">
      {isSuperAdmin && organizations.length > 0 ? (
        <div className="gh-task-toolbar" style={{ gridTemplateColumns: 'minmax(200px, 320px) 1fr' }}>
          <select
            aria-label="Filter groups by organization"
            value={orgFilter}
            onChange={(e) => setOrgFilter(e.target.value)}
          >
            <option value="">All organizations</option>
            {organizations.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {activeRole === 'admin' && !user?.organizationId ? (
        <section className="gh-panel">
          <div className="gh-empty">
            Your Admin account is not assigned to an organization yet. Ask a Super Admin to assign you as an organization Team Leader first.
          </div>
        </section>
      ) : visibleGroups.length === 0 ? (
        <section className="gh-panel">
          <div className="gh-empty">
            <p>No department groups yet. Create groups like Tech, Product, or HR to onboard employees.</p>
            <div style={{ marginTop: '12px' }}>
              <button type="button" className="gh-btn gh-btn-primary" onClick={onOpenCreate}>
                New group
              </button>
            </div>
          </div>
        </section>
      ) : (
        <div className="ttm-group-grid">
          {visibleGroups.map((group) => (
            <article key={group.id} className="ttm-group-card gh-panel">
              <div className="ttm-ticket-head">
                <div>
                  <h3 className="ttm-ticket-title">{group.name}</h3>
                  {group.description ? <p className="ttm-muted">{group.description}</p> : null}
                </div>
                <span className="ttm-badge">{group.employeesCount} Employees</span>
              </div>

              <div className="ttm-group-meta">
                {group.organizationName ? (
                  <span className="ttm-badge">{group.organizationName}</span>
                ) : null}
                {group.proofRequirement?.enabled ? (
                  <span className="ttm-badge">Proof: {group.proofRequirement.label}</span>
                ) : null}
              </div>

              <div className="gh-member-list">
                {group.employees.length === 0 ? (
                  <div className="gh-empty">No employees onboarded in {group.name} yet.</div>
                ) : (
                  group.employees.map((emp) => (
                    <div
                      key={emp.id}
                      className="gh-member"
                      style={{ gridTemplateColumns: '42px minmax(0, 1fr) auto' }}
                    >
                      <div className="gh-avatar">
                        {emp.name.slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <strong>{emp.name}</strong>
                        <span>{emp.email}</span>
                        {emp.jobTitle ? <small>{emp.jobTitle}</small> : null}
                      </div>
                      <button
                        type="button"
                        className="gh-link-danger"
                        disabled={busy}
                        onClick={() =>
                          removeEmployeeMutation.mutate({
                            groupId: group.id,
                            employeeId: emp.id,
                          })
                        }
                      >
                        Remove
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="ttm-group-actions">
                <button
                  type="button"
                  className="gh-btn gh-btn-primary"
                  disabled={busy}
                  onClick={() => {
                    setOnboardGroup(group);
                    setOnboardMode('create');
                    setOnboardForm({
                      name: '',
                      email: '',
                      password: '',
                      jobTitle: '',
                      existingUserId: '',
                    });
                  }}
                >
                  Onboard employee
                </button>
                <button
                  type="button"
                  className="gh-btn"
                  disabled={busy}
                  onClick={() => {
                    setEditingGroup(group);
                    setEditForm({
                      name: group.name,
                      description: group.description ?? '',
                      proofEnabled: Boolean(group.proofRequirement?.enabled),
                      proofLabel: group.proofRequirement?.label || 'PR link',
                      proofType: group.proofRequirement?.type || 'any',
                    });
                  }}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="gh-btn gh-btn-danger"
                  disabled={busy}
                  onClick={() => setDeletingGroup(group)}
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
            aria-labelledby="create-group-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ttm-modal-head">
              <h2 id="create-group-modal-title">New department group</h2>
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
                createGroupMutation.mutate();
              }}
            >
              {isSuperAdmin ? (
                <>
                  <label htmlFor="group-create-org">Organization</label>
                  <select
                    id="group-create-org"
                    value={createForm.organizationId || organizations[0]?.id || ''}
                    onChange={(e) =>
                      setCreateForm((f) => ({ ...f, organizationId: e.target.value }))
                    }
                    required
                  >
                    <option value="">Select organization</option>
                    {organizations.map((org) => (
                      <option key={org.id} value={org.id}>
                        {org.name}
                      </option>
                    ))}
                  </select>
                </>
              ) : null}

              <label htmlFor="group-create-name">Department name</label>
              <input
                id="group-create-name"
                value={createForm.name}
                onChange={(e) => setCreateForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Tech, Product, HR"
                required
              />

              <label htmlFor="group-create-desc">Description</label>
              <textarea
                id="group-create-desc"
                rows={2}
                value={createForm.description}
                onChange={(e) => setCreateForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Department responsibilities"
              />

              <label className="kb-check" style={{ marginTop: '4px' }}>
                <input
                  type="checkbox"
                  checked={createForm.proofEnabled}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, proofEnabled: e.target.checked }))
                  }
                />
                <span>Require Proof of done before completing tasks</span>
              </label>
              {createForm.proofEnabled ? (
                <div className="kb-drawer-grid">
                  <div>
                    <label htmlFor="group-create-proof-label">Required evidence</label>
                    <input
                      id="group-create-proof-label"
                      value={createForm.proofLabel}
                      onChange={(e) =>
                        setCreateForm((f) => ({ ...f, proofLabel: e.target.value }))
                      }
                      placeholder="e.g. PR link, Invoice URL"
                    />
                  </div>
                  <div>
                    <label htmlFor="group-create-proof-type">Evidence format</label>
                    <select
                      id="group-create-proof-type"
                      value={createForm.proofType}
                      onChange={(e) =>
                        setCreateForm((f) => ({
                          ...f,
                          proofType: e.target.value as 'url' | 'note' | 'any',
                        }))
                      }
                    >
                      <option value="any">Link or note</option>
                      <option value="url">Link URL required</option>
                      <option value="note">Written note required</option>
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
                    createForm.name.trim().length < 2 ||
                    (isSuperAdmin && !(createForm.organizationId || organizations[0]?.id))
                  }
                >
                  Create group
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {editingGroup ? (
        <div className="ttm-modal-backdrop" onClick={() => setEditingGroup(null)}>
          <div
            className="ttm-modal glass"
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-group-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ttm-modal-head">
              <h2 id="edit-group-modal-title">Edit department group</h2>
              <button
                type="button"
                className="ttm-inline-icon-btn"
                aria-label="Close"
                onClick={() => setEditingGroup(null)}
              >
                ✕
              </button>
            </div>
            <form
              className="gh-form"
              onSubmit={(e) => {
                e.preventDefault();
                updateGroupMutation.mutate();
              }}
            >
              <label htmlFor="group-edit-name">Department name</label>
              <input
                id="group-edit-name"
                value={editForm.name}
                onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                required
              />
              <label htmlFor="group-edit-desc">Description</label>
              <textarea
                id="group-edit-desc"
                rows={2}
                value={editForm.description}
                onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
              />

              <label className="kb-check" style={{ marginTop: '4px' }}>
                <input
                  type="checkbox"
                  checked={editForm.proofEnabled}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, proofEnabled: e.target.checked }))
                  }
                />
                <span>Require Proof of done before completing tasks</span>
              </label>
              {editForm.proofEnabled ? (
                <div className="kb-drawer-grid">
                  <div>
                    <label htmlFor="group-edit-proof-label">Required evidence</label>
                    <input
                      id="group-edit-proof-label"
                      value={editForm.proofLabel}
                      onChange={(e) =>
                        setEditForm((f) => ({ ...f, proofLabel: e.target.value }))
                      }
                      placeholder="e.g. PR link, Invoice URL"
                    />
                  </div>
                  <div>
                    <label htmlFor="group-edit-proof-type">Evidence format</label>
                    <select
                      id="group-edit-proof-type"
                      value={editForm.proofType}
                      onChange={(e) =>
                        setEditForm((f) => ({
                          ...f,
                          proofType: e.target.value as 'url' | 'note' | 'any',
                        }))
                      }
                    >
                      <option value="any">Link or note</option>
                      <option value="url">Link URL required</option>
                      <option value="note">Written note required</option>
                    </select>
                  </div>
                </div>
              ) : null}
              <div className="ttm-modal-actions">
                <button type="button" className="gh-btn" onClick={() => setEditingGroup(null)}>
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

      {onboardGroup ? (
        <div className="ttm-modal-backdrop" onClick={() => setOnboardGroup(null)}>
          <div
            className="ttm-modal glass"
            role="dialog"
            aria-modal="true"
            aria-labelledby="onboard-employee-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ttm-modal-head">
              <h2 id="onboard-employee-modal-title">Onboard employee to {onboardGroup.name}</h2>
              <button
                type="button"
                className="ttm-inline-icon-btn"
                aria-label="Close"
                onClick={() => setOnboardGroup(null)}
              >
                ✕
              </button>
            </div>
            <form
              className="gh-form"
              onSubmit={(e) => {
                e.preventDefault();
                onboardMutation.mutate();
              }}
            >
              <label htmlFor="onboard-mode">Onboarding method</label>
              <select
                id="onboard-mode"
                value={onboardMode}
                onChange={(e) => setOnboardMode(e.target.value as 'create' | 'existing')}
              >
                <option value="create">Create new employee with login credentials</option>
                <option value="existing">Assign existing employee</option>
              </select>

              {onboardMode === 'create' ? (
                <>
                  <label htmlFor="onboard-name">Employee full name</label>
                  <input
                    id="onboard-name"
                    value={onboardForm.name}
                    onChange={(e) => setOnboardForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Full name"
                    required
                  />
                  <label htmlFor="onboard-email">Login email</label>
                  <input
                    id="onboard-email"
                    type="email"
                    value={onboardForm.email}
                    onChange={(e) => setOnboardForm((f) => ({ ...f, email: e.target.value }))}
                    placeholder="employee@company.com"
                    required
                  />
                  <label htmlFor="onboard-password">Initial password (min 6 chars)</label>
                  <input
                    id="onboard-password"
                    type="password"
                    value={onboardForm.password}
                    onChange={(e) => setOnboardForm((f) => ({ ...f, password: e.target.value }))}
                    placeholder="Issued password"
                    required
                  />
                </>
              ) : (
                <>
                  <label htmlFor="onboard-existing">Select employee</label>
                  <select
                    id="onboard-existing"
                    value={onboardForm.existingUserId}
                    onChange={(e) =>
                      setOnboardForm((f) => ({ ...f, existingUserId: e.target.value }))
                    }
                    required
                  >
                    <option value="">Choose employee</option>
                    {eligibleExistingEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name} ({emp.email})
                      </option>
                    ))}
                  </select>
                </>
              )}

              <label htmlFor="onboard-job-title">Job title (optional)</label>
              <input
                id="onboard-job-title"
                value={onboardForm.jobTitle}
                onChange={(e) => setOnboardForm((f) => ({ ...f, jobTitle: e.target.value }))}
                placeholder="e.g. Software Engineer"
              />

              <div className="ttm-modal-actions">
                <button type="button" className="gh-btn" onClick={() => setOnboardGroup(null)}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="gh-btn gh-btn-primary"
                  disabled={
                    busy ||
                    (onboardMode === 'existing'
                      ? !onboardForm.existingUserId
                      : onboardForm.name.trim().length < 2 ||
                        !onboardForm.email.includes('@') ||
                        onboardForm.password.length < 6)
                  }
                >
                  {onboardMutation.isPending ? 'Onboarding...' : 'Onboard employee'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {deletingGroup ? (
        <div className="ttm-modal-backdrop" onClick={() => setDeletingGroup(null)}>
          <div
            className="ttm-modal glass"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-group-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ttm-modal-head">
              <h2 id="delete-group-modal-title">Delete department group</h2>
              <button
                type="button"
                className="ttm-inline-icon-btn"
                aria-label="Close"
                onClick={() => setDeletingGroup(null)}
              >
                ✕
              </button>
            </div>
            <p>
              Delete <strong>{deletingGroup.name}</strong>? Employees in this group will remain active but unassigned from this department.
            </p>
            <div className="ttm-modal-actions">
              <button type="button" className="gh-btn" onClick={() => setDeletingGroup(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="gh-btn gh-btn-danger"
                disabled={busy}
                onClick={() => deleteGroupMutation.mutate(deletingGroup)}
              >
                Delete group
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
