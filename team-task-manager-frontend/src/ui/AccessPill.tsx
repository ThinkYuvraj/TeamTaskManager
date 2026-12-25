type Props = {
  role: 'super_admin' | 'admin' | 'employee';
};

export default function AccessPill({ role }: Props) {
  const label =
    role === 'super_admin'
      ? 'Super Admin'
      : role === 'admin'
      ? 'Admin'
      : 'Employee';

  return (
    <div className={`ttm-access-pill ttm-access-${role}`}>
      Access: {label}
    </div>
  );
}
