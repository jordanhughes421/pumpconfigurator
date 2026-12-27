import { RollingMoney } from '../components/RollingMoney';
import { Loading } from '../components/Loading';
import { DOCUMENT_KIND_LABELS, DocumentRef, type DocumentRow } from '../components/DocumentLinks';
import { useEffect, useMemo, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { apiDelete, apiGet, apiPost, apiPut } from '../lib/api';
import { AddMiscItemForm, type MiscItem } from '../components/MiscItems';
import { useUnits } from '../lib/units';
import { humanize, humanizeText } from '../lib/labels';
import { money } from '../lib/money';
import { Fold } from '../components/Fold';
import { PumpPageTabs } from '../components/PumpPageTabs';
import { SheetFooter } from '../components/SheetFooter';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { SheetBrand } from '../components/SheetBrand';

// Bill of materials of a configured pump: a printable sheet generated from the
// configuration, with a spare parts view and a CSV download.

interface BomLine {
  line: number;
  component_key: string;
  description: string;
  item_code: string | null;
  quantity: number;
  usage: string;
  material_code: string | null;
  material_name: string | null;
  part_number: string | null;
  pattern_number: string | null;
  documents?: DocumentRow[];
  revision: string | null;
  spare_class: string | null;
}

interface Bom {
  configuration: {
    tag_number: string | null;
    service: string | null;
    project: { id: string; name: string };
    model_id: string;
    model_code: string;
    size: string;
    hi_type_code: string;
    num_stages: number;
    impeller_trim_mm: number | null;
    hydraulic_code: string | null;
    construction: string | null;
  };
  parts_list_built: boolean;
  lines: BomLine[];
  accessories: Array<{ item: string; description: string; power_kw?: number }>;
  misc: MiscLine[];
  misc_excluded: MiscLine[];
  open_items: string[];
}

type MiscLine = MiscItem & { source: 'model' | 'pump' };

interface Price {
  book: { name: string; currency: string; is_sample: boolean } | null;
  lines: Array<{ layer: string; description: string; quantity: number; unit_price: number | null; extended: number | null; unpriced: boolean; lead_time_weeks?: number | null }>;
  lead_time_weeks?: number | null;
  lead_time_item?: string | null;
  total: number;
  total_cost: number | null;
  margin_pct: number | null;
  complete: boolean;
  unpriced: number;
}

const SPARE_LABELS: Record<string, string> = { commissioning: 'Commissioning', operating: 'Operating', capital: 'Capital' };
const dash = '—';

function csvCell(v: string | number | null): string {
  let t = v === null ? '' : String(v);
  // Text starting with = + - @ would run as a formula in Excel; numbers stay numbers
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t) && !/^[-+]?\d+(\.\d+)?$/.test(t)) t = `'${t}`;
  return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

