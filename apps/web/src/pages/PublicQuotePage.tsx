import { Loading } from '../components/Loading';
import { SlidePill } from '../components/SlidePill';
import { burst } from '../lib/motion';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { apiGet, apiPost } from '../lib/api';
import { CompanyBlock } from '../components/SheetBrand';
import { QuotedPump, SheetHead, SheetNotice, SheetRow, SheetSection, SheetSubtotal, SheetTotal, type SheetFact } from '../components/Sheet';
import { money } from '../lib/money';
import { useUnits, useUnitStore } from '../lib/units';
import { useDocumentTitle } from '../lib/useDocumentTitle';

// The quotation as a customer sees it through the customer link (/q/<token>): the
// latest issued revision, read-only, with print and accept. It sits outside the
// sign-in gate and the app header, and reads only /api/public.

interface PublicLine {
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
  seal_type: string | null;
  quantity: number;
  lead_time_weeks: number | null;
  unit_price?: number;
  extended?: number;
  complete?: boolean;
}

interface PublicQuote {
  company: { name: string | null; contact_line: string | null; logo_data_url: string | null };
  revision: number;
  issued_at: string;
  valid_until: string;
  show_prices: boolean;
  state: 'open' | 'accepted' | 'expired' | 'closed' | 'technical' | 'incomplete';
  can_accept: boolean;
  reason: string | null;
  accepted: { at: string; by: string | null; po: string | null } | null;
  quote: { number: string; customer_name: string | null; customer_ref: string | null; validity_days: number; lead_time: string | null; notes: string | null };
  project_name: string;
  lines: PublicLine[];
  currency?: string | null;
  is_sample?: boolean;
  priced?: boolean;
  totals?: { subtotal: number; discount_pct: number; discount: number; total: number; complete: boolean };
}

const day = (d: string | Date) => new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const weeks = (n: number) => `${n} week${n === 1 ? '' : 's'}`;
const fieldLabel = 'flex min-w-0 flex-col gap-1 text-xs font-medium text-ink-soft';

