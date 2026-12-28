import { useCallback, useEffect, useRef, useState } from 'react';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { apiDelete, apiGet, apiPost, apiPut, apiPutEdit, isEditConflict } from '../lib/api';
import { confirmDialog } from '../components/ConfirmDialog';
import { count, humanize } from '../lib/labels';
import { money } from '../lib/money';
import { useUnits, type UnitFormat } from '../lib/units';
import { SheetFooter } from '../components/SheetFooter';
import { burst, reducedMotion, useFlash } from '../lib/motion';
import { Loading } from '../components/Loading';
import { RollingMoney } from '../components/RollingMoney';
import { Fold } from '../components/Fold';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { SheetBrand } from '../components/SheetBrand';
import { useAuth } from '../lib/auth';
import { checkText, type CheckMessage } from '../lib/pumpChecks';

// One quote: the pumps offered, prices and terms. The current state is edited here;
// "Issue" freezes it as a numbered revision that can be opened, printed and compared.

interface SnapshotLine {
  configuration_id: string;
  tag: string | null;
  service: string | null;
  model_code: string;
  size: string;
  hi_type_code: string;
  duty_flow_m3h: number;
  duty_head_m: number;
  impeller_trim_mm: number | null;
  speed_rpm: number | null;
  motor: string | null;
  motor_power_kw: number | null;
  drive?: string | null;
  construction: string | null;
  hydraulic_code: string | null;
  seal_type: string | null;
  quantity: number;
  unit_price: number;
  extended: number;
  complete: boolean;
  unpriced: number;
  lead_time_weeks?: number | null;
  lead_time_item?: string | null;
  model_id?: string;
  model_revision?: number;
  /** What there was to review on the pump when the revision was issued; absent when it was not checked */
  warnings?: CheckMessage[];
}

interface Snapshot {
  quote: { number: string; customer_name: string | null; customer_ref: string | null; validity_days: number; lead_time: string | null; notes: string | null };
  project: { id: string; name: string };
  price_book: { name: string; currency: string; is_sample: boolean } | null;
  lines: SnapshotLine[];
  totals: { subtotal: number; discount_pct: number; discount: number; total: number; complete: boolean };
}

const weeks = (n: number) => `${n} week${n === 1 ? '' : 's'}`;

/** The quote ships when its slowest pump does. No figure while any pump has no lead time. */
function quoteLeadTime(lines: SnapshotLine[]): { weeks: number | null } {
  if (lines.length === 0 || lines.some(l => l.lead_time_weeks == null)) return { weeks: null };
  return { weeks: Math.max(...lines.map(l => l.lead_time_weeks as number)) };
}

export interface Change { where: string; what: string; before: string | number | null; after: string | number | null; quantity?: 'flow' | 'head' | 'length' | 'power' | 'money' | 'temp' | 'pressure' | 'mass' }

export interface QuoteSummary {
  id: string;
  number: string;
  project_id: string;
  project_name?: string;
  customer_name: string | null;
  status: 'draft' | 'issued' | 'won' | 'lost';
  updated_at: string;
  revision: number | null;
  issued_at: string | null;
  lines?: number;
  /** The pumps on the quote (in the quote list). */
  configuration_ids?: string[];
}

interface QuoteData {
  quote: QuoteSummary & { customer_ref: string | null; discount_pct: number; validity_days: number; lead_time: string | null; notes: string | null };
  live: Snapshot;
  revisions: { revision: number; issued_at: string; issued_by?: string | null; margin_pct?: number | null; override_reason?: string | null; warnings?: number; note: string | null; total: number; currency: string | null }[];
  changes_since_issue: Change[];
  /** Where the discount stands against the limit of the person looking */
  discount?: { limit: number | null; over: boolean; approved: boolean; blocked: boolean; approvable: boolean; approved_pct: number | null; approved_by: string | null; approved_at: string | null };
  /** Internal cost and margin of the current state after discount; null unless the person may see cost */
  margin?: { net: number; cost: number | null; margin: number | null; margin_pct: number | null; complete: boolean; lines: Record<string, { unit_cost: number | null; margin_pct: number | null }> } | null;
  /** The customer link, when it is on */
  customer_link?: { token: string; show_prices: boolean; created_by: string | null; created_at: string; views: number; last_viewed_at: string | null } | null;
  order_pack?: { id: string; number: string; created_at: string } | null;
  /** Why issuing waits on engineering's answer to special requests */
  special_requests_waiting?: string | null;
  /** Why the quote can no longer be edited, once it is won or ordered */
  locked?: string | null;
  /** The customer's acceptance through the link */
  acceptance?: { at: string; by: string | null; email: string | null; po: string | null; note: string | null; revision: number | null } | null;
  available: { configuration_id: string; tag: string | null; model_code: string; size: string }[];
}

/** What stops the pumps on the quote from being offered */
interface QuoteReadiness {
  ready: boolean;
  can_override: boolean;
  pumps: { configuration_id: string; pump: string; blocks: string[]; warnings: CheckMessage[] }[];
}

interface Comparison {
  from: { label: string; issued_at: string | null; total: number };
  to: { label: string; issued_at: string | null; total: number };
  currency: string | null;
  changes: Change[];
}

export const QUOTE_STATUS_LABELS: Record<QuoteSummary['status'], string> = { draft: 'Draft', issued: 'Issued', won: 'Won', lost: 'Lost' };

const field = 'bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-sm text-zinc-100 w-full disabled:opacity-60';
const label = 'flex flex-col gap-0.5 text-[11px] text-zinc-400 min-w-0';
const day = (d: string | Date) => new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

function changeValue(v: Change['before'], q: Change['quantity'], u: UnitFormat, currency: string): string {
  if (v === null || v === '') return 'none';
  if (typeof v !== 'number') return v;
  if (q === 'money') return money(v, currency);
  if (q) return u.fmt(v, q);
  return String(v);
}

