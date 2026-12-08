import { notifyError, trackRequest } from './netStatus';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3001';

const TOKEN_KEY = 'magnum-opus.session';
let token: string | null = null;
try { token = localStorage.getItem(TOKEN_KEY); } catch { /* private mode: signed in for this tab only */ }

/** The session token sent with every request. Null signs out on this device. */
export function setSessionToken(next: string | null) {
  token = next;
  try { if (next) localStorage.setItem(TOKEN_KEY, next); else localStorage.removeItem(TOKEN_KEY); } catch { /* private mode */ }
}
export const hasSessionToken = () => token !== null;

let onSignedOut: () => void = () => {};
/** Called when the server says the session is over, so the sign-in screen can take over. */
export function setSignedOutHandler(fn: () => void) { onSignedOut = fn; }

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const done = trackRequest();
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    // Network failure: nothing reached the server.
    notifyError(method === 'GET'
      ? 'Cannot reach the server. Check your connection and reload.'
      : 'Your change was not saved because the server could not be reached.');
    throw err;
  } finally {
    done();
  }
  if (!res.ok) {
    const text = await res.text();
    let message: string;
    let code = '';
    try { const parsed = JSON.parse(text); message = parsed.error || text; code = parsed.code || ''; } catch { message = text; }
    if (res.status === 401 && code === 'SIGN_IN') {
      // The session ended or sign-in was switched on: the sign-in screen explains, no toast needed.
      onSignedOut();
      throw new ApiError(res.status, message);
    }
    // Failed writes are otherwise easy to miss: many callers save in the background.
    // Validation runs are POSTs but report their own state in the status chip.
    if (method !== 'GET' && !path.endsWith('/validate')) {
      notifyError(res.status >= 500 ? 'The server had a problem and your change was not saved. Try again.' : `Not saved: ${message}`);
    }
    throw new ApiError(res.status, message);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export function apiGet<T>(path: string): Promise<T> { return request<T>('GET', path); }
export function apiPost<T>(path: string, body: unknown): Promise<T> { return request<T>('POST', path, body); }
export function apiPut<T>(path: string, body: unknown): Promise<T> { return request<T>('PUT', path, body); }
export function apiDelete(path: string): Promise<void> { return request<void>('DELETE', path); }
