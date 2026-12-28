import { useEffect, useState } from 'react';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { Link, useParams } from 'react-router-dom';
import { apiGet, apiPut } from '../lib/api';
import { useUnits } from '../lib/units';
import { humanize } from '../lib/labels';
import { useAuth } from '../lib/auth';
import { SheetBrand } from '../components/SheetBrand';
import { SheetFooter } from '../components/SheetFooter';
import { DOCUMENT_KIND_LABELS, DocumentRef, type DocumentRow } from '../components/DocumentLinks';
import { useDocumentTitle } from '../lib/useDocumentTitle';

interface Requirement { key: string; kind: 'test' | 'document'; text: string; because: string }
interface PackPump {
  configuration_id: string; tag: string | null; service: string | null; quantity: number;
  model_code: string; size: string; hi_type_code: string; model_revision: number | null; num_stages: number;
  duty_flow_m3h: number; duty_head_m: number; impeller_trim_mm: number | null; speed_rpm: number | null;
  hydraulic_code: string | null; construction: string | null;
  rated: { efficiency_pct: number; power_kw: number; npshr_m: number } | null;
  liquid: { name: string | null; sg: number; temp_c: number | null; viscosity_cst: number | null; vapor_pressure_bar: number | null; suction_pressure_bar: number | null; npsha_m: number };
  driver: { motor: string | null; motor_power_kw: number | null; drive: string | null };
  options: { item: string; description: string }[];
  bom: { line: number; description: string; quantity: number; material: string | null; part_number: string | null; pattern_number: string | null; revision: string | null; spare_class: string | null; documents: Omit<DocumentRow, 'id'>[] }[];
  misc: { description: string; quantity: number; unit: string; part_number: string | null; material: string | null }[];
  open_items: string[];
  requirements: Requirement[];
  specials?: { category: string; title: string; details: string | null; note: string | null; lead_time_adder_weeks: number | null }[];
  data_sheet_format: string | null;
}
interface Pack {
  id: string; number: string; quote_revision: number; customer_po: string | null; ordered_by: string | null;
  source: 'link' | 'manual'; created_by: string | null; created_at: string; notes: string | null;
  snapshot: {
    quote: { id: string; number: string; revision: number; customer_name: string | null; customer_ref: string | null; lead_time: string | null; notes: string | null };
    project: { id: string; name: string; certifications: string[] };
    order: { po: string | null; by: string | null; email: string | null; note: string | null; at: string | null };
    pumps: PackPump[];
    differences: { where: string; what: string; before: string | number | null; after: string | number | null }[];
  };
  changes_since: { where: string; what: string; before: string | null; after: string | null }[];
}

const day = (d: string) => new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const dash = '--';

