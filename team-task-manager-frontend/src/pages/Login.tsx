import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { getRoleHomePath, getRoleLabel, useAuth, type Role } from '../auth/AuthContext';
import { getErrorMessage } from '../frontend-api';
import AuthShell, { GoogleSignInButton } from '../ui/AuthShell';

type PortalLoginProps = {
  expectedRole: Role;
  title: string;
  subtitle: string;
  emailPlaceholder: string;
  submitLabel: string;
  signupLink?: { prompt: string; cta: string; to: string };
};

export function PortalLogin({
  expectedRole,
  title,
  subtitle,
  emailPlaceholder,
  submitLabel,
  signupLink,
}: PortalLoginProps) {
  const { login, logout } = useAuth();
  const nav = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const canSubmit = useMemo(() => email.trim().length > 3 && password.length >= 6, [email, password]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setErr(null);
    try {
      const loggedInUser = await login(email.trim(), password);
      if (loggedInUser.role !== expectedRole) {
        logout();
        setErr(
          `This account is a ${getRoleLabel(loggedInUser.role)} account and cannot sign in here.`
        );
        return;
      }
      nav(getRoleHomePath(loggedInUser.role), { replace: true });
    } catch (e: unknown) {
      setErr(getErrorMessage(e, 'Invalid email or password'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell mode="login" portal={expectedRole} title={title} subtitle={subtitle}>
      <form className="auth-form" onSubmit={onSubmit} noValidate>
        <div className="auth-field">
          <label htmlFor={`login-email-${expectedRole}`}>Email address</label>
          <input
            id={`login-email-${expectedRole}`}
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={emailPlaceholder}
            required
          />
        </div>

        <div className="auth-field">
          <label htmlFor={`login-password-${expectedRole}`}>Password</label>
          <div className="auth-password-wrap">
            <input
              id={`login-password-${expectedRole}`}
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              required
            />
            <button
              type="button"
              className="ttm-inline-icon-btn auth-pw-toggle"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              onClick={() => setShowPassword((prev) => !prev)}
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>

        {err ? (
          <div className="auth-error" role="alert">
            {err}
          </div>
        ) : null}

        <button className="auth-submit" type="submit" disabled={!canSubmit || submitting}>
          {submitting ? 'Signing in...' : submitLabel}
        </button>
      </form>

      <div className="auth-divider">
        <span>OR</span>
      </div>

      <GoogleSignInButton
        portal={expectedRole}
        disabled={submitting}
        onError={setErr}
        onSuccess={(loggedInUser) => nav(getRoleHomePath(loggedInUser.role), { replace: true })}
      />

      {signupLink ? (
        <div className="auth-switch">
          {signupLink.prompt}{' '}
          <Link className="auth-footer-link" to={signupLink.to}>
            {signupLink.cta}
          </Link>
        </div>
      ) : null}
    </AuthShell>
  );
}

export function SuperAdminLogin() {
  return (
    <PortalLogin
      expectedRole="super_admin"
      title="Super Admin Sign In"
      subtitle="Access executive controls to manage Organizations, Admins, and workspace settings."
      emailPlaceholder="superadmin@company.com"
      submitLabel="Sign in as Super Admin"
    />
  );
}

export { SuperAdminLogin as MasterLogin };

export function AdminLogin() {
  return (
    <PortalLogin
      expectedRole="admin"
      title="Admin Sign In"
      subtitle="Manage department groups, onboard employees, and track delivery progress."
      emailPlaceholder="admin@company.com"
      submitLabel="Sign in as Admin"
      signupLink={{ prompt: 'New admin?', cta: 'Create an account', to: '/admin/signup' }}
    />
  );
}

export function EmployeeLogin() {
  return (
    <PortalLogin
      expectedRole="employee"
      title="Employee Sign In"
      subtitle="View your assigned tasks, deadlines, and collaborate with your department."
      emailPlaceholder="you@company.com"
      submitLabel="Sign in as Employee"
      signupLink={{ prompt: 'New employee?', cta: 'Create an account', to: '/signup' }}
    />
  );
}

export default EmployeeLogin;
