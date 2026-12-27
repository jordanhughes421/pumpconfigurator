import { basedOn } from './basedOn';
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

export class ApiError extends Error {
  constructor(public status: number, message: string, public code = '') {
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
    if (method !== 'GET' && !path.endsWith('/validate') && !path.endsWith('/preview')) {
      notifyError(res.status >= 500 ? 'The server had a problem and your change was not saved. Try again.' : `Not saved: ${message}`);
    }
    throw new ApiError(res.status, message, code);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export function apiGet<T>(path: string): Promise<T> { return request<T>('GET', path); }
export function apiPost<T>(path: string, body: unknown): Promise<T> { return request<T>('POST', path, body); }
export function apiPut<T>(path: string, body: unknown): Promise<T> { return request<T>('PUT', path, body); }

/** Someone else changed the same thing first; the save was refused. */
export const isEditConflict = (err: unknown): boolean => err instanceof ApiError && err.code === 'EDIT_CONFLICT';

/**
 * Save a change to a record that `loaded` shows as this screen has it. The server refuses it
 * when someone else has changed one of the same fields since (see `isEditConflict`).
 */
export function apiPutEdit<T>(path: string, change: object, loaded: object | null | undefined): Promise<T> {
  return apiPut<T>(path, { ...change, based_on: basedOn(change, loaded) });
}

export function apiDelete<T = void>(path: string): Promise<T> { return request<T>('DELETE', path); }

/** Fetch a file from the API with the session and save it under the name the server gives. */
export async function apiDownload(path: string): Promise<void> {
  const done = trackRequest();
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : undefined });
  } catch (err) {
    notifyError('Cannot reach the server. Check your connection and try again.');
    throw err;
  } finally {
    done();
  }
  if (!res.ok) {
    const text = await res.text();
    let message = text;
    let code = '';
    try { const parsed = JSON.parse(text); message = parsed.error || text; code = parsed.code || ''; } catch { /* plain text */ }
    if (res.status === 401 && code === 'SIGN_IN') onSignedOut();
    throw new ApiError(res.status, message);
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'download';
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Send a file as the raw request body. Answers with the status too, because an
 * import that finds problems replies 422 with the same report a preview gives.
 */
export async function apiUpload<T>(path: string, file: Blob): Promise<{ ok: boolean; status: number; body: T }> {
  const done = trackRequest();
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: file,
    });
  } catch (err) {
    notifyError('The file was not sent because the server could not be reached.');
    throw err;
  } finally {
    done();
  }
  const text = await res.text();
  let body: unknown;
  try { body = JSON.parse(text); } catch { body = { error: text }; }
  if (!res.ok && res.status !== 422) {
    const b = body as { error?: string; code?: string };
    if (res.status === 401 && b.code === 'SIGN_IN') onSignedOut();
    throw new ApiError(res.status, b.error || 'The file could not be read.');
  }
  return { ok: res.ok, status: res.status, body: body as T };
}
