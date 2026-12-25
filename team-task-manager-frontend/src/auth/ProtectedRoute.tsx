import React from 'react';
import { Navigate } from 'react-router-dom';
import { getRoleHomePath, useAuth, type Role } from './AuthContext';

type ProtectedRouteProps = {
  children: React.ReactElement;
  allowedRoles?: Role[];
};

function getLoginPathForRoles(allowedRoles?: Role[]): string {
  if (allowedRoles?.includes('super_admin')) return '/master/login';
  if (allowedRoles?.includes('admin')) return '/admin/login';
  return '/employee/login';
}

export default function ProtectedRoute({ children, allowedRoles }: ProtectedRouteProps) {
  const { user, loading } = useAuth();
  if (loading) return <div className="ttm-loading">Loading...</div>;
  if (!user) return <Navigate to={getLoginPathForRoles(allowedRoles)} replace />;
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={getRoleHomePath(user.role)} replace />;
  }
  return children;
}
