import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiDelete, apiGet, apiPost } from '../lib/api';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { useAuth } from '../lib/auth';
import { humanize } from '../lib/labels';
import { confirmDialog } from './ConfirmDialog';

export interface SpecialRequest {
  id: string;
  configuration_id: string;
  category: string;
  title: string;
  details: string | null;
  status: 'pending' | 'approved' | 'rejected';
  requested_by: string | null;
  requested_at: string;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  price_adder: number | null;
  /** Only for people who see cost */
  cost_adder?: number | null;
  lead_time_adder_weeks: number | null;
  pump?: string;
  project_id?: string;
}

const CATEGORIES = ['trim', 'material', 'test', 'documentation', 'paint', 'other'];
const field = 'bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-sm text-zinc-100 w-full';
const day = (d: string) => new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const amount = (v: number | null | undefined) => (v === null || v === undefined ? '--' : v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

const STATUS_STYLE: Record<SpecialRequest['status'], string> = {
  pending: 'bg-amber-900/40 text-amber-300 border-amber-800',
  approved: 'bg-green-900/40 text-green-300 border-green-800',
  rejected: 'bg-red-900/40 text-red-300 border-red-800',
};
const STATUS_LABEL: Record<SpecialRequest['status'], string> = { pending: 'Waiting for engineering', approved: 'Approved', rejected: 'Rejected' };

/** Who may approve or reject: engineering and admins, anyone while sign-in is off. */
export function useCanDecide() {
  const { role } = useAuth();
  return !role || role === 'engineering' || role === 'admin';
}

/** Engineering's answer: approve with adders, or reject with a reason. */
function DecideForm({ request, onDone }: { request: SpecialRequest; onDone: (error: string | null) => void }) {
  const { role } = useAuth();
  const seesCost = !role || role === 'admin';
  const [price, setPrice] = useState(request.price_adder?.toString() ?? '');
  const [cost, setCost] = useState(request.cost_adder?.toString() ?? '');
  const [weeks, setWeeks] = useState(request.lead_time_adder_weeks?.toString() ?? '');
  const [note, setNote] = useState(request.decision_note ?? '');
  const [busy, setBusy] = useState(false);
  const decide = async (status: 'approved' | 'rejected') => {
    setBusy(true);
    try {
      await apiPost(`/api/special-requests/${request.id}/decide`, {
        status, note: note.trim() || null,
        ...(status === 'approved' ? { price_adder: price, lead_time_adder_weeks: weeks || null, ...(seesCost ? { cost_adder: cost || null } : {}) } : {}),
      });
      onDone(null);
    } catch (e) {
      onDone((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-2 grid gap-2 grid-cols-2 sm:grid-cols-[repeat(3,minmax(0,8rem))_minmax(0,1fr)] items-end" data-no-guard>
      <label className="flex flex-col gap-0.5 text-[11px] text-zinc-500">Price adder
        <input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} className={field} aria-label="Price adder" placeholder="0" />
      </label>
      {seesCost && (
        <label className="flex flex-col gap-0.5 text-[11px] text-zinc-500" title="Internal, admins only">Cost adder
          <input inputMode="decimal" value={cost} onChange={e => setCost(e.target.value)} className={field} aria-label="Cost adder" />
        </label>
      )}
      <label className="flex flex-col gap-0.5 text-[11px] text-zinc-500">Extra weeks
        <input inputMode="numeric" value={weeks} onChange={e => setWeeks(e.target.value)} className={field} aria-label="Lead time adder, weeks" placeholder="0" />
      </label>
      <label className="flex flex-col gap-0.5 text-[11px] text-zinc-500 col-span-2 sm:col-span-1">Note for sales
        <input value={note} onChange={e => setNote(e.target.value)} maxLength={2000} className={field} aria-label="Note for sales" placeholder="Needed to reject" />
      </label>
      <div className="col-span-2 sm:col-span-4 flex gap-2">
        <button type="button" disabled={busy} onClick={() => decide('approved')} className="px-3 py-1.5 text-sm font-medium rounded bg-green-700 hover:bg-green-600 text-white disabled:opacity-40">Approve</button>
        <button type="button" disabled={busy} onClick={() => decide('rejected')} className="px-3 py-1.5 text-sm rounded border border-red-800 text-red-300 hover:bg-red-950 disabled:opacity-40">Reject</button>
      </div>
    </div>
  );
}

/** One request with its state, and the actions the person looking may take. */
export function RequestItem({ request, onChanged, showPump = false }: { request: SpecialRequest; onChanged: () => void; showPump?: boolean }) {
  const auth = useAuth();
  const canDecide = useCanDecide();
  const [deciding, setDeciding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const r = request;
  return (
    <li className="py-2">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className={`text-[11px] px-1.5 py-0.5 rounded border ${STATUS_STYLE[r.status]}`}>{STATUS_LABEL[r.status]}</span>
        <span className="font-medium text-zinc-100">{r.title}</span>
        <span className="text-xs text-zinc-500">{humanize(r.category)}</span>
        {showPump && r.pump && r.project_id && (
          <Link to={`/projects/${r.project_id}/configure/${r.configuration_id}`} className="text-xs text-blue-400 hover:text-blue-300 underline">{r.pump}</Link>
        )}
        <span className="text-xs text-zinc-500">asked {day(r.requested_at)}{r.requested_by ? ` by ${r.requested_by}` : ''}</span>
      </div>
      {r.details && <p className="mt-1 text-sm text-zinc-400 whitespace-pre-wrap">{r.details}</p>}
      {r.status !== 'pending' && (
        <p className="mt-1 text-sm text-zinc-300">
          {r.status === 'approved'
            ? <>Price adder {amount(r.price_adder)}{r.cost_adder !== undefined ? `, cost adder ${amount(r.cost_adder)}` : ''}{r.lead_time_adder_weeks ? `, ${r.lead_time_adder_weeks} more week${r.lead_time_adder_weeks === 1 ? '' : 's'}` : ''}.</>
            : 'Rejected.'}
          {r.decision_note && <> {r.decision_note}</>}
          <span className="text-xs text-zinc-500"> {r.decided_at ? day(r.decided_at) : ''}{r.decided_by ? ` by ${r.decided_by}` : ''}</span>
        </p>
      )}
      <div className="mt-1 flex flex-wrap gap-3 text-xs">
        {canDecide && (
          <button type="button" onClick={() => setDeciding(d => !d)} className="text-blue-400 hover:text-blue-300 underline">
            {deciding ? 'Close' : r.status === 'pending' ? 'Approve or reject' : 'Change decision'}
          </button>
        )}
        {r.status === 'pending' && auth.can('projects') && (
          <button type="button" className="text-red-400 hover:text-red-300 underline"
            onClick={async () => {
              if (!(await confirmDialog(`Withdraw the request "${r.title}"?`, 'Withdraw'))) return;
              try { await apiDelete(`/api/special-requests/${r.id}`); onChanged(); } catch (e) { setError((e as Error).message); }
            }}>
            Withdraw
          </button>
        )}
      </div>
      {deciding && <DecideForm request={r} onDone={err => { setError(err); if (!err) { setDeciding(false); onChanged(); } }} />}
      {error && <p role="alert" className="mt-1 text-xs text-red-400">{error}</p>}
    </li>
  );
}

/** The special requests of one pump, with the form to ask for one. On the configurator. */
export function SpecialRequests({ configId, quiet = false }: { configId: string; /** Show nothing until the pump has a request */ quiet?: boolean }) {
  const auth = useAuth();
  const [requests, setRequests] = useState<SpecialRequest[] | null>(null);
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState('trim');
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    apiGet<{ requests: SpecialRequest[] }>(`/api/special-requests/pump/${configId}`).then(d => setRequests(d.requests)).catch((e: Error) => setError(e.message));
  }, [configId]);
  useEffect(load, [load]);

  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const d = await apiPost<{ requests: SpecialRequest[] }>(`/api/special-requests/pump/${configId}`, { category, title, details: details || null });
      setRequests(d.requests);
      setTitle(''); setDetails(''); setOpen(false); setError(null);
    } catch (err) { setError((err as Error).message); }
  };

  if (quiet && !requests?.length) return null;
  const pending = requests?.filter(r => r.status === 'pending').length ?? 0;
  return (
    <section aria-label="Special requests" className="mt-6 border border-zinc-800 rounded-lg bg-zinc-900 p-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
        <h2 className="text-sm font-semibold text-zinc-100">Special requests</h2>
        <p className="text-xs text-zinc-500 max-sm:order-last max-sm:basis-full sm:min-w-0 sm:flex-1">
          Something outside the standard options, such as a special trim, material or test. Engineering approves it with a price and lead time adder that go on the quote.
          {pending > 0 && ' A quote with this pump cannot be issued until engineering has answered.'}
        </p>
        {auth.can('projects') && !open && (
          <button type="button" onClick={() => setOpen(true)} className="max-sm:ml-auto px-3 py-1.5 text-sm rounded border border-zinc-700 text-zinc-200 hover:bg-zinc-800">Ask engineering</button>
        )}
      </div>
      {open && (
        <form onSubmit={ask} className="mt-3 grid gap-2 sm:grid-cols-[10rem_minmax(0,1fr)]">
          <label className="flex flex-col gap-0.5 text-[11px] text-zinc-500">Kind
            <select value={category} onChange={e => setCategory(e.target.value)} className={field}>
              {CATEGORIES.map(c => <option key={c} value={c}>{humanize(c)}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-0.5 text-[11px] text-zinc-500">What is asked for
            <input value={title} onChange={e => setTitle(e.target.value)} maxLength={200} required className={field} placeholder="e.g. Impeller trimmed to a special diameter" />
          </label>
          <label className="flex flex-col gap-0.5 text-[11px] text-zinc-500 sm:col-span-2">Details for engineering
            <textarea value={details} onChange={e => setDetails(e.target.value)} maxLength={4000} rows={2} className={field} placeholder="Why the customer needs it, sizes, standards" />
          </label>
          <div className="sm:col-span-2 flex gap-2">
            <button type="submit" className="px-3 py-1.5 text-sm font-medium rounded bg-blue-600 hover:bg-blue-500 text-white">Send to engineering</button>
            <button type="button" onClick={() => setOpen(false)} className="px-3 py-1.5 text-sm rounded text-zinc-400 hover:text-zinc-200">Cancel</button>
          </div>
        </form>
      )}
      {error && <p role="alert" className="mt-2 text-xs text-red-400">{error}</p>}
      {requests && requests.length > 0 && (
        <ul className="mt-2 divide-y divide-zinc-800">
          {requests.map(r => <RequestItem key={r.id} request={r} onChanged={load} />)}
        </ul>
      )}
    </section>
  );
}

/** The engineering queue: every request waiting for an answer, then recent decisions. */
export function SpecialRequestsPage() {
  const [data, setData] = useState<{ pending: SpecialRequest[]; decided: SpecialRequest[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    Promise.all([
      apiGet<{ requests: SpecialRequest[] }>('/api/special-requests?status=pending'),
      apiGet<{ requests: SpecialRequest[] }>('/api/special-requests'),
    ]).then(([p, all]) => setData({ pending: p.requests, decided: all.requests.filter(r => r.status !== 'pending').slice(0, 30) }))
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);
  useDocumentTitle('Special requests');
  if (!data) return <p className="text-sm text-zinc-500">{error ?? 'Loading special requests...'}</p>;
  return (
    <div className="max-w-4xl">
      <div className="flex flex-wrap items-baseline gap-3 mb-3">
        <h1 className="text-xl font-semibold text-zinc-100">Special requests</h1>
        <Link to="/quotes" className="text-sm text-zinc-400 hover:text-zinc-200">All quotes</Link>
      </div>
      <section className="border border-zinc-800 rounded-lg bg-zinc-900 p-4">
        <h2 className="text-sm font-semibold text-zinc-100">Waiting for engineering ({data.pending.length})</h2>
        {data.pending.length === 0
          ? <p className="mt-1 text-sm text-zinc-500">Nothing waiting. Sales asks from a pump's configurator.</p>
          : <ul className="divide-y divide-zinc-800">{data.pending.map(r => <RequestItem key={r.id} request={r} onChanged={load} showPump />)}</ul>}
      </section>
      {data.decided.length > 0 && (
        <section className="mt-4 border border-zinc-800 rounded-lg bg-zinc-900 p-4">
          <h2 className="text-sm font-semibold text-zinc-100">Recently decided</h2>
          <ul className="divide-y divide-zinc-800">{data.decided.map(r => <RequestItem key={r.id} request={r} onChanged={load} showPump />)}</ul>
        </section>
      )}
    </div>
  );
}

/** A link to the queue with the count waiting, for the quotes list. */
export function SpecialRequestsLink() {
  const [pending, setPending] = useState<number | null>(null);
  useEffect(() => { apiGet<{ pending: number }>('/api/special-requests?status=pending').then(d => setPending(d.pending)).catch(() => setPending(null)); }, []);
  return (
    <Link to="/special-requests" className="text-sm text-zinc-400 hover:text-zinc-200">
      Special requests{pending ? ` (${pending} waiting)` : ''}
    </Link>
  );
}