export function ChangeList({ changes, currency }: { changes: Change[]; currency: string }) {
  const u = useUnits();
  if (changes.length === 0) return <p className="text-sm text-zinc-500">No differences.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs min-w-[480px]">
        <thead>
          <tr className="text-[11px] uppercase tracking-wider text-zinc-500 border-b border-zinc-800">
            <th scope="col" className="py-1 pr-3 font-semibold">Where</th>
            <th scope="col" className="py-1 pr-3 font-semibold">What changed</th>
            <th scope="col" className="py-1 pr-3 font-semibold">Before</th>
            <th scope="col" className="py-1 font-semibold">After</th>
          </tr>
        </thead>
        <tbody>
          {changes.map((c, i) => (
            <tr key={i} className="border-b border-zinc-800/60 align-top">
              <td className="py-1 pr-3 text-zinc-300 whitespace-nowrap">{c.where}</td>
              <td className="py-1 pr-3 text-zinc-300">{c.what}</td>
              <td className="py-1 pr-3 text-zinc-500">{changeValue(c.before, c.quantity, u, currency)}</td>
              <td className="py-1 text-zinc-100">{changeValue(c.after, c.quantity, u, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function QuotePage() {
  const { quoteId } = useParams<{ quoteId: string }>();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const u = useUnits();
  const [data, setData] = useState<QuoteData | null>(null);
  const auth = useAuth();
  const isAdmin = auth.role === 'admin';
  const canEdit = auth.can('projects');
  const [copied, setCopied] = useState(false);
  const [issued, setIssued] = useState<{ revision: number; issued_at: string; note: string | null; snapshot: Snapshot } | null>(null);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [withPrices, setWithPrices] = useState(true);
  const [po, setPo] = useState('');
  const [readiness, setReadiness] = useState<QuoteReadiness | null>(null);
  const [stamp, setStamp] = useState(false); // just issued: the sheet gets its stamp for a moment
  const base = `/api/quotes/${quoteId}`;
  const rev = params.get('rev');
  const compare = params.get('compare');

  // Each load applies only while it is still the one asked for: moving between quotes or
  // revisions quickly must never show one revision's figures under another's number.
  useEffect(() => {
    let live = true;
    setData(null);
    setError(null);
    apiGet<QuoteData>(base).then(d => { if (live) setData(d); }).catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [base]);

  useEffect(() => {
    let live = true;
    setIssued(null);
    if (rev !== null) {
      apiGet<typeof issued>(`${base}/revisions/${rev}`)
        .then(d => { if (live) setIssued(d); })
        .catch((e: Error) => { if (live) setError(e.message); });
    }
    return () => { live = false; };
  }, [base, rev]);

  useEffect(() => {
    let live = true;
    setComparison(null);
    if (!compare) return;
    const [from, to] = compare.split('..');
    apiGet<Comparison>(`${base}/compare?from=${from}&to=${to}`)
      .then(d => { if (live) setComparison(d); })
      .catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
    // Reload when the live quote changes, so a comparison with "Current" stays right
  }, [base, compare, data?.quote.updated_at, data?.live.totals.total]);

  // Every pump is checked in full, so this comes after the quote itself. Issuing checks again on the server.
  const pumpKey = data && !data.locked && data.quote.status !== 'lost' ? data.live.lines.map(l => l.configuration_id).join(',') : '';
  useEffect(() => {
    let live = true;
    setReadiness(null);
    if (!pumpKey) return;
    apiGet<QuoteReadiness>(`${base}/readiness`).then(r => { if (live) setReadiness(r); }).catch(() => { /* issuing says why it was refused */ });
    return () => { live = false; };
  }, [base, pumpKey]);

  // Every change returns the fresh quote
  const run = useCallback(async (action: () => Promise<QuoteData>) => {
    setBusy(true);
    setError(null);
    try {
      setData(await action());
      return true;
    } catch (e) {
      setError((e as Error).message);
      // Show what the other person made of it
      if (isEditConflict(e)) await apiGet<QuoteData>(base).then(setData, () => {});
      return false;
    } finally {
      setBusy(false);
    }
  }, [base]);

  // Marked won here: a small moment for a won job
  const order = useRef<HTMLDivElement>(null);
  const status = data?.quote.status;
  const lastStatus = useRef(status);
  useEffect(() => {
    if (status === 'won' && lastStatus.current && lastStatus.current !== 'won') burst(order.current, 36);
    lastStatus.current = status;
  }, [status]);

  useDocumentTitle(data ? ['Quotation', data.quote.number, data.quote.customer_name].filter(Boolean).join(' ') : null);

  if (!data) return error ? <p className="text-sm text-zinc-500">Could not load this quote: {error}</p> : <Loading>Loading quote...</Loading>;

  const q = data.quote;
  const viewingIssued = rev !== null;
  if (viewingIssued && !issued) return <p className="text-sm text-zinc-500">{error ?? 'Loading revision...'}</p>;
  const snap = viewingIssued ? issued!.snapshot : data.live;
  const currency = snap.price_book?.currency ?? 'USD';
  const last = data.revisions[data.revisions.length - 1];
  const nextRevision = last ? last.revision + 1 : 0;
  const changed = data.changes_since_issue.length;
  const disc = data.discount;
  const lead = quoteLeadTime(snap.lines);
  const liveLead = quoteLeadTime(data.live.lines);
  const locked = data.locked ?? null;
  const notReady = readiness && !readiness.ready ? readiness.pumps.filter(p => p.blocks.length > 0) : [];
  // Shown while a next revision is being prepared, and on the revision that recorded them
  const warned = (viewingIssued
    ? snap.lines.map(l => ({ configuration_id: l.configuration_id, pump: l.tag || `${l.model_code} ${l.size}`, warnings: l.warnings ?? [] }))
    : (!last || changed > 0) && !locked ? readiness?.pumps ?? [] : []
  ).filter(p => p.warnings.length > 0);
  const canIssue = notReady.length === 0 && snap.lines.length > 0 && (!last || changed > 0) && q.status !== 'won' && q.status !== 'lost' && !disc?.blocked && !data.special_requests_waiting;
  const sheetDate = viewingIssued ? issued!.issued_at : new Date();
  const validUntil = new Date(new Date(sheetDate).getTime() + snap.quote.validity_days * 86400000);
  const revisionLabel = viewingIssued ? `Revision ${issued!.revision}` : last ? (changed > 0 ? `Draft of revision ${nextRevision}` : `Revision ${last.revision}`) : 'Draft';

  const linkUrl = data.customer_link ? `${window.location.origin}/q/${data.customer_link.token}` : '';
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(linkUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Could not copy. Select the address and copy it yourself.');
    }
  };

  const saveText = (key: string, current: string | null) => (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const next = e.target.value.trim();
    if (next !== (current ?? '')) run(() => apiPutEdit<QuoteData>(base, { [key]: next || null }, q));
  };
  const saveNumber = (key: string, current: number) => (e: React.FocusEvent<HTMLInputElement>) => {
    const next = Number(e.target.value);
    if (e.target.value.trim() === '' || !Number.isFinite(next)) { e.target.value = String(current); return; }
    if (next !== current) run(() => apiPutEdit<QuoteData>(base, { [key]: next }, q)).then(ok => { if (!ok) e.target.value = String(current); });
  };

  const issue = async (overrideReason?: string) => {
    const incomplete = !data.live.totals.complete
      ? ' Some items have no price yet, so the total is incomplete.'
      : '';
    const sample = data.live.price_book?.is_sample ? ' The prices are sample prices, not market prices.' : '';
    const failing = overrideReason ? ' It has a pump that fails its checks; your reason is kept with the revision.' : '';
    const yes = await confirmDialog(
      `Issue ${q.number} as revision ${nextRevision}? It is frozen as it stands now and stays on record.${incomplete}${sample}${failing}`,
      `Issue revision ${nextRevision}`
    );
    if (!yes) return;
    const ok = await run(() => apiPost<QuoteData>(`${base}/issue`, overrideReason ? { override_reason: overrideReason } : {}));
    if (ok) {
      setStamp(!reducedMotion());
      setParams({ rev: String(nextRevision) });
    }
  };

  const remove = async () => {
    if (!(await confirmDialog(`Delete draft quote ${q.number}? It has not been issued.`, 'Delete'))) return;
    try {
      await apiDelete(base);
      navigate(`/projects/${q.project_id}`);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div ref={order}>
      <div className="print:hidden flex flex-wrap items-center gap-3 mb-4">
        <Breadcrumbs className="!mb-0" items={[{ label: 'Quotes', to: '/quotes' }, { label: `Quote ${q.number}` }]} />
        <Link to={`/projects/${q.project_id}`} className="text-sm text-zinc-400 hover:text-zinc-200">Project {snap.project.name}</Link>
        {last && <label className="flex items-center gap-2 text-sm text-zinc-300">
          Showing
          <select
            value={rev ?? 'live'}
            onChange={e => setParams(e.target.value === 'live' ? {} : { rev: e.target.value })}
            className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-sm text-zinc-100"
          >
            <option value="live">{last ? (changed > 0 ? `Current, ${changed} change${changed === 1 ? '' : 's'} since revision ${last.revision}` : `Current, same as revision ${last.revision}`) : 'Current draft'}</option>
            {data.revisions.map(r => <option key={r.revision} value={r.revision}>Revision {r.revision}, issued {day(r.issued_at)}</option>)}
          </select>
        </label>}
        <label className="sm:ml-auto flex items-center gap-2 text-sm text-zinc-300" title="Untick for a technical offer without prices">
          <input type="checkbox" checked={withPrices} onChange={e => setWithPrices(e.target.checked)} className="rounded border-zinc-600 bg-zinc-800" />
          Show prices
        </label>
        {/* Nothing to issue: the customer link below is the next step, so the button goes away */}
        {!viewingIssued && q.status !== 'won' && q.status !== 'lost' && (!last || changed > 0) && (
          <button type="button" onClick={() => issue()} disabled={busy || !canIssue}
            title={canIssue ? undefined : notReady.length > 0 ? 'A pump on this quote fails its checks' : data.special_requests_waiting ? 'A special request is still in review' : disc?.blocked ? 'The discount needs an admin\'s approval first' : snap.lines.length === 0 ? 'Add a pump first' : last ? `Nothing has changed since revision ${last.revision}` : undefined}
            className="px-4 py-2 text-sm font-medium rounded bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40">
            Issue revision {nextRevision}
          </button>
        )}
        <button type="button" onClick={() => window.print()} className="px-4 py-2 text-sm font-medium rounded border border-zinc-700 text-zinc-200 hover:bg-zinc-800">
          Print or save as PDF
        </button>
      </div>

      {error && <p className="print:hidden text-sm text-red-400 mb-3 mx-auto max-w-[820px]" role="alert">{error}</p>}
      {!viewingIssued && data.special_requests_waiting && (
        <p className="print:hidden mx-auto max-w-[820px] mb-3 text-sm text-amber-300 border border-amber-800/60 bg-amber-950/30 rounded-lg p-3" role="status">
          {data.special_requests_waiting} <Link to="/special-requests" className="underline">Open sales requests</Link>
        </p>
      )}

      {!viewingIssued && notReady.length > 0 && (!last || changed > 0) && (
        <NotReady key={notReady.map(p => p.configuration_id).join(',')} pumps={notReady} projectId={q.project_id} canOverride={!!readiness?.can_override && canEdit} busy={busy}
          blocked={!!disc?.blocked || !!data.special_requests_waiting} onIssue={issue} />
      )}
      {warned.length > 0 && <Warnings pumps={warned} projectId={q.project_id} issued={viewingIssued} />}
      {!viewingIssued && locked && (
        <p className="print:hidden mx-auto max-w-[820px] mb-3 text-sm text-zinc-300 border border-zinc-700 bg-zinc-900 rounded-lg p-3" role="status">{locked}</p>
      )}

      {viewingIssued ? (
        <p className="print:hidden mx-auto max-w-[820px] mb-4 text-sm text-zinc-400 border border-zinc-800 rounded-lg bg-zinc-900 p-3">
          This is revision {issued!.revision} exactly as issued on {day(issued!.issued_at)}. It cannot be changed.{' '}
          <button onClick={() => setParams({})} className="underline text-zinc-200">Go to the current quote</button> to make changes and issue the next revision.
        </p>
      ) : (
        <Fold
          title="Quote details"
          className="mx-auto max-w-[820px] mb-4"
          note={[q.customer_name || 'No customer yet', q.discount_pct > 0 && `${q.discount_pct} % discount`, `valid ${q.validity_days} days`, QUOTE_STATUS_LABELS[q.status]].filter(Boolean).join(' \u00B7 ')}
          open={!last || changed > 0 || !!disc?.blocked ? true : undefined}
        >
          <div className="grid gap-x-4 gap-y-3 grid-cols-2 md:grid-cols-4">
            <label className={`${label} col-span-2`}>Customer
              <input key={`c-${q.customer_name}`} defaultValue={q.customer_name ?? ''} maxLength={200} disabled={!!locked} onBlur={saveText('customer_name', q.customer_name)} className={field} />
            </label>
            <label className={`${label} col-span-2`}>Customer reference
              <input key={`r-${q.customer_ref}`} defaultValue={q.customer_ref ?? ''} maxLength={100} placeholder="Their enquiry or RFQ number" disabled={!!locked} onBlur={saveText('customer_ref', q.customer_ref)} className={field} />
            </label>
            <label className={label}>Lead time
              <input key={`l-${q.lead_time}`} defaultValue={q.lead_time ?? ''} maxLength={100} placeholder={liveLead.weeks !== null ? `${weeks(liveLead.weeks)}, from the price book` : 'e.g. 12 to 14 weeks'}
                title="Leave empty to print the lead time worked out from the price book: the slowest item of the slowest pump. Type here to print your own wording instead."
                disabled={!!locked} onBlur={saveText('lead_time', q.lead_time)} className={field} />
            </label>
            <label className={label}>Valid for (days)
              <input key={`v-${q.validity_days}`} type="number" min={1} max={365} step={1} defaultValue={q.validity_days} disabled={!!locked} onBlur={saveNumber('validity_days', q.validity_days)} className={field} />
            </label>
            <label className={label}>Discount (%)
              <input key={`d-${q.discount_pct}`} type="number" min={0} max={100} step={0.5} defaultValue={q.discount_pct} disabled={!!locked} onBlur={saveNumber('discount_pct', q.discount_pct)} className={field} />
            </label>
            <label className={label}>Status
              <select value={q.status} disabled={busy} onChange={e => run(() => apiPutEdit<QuoteData>(base, { status: e.target.value }, q))} className={field}>
                {Object.entries(QUOTE_STATUS_LABELS).map(([k, text]) => (
                  <option key={k} value={k} disabled={(k === 'draft') !== (data.revisions.length === 0) && k !== q.status}>{text}</option>
                ))}
              </select>
            </label>
            <label className={`${label} col-span-2 md:col-span-4`}>Notes and terms, printed on the quote
              <textarea key={`n-${q.notes}`} defaultValue={q.notes ?? ''} rows={2} maxLength={4000} disabled={!!locked} onBlur={saveText('notes', q.notes)} className={field} />
            </label>
          </div>
          {disc?.blocked && (
            <p className="mt-3 rounded border border-amber-900/60 bg-amber-950/30 px-3 py-2 text-sm text-amber-200" role="status">
              A discount of {q.discount_pct} % is over your limit of {disc.limit} %. An admin has to approve it before this quote can be issued
              {disc.approved_pct !== null ? ` (approved so far: ${disc.approved_pct} %)` : ''}. Lower the discount, or ask an admin to open this quote and approve it.
            </p>
          )}
          {disc && !disc.blocked && disc.over && disc.approved && (
            <p className="mt-3 text-xs text-zinc-400" role="status">
              Discount over your limit of {disc.limit} %, approved up to {disc.approved_pct} % by {disc.approved_by}{disc.approved_at ? ` on ${day(disc.approved_at)}` : ''}.
            </p>
          )}
          {disc && isAdmin && disc.approvable && q.discount_pct > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-3 rounded border border-zinc-700 px-3 py-2 text-sm text-zinc-300">
              <span>This discount of {q.discount_pct} % is over the limit some roles have, so they cannot issue the quote until you approve it.</span>
              <button type="button" disabled={busy} onClick={() => run(() => apiPost<QuoteData>(`${base}/approve-discount`, {}))}
                className="px-3 py-1.5 text-xs font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40">
                Approve {q.discount_pct} % discount
              </button>
            </div>
          )}
          {disc && isAdmin && !disc.approvable && disc.approved_pct !== null && q.discount_pct > 0 && disc.approved_by && (
            <p className="mt-3 text-xs text-zinc-500">Discount approved up to {disc.approved_pct} % by {disc.approved_by}{disc.approved_at ? ` on ${day(disc.approved_at)}` : ''}.</p>
          )}
          {!locked && data.available.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
              Add a pump of this project:
              {data.available.map(a => (
                <button key={a.configuration_id} disabled={busy}
                  onClick={() => run(() => apiPut<QuoteData>(`${base}/lines`, { configuration_id: a.configuration_id, quantity: 1 }))}
                  className="px-2 py-1 rounded bg-zinc-800 text-zinc-200 hover:text-white disabled:opacity-50">
                  {a.tag || `${a.model_code} ${a.size}`}
                </button>
              ))}
            </div>
          )}
          {data.revisions.length === 0 && (
            <button onClick={remove} className="mt-3 text-xs text-red-400 hover:text-red-300 underline">Delete this draft</button>
          )}
        </Fold>
      )}

      {/* What happens after issuing sits above the sheet: the order, then the customer's link */}
      {(q.status === 'won' || data.order_pack) && (
        <section aria-label="Order" className="print:hidden mx-auto max-w-[820px] border border-zinc-800 rounded-lg bg-zinc-900 p-4 mb-4">
          <h2 className="text-sm font-semibold text-zinc-100 mb-1">Order</h2>
          {data.order_pack ? (
            <p className="text-sm text-zinc-300">
              Order pack <Link to={`/orders/${data.order_pack.id}`} className="font-medium text-blue-400 hover:text-blue-300 underline">{data.order_pack.number}</Link> was made on {day(data.order_pack.created_at)}.
              It holds the pumps as ordered, frozen for engineering: specification, materials, BOM with drawings, tests and the purchase order.
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm text-zinc-400 min-w-0 flex-1 basis-64">
                The quote is won. Make the order pack: it freezes revision {data.acceptance?.revision ?? last?.revision} as ordered, with the data sheet details, BOM, drawings and tests, for engineering.
              </p>
              {canEdit && last && (
                <>
                  {!data.acceptance?.po && (
                    <input value={po} onChange={e => setPo(e.target.value)} maxLength={50} placeholder="Purchase order number" aria-label="Purchase order number" className={`${field} w-48`} />
                  )}
                  <button type="button" disabled={busy}
                    onClick={async () => {
                      setBusy(true); setError(null);
                      try {
                        const made = await apiPost<{ id: string }>(`${base}/order-pack`, po.trim() ? { po_number: po.trim() } : {});
                        navigate(`/orders/${made.id}`);
                      } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
                    }}
                    className="px-3 py-1.5 text-sm font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40">
                    Make order pack
                  </button>
                </>
              )}
            </div>
          )}
        </section>
      )}

      {last && <section aria-label="Customer link" className="print:hidden mx-auto max-w-[820px] border border-zinc-800 rounded-lg bg-zinc-900 p-4 mb-4">
        <h2 className="text-sm font-semibold text-zinc-100 mb-1">Customer link</h2>
        {data.acceptance && (
          <div className="mb-3 rounded border border-green-900/60 bg-green-950/30 px-3 py-2 text-sm text-green-200" role="status">
            Accepted online by {data.acceptance.by}{data.acceptance.email ? ` (${data.acceptance.email})` : ''} on {day(data.acceptance.at)}
            {data.acceptance.revision !== null ? `, revision ${data.acceptance.revision}` : ''}
            {data.acceptance.po ? `, purchase order ${data.acceptance.po}` : ''}.
            {data.acceptance.note && <span className="block mt-1 text-green-300/80">Their note: {data.acceptance.note}</span>}
          </div>
        )}
        {!data.customer_link ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-zinc-400 min-w-0 flex-1 basis-64">
              A link your customer opens without an account. It shows the latest issued revision, never this draft, the price build-up, cost or margin.
              {withPrices ? ' They can download it and accept it.' : ' Without prices they can read and download it, not accept it.'}
            </p>
            {canEdit && (
              <button type="button" disabled={busy} onClick={() => run(() => apiPut<QuoteData>(`${base}/share`, { show_prices: withPrices }))}
                className="px-3 py-1.5 text-sm font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40">
                Create customer link{withPrices ? '' : ' without prices'}
              </button>
            )}
          </div>
        ) : (
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <input readOnly aria-label="Customer link address" value={linkUrl} onFocus={e => e.target.select()} className={`${field} flex-1 basis-64 font-mono text-xs`} />
              <button type="button" onClick={copyLink} className="px-3 py-1.5 text-sm font-medium rounded bg-blue-600 hover:bg-blue-500 text-white">
                {copied ? 'Copied' : 'Copy link'}
              </button>
              <a href={`${linkUrl}?preview=1`} target="_blank" rel="noreferrer" className="px-3 py-1.5 text-sm rounded border border-zinc-700 text-zinc-200 hover:bg-zinc-800">See what they see</a>
            </div>
            <p className="mt-2 text-xs text-zinc-400">
              Shows revision {data.acceptance?.revision ?? last.revision}{data.customer_link.show_prices ? ' with prices' : ' without prices'}.{' '}
              {data.customer_link.views === 0
                ? 'Not opened yet.'
                : `Opened ${data.customer_link.views} time${data.customer_link.views === 1 ? '' : 's'}${data.customer_link.last_viewed_at ? `, last on ${day(data.customer_link.last_viewed_at)}` : ''}.`}
              {changed > 0 && !data.acceptance ? ` Your ${changed} change${changed === 1 ? '' : 's'} since are not shown until you issue revision ${nextRevision}.` : ''}
            </p>
            {canEdit && (
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                <label className="flex items-center gap-2 text-zinc-300" title="Off gives the customer the technical offer: no prices, and nothing to accept">
                  <input type="checkbox" checked={data.customer_link.show_prices} disabled={busy}
                    onChange={e => run(() => apiPut<QuoteData>(`${base}/share`, { show_prices: e.target.checked }))}
                    className="rounded border-zinc-600 bg-zinc-800" />
                  Customer sees prices and can accept
                </label>
                <button type="button" disabled={busy} className="text-red-400 hover:text-red-300 underline"
                  onClick={async () => {
                    if (await confirmDialog(`Turn off the customer link of ${q.number}? The address stops working at once. A new link gets a new address.`, 'Turn off')) {
                      run(async () => { await apiDelete(`${base}/share`); return apiGet<QuoteData>(base); });
                    }
                  }}>
                  Turn off link
                </button>
              </div>
            )}
          </div>
        )}
      </section>}

      <article className="datasheet relative mx-auto max-w-[820px] bg-white text-zinc-900 rounded-lg print:rounded-none p-5 sm:p-8 print:p-0 text-[13px] leading-snug">
        {stamp && viewingIssued && <span aria-hidden="true" data-text={`Issued \u00B7 Rev ${issued!.revision}`} className="issue-stamp print:hidden" onAnimationEnd={() => setStamp(false)} />}
        <SheetBrand />
        <header className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-zinc-900 pb-3">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider text-zinc-500">{withPrices ? 'Quotation' : 'Technical offer'}</p>
            <h1 className="text-xl font-semibold">{snap.quote.number}</h1>
            <p className="text-zinc-600">{revisionLabel}</p>
          </div>
          <dl className="text-right text-[12px]">
            <Meta label="Customer" value={snap.quote.customer_name || '—'} />
            {snap.quote.customer_ref && <Meta label="Your reference" value={snap.quote.customer_ref} />}
            <Meta label="Project" value={snap.project.name} />
            <Meta label="Date" value={day(sheetDate)} />
            <Meta label="Valid until" value={day(validUntil)} />
          </dl>
        </header>

        {!viewingIssued && (
          <p className="mt-3 border border-zinc-300 bg-zinc-50 text-zinc-700 rounded px-3 py-2 text-[12px]">
            {last
              ? changed > 0 ? `Not issued. This differs from revision ${last.revision} and becomes revision ${nextRevision} when issued.` : `Same as revision ${last.revision}, issued ${day(last.issued_at)}.`
              : 'Draft. Not issued yet.'}
          </p>
        )}
        {withPrices && snap.price_book?.is_sample && (
          <p className="mt-3 border border-amber-400 bg-amber-50 text-amber-900 rounded px-3 py-2 text-[12px]">
            Sample prices. These figures are generated for demonstration and are not market prices.
          </p>
        )}
        {withPrices && !snap.price_book && (
          <p className="mt-3 border border-amber-400 bg-amber-50 text-amber-900 rounded px-3 py-2 text-[12px]">
            No price book is active, so nothing is priced.
            <span className="print:hidden"> Set one up under <Link to="/catalog?tab=prices" className="underline">Catalog, Prices</Link>.</span>
          </p>
        )}

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[560px]">
            <thead>
              <tr className="text-[11px] uppercase tracking-wider text-zinc-500 border-b border-zinc-300">
                <th scope="col" className="py-1 pr-2 font-semibold w-8">#</th>
                <th scope="col" className="py-1 pr-2 font-semibold">Pump</th>
                <th scope="col" className="py-1 pr-2 font-semibold text-right w-16">Qty</th>
                {withPrices && <th scope="col" className="py-1 pr-2 font-semibold text-right">Unit price</th>}
                {withPrices && <th scope="col" className="py-1 font-semibold text-right">Amount</th>}
              </tr>
            </thead>
            <tbody>
              {snap.lines.map((l, i) => {
                const open = `/projects/${snap.project.id}/configure/${l.configuration_id}`;
                return (
                  <tr key={l.configuration_id} className="border-b border-zinc-200 align-top break-inside-avoid">
                    <td className="py-2 pr-2 text-zinc-500">{i + 1}</td>
                    <td className="py-2 pr-2">
                      <div className="font-semibold">
                        {l.tag ? `${l.tag} · ` : ''}{l.model_code} <span className="font-normal text-zinc-600">{l.size} · {l.hi_type_code}</span>
                      </div>
                      {l.service && <div className="text-zinc-600">{l.service}</div>}
                      <div className="text-zinc-700">
                        {u.fmt(l.duty_flow_m3h, 'flow')} at {u.fmt(l.duty_head_m, 'head')}
                        {l.impeller_trim_mm ? `, impeller ${u.fmt(l.impeller_trim_mm, 'length')}` : ''}
                        {l.speed_rpm ? `, ${l.speed_rpm} rpm` : ''}
                      </div>
                      <div className="text-zinc-700">
                        {[
                          l.construction && `Construction ${l.construction}`,
                          l.motor_power_kw != null && `Motor ${u.fmt(l.motor_power_kw, 'power', u.system === 'us' ? 0 : 1)}${l.motor ? `, ${l.motor}` : ''}`,
                          l.drive && `Variable speed drive ${l.drive}`,
                          l.seal_type && `Seal: ${humanize(l.seal_type)}`,
                        ].filter(Boolean).join(' · ') || 'Motor and seal not chosen yet'}
                      </div>
                      {l.lead_time_weeks != null && (
                        <div className="text-zinc-700">
                          Lead time {weeks(l.lead_time_weeks)}
                          {l.lead_time_item && <span className="print:hidden text-zinc-500">, set by {l.lead_time_item}</span>}
                        </div>
                      )}
                      {viewingIssued && l.model_revision !== undefined && (
                        <div className="text-zinc-500 text-[12px]">
                          Model data revision {l.model_revision}
                          {l.model_id && <Link to={`/catalog/models/${l.model_id}?tab=history`} className="print:hidden underline ml-2">History</Link>}
                        </div>
                      )}
                      {withPrices && !l.complete && <div className="text-amber-700">{l.unpriced > 0 ? `${l.unpriced} item${l.unpriced === 1 ? '' : 's'} not priced` : 'Not priced'}</div>}
                      {!viewingIssued && (
                        <div className="print:hidden mt-1 flex flex-wrap gap-x-3 text-[12px] text-blue-700">
                          <Link to={open} className="underline">Open pump</Link>
                          {!locked && <button disabled={busy} className="underline text-red-700"
                            onClick={async () => {
                              if (await confirmDialog(`Take ${l.tag || l.model_code} off quote ${q.number}? The pump itself stays in the project.`, 'Take off')) {
                                run(async () => { await apiDelete(`${base}/lines/${l.configuration_id}`); return apiGet<QuoteData>(base); });
                              }
                            }}>
                            Remove
                          </button>}
                        </div>
                      )}
                    </td>
                    <td className="py-2 pr-2 text-right tabular-nums">
                      {viewingIssued || locked ? l.quantity : (
                        <>
                          <input key={`q-${l.quantity}`} type="number" min={1} max={9999} step={1} defaultValue={l.quantity} aria-label={`Quantity of ${l.tag || l.model_code}`}
                            onBlur={e => {
                              const n = Number(e.target.value);
                              if (!Number.isInteger(n) || n < 1) { e.target.value = String(l.quantity); return; }
                              if (n !== l.quantity) run(() => apiPutEdit<QuoteData>(`${base}/lines`, { configuration_id: l.configuration_id, quantity: n }, { quantity: l.quantity }));
                            }}
                            className="print:hidden w-14 border border-zinc-300 rounded px-1 py-0.5 text-right" />
                          <span className="hidden print:inline">{l.quantity}</span>
                        </>
                      )}
                    </td>
                    {withPrices && <td className="py-2 pr-2 text-right tabular-nums">{l.unit_price > 0 ? money(l.unit_price, currency) : 'Not priced'}</td>}
                    {withPrices && <td className="py-2 text-right tabular-nums">{l.unit_price > 0 ? money(l.extended, currency) : '—'}</td>}
                  </tr>
                );
              })}
              {snap.lines.length === 0 && (
                <tr><td colSpan={withPrices ? 5 : 3} className="py-4 text-zinc-500">No pumps on this quote yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {withPrices && snap.lines.length > 0 && (
          <dl className="mt-3 ml-auto max-w-xs text-[13px] break-inside-avoid">
            {snap.totals.discount > 0 && (
              <>
                <Total label="Subtotal" value={money(snap.totals.subtotal, currency)} />
                <Total label={`Discount ${snap.totals.discount_pct} %`} value={`- ${money(snap.totals.discount, currency)}`} />
              </>
            )}
            <div className="flex justify-between gap-4 border-t-2 border-zinc-900 pt-1 mt-1 text-[15px] font-semibold">
              <dt>{snap.totals.complete ? 'Total' : 'Total of priced items'}</dt>
              <FlashValue key={rev ?? 'live'} value={snap.totals.total} currency={currency} />
            </div>
            {!snap.totals.complete && <p className="text-amber-700 text-right mt-1">Incomplete: some items have no price yet.</p>}
          </dl>
        )}

        <section className="mt-5 break-inside-avoid">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 border-b border-zinc-300 pb-1 mb-1">Terms</h2>
          <Row label="Lead time" value={snap.quote.lead_time || (lead.weeks !== null ? `${weeks(lead.weeks)} after order` : 'To be confirmed')} />
          <Row label="Validity" value={`${snap.quote.validity_days} days, until ${day(validUntil)}`} />
          {snap.quote.notes && <p className="mt-2 whitespace-pre-wrap">{snap.quote.notes}</p>}
        </section>

        <SheetFooter document="Quotation">
          Performance is calculated from catalog curves and is for reference until confirmed by a certified test.
          A data sheet for each pump is available on request.
        </SheetFooter>
      </article>

      {data.margin && !viewingIssued && data.live.lines.length > 0 && (
        <Fold
          title="Cost and margin"
          className="mx-auto max-w-[820px] mt-4"
          note={<>{data.margin.margin !== null ? `Margin ${money(data.margin.margin ?? 0, currency)}${data.margin.margin_pct !== null ? ` (${data.margin.margin_pct} %)` : ''}. ` : ''}Only admins see this.</>}
        >
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-zinc-500 border-b border-zinc-800">
                <th scope="col" className="py-1 pr-2 font-medium">Pump</th>
                <th scope="col" className="py-1 pr-2 font-medium text-right">Qty</th>
                <th scope="col" className="py-1 pr-2 font-medium text-right">Unit price</th>
                <th scope="col" className="py-1 pr-2 font-medium text-right">Unit cost</th>
                <th scope="col" className="py-1 font-medium text-right">Margin at list</th>
              </tr>
            </thead>
            <tbody>
              {data.live.lines.map(l => {
                const m = data.margin!.lines[l.configuration_id];
                return (
                  <tr key={l.configuration_id} className="border-b border-zinc-800/60 text-zinc-300">
                    <td className="py-1 pr-2">
                      <Link to={`/projects/${data.live.project.id}/configure/${l.configuration_id}/bom`} className="underline hover:text-white" title="Open the BOM and price build-up">
                        {l.tag ? `${l.tag}, ` : ''}{l.model_code}
                      </Link>
                    </td>
                    <td className="py-1 pr-2 text-right tabular-nums">{l.quantity}</td>
                    <td className="py-1 pr-2 text-right tabular-nums">{l.unit_price > 0 ? money(l.unit_price, currency) : 'Not priced'}</td>
                    <td className="py-1 pr-2 text-right tabular-nums">{m?.unit_cost != null ? money(m.unit_cost, currency) : <span className="text-amber-400">No cost</span>}</td>
                    <td className="py-1 text-right tabular-nums">{m?.margin_pct != null ? `${m.margin_pct} %` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {data.margin.cost !== null ? (
            <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-1 text-sm">
              <div><dt className="text-xs text-zinc-500">Net after discount</dt><dd className="tabular-nums text-zinc-100">{money(data.margin.net, currency)}</dd></div>
              <div><dt className="text-xs text-zinc-500">Cost</dt><dd className="tabular-nums text-zinc-100">{money(data.margin.cost, currency)}</dd></div>
              <div><dt className="text-xs text-zinc-500">Margin</dt><dd className={`tabular-nums font-semibold ${(data.margin.margin ?? 0) < 0 ? 'text-red-400' : 'text-zinc-100'}`}>
                {money(data.margin.margin ?? 0, currency)}{data.margin.margin_pct !== null ? ` (${data.margin.margin_pct} %)` : ''}
              </dd></div>
            </dl>
          ) : (
            <p className="mt-2 text-sm text-amber-400">
              No quote margin yet: a pump has a priced item without a cost. Fill in the costs under <Link to="/catalog?tab=prices" className="underline">Catalog, Prices</Link>.
            </p>
          )}
          {data.live.price_book?.is_sample && <p className="mt-2 text-xs text-amber-400">Sample prices and costs, generated by formula. Not real figures.</p>}
        </Fold>
      )}

      {last && <section className="print:hidden mx-auto max-w-[820px] border border-zinc-800 rounded-lg bg-zinc-900 p-4 mt-4">
        <h2 className="text-sm font-semibold text-zinc-100 mb-1">Revisions</h2>
                  <ul className="divide-y divide-zinc-800">
          {data.revisions.map((r, i) => (
            <li key={r.revision} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
              <button onClick={() => setParams({ rev: String(r.revision) })} className="font-medium text-zinc-100 underline">Revision {r.revision}</button>
              <span className="text-zinc-400">{day(r.issued_at)}{r.issued_by ? ` by ${r.issued_by}` : ''}</span>
              <span className="text-zinc-300 tabular-nums">{money(r.total, r.currency ?? currency)}</span>
              {r.margin_pct != null && <span className="text-zinc-500" title="Internal margin when issued, admins only">margin {r.margin_pct} %</span>}
              {r.override_reason && <span className="text-amber-400">Issued although a pump failed its checks: {r.override_reason}</span>}
              {!!r.warnings && <span className="text-amber-400">{count(r.warnings, 'warning')} on record</span>}
              {r.note && <span className="text-zinc-500">{r.note}</span>}
              <span className="ml-auto flex gap-3 text-xs">
                {i > 0 && (
                  <button onClick={() => setParams({ ...(rev !== null ? { rev } : {}), compare: `${data.revisions[i - 1].revision}..${r.revision}` })} className="text-zinc-400 hover:text-zinc-200 underline">
                    Compare with revision {data.revisions[i - 1].revision}
                  </button>
                )}
                <button onClick={() => setParams({ ...(rev !== null ? { rev } : {}), compare: `${r.revision}..live` })} className="text-zinc-400 hover:text-zinc-200 underline">
                  Compare with current
                </button>
              </span>
            </li>
          ))}
        </ul>
        {compare && (
          <div className="mt-3 border-t border-zinc-800 pt-3" id="compare">
            <div className="flex flex-wrap items-baseline gap-x-3 mb-2">
              <h3 className="text-sm font-semibold text-zinc-100">
                {comparison ? `${comparison.from.label} to ${comparison.to.label.toLowerCase()}` : 'Comparing...'}
              </h3>
              {comparison && <span className="text-xs text-zinc-500">{comparison.changes.length} difference{comparison.changes.length === 1 ? '' : 's'}</span>}
              <button onClick={() => setParams(rev !== null ? { rev } : {})} className="ml-auto text-xs text-zinc-500 hover:text-zinc-300">Close</button>
            </div>
            {comparison && <ChangeList changes={comparison.changes} currency={comparison.currency ?? currency} />}
          </div>
        )}
      </section>}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 py-[3px] border-b border-zinc-100">
      <span className="text-zinc-600">{label}</span>
      <span className="text-right font-medium min-w-0 break-words">{value}</span>
    </div>
  );
}

/** The total counts to its new value and lights up briefly when a quantity or discount changes it. */
function FlashValue({ value, currency }: { value: number; currency: string }) {
  const ref = useFlash<HTMLElement>(value);
  return <dd ref={ref} className="tabular-nums rounded px-1 -mr-1"><RollingMoney value={value} currency={currency} /></dd>;
}

function Total({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 py-[2px]">
      <dt className="text-zinc-600">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-end gap-2">
      <dt className="text-zinc-500">{label}</dt>
      <dd className="font-medium break-words">{value}</dd>
    </div>
  );
}

/** What does not stop the quote but is kept with it: amber flags and checks that lacked data. Internal, so it never prints. */
function Warnings({ pumps, projectId, issued }: { pumps: { configuration_id: string; pump: string; warnings: CheckMessage[] }[]; projectId: string; issued: boolean }) {
  const u = useUnits();
  const total = pumps.reduce((n, p) => n + p.warnings.length, 0);
  return (
    <Fold
      title={issued ? `${count(total, 'warning')} on record` : `${count(total, 'warning')} to review`}
      className="print:hidden mx-auto max-w-[820px] mb-3"
      note={issued ? 'Known when this revision was issued. Not shown to the customer.' : 'These do not stop the quote. They are recorded on the revision when it is issued.'}
    >
      <ul className="space-y-2 text-sm">
        {pumps.map(p => (
          <li key={p.configuration_id}>
            <Link to={`/projects/${projectId}/configure/${p.configuration_id}?tab=compliance`} className="font-medium underline text-zinc-100">{p.pump}</Link>
            <ul className="mt-0.5 list-disc pl-5 space-y-0.5 text-amber-400">
              {p.warnings.map((w, i) => <li key={i}>{checkText(w, u)}</li>)}
            </ul>
          </li>
        ))}
      </ul>
    </Fold>
  );
}

/** The pumps that fail their checks, with the way to fix each. Engineering may issue anyway with a reason, which stays on the revision. */
function NotReady({ pumps, projectId, canOverride, busy, blocked, onIssue }: {
  pumps: QuoteReadiness['pumps']; projectId: string; canOverride: boolean; busy: boolean; blocked: boolean; onIssue: (reason: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  return (
    <section aria-label="Not ready to issue" className="print:hidden mx-auto max-w-[820px] mb-3 rounded-lg border border-red-900/70 bg-red-950/30 p-3 text-sm text-red-200">
      <h2 className="font-semibold">Not ready to issue</h2>
      <ul className="mt-1 space-y-1">
        {pumps.map(p => (
          <li key={p.configuration_id}>
            <Link to={`/projects/${projectId}/configure/${p.configuration_id}?tab=compliance`} className="font-medium underline">{p.pump}</Link>: {p.blocks[0]}
            {p.blocks.length > 1 && ` And ${p.blocks.length - 1} more.`}
          </li>
        ))}
      </ul>
      {!canOverride ? (
        <p className="mt-2 text-xs text-red-200/80">Open the pump to fix it, or ask engineering to issue the quote.</p>
      ) : !open ? (
        <button type="button" onClick={() => setOpen(true)} className="mt-2 text-xs underline text-red-200/80 hover:text-red-100">Issue it anyway, with a reason</button>
      ) : (
        <form className="mt-2 flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); onIssue(reason.trim()); }}>
          <input value={reason} onChange={e => setReason(e.target.value)} minLength={5} maxLength={500} required autoFocus
            aria-label="Reason for issuing anyway" placeholder="Why this pump may be offered" className={`${field} flex-1 basis-64`} />
          <button type="submit" disabled={busy || blocked || reason.trim().length < 5} className="px-3 py-1.5 text-sm rounded border border-red-800 text-red-100 hover:bg-red-900/40 disabled:opacity-40">Issue anyway</button>
        </form>
      )}
    </section>
  );
}
