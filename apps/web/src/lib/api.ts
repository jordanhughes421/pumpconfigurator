import { notifyError, trackRequest } from './netStatus';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3001';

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
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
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
    try { message = JSON.parse(text).error || text; } catch { message = text; }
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
