import React, { useEffect, useRef, useState } from 'react';
import { getRoleLabel, useAuth, type Role, type User } from '../auth/AuthContext';
import { getErrorMessage } from '../frontend-api';

type GoogleAccountsId = {
  initialize: (options: {
    client_id: string;
    callback: (response: { credential?: string }) => void;
    auto_select?: boolean;
  }) => void;
  prompt: (momentListener?: (notification: {
    isNotDisplayed?: () => boolean;
    isSkippedMoment?: () => boolean;
  }) => void) => void;
  renderButton: (
    parent: HTMLElement,
    options: { theme?: 'outline' | 'filled_blue' | 'filled_black'; size?: 'large' | 'medium' | 'small'; width?: number }
  ) => void;
};

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsId;
      };
    };
  }
}

let gsiScriptPromise: Promise<void> | null = null;

function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Google Sign-In is unavailable in this environment'));
  }
  if (window.google?.accounts?.id) {
    return Promise.resolve();
  }
  if (gsiScriptPromise) {
    return gsiScriptPromise;
  }

  gsiScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-ttm-gsi="true"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => {
        gsiScriptPromise = null;
        reject(new Error('Unable to load Google Sign-In script'));
      }, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.ttmGsi = 'true';
    script.onload = () => resolve();
    script.onerror = () => {
      gsiScriptPromise = null;
      reject(new Error('Unable to load Google Sign-In script'));
    };
    document.head.appendChild(script);
  });

  return gsiScriptPromise;
}

type GoogleSignInButtonProps = {
  portal: Role;
  disabled?: boolean;
  onSuccess: (user: User) => void;
  onError: (message: string | null) => void;
};

export function GoogleSignInButton({ portal, disabled = false, onSuccess, onError }: GoogleSignInButtonProps) {
  const { loginWithGoogle, logout } = useAuth();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [showRenderedFallback, setShowRenderedFallback] = useState(false);
  const gsiButtonRef = useRef<HTMLDivElement | null>(null);

  const clientId = ((import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) ?? '').trim();

  const handleGoogleClick = async () => {
    if (disabled || busy) return;
    onError(null);
    setNotice(null);

    if (!clientId) {
      setNotice('Google Sign-In requires a configured Google Client ID in the environment');
      return;
    }

    setBusy(true);
    try {
      await loadGoogleIdentityScript();
      const gsi = window.google?.accounts?.id;
      if (!gsi) {
        setNotice('Google Sign-In is currently unavailable. Please try email and password.');
        setBusy(false);
        return;
      }

      gsi.initialize({
        client_id: clientId,
        callback: async (response) => {
          if (!response.credential) {
            setBusy(false);
            onError('Google Sign-In did not return a valid credential.');
            return;
          }
          try {
            const signedInUser = await loginWithGoogle(response.credential, portal);
            if (signedInUser.role !== portal) {
              logout();
              onError(`This account is a ${getRoleLabel(signedInUser.role)} account and cannot sign in here.`);
              return;
            }
            onSuccess(signedInUser);
          } catch (err: unknown) {
            onError(getErrorMessage(err, 'Google Sign-In failed'));
          } finally {
            setBusy(false);
          }
        },
      });

      gsi.prompt((notification) => {
        if (notification.isNotDisplayed?.() || notification.isSkippedMoment?.()) {
          setBusy(false);
          setShowRenderedFallback(true);
          if (gsiButtonRef.current) {
            gsiButtonRef.current.innerHTML = '';
            gsi.renderButton(gsiButtonRef.current, {
              theme: 'outline',
              size: 'large',
              width: Math.min(356, gsiButtonRef.current.parentElement?.clientWidth ?? 356),
            });
          }
        }
      });
    } catch (err: unknown) {
      setBusy(false);
      setNotice(getErrorMessage(err, 'Google Sign-In is unavailable right now'));
    }
  };

  return (
    <div>
      <button
        type="button"
        className="ttm-google-btn"
        disabled={disabled || busy}
        onClick={handleGoogleClick}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M23.52 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3.01h3.88c2.27-2.09 3.57-5.17 3.57-8.88z"
          />
          <path
            fill="#34A853"
            d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.88-3.01c-1.07.72-2.45 1.15-4.05 1.15-3.12 0-5.76-2.11-6.7-4.95H1.29v3.11A12 12 0 0 0 12 24z"
          />
          <path
            fill="#FBBC05"
            d="M5.3 14.28A7.2 7.2 0 0 1 4.92 12c0-.79.14-1.56.38-2.28V6.61H1.29A12 12 0 0 0 0 12c0 1.93.46 3.76 1.29 5.39l4.01-3.11z"
          />
          <path
            fill="#EA4335"
            d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.61l4.01 3.11C6.24 6.88 8.88 4.77 12 4.77z"
          />
        </svg>
        <span>{busy ? 'Connecting to Google...' : 'Continue with Google'}</span>
      </button>

      {showRenderedFallback ? <div ref={gsiButtonRef} className="auth-gsi-slot" /> : null}

      {notice ? (
        <div className="auth-inline-notice" role="status">
          {notice}
        </div>
      ) : null}
    </div>
  );
}

