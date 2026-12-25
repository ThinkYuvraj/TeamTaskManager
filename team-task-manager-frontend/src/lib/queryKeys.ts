export const queryKeys = {
  all: ['ttm'] as const,
  projects: (userId?: string) => ['ttm', 'projects', userId ?? 'anon'] as const,
  dashboard: (userId?: string) => ['ttm', 'dashboard', userId ?? 'anon'] as const,
  users: (userId?: string) => ['ttm', 'users', userId ?? 'anon'] as const,
  organizations: (userId?: string) => ['ttm', 'organizations', userId ?? 'anon'] as const,
  groups: (userId?: string, orgId?: string) => ['ttm', 'groups', userId ?? 'anon', orgId ?? 'all'] as const,
  tickets: (userId?: string) => ['ttm', 'tickets', userId ?? 'anon'] as const,
  notifications: (userId?: string) => ['ttm', 'notifications', userId ?? 'anon'] as const,
};
