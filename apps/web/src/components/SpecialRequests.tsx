import { useCallback, useEffect, useState } from 'react';
import { Breadcrumbs } from './Breadcrumbs';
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
const field = 'field';
const day = (d: string) => new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const amount = (v: number | null | undefined) => (v === null || v === undefined ? '--' : v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

const STATUS_STYLE: Record<SpecialRequest['status'], string> = {
  pending: 'tag-warn',
  approved: 'tag-ok',
  rejected: 'tag-bad',
};
const STATUS_LABEL: Record<SpecialRequest['status'], string> = { pending: 'In review', approved: 'Approved', rejected: 'Rejected' };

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
      <label className="flex flex-col gap-1 text-xs font-medium text-ink-soft">Price adder
        <input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} className={field} aria-label="Price adder" placeholder="0" />
      </label>
      {seesCost && (
        <label className="flex flex-col gap-1 text-xs font-medium text-ink-soft" title="Internal, admins only">Cost adder
          <input inputMode="decimal" value={cost} onChange={e => setCost(e.target.value)} className={field} aria-label="Cost adder" />
        </label>
      )}
      <label className="flex flex-col gap-1 text-xs font-medium text-ink-soft">Extra weeks
        <input inputMode="numeric" value={weeks} onChange={e => setWeeks(e.target.value)} className={field} aria-label="Lead time adder, weeks" placeholder="0" />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-ink-soft col-span-2 sm:col-span-1">Note for sales
        <input value={note} onChange={e => setNote(e.target.value)} maxLength={2000} className={field} aria-label="Note for sales" placeholder="Needed to reject" />
      </label>
      <div className="col-span-2 sm:col-span-4 flex gap-2">
        <button type="button" disabled={busy} onClick={() => decide('approved')} className="btn btn-primary">Approve</button>
        <button type="button" disabled={busy} onClick={() => decide('rejected')} className="btn btn-danger">Reject</button>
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
    <li className="py-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className={`tag ${STATUS_STYLE[r.status]}`}>{STATUS_LABEL[r.status]}</span>
        <span className="font-medium text-ink">{r.title}</span>
        <span className="text-xs text-ink-muted">{humanize(r.category)}</span>
        {showPump && r.pump && r.project_id && (
          <Link to={`/projects/${r.project_id}/configure/${r.configuration_id}`} className="text-xs link">{r.pump}</Link>
        )}
        <span className="text-xs text-ink-muted">requested {day(r.requested_at)}{r.requested_by ? ` by ${r.requested_by}` : ''}</span>
      </div>
      {r.details && <p className="mt-1 text-sm text-ink-muted whitespace-pre-wrap">{r.details}</p>}
      {r.status !== 'pending' && (
        <p className="mt-1 text-sm text-ink-soft">
          {r.status === 'approved'
            ? <>Price adder {amount(r.price_adder)}{r.cost_adder !== undefined ? `, cost adder ${amount(r.cost_adder)}` : ''}{r.lead_time_adder_weeks ? `, ${r.lead_time_adder_weeks} more week${r.lead_time_adder_weeks === 1 ? '' : 's'}` : ''}.</>
            : 'Rejected.'}
          {r.decision_note && <> {r.decision_note}</>}
          <span className="text-xs text-ink-muted"> {r.decided_at ? day(r.decided_at) : ''}{r.decided_by ? ` by ${r.decided_by}` : ''}</span>
        </p>
      )}
      <div className="mt-1.5 flex flex-wrap gap-4 text-sm">
        {canDecide && (
          <button type="button" onClick={() => setDeciding(d => !d)} className="link">
            {deciding ? 'Close' : r.status === 'pending' ? 'Approve or reject' : 'Change decision'}
          </button>
        )}
        {r.status === 'pending' && auth.can('projects') && (
          <button type="button" className="text-bad underline underline-offset-2"
            onClick={async () => {
              if (!(await confirmDialog(`Withdraw the request "${r.title}"?`, 'Withdraw'))) return;
              try { await apiDelete(`/api/special-requests/${r.id}`); onChanged(); } catch (e) { setError((e as Error).message); }
            }}>
            Withdraw
          </button>
        )}
      </div>
      {deciding && <DecideForm request={r} onDone={err => { setError(err); if (!err) { setDeciding(false); onChanged(); } }} />}
      {error && <p role="alert" className="mt-1 text-xs text-bad">{error}</p>}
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
    <section aria-label="Special requests" className="mt-6 card p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
        <h2 className="text-base font-semibold text-ink">Special requests</h2>
        <p className="text-sm text-ink-muted max-sm:order-last max-sm:basis-full sm:min-w-0 sm:flex-1">
          Need something beyond the standard options, such as a custom trim, material or test? Engineering reviews it and sets any extra price and lead time, which carry onto the quote.
          {pending > 0 && ' Quotes with this pump are on hold until the review is done.'}
        </p>
        {auth.can('projects') && !open && (
          <button type="button" onClick={() => setOpen(true)} className="btn max-sm:ml-auto">New request</button>
        )}
      </div>
      {open && (
        <form onSubmit={ask} className="mt-3 grid gap-2 sm:grid-cols-[10rem_minmax(0,1fr)]">
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-soft">Kind
            <select value={category} onChange={e => setCategory(e.target.value)} className={field}>
              {CATEGORIES.map(c => <option key={c} value={c}>{humanize(c)}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-soft">Request
            <input value={title} onChange={e => setTitle(e.target.value)} maxLength={200} required className={field} placeholder="e.g. Impeller trimmed to a special diameter" />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-soft sm:col-span-2">Details
            <textarea value={details} onChange={e => setDetails(e.target.value)} maxLength={4000} rows={2} className={field} placeholder="Why the customer needs it, sizes, standards" />
          </label>
          <div className="sm:col-span-2 flex gap-2">
            <button type="submit" className="btn btn-primary">Submit for review</button>
            <button type="button" onClick={() => setOpen(false)} className="btn">Cancel</button>
          </div>
        </form>
      )}
      {error && <p role="alert" className="mt-2 text-xs text-bad">{error}</p>}
      {requests && requests.length > 0 && (
        <ul className="mt-2 divide-y divide-line">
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
  if (!data) return <p className="text-sm text-ink-muted">{error ?? 'Loading special requests...'}</p>;
  return (
    <div className="max-w-4xl">
      <Breadcrumbs className="!mb-2" items={[{ label: 'Quotes', to: '/quotes' }, { label: 'Special requests' }]} />
      <h1 className="mb-4 text-2xl font-bold text-ink">Special requests</h1>
      <section className="card p-4 sm:p-5">
        <h2 className="text-base font-semibold text-ink">In review ({data.pending.length})</h2>
        {data.pending.length === 0
          ? <p className="mt-1.5 text-sm text-ink-soft">No requests to review. New ones are made on a pump's configurator.</p>
          : <ul className="divide-y divide-line">{data.pending.map(r => <RequestItem key={r.id} request={r} onChanged={load} showPump />)}</ul>}
      </section>
      {data.decided.length > 0 && (
        <section className="mt-4 card p-4 sm:p-5">
          <h2 className="text-base font-semibold text-ink">Recently decided</h2>
          <ul className="divide-y divide-line">{data.decided.map(r => <RequestItem key={r.id} request={r} onChanged={load} showPump />)}</ul>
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
    <Link to="/special-requests" className="text-sm text-ink-muted hover:text-ink-soft">
      Special requests{pending ? ` (${pending} in review)` : ''}
    </Link>
  );
}

