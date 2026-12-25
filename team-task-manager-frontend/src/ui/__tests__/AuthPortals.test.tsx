import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuthProvider } from '../../auth/AuthContext';
import { AdminLogin, EmployeeLogin, MasterLogin } from '../../pages/Login';
import Signup, { AdminSignup } from '../../pages/Signup';
import { ensureLocalStorage } from './testHelpers';

ensureLocalStorage();

const FORBIDDEN_ROUTE_SNIPPETS = [
  '/master/login',
  '/admin/login',
  '/employee/login',
  '/admin/signup',
  '/employee/signup',
  '/login/super-admin',
  '/login/admin',
  '/login/employee',
];

function renderAuthComponent(ui: React.ReactElement, route = '/') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}

describe('Standalone Split-Screen Auth Portals & Google Sign-In Fallback', () => {
  beforeEach(() => {
    ensureLocalStorage();
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  const portalCases = [
    {
      name: 'MasterLogin',
      element: <MasterLogin />,
      route: '/master/login',
      expectedHeading: 'Super Admin Sign In',
      expectedBadge: 'Super Admin Portal',
      expectedSignupHref: null,
    },
    {
      name: 'AdminLogin',
      element: <AdminLogin />,
      route: '/admin/login',
      expectedHeading: 'Admin Sign In',
      expectedBadge: 'Admin Portal',
      expectedSignupHref: '/admin/signup',
    },
    {
      name: 'EmployeeLogin',
      element: <EmployeeLogin />,
      route: '/employee/login',
      expectedHeading: 'Employee Sign In',
      expectedBadge: 'Employee Portal',
      expectedSignupHref: '/signup',
    },
    {
      name: 'AdminSignup',
      element: <AdminSignup />,
      route: '/admin/signup',
      expectedHeading: 'Create Admin Account',
      expectedBadge: 'Admin Portal',
      expectedSignupHref: '/admin/login',
    },
    {
      name: 'EmployeeSignup',
      element: <Signup portal="employee" />,
      route: '/signup',
      expectedHeading: 'Create your account',
      expectedBadge: 'Employee Portal',
      expectedSignupHref: '/employee/login',
    },
  ] as const;

  it.each(portalCases)(
    '$name renders split-screen layout without route paths or portal switchers and handles unset VITE_GOOGLE_CLIENT_ID gracefully',
    ({ element, route, expectedHeading, expectedBadge, expectedSignupHref }) => {
      const { container } = renderAuthComponent(element, route);

      expect(container.querySelector('.auth-split')).not.toBeNull();
      expect(container.querySelector('.auth-side-panel')).not.toBeNull();
      expect(container.querySelector('.auth-signin-card')).not.toBeNull();

      expect(screen.getByRole('heading', { name: expectedHeading })).toBeInTheDocument();
      expect(screen.getByText(expectedBadge)).toBeInTheDocument();

      const visibleCopy = container.textContent ?? '';
      for (const snippet of FORBIDDEN_ROUTE_SNIPPETS) {
        expect(visibleCopy).not.toContain(snippet);
      }

      expect(visibleCopy).not.toMatch(/select portal|choose portal|switch portal/i);

      const links = Array.from(container.querySelectorAll('a'));
      if (expectedSignupHref === null) {
        expect(links).toHaveLength(0);
      } else {
        expect(links).toHaveLength(1);
        expect(links[0]).toHaveAttribute('href', expectedSignupHref);
      }

      const googleBtn = screen.getByRole('button', { name: /continue with google/i });
      fireEvent.click(googleBtn);
      expect(
        screen.getByText(/google sign-in requires a configured google client id in the environment/i)
      ).toBeInTheDocument();
    }
  );
});