/** The order pack: what engineering builds from, frozen when the customer ordered. */
export function OrderPackPage() {
  const { orderId } = useParams<{ orderId: string }>();
  const u = useUnits();
  const auth = useAuth();
  const [pack, setPack] = useState<Pack | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiGet<Pack>(`/api/orders/${orderId}`).then(setPack).catch((e: Error) => setError(e.message));
  }, [orderId]);
  useDocumentTitle(pack ? `Order pack ${pack.number}` : null);

  if (!pack) return <p className="text-sm text-zinc-500">{error ? `Could not load this order pack: ${error}` : 'Loading order pack...'}</p>;
  const s = pack.snapshot;
  const pumpBase = (p: PackPump) => `/projects/${s.project.id}/configure/${p.configuration_id}`;
  const saveNotes = async (e: React.FocusEvent<HTMLTextAreaElement>) => {
    const next = e.target.value.trim();
    if (next === (pack.notes ?? '')) return;
    try { setPack(await apiPut<Pack>(`/api/orders/${pack.id}`, { notes: next || null })); setError(null); } catch (err) { setError((err as Error).message); }
  };

  return (
    <div>
      <div className="print:hidden flex flex-wrap items-center gap-3 mb-4">
        <Breadcrumbs className="!mb-0" items={[
          { label: 'Quotes', to: '/quotes' },
          { label: `Quote ${s.quote.number}`, to: `/quotes/${s.quote.id}` },
          { label: `Order pack ${pack.number}` },
        ]} />
        <Link to={`/projects/${s.project.id}`} className="text-sm text-zinc-400 hover:text-zinc-200">Project {s.project.name}</Link>
        <button type="button" onClick={() => window.print()} className="ml-auto px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded hover:bg-blue-500">
          Print or save as PDF
        </button>
      </div>

      {pack.changes_since.length > 0 && (
        <section aria-label="Changed since the order" className="print:hidden mx-auto max-w-[980px] mb-4 rounded-lg border border-amber-700/60 bg-amber-950/30 p-4 text-sm text-amber-200">
          <h2 className="font-semibold mb-1">The pumps have changed since this pack was made</h2>
          <p className="text-amber-200/80 mb-2">The pack below is unchanged and still shows the order. {pack.changes_since.length === 1 ? 'Check this change' : `Check these ${pack.changes_since.length} changes`} with the customer before building to them.</p>
          <ul className="space-y-0.5">
            {pack.changes_since.map((c, i) => (
              <li key={i}><span className="font-medium">{c.where}:</span> {c.what}{c.before !== null || c.after !== null ? ` (${c.before ?? dash} to ${c.after ?? dash})` : ''}</li>
            ))}
          </ul>
        </section>
      )}
      {error && <p role="alert" className="print:hidden mx-auto max-w-[980px] mb-3 text-sm text-red-400">{error}</p>}

      <article className="datasheet mx-auto max-w-[980px] bg-white text-zinc-900 rounded-lg print:rounded-none p-5 sm:p-8 print:p-0 text-[13px] leading-snug">
        <SheetBrand />
        <header className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-zinc-900 pb-3">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider text-zinc-500">Order pack</p>
            <h1 className="text-xl font-semibold break-words">{pack.number}</h1>
            <p className="text-zinc-600 break-words">{[s.quote.customer_name, s.project.name].filter(Boolean).join(' · ')}</p>
          </div>
          <dl className="text-right text-[12px]">
            <Meta label="Purchase order" value={pack.customer_po || 'Not given'} />
            <Meta label="Quote" value={`${s.quote.number} revision ${s.quote.revision}`} />
            <Meta label="Ordered" value={[s.order.at ? day(s.order.at) : null, s.order.by && `by ${s.order.by}`, pack.source === 'link' ? 'online' : null].filter(Boolean).join(' ') || dash} />
            <Meta label="Pack made" value={`${day(pack.created_at)}${pack.created_by ? ` by ${pack.created_by}` : ''}`} />
          </dl>
        </header>

        <section className="mt-3 grid gap-x-6 sm:grid-cols-2 text-[12px]">
          <div>
            <Row label="Customer reference" value={s.quote.customer_ref || dash} />
            <Row label="Certifications" value={s.project.certifications.length ? s.project.certifications.join(', ') : 'None'} />
            <Row label="Lead time quoted" value={s.quote.lead_time || dash} />
          </div>
          <div>
            <Row label="Customer contact" value={[s.order.by, s.order.email].filter(Boolean).join(', ') || dash} />
            {s.order.note && <Row label="Customer note" value={s.order.note} />}
            {s.quote.notes && <Row label="Quote notes" value={s.quote.notes} />}
          </div>
        </section>

        {s.differences.length > 0 && (
          <div className="mt-3 border border-amber-300 bg-amber-50 text-amber-900 rounded px-3 py-2 text-[12px]">
            <p className="font-semibold">Pumps changed after revision {s.quote.revision} was issued</p>
            <p>When the pack was made, these pumps differed from the revision the customer ordered. The pack holds the pumps as they were then.</p>
            <ul className="list-disc pl-5">{s.differences.map((d, i) => <li key={i}>{d.where}: {d.what} ({d.before ?? dash} to {d.after ?? dash})</li>)}</ul>
          </div>
        )}

        <section className="mt-3">
          <h2 className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">Engineering notes</h2>
          {auth.can('projects') ? (
            <textarea key={pack.notes ?? ''} defaultValue={pack.notes ?? ''} onBlur={saveNotes} rows={2} maxLength={4000} aria-label="Engineering notes"
              placeholder="Notes for the shop, kept with the pack" className="print:hidden mt-1 w-full rounded border border-zinc-300 px-2 py-1 text-[13px]" />
          ) : null}
          <p className="hidden print:block whitespace-pre-wrap">{pack.notes || dash}</p>
        </section>

        {s.pumps.map((p, i) => (
          <section key={p.configuration_id} className="mt-6 break-before-page first-of-type:break-before-auto">
            <div className="flex flex-wrap items-baseline gap-x-3 border-b border-zinc-900 pb-1">
              <h2 className="text-base font-semibold">{i + 1}. {p.tag || p.model_code} {'·'} {p.quantity} x {p.model_code} {p.size}</h2>
              <span className="text-zinc-500 text-[12px]">{p.hi_type_code}{p.model_revision !== null ? ` · model data revision ${p.model_revision}` : ''}</span>
              <span className="print:hidden ml-auto flex gap-3 text-[12px]">
                <Link to={`${pumpBase(p)}/datasheet`} className="underline text-zinc-600">Live data sheet</Link>
                <Link to={`${pumpBase(p)}/bom`} className="underline text-zinc-600">Live BOM</Link>
                <Link to={`${pumpBase(p)}/test`} className="underline text-zinc-600">Test results</Link>
              </span>
            </div>

            <div className="mt-2 grid gap-x-6 sm:grid-cols-3 text-[12px]">
              <div>
                <h3 className="font-semibold text-zinc-700 mt-1">Duty</h3>
                <Row label="Service" value={p.service || dash} />
                <Row label="Flow" value={u.val(p.duty_flow_m3h, 'flow')} />
                <Row label="Head" value={u.val(p.duty_head_m, 'head')} />
                <Row label="Speed" value={p.speed_rpm ? `${p.speed_rpm} rpm` : dash} />
                <Row label="Impeller diameter" value={u.val(p.impeller_trim_mm, 'length')} />
                {p.num_stages > 1 && <Row label="Stages" value={String(p.num_stages)} />}
                <Row label="Efficiency" value={p.rated ? `${p.rated.efficiency_pct} %` : dash} />
                <Row label="Power" value={p.rated ? u.val(p.rated.power_kw, 'power') : dash} />
                <Row label="NPSH required" value={p.rated ? u.val(p.rated.npshr_m, 'head') : dash} />
              </div>
              <div>
                <h3 className="font-semibold text-zinc-700 mt-1">Liquid</h3>
                <Row label="Liquid" value={p.liquid.name || dash} />
                <Row label="Specific gravity" value={String(p.liquid.sg)} />
                <Row label="Temperature" value={u.val(p.liquid.temp_c, 'temp')} />
                <Row label="Viscosity" value={u.val(p.liquid.viscosity_cst, 'viscosity')} />
                <Row label="Vapor pressure, absolute" value={u.val(p.liquid.vapor_pressure_bar, 'pressure')} />
                <Row label="Suction pressure, gauge" value={u.val(p.liquid.suction_pressure_bar, 'pressure')} />
                <Row label="NPSH available" value={p.liquid.npsha_m > 0 ? u.val(p.liquid.npsha_m, 'head') : 'Not given'} />
              </div>
              <div>
                <h3 className="font-semibold text-zinc-700 mt-1">Build</h3>
                <Row label="Impeller and volute" value={p.hydraulic_code || dash} />
                <Row label="Construction" value={p.construction || dash} />
                <Row label="Motor" value={p.driver.motor ? `${p.driver.motor}${p.driver.motor_power_kw ? `, ${u.val(p.driver.motor_power_kw, 'power')}` : ''}` : dash} />
                <Row label="Variable speed drive" value={p.driver.drive || 'None'} />
                {p.options.map(o => <Row key={o.item} label={o.item} value={humanize(o.description)} />)}
                {p.data_sheet_format && <Row label="Data sheet format" value={humanize(p.data_sheet_format)} />}
              </div>
            </div>

            {(p.specials ?? []).length > 0 && (
              <>
                <h3 className="mt-3 font-semibold text-zinc-700 text-[12px]">Special requests approved by engineering</h3>
                <ul className="text-[12px] list-disc pl-5">
                  {p.specials!.map((x, k) => (
                    <li key={k}>
                      <span className="font-medium">{x.title}</span> <span className="text-zinc-500">({humanize(x.category)})</span>
                      {x.details && <span className="block text-zinc-600">{x.details}</span>}
                      {x.note && <span className="block text-zinc-600">Engineering: {x.note}</span>}
                    </li>
                  ))}
                </ul>
              </>
            )}

            <h3 className="mt-3 font-semibold text-zinc-700 text-[12px]">Tests and documents</h3>
            <ul className="text-[12px] list-disc pl-5">
              {p.requirements.map(r => (
                <li key={r.key}>{r.text} <span className="text-zinc-500">({r.kind === 'test' ? 'test' : 'document'}; {r.because})</span></li>
              ))}
            </ul>

            {p.open_items.length > 0 && (
              <div className="mt-2 border border-amber-300 bg-amber-50 text-amber-900 rounded px-3 py-1.5 text-[12px]">
                <span className="font-semibold">Open items: </span>{p.open_items.join('; ')}
              </div>
            )}

            <h3 className="mt-3 font-semibold text-zinc-700 text-[12px]">Bill of materials and drawings</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[640px] text-[12px]">
                <thead>
                  <tr className="text-[11px] uppercase tracking-wider text-zinc-500 border-b border-zinc-300">
                    <th scope="col" className="py-1 pr-2 font-semibold w-8">#</th>
                    <th scope="col" className="py-1 pr-2 font-semibold">Description</th>
                    <th scope="col" className="py-1 pr-2 font-semibold text-right w-10">Qty</th>
                    <th scope="col" className="py-1 pr-2 font-semibold">Material</th>
                    <th scope="col" className="py-1 pr-2 font-semibold">Part number and drawings</th>
                    <th scope="col" className="py-1 font-semibold">Pattern</th>
                  </tr>
                </thead>
                <tbody>
                  {p.bom.map(l => (
                    <tr key={`${l.line}-${l.description}`} className="border-b border-zinc-100 align-top break-inside-avoid">
                      <td className="py-[3px] pr-2 text-zinc-500">{l.line}</td>
                      <td className="py-[3px] pr-2 font-medium">{l.description}</td>
                      <td className="py-[3px] pr-2 text-right">{l.quantity}</td>
                      <td className="py-[3px] pr-2">{l.material ?? <span className="text-amber-700">Not chosen</span>}</td>
                      <td className="py-[3px] pr-2 font-mono">
                        {l.part_number ? <>{l.part_number}{l.revision && <span className="text-zinc-500"> rev {l.revision}</span>}</> : dash}
                        {l.documents.map((d, k) => (
                          <div key={k} className="text-[11px] text-zinc-600">{DOCUMENT_KIND_LABELS[d.kind]} <DocumentRef doc={{ ...d, id: String(k) }} className="text-zinc-800" /></div>
                        ))}
                      </td>
                      <td className="py-[3px] font-mono">{l.pattern_number || dash}</td>
                    </tr>
                  ))}
                  {p.misc.map((m, k) => (
                    <tr key={`misc-${k}`} className="border-b border-zinc-100 align-top break-inside-avoid">
                      <td className="py-[3px] pr-2 text-zinc-500" />
                      <td className="py-[3px] pr-2">{m.description}</td>
                      <td className="py-[3px] pr-2 text-right">{m.quantity}{m.unit && m.unit !== 'ea' ? ` ${m.unit}` : ''}</td>
                      <td className="py-[3px] pr-2">{m.material || dash}</td>
                      <td className="py-[3px] pr-2 font-mono">{m.part_number || dash}</td>
                      <td className="py-[3px]">{dash}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}

        <SheetFooter document="Order pack" reference={[pack.number, s.quote.customer_name, pack.customer_po && `PO ${pack.customer_po}`].filter(Boolean).join(' · ')}>
          Frozen on {day(pack.created_at)} from quote {s.quote.number} revision {s.quote.revision}. Later changes to the pumps do not change this pack.
          Tests and documents are listed from the project's certifications; check them against the purchase order.
        </SheetFooter>
      </article>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 py-[2px] border-b border-zinc-100">
      <span className="text-zinc-600">{label}</span>
      <span className="text-right font-medium min-w-0 break-words">{value}</span>
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-end gap-2">
      <dt className="text-zinc-500">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}
