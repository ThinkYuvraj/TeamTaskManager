import React, { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, getRoleHomePath, useAuth } from './auth/AuthContext';
import ProtectedRoute from './auth/ProtectedRoute';
import { AdminLogin, EmployeeLogin, SuperAdminLogin } from './pages/Login';
import * as SignupPages from './pages/Signup';
import Dashboard from './pages/Dashboard';
import NotFound from './pages/NotFound';
import type { DashboardView, Role, Theme } from './types';

const THEME_KEY = 'ttm_theme';

function getInitialTheme(): Theme {
  const stored = localStorage.getItem(THEME_KEY);
  if (stored === 'light' || stored === 'dark') return stored;
  return 'light';
}

function RoleRedirect() {
  const { user, loading } = useAuth();
  if (loading) return <div className="ttm-loading">Loading...</div>;
  if (!user) return <Navigate to="/employee/login" replace />;
  return <Navigate to={getRoleHomePath(user.role)} replace />;
}

function EmployeeSignupPage() {
  const Comp = (SignupPages as {
    EmployeeSignup?: React.ComponentType<{ portal?: 'employee' | 'admin' }>;
    default: React.ComponentType<{ portal?: 'employee' | 'admin' }>;
  }).EmployeeSignup ?? SignupPages.default;
  return <Comp portal="employee" />;
}

function AdminSignupPage() {
  const mod = SignupPages as {
    AdminSignup?: React.ComponentType;
    default: React.ComponentType<{ portal?: 'employee' | 'admin' }>;
  };
  if (mod.AdminSignup) {
    const AdminComp = mod.AdminSignup;
    return <AdminComp />;
  }
  const DefaultComp = mod.default;
  return <DefaultComp portal="admin" />;
}

const roleRouteConfigs: { basePath: string; role: Role; homePath: string }[] = [
  { basePath: '/master', role: 'super_admin', homePath: '/master/progress' },
  { basePath: '/admin', role: 'admin', homePath: '/admin/board' },
  { basePath: '/employee', role: 'employee', homePath: '/employee/tasks' },
];

const viewSegments: { segment: string; view: DashboardView }[] = [
  { segment: 'board', view: 'board' },
  { segment: 'tasks', view: 'tasks' },
  { segment: 'progress', view: 'status' },
  { segment: 'overdue', view: 'overdue' },
  { segment: 'team', view: 'teams' },
  { segment: 'groups', view: 'groups' },
  { segment: 'tickets', view: 'tickets' },
];

export default function App() {
  const [theme, setTheme] = useState<Theme>(() => getInitialTheme());

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  const toggleTheme = () => setTheme((current) => (current === 'dark' ? 'light' : 'dark'));

  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<RoleRedirect />} />

          {/* Standalone login & signup portals */}
          <Route path="/master/login" element={<SuperAdminLogin />} />
          <Route path="/admin/login" element={<AdminLogin />} />
          <Route path="/admin/signup" element={<AdminSignupPage />} />
          <Route path="/employee/login" element={<EmployeeLogin />} />
          <Route path="/employee/signup" element={<EmployeeSignupPage />} />

          {/* Convenience aliases */}
          <Route path="/login" element={<Navigate to="/employee/login" replace />} />
          <Route path="/login/super-admin" element={<Navigate to="/master/login" replace />} />
          <Route path="/login/admin" element={<Navigate to="/admin/login" replace />} />
          <Route path="/login/employee" element={<Navigate to="/employee/login" replace />} />

          {/* Super Admin exclusive Organizations route */}
          <Route
            path="/master/organizations"
            element={
              <ProtectedRoute allowedRoles={['super_admin']}>
                <Dashboard
                  routeRole="super_admin"
                  routeView="organizations"
                  theme={theme}
                  onToggleTheme={toggleTheme}
                />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/organizations"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <Navigate to={getRoleHomePath('admin')} replace />
              </ProtectedRoute>
            }
          />
          <Route
            path="/employee/organizations"
            element={
              <ProtectedRoute allowedRoles={['employee']}>
                <Navigate to={getRoleHomePath('employee')} replace />
              </ProtectedRoute>
            }
          />

          {roleRouteConfigs.flatMap(({ basePath, role, homePath }) => [
            <Route
              key={basePath}
              path={basePath}
              element={
                <ProtectedRoute allowedRoles={[role]}>
                  <Navigate to={homePath} replace />
                </ProtectedRoute>
              }
            />,
            ...viewSegments.map(({ segment, view }) => (
              <Route
                key={`${basePath}/${segment}`}
                path={`${basePath}/${segment}`}
                element={
                  <ProtectedRoute allowedRoles={[role]}>
                    <Dashboard
                      routeRole={role}
                      routeView={view}
                      theme={theme}
                      onToggleTheme={toggleTheme}
                    />
                  </ProtectedRoute>
                }
              />
            )),
          ])}

          <Route path="/signup" element={<EmployeeSignupPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
