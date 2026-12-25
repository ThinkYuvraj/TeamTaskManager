/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiFetch, clearStoredAuth, getStoredToken, storeAuthToken, USER_KEY } from '../frontend-api';
import { queryClient } from '../lib/queryClient';
import type { Role } from '../types';

export type { Role };

export function getRoleBasePath(role: Role): string {
  if (role === 'super_admin') return '/master';
  if (role === 'admin') return '/admin';
  return '/employee';
}

export function getRoleHomePath(role: Role): string {
  if (role === 'super_admin') return '/master/progress';
  if (role === 'admin') return '/admin/board';
  return '/employee/tasks';
}

export function getRoleLabel(role: Role): string {
  if (role === 'super_admin') return 'Super Admin';
  if (role === 'admin') return 'Admin';
  return 'Employee';
}

export type User = {
  id: string;
  email: string;
  role: Role;
  name?: string;
  authProvider?: 'local' | 'google';
  organizationId?: string | null;
  organizationName?: string | null;
  groupId?: string | null;
  groupName?: string | null;
  jobTitle?: string;
  createdAt?: string;
};

export type SignupOptions = {
  portal?: 'employee' | 'admin';
  organizationName?: string;
};

type AuthContextValue = {
  user: User | null;
  token: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  loginWithGoogle: (
    credential: string,
    portal: 'super_admin' | 'admin' | 'employee'
  ) => Promise<User>;
  signup: (
    name: string,
    email: string,
    password: string,
    options?: SignupOptions
  ) => Promise<User>;
  logout: () => void;
  refreshUser: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function safeJsonParse<T>(s: string | null): T | null {
  if (!s) return null;
  try {
    return JSON.parse(s) as T;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [user, setUser] = useState<User | null>(() => safeJsonParse<User>(localStorage.getItem(USER_KEY)));
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    if (!token) return;
    const res = await apiFetch<{ user: User }>('/api/auth/me', {
      method: 'GET',
    });
    setUser(res.user);
    localStorage.setItem(USER_KEY, JSON.stringify(res.user));
    setLoading(false);
  }, [token]);

  useEffect(() => {
    // keep UI responsive; validate token by fetching current user if we have one
    const run = async () => {
      if (!token) {
        setLoading(false);
        return;
      }
      await refreshUser();
    };
    run().catch(() => {
      clearStoredAuth();
      setToken(null);
      setUser(null);
      setLoading(false);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const login = async (email: string, password: string) => {
    const res = await apiFetch<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    storeAuthToken(res.token);
    setToken(res.token);
    setUser(res.user);
    localStorage.setItem(USER_KEY, JSON.stringify(res.user));
    setLoading(false);
    return res.user;
  };

  const loginWithGoogle = async (
    credential: string,
    portal: 'super_admin' | 'admin' | 'employee'
  ) => {
    const res = await apiFetch<{ token: string; user: User }>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential, portal }),
    });
    storeAuthToken(res.token);
    setToken(res.token);
    setUser(res.user);
    localStorage.setItem(USER_KEY, JSON.stringify(res.user));
    setLoading(false);
    return res.user;
  };

  const signup = async (
    name: string,
    email: string,
    password: string,
    options?: SignupOptions
  ) => {
    const res = await apiFetch<{ token: string; user: User }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ name, email, password, ...options }),
    });
    storeAuthToken(res.token);
    setToken(res.token);
    setUser(res.user);
    localStorage.setItem(USER_KEY, JSON.stringify(res.user));
    setLoading(false);
    return res.user;
  };

  const logout = () => {
    setToken(null);
    setUser(null);
    clearStoredAuth();
    queryClient.clear();
  };

  const value = useMemo(
    () => ({ user, token, loading, login, loginWithGoogle, signup, logout, refreshUser }),
    [user, token, loading, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
