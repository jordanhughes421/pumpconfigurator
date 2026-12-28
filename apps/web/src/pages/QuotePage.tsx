import { useCallback, useEffect, useRef, useState } from 'react';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { apiDelete, apiGet, apiPost, apiPut, apiPutEdit, isEditConflict } from '../lib/api';
import { confirmDialog } from '../components/ConfirmDialog';
import { money } from '../lib/money';
import { useUnits, type UnitFormat } from '../lib/units';
import { SheetFooter } from '../components/SheetFooter';
import { burst, reducedMotion, useFlash } from '../lib/motion';
import { Loading } from '../components/Loading';
import { RollingMoney } from '../components/RollingMoney';
import { Fold } from '../components/Fold';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { QuotedPump, SheetHead, SheetNotice, SheetRow, SheetSection, SheetSubtotal, SheetTotal, type SheetFact } from '../components/Sheet';
import { useAuth } from '../lib/auth';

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
  revisions: { revision: number; issued_at: string; issued_by?: string | null; margin_pct?: number | null; override_reason?: string | null; note: string | null; total: number; currency: string | null }[];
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
  pumps: { configuration_id: string; pump: string; blocks: string[] }[];
}

interface Comparison {
  from: { label: string; issued_at: string | null; total: number };
  to: { label: string; issued_at: string | null; total: number };
  currency: string | null;
  changes: Change[];
}

export const QUOTE_STATUS_LABELS: Record<QuoteSummary['status'], string> = { draft: 'Draft', issued: 'Issued', won: 'Won', lost: 'Lost' };

