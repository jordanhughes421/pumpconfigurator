import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { create } from 'zustand';
import { apiGet, apiPost, apiPut } from '../lib/api';
import { useAuth } from '../lib/auth';
import { confirmDialog } from './ConfirmDialog';
import { SettingsSection } from './catalog/SettingsSection';

interface Problem {
  id: string; source: 'api' | 'web'; message: string; stack: string | null; location: string | null; release: string | null;
  user_agent: string | null; user_name: string | null; count: number; first_seen_at: string; last_seen_at: string; resolved_at: string | null;
}
interface ProblemList { open: number; resolved: number; errors: Problem[] }
interface AlertSettings { webhook: string | null; webhook_set: boolean; webhook_from_environment: boolean }

const quiet = 'btn btn-sm';
const when = (d: string) => new Date(d).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const message = (err: unknown) => (err instanceof Error && err.message ? err.message : 'That did not work. Try again.');

/** May this person see the problem list? Admins of the company that runs the site, or everyone while sign-in is off. */
function useSeesProblems() {
  const { signInRequired, role, runsSite } = useAuth();
  return !signInRequired || (runsSite && role === 'admin');
}

const useProblemCount = create<{ open: number; set: (open: number) => void }>(set => ({ open: 0, set: open => set({ open }) }));

/** Number of open problems, for the mark on the Settings link. Zero for people who cannot see the list. */
export function useOpenProblems(): number {
  const sees = useSeesProblems();
  const { open, set } = useProblemCount();
  useEffect(() => {
    if (!sees) return;
    apiGet<{ open: number }>('/api/errors/summary').then(s => set(s.open)).catch(() => {});
  }, [sees, set]);
  return sees ? open : 0;
}

function AlertAddress() {
  const [settings, setSettings] = useState<AlertSettings | null>(null);
  const [url, setUrl] = useState('');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { apiGet<AlertSettings>('/api/errors/settings').then(setSettings).catch(() => {}); }, []);

  const run = async (work: () => Promise<string>) => {
    setBusy(true); setNote(null);
    try { setNote({ ok: true, text: await work() }); } catch (err) { setNote({ ok: false, text: message(err) }); }
    setBusy(false);
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      setSettings(await apiPut<AlertSettings>('/api/errors/settings', { webhook_url: url.trim() }));
      setUrl('');
      return 'Saved. Send a test alert to check that it arrives.';
    });
  };
  const clear = async () => {
    if (!(await confirmDialog('Stop sending alerts? Problems are still recorded here.', 'Stop alerts'))) return;
    run(async () => { setSettings(await apiPut<AlertSettings>('/api/errors/settings', { webhook_url: null })); return 'Alerts are off.'; });
  };

  return (
    <div className="mt-8">
      <h3 className="text-base font-semibold text-ink">Alerts</h3>
      <p className="mt-1 max-w-2xl text-sm text-ink-soft">
        A message is sent the first time a problem happens and when a resolved one comes back, at most once an hour per problem.
        Paste an incoming webhook address from Slack, Microsoft Teams or Discord.
      </p>
      {settings?.webhook_set && (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-ink-soft">
          <span>Alerts go to <span className="tabular-nums text-ink-soft">{settings.webhook}</span>{settings.webhook_from_environment ? ' (set on the server)' : ''}</span>
          <button type="button" disabled={busy} className={quiet}
            onClick={() => run(async () => { await apiPost('/api/errors/settings/test', {}); return 'Test alert sent. Check the channel.'; })}>
            Send a test alert
          </button>
          {!settings.webhook_from_environment && <button type="button" disabled={busy} onClick={clear} className={quiet}>Stop alerts</button>}
        </p>
      )}
      <form onSubmit={save} className="mt-3 flex flex-wrap items-end gap-2">
        <label className="min-w-[14rem] flex-1">
          <span className="field-label">{settings?.webhook_set ? 'New alert address' : 'Alert address'}</span>
          <input required type="url" maxLength={500} placeholder="https://hooks.slack.com/services/..." autoComplete="off"
            value={url} onChange={e => setUrl(e.target.value)} className="field" />
        </label>
        <button type="submit" disabled={busy || !url.trim()} className="btn">Save address</button>
      </form>
      {note && <p className={`mt-2 text-sm ${note.ok ? 'text-ok' : 'text-warn'}`} role={note.ok ? 'status' : 'alert'}>{note.text}</p>}
    </div>
  );
}