type CapabilityPreview = {
  id: string;
  tileLabel: string;
  cardTitle: string;
  statusLabel: string;
  rows: { title: string; detail: string; tag: string }[];
};

type PortalShowcase = {
  badge: string;
  headline: string;
  copy: string;
  footerLeft: string;
  footerRight: string;
  capabilities: CapabilityPreview[];
};

const portalShowcases: Record<Role, PortalShowcase> = {
  super_admin: {
    badge: 'Super Admin Portal',
    headline: 'Command every organization and leadership tier.',
    copy: 'Oversee organizations, assign Team Leaders, manage Admin access, and track escalated tickets across the workspace.',
    footerLeft: 'Enterprise governance & audit control',
    footerRight: 'Organization Hierarchy',
    capabilities: [
      {
        id: 'orgs',
        tileLabel: 'Organizations',
        cardTitle: 'Organization Directory',
        statusLabel: 'Active Orgs',
        rows: [
          { title: 'Northstar Engineering', detail: 'Team Leader assigned · 4 groups', tag: 'Active' },
          { title: 'Atlas Product Studio', detail: 'Team Leader assigned · 3 groups', tag: 'Active' },
        ],
      },
      {
        id: 'leaders',
        tileLabel: 'Team Leaders',
        cardTitle: 'Leadership Assignment',
        statusLabel: 'Admin Sync',
        rows: [
          { title: 'Promote & assign leaders', detail: 'Dedicated organization ownership', tag: 'Admin' },
          { title: 'Role & credential reset', detail: 'Instant governance controls', tag: 'Verified' },
        ],
      },
      {
        id: 'tickets',
        tileLabel: 'Escalated Tickets',
        cardTitle: 'Escalation Queue',
        statusLabel: 'Priority Triage',
        rows: [
          { title: 'Cross-team access request', detail: 'Escalated from Operations Admin', tag: 'In Review' },
          { title: 'Production release blocker', detail: 'Linked to Platform Tech group', tag: 'Urgent' },
        ],
      },
      {
        id: 'progress',
        tileLabel: 'Global Progress',
        cardTitle: 'Portfolio Delivery',
        statusLabel: 'Live Metrics',
        rows: [
          { title: 'Milestone completion rate', detail: 'Tracked across all active projects', tag: 'On Track' },
          { title: 'Overdue attention alerts', detail: 'Flagged automatically by due date', tag: 'Monitored' },
        ],
      },
    ],
  },
  admin: {
    badge: 'Admin Portal',
    headline: 'Lead department groups and ship on schedule.',
    copy: 'Structure your organization into department groups, onboard employees with credentials, and keep project boards moving.',
    footerLeft: 'Organization-scoped leadership',
    footerRight: 'Groups & Delivery',
    capabilities: [
      {
        id: 'groups',
        tileLabel: 'Department Groups',
        cardTitle: 'Department Structure',
        statusLabel: 'Org Scoped',
        rows: [
          { title: 'Tech & Platform', detail: 'Backend, Frontend & QA members', tag: 'Tech' },
          { title: 'Product & Design', detail: 'Roadmap specs & sprint tasks', tag: 'Product' },
        ],
      },
      {
        id: 'onboarding',
        tileLabel: 'Employee Onboarding',
        cardTitle: 'Credential Issuance',
        statusLabel: 'Instant Access',
        rows: [
          { title: 'Create employee credentials', detail: 'Assign directly into a department', tag: 'Onboarded' },
          { title: 'Automatic project sync', detail: 'Ready for group task assignment', tag: 'Synced' },
        ],
      },
      {
        id: 'board',
        tileLabel: 'Project Boards',
        cardTitle: 'Execution Tracking',
        statusLabel: 'Kanban Live',
        rows: [
          { title: 'API contract alignment', detail: 'Checklist & due date assigned', tag: 'In Progress' },
          { title: 'Sprint QA verification', detail: 'Subtasks & comments unified', tag: 'To Do' },
        ],
      },
      {
        id: 'tickets',
        tileLabel: 'Team Tickets',
        cardTitle: 'Support & Escalations',
        statusLabel: 'Triage Queue',
        rows: [
          { title: 'Staging environment access', detail: 'Submitted by Tech department', tag: 'Open' },
          { title: 'Vendor API quota upgrade', detail: 'Escalate to Super Admin', tag: 'Escalated' },
        ],
      },
    ],
  },
  employee: {
    badge: 'Employee Portal',
    headline: 'Stay focused on your department work today.',
    copy: 'Sign in with your issued credentials to view assigned tasks, check off subtasks, collaborate on boards, and raise tickets.',
    footerLeft: 'Department-scoped execution',
    footerRight: 'Tasks & Tickets',
    capabilities: [
      {
        id: 'backlog',
        tileLabel: 'My Tasks & Backlog',
        cardTitle: 'Daily Priorities',
        statusLabel: 'Assigned',
        rows: [
          { title: 'Complete sprint deliverables', detail: 'Update status & due dates inline', tag: 'In Progress' },
          { title: 'Verify acceptance checklist', detail: 'Subtasks synced with team board', tag: 'To Do' },
        ],
      },
      {
        id: 'board',
        tileLabel: 'Kanban Board',
        cardTitle: 'Visual Workflow',
        statusLabel: 'Live Board',
        rows: [
          { title: 'Drag & update task stages', detail: 'To Do → In Progress → Completed', tag: 'Active' },
          { title: 'Collaborate in drawer', detail: 'Tags, checklists & comments', tag: 'Ready' },
        ],
      },
      {
        id: 'tickets',
        tileLabel: 'Raise Tickets',
        cardTitle: 'Direct Support Path',
        statusLabel: 'Tracked',
        rows: [
          { title: 'Report blockers or bugs', detail: 'Route directly to your Team Leader', tag: 'Open' },
          { title: 'Track ticket resolution', detail: 'Real-time updates & comments', tag: 'Resolved' },
        ],
      },
      {
        id: 'group',
        tileLabel: 'Department Context',
        cardTitle: 'Team Alignment',
        statusLabel: 'Connected',
        rows: [
          { title: 'Assigned department group', detail: 'Shared projects and teammates', tag: 'Synced' },
          { title: 'Clear due-date visibility', detail: 'Spot overdue items early', tag: 'Focused' },
        ],
      },
    ],
  },
};