export function BomPage() {
  const { projectId, configId } = useParams<{ projectId: string; configId: string }>();
  const [bom, setBom] = useState<Bom | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sparesOnly, setSparesOnly] = useState(false);
  const u = useUnits();

  useEffect(() => {
    if (!configId) return;
    setBom(null);
    apiGet<Bom>(`/api/configurations/${configId}/bom`).then(setBom).catch((e: Error) => setError(e.message));
  }, [configId]);

  // Changes to miscellaneous lines answer with the fresh BOM
  const [busy, setBusy] = useState(false);
  const change = async (action: () => Promise<Bom>) => {
    setBusy(true);
    try {
      setBom(await action());
      return true;
    } catch {
      return false; // the global notice reports failed saves
    } finally {
      setBusy(false);
    }
  };
  const miscBase = `/api/configurations/${configId}/misc-items`;
  const setExcluded = (ids: string[]) => change(() => apiPut<Bom>(`${miscBase}/excluded`, { ids }));

  // Price build-up from the price book in use; refreshed whenever the BOM changes
  const [price, setPrice] = useState<Price | null>(null);
  useEffect(() => {
    if (!configId || !bom) return;
    let live = true;
    apiGet<Price>(`/api/configurations/${configId}/price`).then(p => { if (live) setPrice(p); }).catch(() => { if (live) setPrice(null); });
    return () => { live = false; };
  }, [configId, bom]);

  const lines = useMemo(() => (bom ? bom.lines.filter(l => !sparesOnly || l.spare_class) : []), [bom, sparesOnly]);

  useDocumentTitle(bom ? ['Bill of materials', bom.configuration.model_code, bom.configuration.tag_number].filter(Boolean).join(' ') : null);

  if (error) return <p className="text-sm text-red-400" role="alert">Could not load the bill of materials: {error}</p>;
  if (!bom) return <Loading>Loading bill of materials...</Loading>;

  const c = bom.configuration;
  const hasSpares = bom.lines.some(l => l.spare_class);
  const today = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

  const downloadCsv = () => {
    const head = ['Line', 'Item', 'Description', 'Qty', 'Material code', 'Material', 'Part number', 'Rev', 'Pattern number', 'Spare class', 'Usage', 'Drawings'];
    const rows: Array<Array<string | number | null>> = lines.map(l => [l.line, l.item_code, l.description, l.quantity, l.material_code, l.material_name, l.part_number, l.revision, l.pattern_number, l.spare_class, l.usage, (l.documents ?? []).map(d => `${d.number || d.title || ''}${d.revision ? ` rev ${d.revision}` : ''}`).filter(Boolean).join('; ')]);
    if (!sparesOnly) {
      for (const m of bom.misc) rows.push(['', '', m.description, `${m.quantity}${m.unit === 'ea' ? '' : ` ${m.unit}`}`, '', m.material, m.part_number, '', '', '', 'miscellaneous']);
    }
    const csv = [head, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(c.tag_number || c.model_code).replace(/[^A-Za-z0-9._-]+/g, '_')}-${sparesOnly ? 'spares' : 'bom'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <PumpPageTabs projectId={projectId!} configId={configId!} active="bom">
        <Link to={`/catalog/models/${c.model_id}`} className="text-sm text-zinc-400 hover:text-zinc-200">Model setup</Link>
        {hasSpares && <label className="flex items-center gap-2 text-sm text-zinc-300">
          <input type="checkbox" checked={sparesOnly} onChange={e => setSparesOnly(e.target.checked)}
            className="rounded border-zinc-600 bg-zinc-800" />
          Spare parts only
        </label>}
        <button type="button" onClick={downloadCsv} className="px-4 py-2 text-sm font-medium rounded border border-zinc-700 text-zinc-200 hover:bg-zinc-800">
          Download CSV
        </button>
        <button type="button" onClick={() => window.print()} className="px-4 py-2 text-sm font-medium rounded border border-zinc-700 text-zinc-200 hover:bg-zinc-800">
          Print or save as PDF
        </button>
      </PumpPageTabs>

      <article className="datasheet mx-auto max-w-[980px] bg-white text-zinc-900 rounded-lg print:rounded-none p-5 sm:p-8 print:p-0 text-[13px] leading-snug">
        <SheetBrand />
        <header className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-zinc-900 pb-3">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider text-zinc-500">{sparesOnly ? 'Recommended spare parts' : 'Bill of materials'}</p>
            <h1 className="text-xl font-semibold break-words">{c.model_code}</h1>
            <p className="text-zinc-600 break-words">
              {c.size} {'·'} {c.hi_type_code}
              {c.num_stages > 1 && <> {'·'} {c.num_stages} stages</>}
              {c.impeller_trim_mm != null && <> {'·'} impeller {u.val(c.impeller_trim_mm, 'length')}</>}
            </p>
            {(c.hydraulic_code || c.construction) && (
              <p className="text-zinc-600 break-words">
                {[c.hydraulic_code && `Impeller and volute ${c.hydraulic_code}`, c.construction && `Construction ${c.construction}`].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
          <dl className="text-right text-[12px]">
            <Meta label="Project" value={c.project.name} />
            <Meta label="Tag" value={c.tag_number || dash} />
            <Meta label="Service" value={c.service || dash} />
            <Meta label="Date" value={today} />
          </dl>
        </header>

        {bom.open_items.length > 0 && (
          <div className="mt-3 border border-amber-300 bg-amber-50 text-amber-900 rounded px-3 py-2 text-[12px]">
            <p className="font-semibold">Open items</p>
            <ul className="list-disc pl-5">
              {bom.open_items.map(t => <li key={t}>{t}</li>)}
            </ul>
            {!bom.parts_list_built && (
              <p className="print:hidden mt-1">
                Build the parts list in <Link to={`/catalog/models/${c.model_id}`} className="underline">model setup</Link>.
              </p>
            )}
          </div>
        )}

        <div className="mt-4 overflow-x-auto">
          <table role="table" className="stack-table w-full text-left border-collapse min-w-[640px]">
            <thead role="rowgroup">
              <tr role="row" className="text-[11px] uppercase tracking-wider text-zinc-500 border-b border-zinc-300">
                <th role="columnheader" scope="col" className="py-1 pr-2 font-semibold w-8">#</th>
                <th role="columnheader" scope="col" className="py-1 pr-2 font-semibold">Description</th>
                <th role="columnheader" scope="col" className="py-1 pr-2 font-semibold text-right w-10">Qty</th>
                <th role="columnheader" scope="col" className="py-1 pr-2 font-semibold">Material</th>
                <th role="columnheader" scope="col" className="py-1 pr-2 font-semibold">Part number</th>
                <th role="columnheader" scope="col" className="py-1 pr-2 font-semibold">Pattern</th>
                <th role="columnheader" scope="col" className="py-1 font-semibold">Spare</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {lines.map(l => (
                <tr role="row" key={l.component_key} className="border-b border-zinc-100 align-top break-inside-avoid">
                  <td role="cell" className="stack-lead py-[3px] pr-2 text-zinc-500">{l.line}</td>
                  <td role="cell" className="py-[3px] pr-2">
                    <span className="font-medium">{l.description}</span>
                    {l.item_code && <span className="text-zinc-500 font-mono text-[11px]"> {l.item_code}</span>}
                    {l.usage === 'optional' && <span className="text-zinc-500 text-[11px]"> (optional)</span>}
                  </td>
                  <td role="cell" className="stack-end py-[3px] pr-2 text-right"><span className="sm:hidden print:hidden text-zinc-500">Qty </span>{l.quantity}</td>
                  <td role="cell" data-label="Material" className="py-[3px] pr-2">
                    {l.material_name
                      ? <>{l.material_name} <span className="text-zinc-500 font-mono text-[11px]">{l.material_code}</span></>
                      : <span className="text-amber-700">Not chosen</span>}
                  </td>
                  <td role="cell" data-label="Part number" data-empty={!l.part_number && !l.documents?.length} className="py-[3px] pr-2 font-mono text-[12px]">
                    {l.part_number ? <>{l.part_number}{l.revision && <span className="text-zinc-500"> rev {l.revision}</span>}</> : dash}
                    {(l.documents ?? []).map(d => (
                      <div key={d.id} className="text-[11px] text-zinc-600">{DOCUMENT_KIND_LABELS[d.kind]} <DocumentRef doc={d} className="text-zinc-800" /></div>
                    ))}
                  </td>
                  <td role="cell" data-label="Pattern" data-empty={!l.pattern_number} className="py-[3px] pr-2 font-mono text-[12px]">{l.pattern_number || dash}</td>
                  <td role="cell" data-label="Spare" data-empty={!l.spare_class} className="py-[3px]">{l.spare_class ? (SPARE_LABELS[l.spare_class] ?? humanize(l.spare_class)) : dash}</td>
                </tr>
              ))}
              {lines.length === 0 && (
                <tr role="row"><td role="cell" colSpan={7} className="py-3 text-zinc-500">No parts to show.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {!sparesOnly && (
          <section className={`mt-4 ${bom.misc.length === 0 ? 'print:hidden' : ''}`}>
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 border-b border-zinc-300 pb-1 mb-1">Miscellaneous</h2>
            {bom.misc.length === 0 ? (
              <p className="text-zinc-500 py-1">No hardware or other miscellaneous items yet. Add one below, or{' '}
                <Link to={`/catalog/models/${c.model_id}?tab=misc`} className="underline">set defaults for the model</Link>.</p>
            ) : (
              <div className="overflow-x-auto">
                <table role="table" className="stack-table w-full text-left border-collapse min-w-[560px]">
                  <thead role="rowgroup">
                    <tr role="row" className="text-[11px] uppercase tracking-wider text-zinc-500 border-b border-zinc-300">
                      <th role="columnheader" scope="col" className="py-1 pr-2 font-semibold">Description</th>
                      <th role="columnheader" scope="col" className="py-1 pr-2 font-semibold text-right w-16">Qty</th>
                      <th role="columnheader" scope="col" className="py-1 pr-2 font-semibold">Material</th>
                      <th role="columnheader" scope="col" className="py-1 pr-2 font-semibold">Part number</th>
                      <th role="columnheader" scope="col" aria-label="Actions" className="py-1 font-semibold print:hidden w-24" />
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    {bom.misc.map(m => (
                      <tr role="row" key={m.id} className="border-b border-zinc-100 align-top break-inside-avoid">
                        <td role="cell" className="py-[3px] pr-2">
                          <span className="font-medium">{m.description}</span>
                          {m.source === 'pump' && <span className="print:hidden text-zinc-500 text-[11px]"> (this pump only)</span>}
                        </td>
                        <td role="cell" className="stack-end py-[3px] pr-2 text-right whitespace-nowrap"><span className="sm:hidden print:hidden text-zinc-500">Qty </span>{m.quantity}{m.unit !== 'ea' && ` ${m.unit}`}</td>
                        <td role="cell" data-label="Material" data-empty={!m.material} className="py-[3px] pr-2">{m.material || dash}</td>
                        <td role="cell" data-label="Part number" data-empty={!m.part_number} className="py-[3px] pr-2 font-mono text-[12px]">{m.part_number || dash}</td>
                        <td role="cell" className="py-[3px] print:hidden text-right">
                          <button type="button" disabled={busy} className="text-[12px] text-blue-700 hover:underline disabled:opacity-40"
                            onClick={() => m.source === 'pump'
                              ? change(() => apiDelete(`${miscBase}/${m.id}`) as unknown as Promise<Bom>)
                              : setExcluded([...bom.misc_excluded.map(x => x.id), m.id])}>
                            {m.source === 'pump' ? 'Remove' : 'Leave off'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {bom.misc_excluded.length > 0 && (
              <p className="print:hidden text-[12px] text-zinc-600 mt-2">
                Left off this pump:{' '}
                {bom.misc_excluded.map((m, i) => (
                  <span key={m.id}>
                    {i > 0 && ', '}
                    {m.description}{' '}
                    <button type="button" disabled={busy} className="text-blue-700 hover:underline disabled:opacity-40"
                      onClick={() => setExcluded(bom.misc_excluded.filter(x => x.id !== m.id).map(x => x.id))}>
                      (put back)
                    </button>
                  </span>
                ))}
              </p>
            )}
          </section>
        )}

        {!sparesOnly && bom.accessories.length > 0 && (
          <section className="mt-4 break-inside-avoid">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 border-b border-zinc-300 pb-1 mb-1">Driver and accessories</h2>
            {bom.accessories.map(a => (
              <div key={a.item} className="flex justify-between gap-4 py-[3px] border-b border-zinc-100">
                <span className="text-zinc-600 shrink-0">{a.item}</span>
                <span className="text-right font-medium min-w-0 break-words">{a.power_kw != null ? `${u.val(a.power_kw, 'power')}, ${humanizeText(a.description)}` : humanize(a.description)}</span>
              </div>
            ))}
          </section>
        )}

        <SheetFooter document={sparesOnly ? 'Spare parts list' : 'Bill of materials'} reference={[c.model_code, c.tag_number].filter(Boolean).join(' · ')}>
          Generated from the configuration. It follows the configuration, so it changes when the pump is changed.
        </SheetFooter>
      </article>

      {!sparesOnly && (
        <div className="print:hidden mx-auto max-w-[980px] mt-4">
          <Fold title="Add another item" note="Hardware or anything else only this pump needs">
          <p className="text-xs text-zinc-500 mb-2">For hardware and other items only this pump needs. Items every pump of the model needs belong in{' '}
            <Link to={`/catalog/models/${c.model_id}?tab=misc`} className="text-blue-400 hover:text-blue-300 underline">model setup</Link>.
          </p>
          <AddMiscItemForm busy={busy} add={body => change(() => apiPost<Bom>(miscBase, body))} submitText="Add to this pump" />
          </Fold>
        </div>
      )}

      {!sparesOnly && price && (
        <Fold
          title="Price build-up"
          className="mx-auto max-w-[980px] mt-4"
          note={price.book
            ? <>{price.complete ? 'List price' : 'Priced so far'} <span className="font-medium text-zinc-100"><RollingMoney value={price.total} currency={price.book.currency} /></span>{price.book.is_sample ? ', sample prices' : ''}. Internal, not printed.</>
            : 'No price book is in use'}
        >
          {price.book && <p className="text-xs text-zinc-500 mb-2">Price book: {price.book.name}</p>}
          {!price.book ? (
            <p className="text-sm text-zinc-400">
              No price book is in use yet. Set one up under <Link to="/catalog?tab=prices" className="text-blue-400 hover:text-blue-300 underline">Catalog, Prices</Link>.
            </p>
          ) : (
            <>
              {price.book.is_sample && (
                <p className="text-xs border border-amber-800 bg-amber-950/40 text-amber-300 rounded px-3 py-2 mb-2">
                  Sample prices. These figures are generated for demonstration and are not market prices.
                </p>
              )}
              <div className="overflow-x-auto">
                <table role="table" className="stack-table w-full text-left text-sm min-w-[480px]">
                  <thead role="rowgroup">
                    <tr role="row" className="text-[11px] uppercase tracking-wide text-zinc-500 border-b border-zinc-800">
                      <th role="columnheader" scope="col" className="py-1 pr-2 font-medium">Item</th>
                      <th role="columnheader" scope="col" className="py-1 pr-2 font-medium text-right w-14">Qty</th>
                      <th role="columnheader" scope="col" className="py-1 pr-2 font-medium text-right w-28">Unit price</th>
                      <th role="columnheader" scope="col" className="py-1 pr-2 font-medium text-right w-28">Total</th>
                      <th role="columnheader" scope="col" className="py-1 font-medium text-right w-24">Lead time</th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    {price.lines.map((l, i) => (
                      <tr role="row" key={i} className="border-b border-zinc-800/60">
                        <td role="cell" className="py-1 pr-2 text-zinc-200">
                          {humanizeText(l.description)}
                          <span className="text-zinc-500 text-xs"> {humanize(l.layer)}</span>
                        </td>
                        <td role="cell" data-label="Qty" className="py-1 pr-2 text-right text-zinc-300">{l.quantity}</td>
                        <td role="cell" data-label="Unit price" className="py-1 pr-2 text-right font-mono text-zinc-300">{l.unpriced ? <span className="text-amber-400 font-sans">Not priced</span> : money(l.unit_price, price.book!.currency)}</td>
                        <td role="cell" className="stack-end py-1 pr-2 text-right font-mono text-zinc-100">{money(l.extended, price.book!.currency)}</td>
                        <td role="cell" data-label="Lead time" data-empty={l.lead_time_weeks == null} className={`py-1 text-right ${l.lead_time_weeks != null && l.lead_time_weeks === price.lead_time_weeks ? 'text-zinc-100 font-medium' : 'text-zinc-400'}`}>{l.lead_time_weeks != null ? weeks(l.lead_time_weeks) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot role="rowgroup">
                    <tr role="row">
                      <td role="cell" colSpan={3} className="pt-2 pr-2 text-right text-zinc-400">{price.complete ? 'List price' : 'Total of priced lines'}</td>
                      <td role="cell" className="stack-end pt-2 pr-2 text-right font-mono font-semibold text-zinc-100">{money(price.total, price.book.currency)}</td>
                      <td role="cell" data-label="Lead time" data-empty={price.lead_time_weeks == null} className="pt-2 text-right font-semibold text-zinc-100">{price.lead_time_weeks != null ? weeks(price.lead_time_weeks) : ''}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p className="text-xs text-zinc-500 mt-2">
                {price.unpriced > 0
                  ? `${price.unpriced} line${price.unpriced === 1 ? ' has' : 's have'} no price yet, so this is not a complete price.`
                  : 'Every line is priced.'}
                {price.margin_pct !== null && ` Margin on priced lines: ${price.margin_pct}%.`}
                {price.lead_time_weeks != null
                  ? ` Lead time ${weeks(price.lead_time_weeks)}, set by the slowest item: ${humanizeText(price.lead_time_item ?? '')}.`
                  : ' No item has a lead time yet; add them under Catalog, Prices.'}
              </p>
            </>
          )}
        </Fold>
      )}
    </div>
  );
}

const weeks = (n: number) => `${n} week${n === 1 ? '' : 's'}`;

function Meta({ label, value }: { label: string; value: string }) {
  const empty = !value || value === '—';
  return (
    <div className={`flex justify-end gap-2 ${empty ? 'print:hidden' : ''}`}>
      <dt className="text-zinc-500">{label}</dt>
      <dd className={empty ? 'text-zinc-400 italic' : 'font-medium break-words'}>{empty ? 'Not set' : value}</dd>
    </div>
  );
}