function List() {
  const [view, setView] = useState<'open' | 'resolved'>('open');
  const [data, setData] = useState<ProblemList | null>(null);
  const [error, setError] = useState('');
  const setCount = useProblemCount(s => s.set);

  const load = useCallback(async () => {
    try {
      const d = await apiGet<ProblemList>(`/api/errors?status=${view}`);
      setData(d); setCount(d.open); setError('');
    } catch (err) { setError(message(err)); }
  }, [view, setCount]);
  useEffect(() => { load(); }, [load]);

  const act = async (work: () => Promise<unknown>) => {
    try { await work(); await load(); } catch (err) { setError(message(err)); }
  };
  const resolveAll = async () => {
    if (!(await confirmDialog(`Mark all ${data?.open} problems as resolved? Any that happen again come back to this list and send an alert.`, 'Mark all resolved'))) return;
    act(() => apiPost('/api/errors/resolve-all', {}));
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Problems to show" className="flex rounded border border-line-strong overflow-hidden text-sm">
          {(['open', 'resolved'] as const).map(v => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}
              className={`px-3 py-1.5 ${view === v ? 'bg-brand-soft font-medium text-brand' : 'bg-white text-ink-soft hover:text-ink'}`}>
              {v === 'open' ? 'Open' : 'Resolved'}{data ? ` (${v === 'open' ? data.open : data.resolved})` : ''}
            </button>
          ))}
        </div>
        <button type="button" onClick={load} className={quiet}>Refresh</button>
        {view === 'open' && !!data?.open && data.open > 1 && <button type="button" onClick={resolveAll} className={quiet}>Mark all resolved</button>}
      </div>
      {error && <p className="mt-2 text-sm text-warn" role="alert">{error}</p>}
      {data === null && !error && <p className="mt-3 text-sm text-ink-soft">Loading...</p>}
      {data && data.errors.length === 0 && (
        <p className="mt-3 text-sm text-ink-soft">
          {view === 'open' ? 'No open problems. Errors in the app or on the server show up here as they happen.' : 'Nothing has been marked resolved yet.'}
        </p>
      )}
      {data && data.errors.length > 0 && (
        <ul aria-label={view === 'open' ? 'Open problems' : 'Resolved problems'} className="card mt-3 divide-y divide-line">
          {data.errors.map(p => (
            <li key={p.id} className="px-4 py-3">
              <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-medium text-ink">{p.message.length > 300 ? `${p.message.slice(0, 300)}...` : p.message}</p>
                  <p className="text-xs text-ink-muted mt-0.5">
                    {p.source === 'api' ? 'Server' : 'Web app'}{p.location ? `, ${p.location}` : ''}. Happened {p.count === 1 ? 'once' : `${p.count} times`}, last {when(p.last_seen_at)}{p.count > 1 ? `, first ${when(p.first_seen_at)}` : ''}.
                  </p>
                </div>
                <button type="button" className={quiet} onClick={() => act(() => apiPut(`/api/errors/${p.id}`, { resolved: !p.resolved_at }))}>
                  {p.resolved_at ? 'Reopen' : 'Mark resolved'}
                </button>
              </div>
              <details className="mt-1.5 text-xs text-ink-muted">
                <summary className="cursor-pointer hover:text-ink-soft">Details</summary>
                <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
                  {p.user_name && <><dt>Last seen by</dt><dd className="text-ink-muted">{p.user_name}</dd></>}
                  {p.release && <><dt>Version</dt><dd className="tabular-nums text-ink-muted">{p.release.slice(0, 7)}</dd></>}
                  {p.user_agent && <><dt>Browser</dt><dd className="text-ink-muted break-words">{p.user_agent}</dd></>}
                </dl>
                {p.stack && <pre className="mt-1.5 p-2 rounded bg-ground border border-line text-xs text-ink-muted overflow-x-auto max-h-64">{p.stack}</pre>}
              </details>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Settings section: what has gone wrong on the live site, and where alerts are sent. */
export function ErrorsPanel() {
  const sees = useSeesProblems();
  const location = useLocation();
  const focus = (location.state as { section?: string } | null)?.section === 'problems' || location.hash === '#problems';
  if (!sees) return null;
  return (
    <SettingsSection id="problems" focus={focus} title="Problems on the live site"
      note="Errors in the web app and on the server are recorded here. Mark a problem resolved once it is fixed; if it happens again it comes back.">
      <List />
      <AlertAddress />
    </SettingsSection>
  );
}
