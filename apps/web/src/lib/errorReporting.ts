// Sends uncaught errors in the web app to the API, where they are grouped and shown
// under Settings, Problems on the live site. Reporting must never get in the way:
// every failure here is swallowed, repeats are sent once per page load, and a page
// sends at most MAX_PER_LOAD reports.

declare const __RELEASE__: string;

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3001';
const TOKEN_KEY = 'magnum-opus.session';
const MAX_PER_LOAD = 10;

const sent = new Set<string>();

export function reportError(error: unknown, context?: string): void {
  try {
    if (sent.size >= MAX_PER_LOAD) return;
    const err = error instanceof Error ? error : null;
    const message = (err ? `${err.name && err.name !== 'Error' ? `${err.name}: ` : ''}${err.message}` : String(error ?? '')).trim();
    if (!message) return;
    const key = `${message}|${context ?? ''}`;
    if (sent.has(key)) return;
    sent.add(key);

    let token: string | null = null;
    try { token = localStorage.getItem(TOKEN_KEY); } catch { /* private mode */ }
    const stack = [err?.stack, context].filter(Boolean).join('\n');
    void fetch(`${API_BASE}/api/errors/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ message, stack: stack || undefined, url: window.location.pathname, release: __RELEASE__ || undefined }),
      keepalive: true,
    }).catch(() => {});
  } catch { /* reporting never breaks the page */ }
}

let installed = false;
/** Listen for errors nothing else caught. Call once at start-up. */
export function installErrorReporting(): void {
  if (installed) return;
  installed = true;
  window.addEventListener('error', e => {
    // Failed images and scripts raise error events without a message; those are not app faults
    if (!e.message && !e.error) return;
    reportError(e.error ?? e.message);
  });
  window.addEventListener('unhandledrejection', e => {
    const reason = e.reason as { status?: number } | undefined;
    // An API answer the screen did not handle: a 4xx is the person's input, a 5xx is already recorded by the API
    if (reason && typeof reason.status === 'number') return;
    reportError(e.reason);
  });
}
