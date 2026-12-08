import { create } from 'zustand';
import { apiGet, apiPost, hasSessionToken, setSessionToken, setSignedOutHandler } from './api';

// Sign-in and roles on the web side. The server decides what a person may change; this
// store mirrors its answer so screens can hide controls a role cannot use.
//
// Until the first admin account exists the app is open: `signInRequired` is false,
// `user` is null and `can()` allows everything.

export type Role = 'admin' | 'engineering' | 'sales';
export type Area = 'projects' | 'catalog' | 'prices' | 'settings' | 'users';
export interface SessionUser { id: string; name: string; email: string; role: Role }

interface Status {
  sign_in_required: boolean;
  user: SessionUser | null;
  roles: Record<Role, string>;
  areas: Record<Area, Role[]>;
}

interface AuthState {
  /** False until the server has said whether sign-in is on and who this is. */
  ready: boolean;
  /** The server could not be reached for the first check. */
  failed: boolean;
  signInRequired: boolean;
  user: SessionUser | null;
  roleLabels: Record<Role, string>;
  areas: Record<Area, Role[]> | null;
  load: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  /** Creates the first admin account, which switches sign-in on. */
  setup: (fields: { name: string; email: string; password: string }) => Promise<void>;
  logout: () => Promise<void>;
}

const DEFAULT_LABELS: Record<Role, string> = { admin: 'Admin', engineering: 'Engineering', sales: 'Sales' };

export const useAuthStore = create<AuthState>((set, get) => ({
  ready: false,
  failed: false,
  signInRequired: false,
  user: null,
  roleLabels: DEFAULT_LABELS,
  areas: null,
  load: async () => {
    try {
      const s = await apiGet<Status>('/api/auth/status');
      if (!s.user && hasSessionToken()) setSessionToken(null);
      set({ ready: true, failed: false, signInRequired: s.sign_in_required, user: s.user, roleLabels: s.roles, areas: s.areas });
    } catch {
      set({ ready: true, failed: !get().ready });
    }
  },
  login: async (email, password) => {
    const r = await apiPost<{ token: string; user: SessionUser }>('/api/auth/login', { email, password });
    setSessionToken(r.token);
    set({ signInRequired: true, user: r.user });
  },
  setup: async (fields) => {
    const r = await apiPost<{ token: string; user: SessionUser }>('/api/auth/setup', fields);
    setSessionToken(r.token);
    set({ signInRequired: true, user: r.user });
  },
  logout: async () => {
    try { await apiPost('/api/auth/logout', {}); } catch { /* signed out on this device either way */ }
    setSessionToken(null);
    set({ user: null });
  },
}));

// The server ended the session (expired, password changed, account switched off, or sign-in was just set up).
setSignedOutHandler(() => {
  setSessionToken(null);
  useAuthStore.setState({ user: null, signInRequired: true });
});

/**
 * Who is signed in and what they may change.
 * `can('catalog')` is true for everyone while sign-in is not set up.
 */
export function useAuth() {
  const { user, signInRequired, areas, roleLabels } = useAuthStore();
  const role = user?.role ?? null;
  const can = (area: Area): boolean => {
    if (!signInRequired) return true;
    if (!role) return false;
    return areas ? areas[area].includes(role) : role === 'admin';
  };
  /** Internal cost and margin are for admins; nothing is hidden while sign-in is off */
  const seesCost = !signInRequired || role === 'admin';
  return { user, role, roleLabel: role ? roleLabels[role] : null, signInRequired, can, seesCost };
}