const field = 'field';
const label = 'flex min-w-0 flex-col gap-1 text-xs font-medium text-ink-soft';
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
  if (changes.length === 0) return <p className="text-sm text-ink-muted">No differences.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="sheet-table min-w-[480px] text-sm">
        <thead>
          <tr>
            <th scope="col">Where</th>
            <th scope="col">What changed</th>
            <th scope="col">Before</th>
            <th scope="col">After</th>
          </tr>
        </thead>
        <tbody>
          {changes.map((c, i) => (
            <tr key={i}>
              <td className="text-ink-soft whitespace-nowrap">{c.where}</td>
              <td className="text-ink-soft">{c.what}</td>
              <td className="text-ink-muted">{changeValue(c.before, c.quantity, u, currency)}</td>
              <td className="font-semibold">{changeValue(c.after, c.quantity, u, currency)}</td>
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

  if (!data) return error ? <p className="text-sm text-ink-muted">Could not load this quote: {error}</p> : <Loading>Loading quote...</Loading>;

  const q = data.quote;
  const viewingIssued = rev !== null;
  if (viewingIssued && !issued) return <p className="text-sm text-ink-muted">{error ?? 'Loading revision...'}</p>;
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
  const canIssue = notReady.length === 0 && snap.lines.length > 0 && (!last || changed > 0) && q.status !== 'won' && q.status !== 'lost' && !disc?.blocked && !data.special_requests_waiting;
  const toIssue = !viewingIssued && q.status !== 'won' && q.status !== 'lost' && (!last || changed > 0);
  // One main button on the page: issue, then the order pack, then the customer's link
  const linkButton = toIssue || (q.status === 'won' && !data.order_pack) ? 'btn' : 'btn btn-primary';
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
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 print:hidden">
        <Breadcrumbs className="!mb-0" items={[{ label: 'Quotes', to: '/quotes' }, { label: `Quote ${q.number}` }]} />
        <Link to={`/projects/${q.project_id}`} className="link text-sm">Project {snap.project.name}</Link>
      </div>
      {/* Left: what the sheet shows. Right: what to do with it, the next step last. */}
      <div className="mx-auto mb-5 flex max-w-[820px] flex-wrap items-center gap-x-5 gap-y-3 print:hidden">
        {last && <label className="flex min-w-0 max-w-full items-center gap-2 text-sm text-ink-soft">
          Showing
          <select
            value={rev ?? 'live'}
            onChange={e => setParams(e.target.value === 'live' ? {} : { rev: e.target.value })}
            className="field w-auto min-w-0"
          >
            <option value="live">{changed > 0 ? `Current, ${changed} change${changed === 1 ? '' : 's'} since revision ${last.revision}` : `Current, same as revision ${last.revision}`}</option>
            {data.revisions.map(r => <option key={r.revision} value={r.revision}>Revision {r.revision}, issued {day(r.issued_at)}</option>)}
          </select>
        </label>}
        <label className="flex items-center gap-2 py-2 text-sm text-ink-soft" title="Untick for a technical offer without prices">
          <input type="checkbox" checked={withPrices} onChange={e => setWithPrices(e.target.checked)} className="h-4 w-4" />
          Show prices
        </label>
        <div className="flex flex-wrap items-center gap-3 sm:ml-auto">
          <button type="button" onClick={() => window.print()} className="btn">Print or save as PDF</button>
          {/* Nothing to issue: the customer link below is the next step, so the button goes away */}
          {toIssue && (
            <button type="button" onClick={() => issue()} disabled={busy || !canIssue}
              title={canIssue ? undefined : notReady.length > 0 ? 'A pump on this quote fails its checks' : data.special_requests_waiting ? 'A special request is still in review' : disc?.blocked ? 'The discount needs an admin\'s approval first' : snap.lines.length === 0 ? 'Add a pump first' : last ? `Nothing has changed since revision ${last.revision}` : undefined}
              className="btn btn-primary">
              Issue revision {nextRevision}
            </button>
          )}
        </div>
      </div>

      {error && <p className="print:hidden text-sm text-bad mb-3 mx-auto max-w-[820px]" role="alert">{error}</p>}
      {!viewingIssued && data.special_requests_waiting && (
        <p className="print:hidden mx-auto max-w-[820px] mb-4 rounded-lg bg-warn-soft px-5 py-3 text-sm text-warn" role="status">
          {data.special_requests_waiting} <Link to="/special-requests" className="link">Open special requests</Link>
        </p>
      )}

      {!viewingIssued && notReady.length > 0 && (!last || changed > 0) && (
        <NotReady key={notReady.map(p => p.configuration_id).join(',')} pumps={notReady} projectId={q.project_id} canOverride={!!readiness?.can_override && canEdit} busy={busy}
          blocked={!!disc?.blocked || !!data.special_requests_waiting} onIssue={issue} />
      )}
      {!viewingIssued && locked && (
        <p className="print:hidden mx-auto max-w-[820px] mb-4 text-sm text-ink-soft" role="status">{locked}</p>
      )}

      {viewingIssued ? (
        <p className="print:hidden mx-auto max-w-[820px] mb-4 text-sm text-ink-soft">
          This is revision {issued!.revision} exactly as issued on {day(issued!.issued_at)}. It cannot be changed.{' '}
          <button onClick={() => setParams({})} className="link">Go to the current quote</button> to make changes and issue the next revision.
        </p>
      ) : (
        <Fold
          title="Quote details"
          className="mx-auto mb-4 max-w-[820px]"
          note={[q.customer_name || 'No customer yet', q.discount_pct > 0 && `${q.discount_pct} % discount`, `valid ${q.validity_days} days`, QUOTE_STATUS_LABELS[q.status]].filter(Boolean).join(', ')}
          open={!last || changed > 0 || !!disc?.blocked ? true : undefined}
        >
          <div className="grid grid-cols-2 items-end gap-4 md:grid-cols-4">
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
            <p className="mt-4 rounded bg-warn-soft px-3 py-2 text-sm text-warn" role="status">
              A discount of {q.discount_pct} % is over your limit of {disc.limit} %. An admin has to approve it before this quote can be issued
              {disc.approved_pct !== null ? ` (approved so far: ${disc.approved_pct} %)` : ''}. Lower the discount, or ask an admin to open this quote and approve it.
            </p>
          )}
          {disc && !disc.blocked && disc.over && disc.approved && (
            <p className="mt-3 text-xs text-ink-muted" role="status">
              Discount over your limit of {disc.limit} %, approved up to {disc.approved_pct} % by {disc.approved_by}{disc.approved_at ? ` on ${day(disc.approved_at)}` : ''}.
            </p>
          )}
          {disc && isAdmin && disc.approvable && q.discount_pct > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-ink-soft">
              <span className="min-w-0 flex-1 basis-64">This discount of {q.discount_pct} % is over the limit some roles have, so they cannot issue the quote until you approve it.</span>
              <button type="button" disabled={busy} onClick={() => run(() => apiPost<QuoteData>(`${base}/approve-discount`, {}))}
                className="btn">
                Approve {q.discount_pct} % discount
              </button>
            </div>
          )}
          {disc && isAdmin && !disc.approvable && disc.approved_pct !== null && q.discount_pct > 0 && disc.approved_by && (
            <p className="mt-3 text-xs text-ink-muted">Discount approved up to {disc.approved_pct} % by {disc.approved_by}{disc.approved_at ? ` on ${day(disc.approved_at)}` : ''}.</p>
          )}
          {!locked && data.available.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-ink-soft">
              Add a pump of this project:
              {data.available.map(a => (
                <button key={a.configuration_id} disabled={busy}
                  onClick={() => run(() => apiPut<QuoteData>(`${base}/lines`, { configuration_id: a.configuration_id, quantity: 1 }))}
                  className="btn">
                  {a.tag || `${a.model_code} ${a.size}`}
                </button>
              ))}
            </div>
          )}
          {data.revisions.length === 0 && (
            <button onClick={remove} className="mt-4 text-sm text-bad underline underline-offset-2">Delete this draft</button>
          )}
        </Fold>
      )}

      {/* What happens after issuing sits above the sheet: the order, then the customer's link */}
      {(q.status === 'won' || data.order_pack) && (
        <section aria-label="Order" className="card print:hidden mx-auto mb-4 max-w-[820px] p-5">
          <h2 className="mb-1.5 text-base font-semibold">Order</h2>
          {data.order_pack ? (
            <p className="text-sm text-ink-soft">
              Order pack <Link to={`/orders/${data.order_pack.id}`} className="link font-semibold">{data.order_pack.number}</Link> was made on {day(data.order_pack.created_at)}.
              It holds the pumps as ordered, frozen for engineering: specification, materials, BOM with drawings, tests and the purchase order.
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm text-ink-muted min-w-0 flex-1 basis-64">
                The quote is won. Make the order pack: it freezes revision {data.acceptance?.revision ?? last?.revision} as ordered, with the data sheet details, BOM, drawings and tests, for engineering.
              </p>
              {canEdit && last && (
                <>
                  {!data.acceptance?.po && (
                    <input value={po} onChange={e => setPo(e.target.value)} maxLength={50} placeholder="Purchase order number" aria-label="Purchase order number" className={`${field} !w-56`} />
                  )}
                  <button type="button" disabled={busy}
                    onClick={async () => {
                      setBusy(true); setError(null);
                      try {
                        const made = await apiPost<{ id: string }>(`${base}/order-pack`, po.trim() ? { po_number: po.trim() } : {});
                        navigate(`/orders/${made.id}`);
                      } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
                    }}
                    className="btn btn-primary">
                    Make order pack
                  </button>
                </>
              )}
            </div>
          )}
        </section>
      )}

      {last && <section aria-label="Customer link" className="card print:hidden mx-auto mb-4 max-w-[820px] p-5">
        <h2 className="mb-1.5 text-base font-semibold">Customer link</h2>
        {data.acceptance && (
          <div className="mb-4 rounded bg-ok-soft px-3 py-2 text-sm text-ok" role="status">
            Accepted online by {data.acceptance.by}{data.acceptance.email ? ` (${data.acceptance.email})` : ''} on {day(data.acceptance.at)}
            {data.acceptance.revision !== null ? `, revision ${data.acceptance.revision}` : ''}
            {data.acceptance.po ? `, purchase order ${data.acceptance.po}` : ''}.
            {data.acceptance.note && <span className="block mt-1 text-ok">Their note: {data.acceptance.note}</span>}
          </div>
        )}
        {!data.customer_link ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-ink-muted min-w-0 flex-1 basis-64">
              A link your customer opens without an account. It shows the latest issued revision, never this draft, the price build-up, cost or margin.
              {withPrices ? ' They can download it and accept it.' : ' Without prices they can read and download it, not accept it.'}
            </p>
            {canEdit && (
              <button type="button" disabled={busy} onClick={() => run(() => apiPut<QuoteData>(`${base}/share`, { show_prices: withPrices }))}
                className={linkButton}>
                Create customer link{withPrices ? '' : ' without prices'}
              </button>
            )}
          </div>
        ) : (
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <input readOnly aria-label="Customer link address" value={linkUrl} onFocus={e => e.target.select()} className={`${field} !w-auto min-w-0 flex-1 basis-64`} />
              <button type="button" onClick={copyLink} className={linkButton}>
                {copied ? 'Copied' : 'Copy link'}
              </button>
              <a href={`${linkUrl}?preview=1`} target="_blank" rel="noreferrer" className="btn">See what they see</a>
            </div>
            <p className="mt-3 text-sm text-ink-soft">
              Shows revision {data.acceptance?.revision ?? last.revision}{data.customer_link.show_prices ? ' with prices' : ' without prices'}.{' '}
              {data.customer_link.views === 0
                ? 'Not opened yet.'
                : `Opened ${data.customer_link.views} time${data.customer_link.views === 1 ? '' : 's'}${data.customer_link.last_viewed_at ? `, last on ${day(data.customer_link.last_viewed_at)}` : ''}.`}
              {changed > 0 && !data.acceptance ? ` Your ${changed} change${changed === 1 ? '' : 's'} since are not shown until you issue revision ${nextRevision}.` : ''}
            </p>
            {canEdit && (
              <div className="mt-1 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 text-sm">
                <label className="flex items-center gap-2 py-1.5 text-ink-soft" title="Off gives the customer the technical offer: no prices, and nothing to accept">
                  <input type="checkbox" checked={data.customer_link.show_prices} disabled={busy}
                    onChange={e => run(() => apiPut<QuoteData>(`${base}/share`, { show_prices: e.target.checked }))}
                    className="h-4 w-4" />
                  Customer sees prices and can accept
                </label>
                <button type="button" disabled={busy} className="py-1.5 text-bad underline underline-offset-2"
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

      <article className="datasheet relative max-w-[820px]">
        {stamp && viewingIssued && <span aria-hidden="true" data-text={`Issued, rev ${issued!.revision}`} className="issue-stamp print:hidden" onAnimationEnd={() => setStamp(false)} />}
        <SheetHead
          kind={withPrices ? 'Quotation' : 'Technical offer'}
          title={snap.quote.number}
          sub={revisionLabel}
          facts={[
            ['Customer', snap.quote.customer_name],
            ...(snap.quote.customer_ref ? [['Your reference', snap.quote.customer_ref] as SheetFact] : []),
            ['Project', snap.project.name],
            ['Date', day(sheetDate)],
            ['Valid until', day(validUntil)],
          ]}
        />

        {!viewingIssued && (
          <p className="mt-3 text-ink-soft">
            {last
              ? changed > 0 ? `Not issued. This differs from revision ${last.revision} and becomes revision ${nextRevision} when issued.` : `Same as revision ${last.revision}, issued ${day(last.issued_at)}.`
              : 'Draft. Not issued yet.'}
          </p>
        )}
        {withPrices && snap.price_book?.is_sample && (
          <SheetNotice lead="Sample prices.">These figures are generated for demonstration and are not market prices.</SheetNotice>
        )}
        {withPrices && !snap.price_book && (
          <SheetNotice lead="No price book is active, so nothing is priced.">
            <span className="print:hidden">Set one up under <Link to="/catalog?tab=prices" className="link">Catalog, Prices</Link>.</span>
          </SheetNotice>
        )}

        <div className="mt-5 overflow-x-auto print:mt-3">
          <table role="table" className="sheet-table stack-table min-w-[560px]">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader" scope="col" className="w-8">#</th>
                <th role="columnheader" scope="col">Pump</th>
                <th role="columnheader" scope="col" className="num w-16">Qty</th>
                {withPrices && <th role="columnheader" scope="col" className="num">Unit price</th>}
                {withPrices && <th role="columnheader" scope="col" className="num">Amount</th>}
              </tr>
            </thead>
            <tbody role="rowgroup">
              {snap.lines.map((l, i) => {
                const open = `/projects/${snap.project.id}/configure/${l.configuration_id}`;
                return (
                  <tr key={l.configuration_id} role="row">
                    <td role="cell" className="stack-lead !py-3 print:!py-1.5 text-ink-muted">{i + 1}</td>
                    <td role="cell" className="!py-3 print:!py-1.5">
                      <QuotedPump line={l} u={u}>
                        {l.motor_power_kw == null && !l.seal_type && <div className="text-ink-soft">Motor and seal not chosen yet</div>}
                        {l.lead_time_weeks != null && l.lead_time_item && <div className="mt-1 text-xs text-ink-muted print:hidden">Lead time set by {l.lead_time_item}</div>}
                        {viewingIssued && l.model_revision !== undefined && (
                          <div className="mt-1 text-xs text-ink-muted">
                            Model data revision {l.model_revision}
                            {l.model_id && <Link to={`/catalog/models/${l.model_id}?tab=history`} className="link ml-2 print:hidden">History</Link>}
                          </div>
                        )}
                        {withPrices && !l.complete && <div className="mt-1 font-semibold text-warn">{l.unpriced > 0 ? `${l.unpriced} item${l.unpriced === 1 ? '' : 's'} not priced` : 'Not priced'}</div>}
                        {!viewingIssued && (
                          <div className="mt-2 flex flex-wrap gap-x-5 text-sm print:hidden">
                            <Link to={open} className="link">Open pump</Link>
                            {!locked && <button disabled={busy} className="text-bad underline underline-offset-2"
                              onClick={async () => {
                                if (await confirmDialog(`Take ${l.tag || l.model_code} off quote ${q.number}? The pump itself stays in the project.`, 'Take off')) {
                                  run(async () => { await apiDelete(`${base}/lines/${l.configuration_id}`); return apiGet<QuoteData>(base); });
                                }
                              }}>
                              Remove
                            </button>}
                          </div>
                        )}
                      </QuotedPump>
                    </td>
                    <td role="cell" data-label="Quantity" className="num sm:!py-3 print:!py-1.5">
                      {viewingIssued || locked ? l.quantity : (
                        <>
                          <input key={`q-${l.quantity}`} type="number" min={1} max={9999} step={1} defaultValue={l.quantity} aria-label={`Quantity of ${l.tag || l.model_code}`}
                            onBlur={e => {
                              const n = Number(e.target.value);
                              if (!Number.isInteger(n) || n < 1) { e.target.value = String(l.quantity); return; }
                              if (n !== l.quantity) run(() => apiPutEdit<QuoteData>(`${base}/lines`, { configuration_id: l.configuration_id, quantity: n }, { quantity: l.quantity }));
                            }}
                            className="field !w-20 !px-2 !py-1 text-right print:hidden" />
                          <span className="hidden print:inline">{l.quantity}</span>
                        </>
                      )}
                    </td>
                    {withPrices && <td role="cell" data-label="Unit price" className="num sm:!py-3 print:!py-1.5">{l.unit_price > 0 ? money(l.unit_price, currency) : 'Not priced'}</td>}
                    {withPrices && <td role="cell" data-label="Amount" className="num font-semibold sm:!py-3 print:!py-1.5">{l.unit_price > 0 ? money(l.extended, currency) : '—'}</td>}
                  </tr>
                );
              })}
              {snap.lines.length === 0 && (
                <tr role="row"><td role="cell" colSpan={withPrices ? 5 : 3} className="text-ink-muted">No pumps on this quote yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {withPrices && snap.lines.length > 0 && (
          <dl className="ml-auto mt-4 max-w-sm print:mt-2 break-inside-avoid">
            {snap.totals.discount > 0 && (
              <>
                <SheetSubtotal label="Subtotal" value={money(snap.totals.subtotal, currency)} />
                <SheetSubtotal label={`Discount ${snap.totals.discount_pct} %`} value={`- ${money(snap.totals.discount, currency)}`} />
              </>
            )}
            <SheetTotal label={snap.totals.complete ? 'Total' : 'Total of priced items'}>
              <FlashValue key={rev ?? 'live'} value={snap.totals.total} currency={currency} />
            </SheetTotal>
            {!snap.totals.complete && <p className="mt-1 text-right font-semibold text-warn">Incomplete: some items have no price yet.</p>}
          </dl>
        )}

        <SheetSection title="Terms">
          <SheetRow label="Lead time" value={snap.quote.lead_time || (lead.weeks !== null ? `${weeks(lead.weeks)} after order` : 'To be confirmed')} />
          <SheetRow label="Validity" value={`${snap.quote.validity_days} days, until ${day(validUntil)}`} />
          {snap.quote.notes && <p className="mt-2 whitespace-pre-wrap">{snap.quote.notes}</p>}
        </SheetSection>

        <SheetFooter document={withPrices ? 'Quotation' : 'Technical offer'} reference={`${snap.quote.number}, ${revisionLabel.toLowerCase()}`}>
          Performance is calculated from catalog curves and is for reference until confirmed by a certified test.
          A data sheet for each pump is available on request.
        </SheetFooter>
      </article>

      {data.margin && !viewingIssued && data.live.lines.length > 0 && (
        <Fold
          title="Cost and margin"
          className="mx-auto mt-5 max-w-[820px]"
          note={<>{data.margin.margin !== null ? `Margin ${money(data.margin.margin ?? 0, currency)}${data.margin.margin_pct !== null ? ` (${data.margin.margin_pct} %)` : ''}. ` : ''}Only admins see this.</>}
        >
          <table role="table" className="sheet-table stack-table text-sm">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader" scope="col">Pump</th>
                <th role="columnheader" scope="col" className="num">Qty</th>
                <th role="columnheader" scope="col" className="num">Unit price</th>
                <th role="columnheader" scope="col" className="num">Unit cost</th>
                <th role="columnheader" scope="col" className="num">Margin at list</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {data.live.lines.map(l => {
                const m = data.margin!.lines[l.configuration_id];
                return (
                  <tr key={l.configuration_id} role="row">
                    <td role="cell">
                      <Link to={`/projects/${data.live.project.id}/configure/${l.configuration_id}/bom`} className="link" title="Open the BOM and price build-up">
                        {l.tag ? `${l.tag}, ` : ''}{l.model_code}
                      </Link>
                    </td>
                    <td role="cell" data-label="Qty" className="num">{l.quantity}</td>
                    <td role="cell" data-label="Unit price" className="num">{l.unit_price > 0 ? money(l.unit_price, currency) : 'Not priced'}</td>
                    <td role="cell" data-label="Unit cost" className="num">{m?.unit_cost != null ? money(m.unit_cost, currency) : <span className="text-warn">No cost</span>}</td>
                    <td role="cell" data-label="Margin at list" className="num">{m?.margin_pct != null ? `${m.margin_pct} %` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {data.margin.cost !== null ? (
            <dl className="mt-4 flex flex-wrap gap-x-10 gap-y-2 text-base">
              <div><dt className="text-xs text-ink-muted">Net after discount</dt><dd className="tabular-nums text-ink">{money(data.margin.net, currency)}</dd></div>
              <div><dt className="text-xs text-ink-muted">Cost</dt><dd className="tabular-nums text-ink">{money(data.margin.cost, currency)}</dd></div>
              <div><dt className="text-xs text-ink-muted">Margin</dt><dd className={`tabular-nums font-semibold ${(data.margin.margin ?? 0) < 0 ? 'text-bad' : 'text-ink'}`}>
                {money(data.margin.margin ?? 0, currency)}{data.margin.margin_pct !== null ? ` (${data.margin.margin_pct} %)` : ''}
              </dd></div>
            </dl>
          ) : (
            <p className="mt-2 text-sm text-warn">
              No quote margin yet: a pump has a priced item without a cost. Fill in the costs under <Link to="/catalog?tab=prices" className="link">Catalog, Prices</Link>.
            </p>
          )}
          {data.live.price_book?.is_sample && <p className="mt-2 text-xs text-warn">Sample prices and costs, generated by formula. Not real figures.</p>}
        </Fold>
      )}

      {last && <Fold
        title="Revisions"
        className="mx-auto mt-5 max-w-[820px]"
        note={`${data.revisions.length} issued, the latest is revision ${last.revision} of ${day(last.issued_at)}`}
        open={compare || data.revisions.some(r => r.override_reason) ? true : undefined}
      >
        <ul className="divide-y divide-line">
          {data.revisions.map((r, i) => (
            <li key={r.revision} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 text-sm">
              <button onClick={() => setParams({ rev: String(r.revision) })} className="link font-semibold">Revision {r.revision}</button>
              <span className="text-ink-muted">{day(r.issued_at)}{r.issued_by ? ` by ${r.issued_by}` : ''}</span>
              <span className="text-ink-soft tabular-nums">{money(r.total, r.currency ?? currency)}</span>
              {r.margin_pct != null && <span className="text-ink-muted" title="Internal margin when issued, admins only">margin {r.margin_pct} %</span>}
              {r.override_reason && <span className="text-warn">Issued although a pump failed its checks: {r.override_reason}</span>}
              {r.note && <span className="text-ink-muted">{r.note}</span>}
              <span className="flex flex-wrap gap-x-4 gap-y-1 sm:ml-auto">
                {i > 0 && (
                  <button onClick={() => setParams({ ...(rev !== null ? { rev } : {}), compare: `${data.revisions[i - 1].revision}..${r.revision}` })} className="link">
                    Compare with revision {data.revisions[i - 1].revision}
                  </button>
                )}
                <button onClick={() => setParams({ ...(rev !== null ? { rev } : {}), compare: `${r.revision}..live` })} className="link">
                  Compare with current
                </button>
              </span>
            </li>
          ))}
        </ul>
        {compare && (
          <div className="mt-4" id="compare">
            <div className="flex flex-wrap items-baseline gap-x-3 mb-2">
              <h3 className="text-sm font-semibold text-ink">
                {comparison ? `${comparison.from.label} to ${comparison.to.label.toLowerCase()}` : 'Comparing...'}
              </h3>
              {comparison && <span className="text-xs text-ink-muted">{comparison.changes.length} difference{comparison.changes.length === 1 ? '' : 's'}</span>}
              <button onClick={() => setParams(rev !== null ? { rev } : {})} className="link ml-auto text-sm">Close</button>
            </div>
            {comparison && <ChangeList changes={comparison.changes} currency={comparison.currency ?? currency} />}
          </div>
        )}
      </Fold>}
    </div>
  );
}

/** The total counts to its new value and lights up briefly when a quantity or discount changes it. */
function FlashValue({ value, currency }: { value: number; currency: string }) {
  const ref = useFlash<HTMLElement>(value);
  return <dd ref={ref} className="tabular-nums rounded px-1 -mr-1"><RollingMoney value={value} currency={currency} /></dd>;
}

/** The pumps that fail their checks, with the way to fix each. Engineering may issue anyway with a reason, which stays on the revision. */
function NotReady({ pumps, projectId, canOverride, busy, blocked, onIssue }: {
  pumps: QuoteReadiness['pumps']; projectId: string; canOverride: boolean; busy: boolean; blocked: boolean; onIssue: (reason: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  return (
    <section aria-label="Not ready to issue" className="print:hidden mx-auto max-w-[820px] mb-4 rounded-lg bg-bad-soft p-5 text-sm">
      <h2 className="text-base font-semibold text-bad">Not ready to issue</h2>
      <ul className="mt-1 space-y-1">
        {pumps.map(p => (
          <li key={p.configuration_id}>
            <Link to={`/projects/${projectId}/configure/${p.configuration_id}?tab=compliance`} className="font-semibold underline">{p.pump}</Link>: {p.blocks[0]}
            {p.blocks.length > 1 && ` And ${p.blocks.length - 1} more.`}
          </li>
        ))}
      </ul>
      {!canOverride ? (
        <p className="mt-2">Open the pump to fix it, or ask engineering to issue the quote.</p>
      ) : !open ? (
        <button type="button" onClick={() => setOpen(true)} className="mt-3 text-bad underline underline-offset-2">Issue it anyway, with a reason</button>
      ) : (
        <form className="mt-2 flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); onIssue(reason.trim()); }}>
          <input value={reason} onChange={e => setReason(e.target.value)} minLength={5} maxLength={500} required autoFocus
            aria-label="Reason for issuing anyway" placeholder="Why this pump may be offered" className={`${field} !w-auto min-w-0 flex-1 basis-64`} />
          <button type="submit" disabled={busy || blocked || reason.trim().length < 5} className="btn btn-danger">Issue anyway</button>
        </form>
      )}
    </section>
  );
}
