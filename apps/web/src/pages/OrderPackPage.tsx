import { useEffect, useState } from 'react';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { Link, useParams } from 'react-router-dom';
import { apiGet, apiPut } from '../lib/api';
import { useUnits } from '../lib/units';
import { humanize } from '../lib/labels';
import { useAuth } from '../lib/auth';
import { SheetFooter } from '../components/SheetFooter';
import { SheetHead, SheetNotice, SheetRow, SheetSection } from '../components/Sheet';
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

  if (!pack) return <p className="text-sm text-ink-muted">{error ? `Could not load this order pack: ${error}` : 'Loading order pack...'}</p>;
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
        <Link to={`/projects/${s.project.id}`} className="link text-sm sm:ml-auto">Project {s.project.name}</Link>
        <button type="button" onClick={() => window.print()} className="btn btn-primary">
          Print or save as PDF
        </button>
      </div>

      {pack.changes_since.length > 0 && (
        <section aria-label="Changed since the order" className="print:hidden mx-auto max-w-[980px] mb-5 rounded-lg bg-warn-soft p-5 text-sm">
          <h2 className="mb-1 text-base font-semibold text-warn">The pumps have changed since this pack was made</h2>
          <p className="mb-2">The pack below is unchanged and still shows the order. {pack.changes_since.length === 1 ? 'Check this change' : `Check these ${pack.changes_since.length} changes`} with the customer before building to them.</p>
          <ul className="space-y-0.5">
            {pack.changes_since.map((c, i) => (
              <li key={i}><span className="font-medium">{c.where}:</span> {c.what}{c.before !== null || c.after !== null ? ` (${c.before ?? dash} to ${c.after ?? dash})` : ''}</li>
            ))}
          </ul>
        </section>
      )}
      {error && <p role="alert" className="print:hidden mx-auto max-w-[980px] mb-3 text-sm text-bad">{error}</p>}

      <article className="datasheet max-w-[980px]">
        <SheetHead
          kind="Order pack"
          title={pack.number}
          sub={[s.quote.customer_name, s.project.name].filter(Boolean).join(', ')}
          facts={[
            ['Purchase order', pack.customer_po || 'Not given'],
            ['Quote', `${s.quote.number} revision ${s.quote.revision}`],
            ['Ordered', [s.order.at ? day(s.order.at) : null, s.order.by && `by ${s.order.by}`, pack.source === 'link' ? 'online' : null].filter(Boolean).join(' ')],
            ['Pack made', `${day(pack.created_at)}${pack.created_by ? ` by ${pack.created_by}` : ''}`],
          ]}
        />

        <section className="mt-3 grid gap-x-10 sm:grid-cols-2 print:grid-cols-2">
          <div>
            <SheetRow label="Customer reference" value={s.quote.customer_ref || dash} />
            <SheetRow label="Certifications" value={s.project.certifications.length ? s.project.certifications.join(', ') : 'None'} />
            <SheetRow label="Lead time quoted" value={s.quote.lead_time || dash} />
          </div>
          <div>
            <SheetRow label="Customer contact" value={[s.order.by, s.order.email].filter(Boolean).join(', ') || dash} />
            {s.order.note && <SheetRow label="Customer note" value={s.order.note} />}
            {s.quote.notes && <SheetRow label="Quote notes" value={s.quote.notes} />}
          </div>
        </section>

        {s.differences.length > 0 && (
          <SheetNotice lead={`Pumps changed after revision ${s.quote.revision} was issued.`}>
            When the pack was made, these pumps differed from the revision the customer ordered. The pack holds the pumps as they were then.
            <ul className="mt-1 list-disc pl-5">{s.differences.map((d, i) => <li key={i}>{d.where}: {d.what} ({d.before ?? dash} to {d.after ?? dash})</li>)}</ul>
          </SheetNotice>
        )}

        <SheetSection title="Engineering notes">
          {auth.can('projects') ? (
            <textarea key={pack.notes ?? ''} defaultValue={pack.notes ?? ''} onBlur={saveNotes} rows={2} maxLength={4000} aria-label="Engineering notes"
              placeholder="Notes for the shop, kept with the pack" className="field mt-1 print:hidden" />
          ) : null}
          <p className="hidden print:block whitespace-pre-wrap">{pack.notes || dash}</p>
        </SheetSection>

        {s.pumps.map((p, i) => (
          <section key={p.configuration_id} className="mt-10 break-before-page print:mt-0 print:text-xs">
            <div className="flex flex-wrap items-baseline gap-x-3 border-b-2 border-brand-dark pb-1.5">
              <h2 className="text-lg font-bold">{i + 1}. {p.tag || p.model_code}, {p.quantity} x {p.model_code} {p.size}</h2>
              <span className="text-ink-muted text-xs">type {p.hi_type_code}{p.model_revision !== null ? `, model data revision ${p.model_revision}` : ''}</span>
              <span className="print:hidden ml-auto flex flex-wrap gap-x-4 text-sm">
                <Link to={`${pumpBase(p)}/datasheet`} className="link">Live data sheet</Link>
                <Link to={`${pumpBase(p)}/bom`} className="link">Live BOM</Link>
                <Link to={`${pumpBase(p)}/test`} className="link">Test results</Link>
              </span>
            </div>

            <div className="mt-2 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-3 print:text-xs">
              <div>
                <h3 className="mt-3 border-b border-ink-soft pb-1 font-bold">Duty</h3>
                <SheetRow label="Service" value={p.service || dash} />
                <SheetRow label="Flow" value={u.val(p.duty_flow_m3h, 'flow')} />
                <SheetRow label="Head" value={u.val(p.duty_head_m, 'head')} />
                <SheetRow label="Speed" value={p.speed_rpm ? `${p.speed_rpm} rpm` : dash} />
                <SheetRow label="Impeller diameter" value={u.val(p.impeller_trim_mm, 'length')} />
                {p.num_stages > 1 && <SheetRow label="Stages" value={String(p.num_stages)} />}
                <SheetRow label="Efficiency" value={p.rated ? `${p.rated.efficiency_pct} %` : dash} />
                <SheetRow label="Power" value={p.rated ? u.val(p.rated.power_kw, 'power') : dash} />
                <SheetRow label="NPSH required" value={p.rated ? u.val(p.rated.npshr_m, 'head') : dash} />
              </div>
              <div>
                <h3 className="mt-3 border-b border-ink-soft pb-1 font-bold">Liquid</h3>
                <SheetRow label="Liquid" value={p.liquid.name || dash} />
                <SheetRow label="Specific gravity" value={String(p.liquid.sg)} />
                <SheetRow label="Temperature" value={u.val(p.liquid.temp_c, 'temp')} />
                <SheetRow label="Viscosity" value={u.val(p.liquid.viscosity_cst, 'viscosity')} />
                <SheetRow label="Vapor pressure, absolute" value={u.val(p.liquid.vapor_pressure_bar, 'pressure')} />
                <SheetRow label="Suction pressure, gauge" value={u.val(p.liquid.suction_pressure_bar, 'pressure')} />
                <SheetRow label="NPSH available" value={u.val(p.liquid.npsha_m, 'head')} />
              </div>
              <div>
                <h3 className="mt-3 border-b border-ink-soft pb-1 font-bold">Build</h3>
                <SheetRow label="Impeller and volute" value={p.hydraulic_code || dash} />
                <SheetRow label="Construction" value={p.construction || dash} />
                <SheetRow label="Motor" value={p.driver.motor ? `${p.driver.motor}${p.driver.motor_power_kw ? `, ${u.val(p.driver.motor_power_kw, 'power')}` : ''}` : dash} />
                <SheetRow label="Variable speed drive" value={p.driver.drive || 'None'} />
                {p.options.map(o => <SheetRow key={o.item} label={o.item} value={humanize(o.description)} />)}
                {p.data_sheet_format && <SheetRow label="Data sheet format" value={humanize(p.data_sheet_format)} />}
              </div>
            </div>

            {(p.specials ?? []).length > 0 && (
              <>
                <h3 className="mb-1 mt-5 font-bold print:mt-3">Special requests approved by engineering</h3>
                <ul className="list-disc space-y-0.5 pl-5">
                  {p.specials!.map((x, k) => (
                    <li key={k}>
                      <span className="font-medium">{x.title}</span> <span className="text-ink-muted">({humanize(x.category)})</span>
                      {x.details && <span className="block text-ink-muted">{x.details}</span>}
                      {x.note && <span className="block text-ink-muted">Engineering: {x.note}</span>}
                    </li>
                  ))}
                </ul>
              </>
            )}

            <h3 className="mb-1 mt-5 font-bold print:mt-3">Tests and documents</h3>
            <ul className="list-disc space-y-0.5 pl-5">
              {p.requirements.map(r => (
                <li key={r.key}>{r.text} <span className="text-ink-muted">({r.kind === 'test' ? 'test' : 'document'}; {r.because})</span></li>
              ))}
            </ul>

            {p.open_items.length > 0 && (
              <SheetNotice lead="Open items:">{p.open_items.join('; ')}</SheetNotice>
            )}

            <h3 className="mb-1 mt-5 font-bold print:mt-3">Bill of materials and drawings</h3>
            <div className="overflow-x-auto">
              <table role="table" className="sheet-table stack-table min-w-[640px]">
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" scope="col" className="w-8">#</th>
                    <th role="columnheader" scope="col">Description</th>
                    <th role="columnheader" scope="col" className="num w-10">Qty</th>
                    <th role="columnheader" scope="col">Material</th>
                    <th role="columnheader" scope="col">Part number and drawings</th>
                    <th role="columnheader" scope="col">Pattern</th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {p.bom.map(l => (
                    <tr key={`${l.line}-${l.description}`} role="row">
                      <td role="cell" className="stack-lead text-ink-muted">{l.line}</td>
                      <td role="cell" className="font-semibold">{l.description}</td>
                      <td role="cell" className="stack-end num whitespace-nowrap"><span className="text-ink-muted sm:hidden print:hidden">Qty </span>{l.quantity}</td>
                      <td role="cell" data-label="Material">{l.material ?? <span className="text-warn">Not chosen</span>}</td>
                      <td role="cell" data-label="Part number">
                        {l.part_number ? <>{l.part_number}{l.revision && <span className="text-ink-muted"> rev {l.revision}</span>}</> : dash}
                        {l.documents.map((d, k) => (
                          <div key={k} className="text-xs text-ink-muted">{DOCUMENT_KIND_LABELS[d.kind]} <DocumentRef doc={{ ...d, id: String(k) }} className="text-ink" /></div>
                        ))}
                      </td>
                      <td role="cell" data-label="Pattern">{l.pattern_number || dash}</td>
                    </tr>
                  ))}
                  {p.misc.map((m, k) => (
                    <tr key={`misc-${k}`} role="row">
                      <td role="cell" className="stack-lead" />
                      <td role="cell">{m.description}</td>
                      <td role="cell" className="stack-end num whitespace-nowrap"><span className="text-ink-muted sm:hidden print:hidden">Qty </span>{m.quantity}{m.unit && m.unit !== 'ea' ? ` ${m.unit}` : ''}</td>
                      <td role="cell" data-label="Material">{m.material || dash}</td>
                      <td role="cell" data-label="Part number">{m.part_number || dash}</td>
                      <td role="cell" data-empty="true">{dash}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}

        <SheetFooter document="Order pack" reference={[pack.number, s.quote.customer_name, pack.customer_po && `PO ${pack.customer_po}`].filter(Boolean).join(', ')}>
          Frozen on {day(pack.created_at)} from quote {s.quote.number} revision {s.quote.revision}. Later changes to the pumps do not change this pack.
          Tests and documents are listed from the project's certifications; check them against the purchase order.
        </SheetFooter>
      </article>
    </div>
  );
}