type AuthShellProps = {
  mode: 'login' | 'signup';
  portal?: Role;
  title: string;
  subtitle: string;
  children: React.ReactNode;
};

export default function AuthShell({ mode, portal = 'employee', title, subtitle, children }: AuthShellProps) {
  const showcase = portalShowcases[portal];
  const sidePanelRef = useRef<HTMLElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const [selection, setSelection] = useState<{ portal: Role; index: number; manual: boolean }>({
    portal,
    index: 0,
    manual: false,
  });

  const isSamePortal = selection.portal === portal;
  const activeIndex = isSamePortal ? selection.index % showcase.capabilities.length : 0;
  const userSelected = isSamePortal && selection.manual;

  useEffect(() => {
    if (userSelected) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const timer = window.setInterval(() => {
      setSelection((prev) => {
        const currentIndex = prev.portal === portal ? prev.index : 0;
        return {
          portal,
          index: (currentIndex + 1) % showcase.capabilities.length,
          manual: false,
        };
      });
    }, 3600);
    return () => window.clearInterval(timer);
  }, [portal, userSelected, showcase.capabilities.length]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const el = sidePanelRef.current;
    if (!el) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const clientX = e.clientX;
    const clientY = e.clientY;
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
    }
    rafRef.current = window.requestAnimationFrame(() => {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const nx = x / rect.width - 0.5;
      const ny = y / rect.height - 0.5;
      el.style.setProperty('--mx', `${x.toFixed(1)}px`);
      el.style.setProperty('--my', `${y.toFixed(1)}px`);
      el.style.setProperty('--tilt-x', `${(-ny * 1.6).toFixed(2)}deg`);
      el.style.setProperty('--tilt-y', `${(nx * 1.8).toFixed(2)}deg`);
      el.style.setProperty('--orb-x', `${(nx * 24).toFixed(1)}px`);
      el.style.setProperty('--orb-y', `${(ny * 18).toFixed(1)}px`);
    });
  };

  const handlePointerEnter = () => {
    sidePanelRef.current?.classList.add('is-pointer-active');
  };

  const handlePointerLeave = () => {
    const el = sidePanelRef.current;
    if (!el) return;
    el.classList.remove('is-pointer-active');
    el.style.setProperty('--tilt-x', '0deg');
    el.style.setProperty('--tilt-y', '0deg');
    el.style.setProperty('--orb-x', '0px');
    el.style.setProperty('--orb-y', '0px');
  };

  const activeCapability = showcase.capabilities[activeIndex] ?? showcase.capabilities[0];
  const cardBadge = mode === 'signup' ? 'CREATE ACCOUNT' : 'WELCOME BACK';

  return (
    <div className="auth-split">
      <aside
        ref={sidePanelRef}
        className="auth-side-panel"
        aria-label="Team Task Manager overview"
        onPointerMove={handlePointerMove}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
      >
        <div className="auth-side-grid" aria-hidden="true" />
        <div className="auth-side-spotlight" aria-hidden="true" />
        <div className="auth-side-orb" aria-hidden="true" />

        <div className="auth-side-top">
          <div className="auth-brand">
            <span className="auth-logo-mark" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" />
                <path d="M14 17.5h7" />
                <path d="M17.5 14v7" />
              </svg>
            </span>
            <div className="auth-brand-text">
              <span className="auth-brand-name">Team Task Manager</span>
              <span className="auth-brand-sub">Workspace Operations</span>
            </div>
          </div>

          <span className="auth-portal-badge">
            <span className="auth-portal-dot" aria-hidden="true" />
            {showcase.badge}
          </span>
        </div>

        <div className="auth-side-copy">
          <h1>{showcase.headline}</h1>
          <p>{showcase.copy}</p>
        </div>

        <div className="auth-showcase">
          <div className="auth-preview-card" aria-live="polite" key={activeCapability.id}>
            <div className="auth-preview-head">
              <span className="auth-preview-title">{activeCapability.cardTitle}</span>
              <span className="auth-preview-chip">{activeCapability.statusLabel}</span>
            </div>
            <div className="auth-preview-rows">
              {activeCapability.rows.map((row, idx) => (
                <div
                  key={row.title}
                  className="auth-preview-row"
                  style={{ animationDelay: `${idx * 65}ms` }}
                >
                  <div>
                    <strong>{row.title}</strong>
                    <span>{row.detail}</span>
                  </div>
                  <span className="auth-preview-tag">{row.tag}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="auth-capability-grid" role="tablist" aria-label="Portal capabilities">
            {showcase.capabilities.map((cap, index) => {
              const isSelected = index === activeIndex;
              return (
                <button
                  key={cap.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className={`auth-capability-tile ${isSelected ? 'is-active' : ''}`}
                  onClick={() => {
                    setSelection({ portal, index, manual: true });
                  }}
                >
                  <span>{cap.tileLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="auth-side-footer">
          <span>{showcase.footerLeft}</span>
          <span>{showcase.footerRight}</span>
        </div>
      </aside>

      <main className="auth-main-panel">
        <section className="auth-signin-card" aria-label={title}>
          <div className="auth-signin-head">
            <span className="auth-portal-badge">{cardBadge}</span>
            <h2>{title}</h2>
            <p>{subtitle}</p>
          </div>
          {children}
          <p className="auth-card-note">Role-scoped access for your assigned workspace.</p>
        </section>
      </main>
    </div>
  );
}
