import { useMemo } from 'react';
import AccessPill from './AccessPill';

type Role = 'super_admin' | 'admin' | 'employee';

type Props = {
  mode: 'signup' | 'login';
  role: Role;
};

export default function AuthRoleSidePane({ mode, role }: Props) {
  const roleDesc =
    role === 'super_admin'
      ? 'Full workspace access'
      : role === 'admin'
      ? 'Manage employees & projects'
      : 'Focused task view';

  const title = useMemo(() => {
    if (mode === 'signup') return 'Role hierarchy';
    return 'How access works';
  }, [mode]);

  const bullets = useMemo(() => {
    if (mode === 'signup') {
      return [
        { k: 'Super Admin', v: 'First account becomes Super Admin and manages Admins.' },
        { k: 'Admin', v: 'Promoted by Super Admin; manages Employees and projects.' },
        { k: 'Employees', v: 'View assigned tasks, update status, and collaborate.' },
      ];
    }

    return [
      { k: 'Super Admin', v: 'Manage Admins, workspace roles, and all projects.' },
      { k: 'Admin', v: 'Manage Employees, projects, and task assignments.' },
      { k: 'Employees', v: 'Focus on assigned tasks and update progress.' },
    ];
  }, [mode]);

  return (
    <aside className={`ttm-sidepane ttm-sidepane-${role}`}>
      <div className="ttm-sidepane-title">
        {title}
      </div>

      <div className="ttm-sidepane-pillrow">
        <AccessPill role={role} />
        <div className="ttm-muted">{roleDesc}</div>
      </div>

      <div className="ttm-sidepane-list">
        {bullets.map((b) => (
          <div key={b.k} className="ttm-sidepane-item">
            <div className="ttm-sidepane-item-k">{b.k}</div>
            <div className="ttm-sidepane-item-v">{b.v}</div>
          </div>
        ))}
      </div>

      <div className="ttm-sidepane-foot">
        After login, you are taken straight to the workspace for your role.
      </div>
    </aside>
  );
}