export function PublicQuotePage() {
  const { token } = useParams<{ token: string }>();
  const [params] = useSearchParams();
  const preview = params.get('preview') === '1';
  const u = useUnits();
  const { system, setSystem } = useUnitStore();
  const [data, setData] = useState<PublicQuote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [justAccepted, setJustAccepted] = useState(false);

  useEffect(() => {
    let live = true;
    apiGet<PublicQuote>(`/api/public/quotes/${token}${preview ? '?preview=1' : ''}`)
      .then(d => { if (live) setData(d); })
      .catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [token, preview]);

  // The order is in: bring the thank you into view and mark the moment
  const thanks = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!justAccepted) return;
    thanks.current?.scrollIntoView({ block: 'center' });
    burst(thanks.current, 40);
  }, [justAccepted]);

  useDocumentTitle(data ? ['Quotation', data.quote.number, data.company.name].filter(Boolean).join(', ') : 'Quotation');

  if (!data) {
    return (
      <Page>
        <div className="mx-auto max-w-[820px] card p-8 text-center">
          {error ? (
            <>
              <h1 className="text-lg font-semibold text-ink">This quotation cannot be shown</h1>
              <p className="mt-2 text-sm text-ink-muted" role="alert">{error}</p>
            </>
          ) : <div className="flex justify-center"><Loading blocks={0}>Loading quotation...</Loading></div>}
        </div>
      </Page>
    );
  }

  const q = data.quote;
  const prices = data.show_prices;
  const currency = data.currency ?? 'USD';
  const lead = data.lines.length > 0 && data.lines.every(l => l.lead_time_weeks != null)
    ? Math.max(...data.lines.map(l => l.lead_time_weeks as number)) : null;

  const accept = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setFormError(null);
    try {
      setData(await apiPost<PublicQuote>(`/api/public/quotes/${token}/accept`, {
        name: f.get('name'), email: f.get('email'), po_number: f.get('po_number'), note: f.get('note'),
      }));
      setJustAccepted(true);
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page>
      <div className="print:hidden mx-auto max-w-[820px] flex flex-wrap items-center gap-3 mb-4">
        <p className="text-sm text-ink-muted min-w-0">
          {data.company.name ? `${prices ? 'Quotation' : 'Technical offer'} from ${data.company.name}` : prices ? 'Quotation' : 'Technical offer'}
        </p>
        <div role="group" aria-label="Display units" className="relative ml-auto flex shrink-0 rounded border border-line-strong bg-white overflow-hidden text-sm">
          <SlidePill id="units" className="bg-tone" />
          {(['metric', 'us'] as const).map(s => (
            <button key={s} type="button" aria-pressed={system === s} onClick={() => setSystem(s)}
              title={s === 'metric' ? 'Metric: m³/h, m, kW, mm' : 'US customary: gpm, ft, hp, in'}
              className={`relative px-3.5 py-2 ${system === s ? 'font-semibold text-ink' : 'text-ink-muted hover:text-ink'}`}>
              {s === 'metric' ? 'SI' : 'US'}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => window.print()} className={!preview && data.can_accept ? 'btn' : 'btn btn-primary'}>
          Download or print
        </button>
      </div>

      {preview && (
        <p className="print:hidden mx-auto max-w-[820px] mb-4 rounded bg-brand-soft px-4 py-3 text-sm text-brand">
          This is what your customer sees. Looking at it this way is not counted as a view.
        </p>
      )}

      {data.accepted && (
        <p ref={thanks} className="mx-auto max-w-[820px] mb-4 rounded bg-ok-soft px-4 py-3 text-base font-medium text-ok" role="status">
          <svg viewBox="0 0 20 20" className="mr-2 inline-block h-5 w-5 align-text-bottom" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="10" cy="10" r="8.5" pathLength={1} className="anim-draw" />
            <path d="M6 10.5l3 3 5.5-6.5" pathLength={1} className="anim-draw" style={{ animationDelay: '.45s' }} />
          </svg>
          {justAccepted ? 'Thank you. ' : ''}Accepted by {data.accepted.by} on {day(data.accepted.at)}
          {data.accepted.po ? `, purchase order ${data.accepted.po}` : ''}.
          {justAccepted ? ` ${data.company.name ?? 'Your contact'} has been told and will confirm the order.` : ''}
        </p>
      )}

      <article className="datasheet max-w-[820px]">
        <SheetHead
          brand={<CompanyBlock logoDataUrl={data.company.logo_data_url} name={data.company.name} contactLine={data.company.contact_line} />}
          kind={prices ? 'Quotation' : 'Technical offer'}
          title={q.number}
          sub={`Revision ${data.revision}`}
          facts={[
            ['Customer', q.customer_name],
            ...(q.customer_ref ? [['Your reference', q.customer_ref] as SheetFact] : []),
            ['Project', data.project_name],
            ['Date', day(data.issued_at)],
            ['Valid until', day(data.valid_until)],
          ]}
        />

        {prices && data.is_sample && (
          <SheetNotice lead="Sample prices.">These figures are generated for demonstration and are not market prices.</SheetNotice>
        )}

        <div className="mt-5 overflow-x-auto print:mt-3">
          <table role="table" className="sheet-table stack-table min-w-[560px]">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader" scope="col" className="w-8">#</th>
                <th role="columnheader" scope="col">Pump</th>
                <th role="columnheader" scope="col" className="num w-16">Qty</th>
                {prices && <th role="columnheader" scope="col" className="num">Unit price</th>}
                {prices && <th role="columnheader" scope="col" className="num">Amount</th>}
              </tr>
            </thead>
            <tbody role="rowgroup">
              {data.lines.map((l, i) => (
                <tr key={i} role="row">
                  <td role="cell" className="stack-lead !py-3 print:!py-1.5 text-ink-muted">{i + 1}</td>
                  <td role="cell" className="!py-3 print:!py-1.5">
                    <QuotedPump line={l} u={u}>
                      {prices && l.complete === false && <div className="mt-1 font-semibold text-warn">Price to be confirmed</div>}
                    </QuotedPump>
                  </td>
                  <td role="cell" data-label="Quantity" className="num sm:!py-3 print:!py-1.5">{l.quantity}</td>
                  {prices && <td role="cell" data-label="Unit price" className="num sm:!py-3 print:!py-1.5">{(l.unit_price ?? 0) > 0 ? money(l.unit_price, currency) : 'Not priced'}</td>}
                  {prices && <td role="cell" data-label="Amount" className="num font-semibold sm:!py-3 print:!py-1.5">{(l.unit_price ?? 0) > 0 ? money(l.extended, currency) : '—'}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {prices && data.totals && data.lines.length > 0 && (
          <dl className="ml-auto mt-4 max-w-sm print:mt-2 break-inside-avoid">
            {data.totals.discount > 0 && (
              <>
                <SheetSubtotal label="Subtotal" value={money(data.totals.subtotal, currency)} />
                <SheetSubtotal label={`Discount ${data.totals.discount_pct} %`} value={`- ${money(data.totals.discount, currency)}`} />
              </>
            )}
            <SheetTotal label={data.totals.complete ? 'Total' : 'Total of priced items'}>
              <dd className="tabular-nums">{money(data.totals.total, currency)}</dd>
            </SheetTotal>
            {!data.totals.complete && <p className="mt-1 text-right font-semibold text-warn">Incomplete: some items have no price yet.</p>}
          </dl>
        )}

        <SheetSection title="Terms">
          <SheetRow label="Lead time" value={q.lead_time || (lead !== null ? `${weeks(lead)} after order` : 'To be confirmed')} />
          <SheetRow label="Validity" value={`${q.validity_days} days, until ${day(data.valid_until)}`} />
          {q.notes && <p className="mt-2 whitespace-pre-wrap">{q.notes}</p>}
        </SheetSection>

        <footer className="mt-8 border-t border-line-strong pt-2 text-xs leading-snug text-ink-muted print:mt-4">
          <p>
            Performance is calculated from catalog curves and is for reference until confirmed by a certified test.
            A data sheet for each pump is available on request.
          </p>
          <p className="mt-1.5 flex flex-wrap justify-between gap-x-4">
            <span className="min-w-0 break-words">{[data.company.name, prices ? 'Quotation' : 'Technical offer', `${q.number} revision ${data.revision}`].filter(Boolean).join(', ')}</span>
            <span>{day(data.issued_at)}</span>
          </p>
        </footer>
      </article>

      {!preview && data.can_accept && (
        <form onSubmit={accept} aria-label="Accept this quotation" className="print:hidden mx-auto max-w-[820px] card mt-6 p-5 sm:p-8">
          <h2 className="text-lg font-bold">Accept this quotation</h2>
          <p className="mt-1 text-sm text-ink-soft">
            Accepting orders the items above{data.totals ? ` for ${money(data.totals.total, currency)}` : ''} on the terms shown
            {q.customer_name ? `, on behalf of ${q.customer_name}` : ''}. {data.company.name ?? 'Your contact'} is told at once.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className={fieldLabel}>Your name
              <input name="name" required maxLength={100} autoComplete="name" className="field" />
            </label>
            <label className={fieldLabel}>Email (optional)
              <input name="email" type="email" maxLength={200} autoComplete="email" className="field" />
            </label>
            <label className={fieldLabel}>Purchase order number (optional)
              <input name="po_number" maxLength={50} className="field" />
            </label>
            <label className={fieldLabel}>Note (optional)
              <input name="note" maxLength={1000} className="field" />
            </label>
          </div>
          {formError && <p className="mt-3 text-sm text-bad" role="alert">{formError}</p>}
          <button type="submit" disabled={busy} className="btn btn-primary mt-5 px-5 py-2.5">
            {busy ? 'Accepting...' : 'Accept quotation'}
          </button>
        </form>
      )}
      {!data.can_accept && !data.accepted && data.reason && (
        <p className="print:hidden mx-auto max-w-[820px] card mt-6 px-4 py-3 text-sm text-ink-soft" role="status">{data.reason}</p>
      )}
      {preview && data.can_accept && (
        <p className="print:hidden mx-auto max-w-[820px] card mt-6 px-4 py-3 text-sm text-ink-soft">
          Your customer sees an "Accept this quotation" form here, asking for their name and an optional purchase order number.
        </p>
      )}
    </Page>
  );
}

function Page({ children }: { children: React.ReactNode }) {
  return <main className="min-h-screen bg-ground print:bg-white px-3 sm:px-6 py-4 sm:py-8 print:p-0">{children}</main>;
}
