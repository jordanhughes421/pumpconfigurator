import { Loading } from '../components/Loading';
import { SlidePill } from '../components/SlidePill';
import { burst } from '../lib/motion';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { apiGet, apiPost } from '../lib/api';
import { humanize } from '../lib/labels';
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
const input = 'border border-zinc-300 rounded px-2 py-1.5 text-sm text-zinc-900 bg-white w-full';
const fieldLabel = 'flex flex-col gap-1 text-[12px] text-zinc-600 min-w-0';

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

  useDocumentTitle(data ? ['Quotation', data.quote.number, data.company.name].filter(Boolean).join(' · ') : 'Quotation');

  if (!data) {
    return (
      <Page>
        <div className="mx-auto max-w-[820px] bg-white rounded-lg p-8 text-center">
          {error ? (
            <>
              <h1 className="text-lg font-semibold text-zinc-900">This quotation cannot be shown</h1>
              <p className="mt-2 text-sm text-zinc-600" role="alert">{error}</p>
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
        <p className="text-sm text-zinc-600 min-w-0">
          {data.company.name ? `${prices ? 'Quotation' : 'Technical offer'} from ${data.company.name}` : prices ? 'Quotation' : 'Technical offer'}
        </p>
        <div role="group" aria-label="Display units" className="relative ml-auto flex shrink-0 rounded border border-zinc-300 bg-white overflow-hidden text-xs">
          <SlidePill id="units" className="bg-zinc-800" />
          {(['metric', 'us'] as const).map(s => (
            <button key={s} type="button" aria-pressed={system === s} onClick={() => setSystem(s)}
              title={s === 'metric' ? 'Metric: m³/h, m, kW, mm' : 'US customary: gpm, ft, hp, in'}
              className={`relative px-2.5 py-1.5 ${system === s ? 'text-white' : 'text-zinc-600 hover:text-zinc-900'}`}>
              {s === 'metric' ? 'SI' : 'US'}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => window.print()} className="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded hover:bg-blue-500">
          Download or print
        </button>
      </div>

      {preview && (
        <p className="print:hidden mx-auto max-w-[820px] mb-4 rounded border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
          This is what your customer sees. Looking at it this way is not counted as a view.
        </p>
      )}

      {data.accepted && (
        <p ref={thanks} className="mx-auto max-w-[820px] mb-4 rounded border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-900" role="status">
          <svg viewBox="0 0 20 20" className="mr-2 inline-block h-5 w-5 align-text-bottom" fill="none" stroke="#16a34a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="10" cy="10" r="8.5" pathLength={1} className="anim-draw" />
            <path d="M6 10.5l3 3 5.5-6.5" pathLength={1} className="anim-draw" style={{ animationDelay: '.45s' }} />
          </svg>
          {justAccepted ? 'Thank you. ' : ''}Accepted by {data.accepted.by} on {day(data.accepted.at)}
          {data.accepted.po ? `, purchase order ${data.accepted.po}` : ''}.
          {justAccepted ? ` ${data.company.name ?? 'Your contact'} has been told and will confirm the order.` : ''}
        </p>
      )}

      <article className="datasheet mx-auto max-w-[820px] bg-white text-zinc-900 rounded-lg shadow-sm print:shadow-none print:rounded-none p-5 sm:p-8 print:p-0 text-[13px] leading-snug">
        {(data.company.logo_data_url || data.company.name || data.company.contact_line) && (
          <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4 print:flex-row print:items-center print:justify-between print:gap-4 pb-3 mb-3 border-b border-zinc-200">
            {data.company.logo_data_url
              ? <img src={data.company.logo_data_url} alt={data.company.name ? `${data.company.name} logo` : 'Company logo'} className="max-h-12 max-w-[220px] object-contain" />
              : <span className="text-base font-semibold text-zinc-900">{data.company.name}</span>}
            <div className="min-w-0 sm:text-right print:text-right text-[11px] leading-snug text-zinc-600">
              {data.company.logo_data_url && data.company.name && <div className="text-[12px] font-medium text-zinc-900">{data.company.name}</div>}
              {data.company.contact_line && <div className="break-words">{data.company.contact_line}</div>}
            </div>
          </div>
        )}
        <header className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-zinc-900 pb-3">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider text-zinc-500">{prices ? 'Quotation' : 'Technical offer'}</p>
            <h1 className="text-xl font-semibold">{q.number}</h1>
            <p className="text-zinc-600">Revision {data.revision}</p>
          </div>
          <dl className="text-right text-[12px]">
            <Meta label="Customer" value={q.customer_name || '—'} />
            {q.customer_ref && <Meta label="Your reference" value={q.customer_ref} />}
            <Meta label="Project" value={data.project_name} />
            <Meta label="Date" value={day(data.issued_at)} />
            <Meta label="Valid until" value={day(data.valid_until)} />
          </dl>
        </header>

        {prices && data.is_sample && (
          <p className="mt-3 border border-amber-400 bg-amber-50 text-amber-900 rounded px-3 py-2 text-[12px]">
            Sample prices. These figures are generated for demonstration and are not market prices.
          </p>
        )}

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left min-w-[520px]">
            <thead>
              <tr className="text-[11px] uppercase tracking-wider text-zinc-500 border-b border-zinc-300">
                <th scope="col" className="py-1 pr-2 font-semibold w-8">#</th>
                <th scope="col" className="py-1 pr-2 font-semibold">Pump</th>
                <th scope="col" className="py-1 pr-2 font-semibold text-right w-16">Qty</th>
                {prices && <th scope="col" className="py-1 pr-2 font-semibold text-right">Unit price</th>}
                {prices && <th scope="col" className="py-1 font-semibold text-right">Amount</th>}
              </tr>
            </thead>
            <tbody>
              {data.lines.map((l, i) => (
                <tr key={i} className="border-b border-zinc-200 align-top break-inside-avoid">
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
                      ].filter(Boolean).join(' · ')}
                    </div>
                    {l.lead_time_weeks != null && <div className="text-zinc-700">Lead time {weeks(l.lead_time_weeks)}</div>}
                    {prices && l.complete === false && <div className="text-amber-700">Price to be confirmed</div>}
                  </td>
                  <td className="py-2 pr-2 text-right tabular-nums">{l.quantity}</td>
                  {prices && <td className="py-2 pr-2 text-right tabular-nums">{(l.unit_price ?? 0) > 0 ? money(l.unit_price, currency) : 'Not priced'}</td>}
                  {prices && <td className="py-2 text-right tabular-nums">{(l.unit_price ?? 0) > 0 ? money(l.extended, currency) : '—'}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {prices && data.totals && data.lines.length > 0 && (
          <dl className="mt-3 ml-auto max-w-xs text-[13px] break-inside-avoid">
            {data.totals.discount > 0 && (
              <>
                <Total label="Subtotal" value={money(data.totals.subtotal, currency)} />
                <Total label={`Discount ${data.totals.discount_pct} %`} value={`- ${money(data.totals.discount, currency)}`} />
              </>
            )}
            <div className="flex justify-between gap-4 border-t-2 border-zinc-900 pt-1 mt-1 text-[15px] font-semibold">
              <dt>{data.totals.complete ? 'Total' : 'Total of priced items'}</dt>
              <dd className="tabular-nums">{money(data.totals.total, currency)}</dd>
            </div>
            {!data.totals.complete && <p className="text-amber-700 text-right mt-1">Incomplete: some items have no price yet.</p>}
          </dl>
        )}

        <section className="mt-5 break-inside-avoid">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 border-b border-zinc-300 pb-1 mb-1">Terms</h2>
          <Row label="Lead time" value={q.lead_time || (lead !== null ? `${weeks(lead)} after order` : 'To be confirmed')} />
          <Row label="Validity" value={`${q.validity_days} days, until ${day(data.valid_until)}`} />
          {q.notes && <p className="mt-2 whitespace-pre-wrap">{q.notes}</p>}
        </section>

        <footer className="mt-5 pt-2 border-t border-zinc-300 text-[11px] leading-snug text-zinc-500">
          <p>
            Performance is calculated from catalog curves and is for reference until confirmed by a certified test.
            A data sheet for each pump is available on request.
          </p>
          <p className="mt-1.5 flex flex-wrap justify-between gap-x-4 text-zinc-400 print:text-zinc-500">
            <span className="min-w-0 break-words">{[data.company.name, prices ? 'Quotation' : 'Technical offer', `${q.number} revision ${data.revision}`].filter(Boolean).join(' · ')}</span>
            <span>{day(data.issued_at)}</span>
          </p>
        </footer>
      </article>

      {!preview && data.can_accept && (
        <form onSubmit={accept} aria-label="Accept this quotation" className="print:hidden mx-auto max-w-[820px] mt-4 bg-white rounded-lg shadow-sm p-5 sm:p-6">
          <h2 className="text-base font-semibold text-zinc-900">Accept this quotation</h2>
          <p className="mt-1 text-sm text-zinc-600">
            Accepting orders the items above{data.totals ? ` for ${money(data.totals.total, currency)}` : ''} on the terms shown
            {q.customer_name ? `, on behalf of ${q.customer_name}` : ''}. {data.company.name ?? 'Your contact'} is told at once.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className={fieldLabel}>Your name
              <input name="name" required maxLength={100} autoComplete="name" className={input} />
            </label>
            <label className={fieldLabel}>Email (optional)
              <input name="email" type="email" maxLength={200} autoComplete="email" className={input} />
            </label>
            <label className={fieldLabel}>Purchase order number (optional)
              <input name="po_number" maxLength={50} className={input} />
            </label>
            <label className={fieldLabel}>Note (optional)
              <input name="note" maxLength={1000} className={input} />
            </label>
          </div>
          {formError && <p className="mt-3 text-sm text-red-700" role="alert">{formError}</p>}
          <button type="submit" disabled={busy} className="mt-4 px-5 py-2 bg-green-700 text-white text-sm font-medium rounded hover:bg-green-600 disabled:opacity-50">
            {busy ? 'Accepting...' : 'Accept quotation'}
          </button>
        </form>
      )}
      {!data.can_accept && !data.accepted && data.reason && (
        <p className="print:hidden mx-auto max-w-[820px] mt-4 rounded border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-700" role="status">{data.reason}</p>
      )}
      {preview && data.can_accept && (
        <p className="print:hidden mx-auto max-w-[820px] mt-4 rounded border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-700">
          Your customer sees an "Accept this quotation" form here, asking for their name and an optional purchase order number.
        </p>
      )}
    </Page>
  );
}

function Page({ children }: { children: React.ReactNode }) {
  return <main className="min-h-screen bg-zinc-100 print:bg-white px-3 sm:px-6 py-4 sm:py-8 print:p-0">{children}</main>;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 py-[3px] border-b border-zinc-100">
      <span className="text-zinc-600">{label}</span>
      <span className="text-right font-medium min-w-0 break-words">{value}</span>
    </div>
  );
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
