import { create } from 'zustand';
import { apiGet, apiPost, hasSessionToken, setSessionToken, setSignedOutHandler } from './api';
import { clearCompanyData, ownCompanyData } from './companyStorage';

// Sign-in and roles on the web side. The server decides what a person may change; this
// store mirrors its answer so screens can hide controls a role cannot use.
//
// Everyone belongs to one company and sees only that company's data. Where sign-in is
// switched off (local development) `signInRequired` is false, `user` is null and `can()`
// allows everything.

export type Role = 'admin' | 'engineering' | 'sales';
export type Area = 'projects' | 'catalog' | 'prices' | 'settings' | 'users';
export interface SessionUser {
  id: string; name: string; email: string; role: Role;
  company: { id: string; name: string; two_step_required: boolean };
  /** This person's company also runs the site, so its admins see problems on it. */
  runs_site: boolean;
  /** Has opened a link sent to their address. */
  email_verified: boolean;
  /** Types a code from an authenticator app at sign-in. */
  two_step: boolean;
}
export interface Invitation { company: string; email: string; role: Role }

interface Status {
  sign_in_required: boolean;
  sign_up_open: boolean;
  claim_open: boolean;
  email_on: boolean;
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
  /** New companies may create an account. */
  signUpOpen: boolean;
  /** The data from before accounts existed waits for its owner. */
  claimOpen: boolean;
  /** The server sends email, so sign-up is confirmed by email and a password can be reset. */
  emailOn: boolean;
  user: SessionUser | null;
  roleLabels: Record<Role, string>;
  areas: Record<Area, Role[]> | null;
  load: () => Promise<void>;
  /** Answers true when the password is right and a code is still needed. */
  login: (email: string, password: string, code?: string) => Promise<boolean>;
  /** Creates a company with its first admin. */
  signup: (fields: { company: string; name: string; email: string; password: string }) => Promise<void>;
  /** Sends the link that finishes the sign-up, where the server sends email. */
  requestSignup: (fields: { company: string; name: string; email: string }) => Promise<void>;
  /** Creates the company from the emailed link. */
  confirmSignup: (fields: { token: string; company: string; name: string; password: string }) => Promise<void>;
  /** Sets a new password from the emailed link. Answers true when the person still has to sign in, with a code. */
  resetPassword: (token: string, password: string) => Promise<boolean>;
  /** Accepts an invitation to a company. */
  join: (token: string, fields: { name: string; password: string }) => Promise<void>;
  /** Makes the admin who owns the data from before accounts existed. */
  setup: (fields: { name: string; email: string; password: string; claim_code?: string }) => Promise<void>;
  /** Signs out and loads the page `to` afresh, so nothing of this company stays behind. */
  logout: (to?: string) => Promise<void>;
}

const DEFAULT_LABELS: Record<Role, string> = { admin: 'Admin', engineering: 'Engineering', sales: 'Sales' };

/** The password was right, but the person uses two-step sign-in. */
interface NeedsCode { two_step: true }
interface Session { token: string; user: SessionUser }

/** Who this tab has loaded data for, so that nobody else is shown what is still in memory. */
let loadedFor: string | null = null;

function enter({ token, user }: Session, set: (s: Partial<AuthState>) => void, goHome: boolean) {
  setSessionToken(token);
  ownCompanyData(user.company.id, false);
  // A full page load empties every store
  if (goHome || (loadedFor !== null && loadedFor !== user.id)) { window.location.assign('/'); return; }
  loadedFor = user.id;
  set({ signInRequired: true, user });
}

export const useAuthStore = create<AuthState>((set, get) => ({
  ready: false,
  failed: false,
  signInRequired: false,
  signUpOpen: false,
  claimOpen: false,
  emailOn: false,
  user: null,
  roleLabels: DEFAULT_LABELS,
  areas: null,
  load: async () => {
    try {
      const s = await apiGet<Status>('/api/auth/status');
      if (!s.user && hasSessionToken()) setSessionToken(null);
      if (s.user && ownCompanyData(s.user.company.id, true)) { window.location.reload(); return; }
      loadedFor = s.user?.id ?? (s.sign_in_required ? loadedFor : 'everyone');
      set({ ready: true, failed: false, signInRequired: s.sign_in_required, signUpOpen: s.sign_up_open, claimOpen: s.claim_open, emailOn: s.email_on, user: s.user, roleLabels: s.roles, areas: s.areas });
    } catch {
      set({ ready: true, failed: !get().ready });
    }
  },
  login: async (email, password, code) => {
    const answer = await apiPost<Session | NeedsCode>('/api/auth/login', { email, password, code });
    if ('two_step' in answer) return true;
    enter(answer, set, false);
    return false;
  },
  signup: async (fields) => { enter(await apiPost<Session>('/api/auth/signup', fields), set, true); },
  requestSignup: async (fields) => { await apiPost('/api/auth/signup', fields); },
  confirmSignup: async (fields) => { enter(await apiPost<Session>('/api/auth/signup/confirm', fields), set, true); },
  resetPassword: async (token, password) => {
    const answer = await apiPost<Session | NeedsCode>('/api/auth/password/reset', { token, password });
    if ('two_step' in answer) return true;
    enter(answer, set, true);
    return false;
  },
  join: async (token, fields) => { enter(await apiPost<Session>(`/api/auth/join/${encodeURIComponent(token)}`, fields), set, true); },
  setup: async (fields) => { enter(await apiPost<Session>('/api/auth/setup', fields), set, true); },
  logout: async (to = '/') => {
    try { await apiPost('/api/auth/logout', {}); } catch { /* signed out on this device either way */ }
    setSessionToken(null);
    clearCompanyData();
    window.location.assign(to);
  },
}));

// The server ended the session (expired, password changed or account switched off).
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
  const company = user?.company ?? null;
  /** Whether this company runs the site and may see what goes wrong on it */
  const runsSite = !signInRequired || user?.runs_site === true;
  return { user, company, runsSite, role, roleLabel: role ? roleLabels[role] : null, signInRequired, can, seesCost };
}
