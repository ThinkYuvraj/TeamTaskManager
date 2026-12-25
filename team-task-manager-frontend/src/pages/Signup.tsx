import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { getRoleHomePath, useAuth } from '../auth/AuthContext';
import { getErrorMessage } from '../frontend-api';
import AuthShell, { GoogleSignInButton } from '../ui/AuthShell';

type SignupProps = {
  portal?: 'employee' | 'admin';
};

export default function Signup({ portal = 'employee' }: SignupProps) {
  const { signup } = useAuth();
  const nav = useNavigate();

  const isAdminPortal = portal === 'admin';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const canSubmit = useMemo(
    () => name.trim().length >= 2 && email.trim().length > 3 && password.length >= 6,
    [name, email, password]
  );

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setErr(null);
    try {
      const createdUser = await signup(name.trim(), email.trim(), password, {
        portal,
        organizationName: isAdminPortal ? organizationName.trim() || undefined : undefined,
      });
      nav(getRoleHomePath(createdUser.role), { replace: true });
    } catch (e: unknown) {
      setErr(getErrorMessage(e, 'Could not create account'));
    } finally {
      setSubmitting(false);
    }
  };

  const title = isAdminPortal ? 'Create Admin Account' : 'Create your account';
  const subtitle = isAdminPortal
    ? 'Register as an organization Admin to create department groups and onboard employees.'
    : 'Join your workspace and start tracking assigned tasks.';
  const loginTo = isAdminPortal ? '/admin/login' : '/employee/login';

  return (
    <AuthShell mode="signup" portal={portal} title={title} subtitle={subtitle}>
      <form className="auth-form" onSubmit={onSubmit} noValidate>
        <div className="auth-field">
          <label htmlFor={`signup-name-${portal}`}>Full name</label>
          <input
            id={`signup-name-${portal}`}
            type="text"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Alex Morgan"
            required
          />
        </div>

        <div className="auth-field">
          <label htmlFor={`signup-email-${portal}`}>Work email</label>
          <input
            id={`signup-email-${portal}`}
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={isAdminPortal ? 'admin@company.com' : 'you@company.com'}
            required
          />
        </div>

        {isAdminPortal ? (
          <div className="auth-field">
            <label htmlFor="signup-org-admin">Organization name (optional)</label>
            <input
              id="signup-org-admin"
              type="text"
              autoComplete="organization"
              value={organizationName}
              onChange={(e) => setOrganizationName(e.target.value)}
              placeholder="Acme Operations (optional)"
            />
          </div>
        ) : null}

        <div className="auth-field">
          <label htmlFor={`signup-password-${portal}`}>Password</label>
          <div className="auth-password-wrap">
            <input
              id={`signup-password-${portal}`}
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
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
          <small className="auth-hint">
            {isAdminPortal
              ? 'Admin accounts manage department groups, employee onboarding, and project delivery.'
              : 'New accounts join as Employees. Team Leaders and Admins are assigned inside the workspace.'}
          </small>
        </div>

        {err ? (
          <div className="auth-error" role="alert">
            {err}
          </div>
        ) : null}

        <button className="auth-submit" type="submit" disabled={!canSubmit || submitting}>
          {submitting ? 'Creating account...' : isAdminPortal ? 'Create admin account' : 'Create account'}
        </button>
      </form>

      <div className="auth-divider">
        <span>OR</span>
      </div>

      <GoogleSignInButton
        portal={portal}
        disabled={submitting}
        onError={setErr}
        onSuccess={(createdUser) => nav(getRoleHomePath(createdUser.role), { replace: true })}
      />

      <div className="auth-switch">
        Already have an account?{' '}
        <Link className="auth-footer-link" to={loginTo}>
          Sign in
        </Link>
      </div>
    </AuthShell>
  );
}

export function AdminSignup() {
  return <Signup portal="admin" />;
}

export function EmployeeSignup() {
  return <Signup portal="employee" />;
}
