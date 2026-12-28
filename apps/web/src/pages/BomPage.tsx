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
import { SheetHead, SheetNotice, SheetRow, SheetSection } from '../components/Sheet';
import { useDocumentTitle } from '../lib/useDocumentTitle';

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

  if (error) return <p className="text-sm text-bad" role="alert">Could not load the bill of materials: {error}</p>;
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
        <button type="button" onClick={downloadCsv} className="btn">
          Download CSV
        </button>
        <button type="button" onClick={() => window.print()} className="btn">
          Print or save as PDF
        </button>
      </PumpPageTabs>

      {/* What the sheet shows, on its own edge; what to do with it is in the bar above */}
      <div className="mx-auto mb-3 flex max-w-[980px] flex-wrap items-center gap-x-6 gap-y-2 text-sm print:hidden">
        {hasSpares && <label className="flex items-center gap-2 text-ink-soft">
          <input type="checkbox" checked={sparesOnly} onChange={e => setSparesOnly(e.target.checked)} className="h-4 w-4" />
          Spare parts only
        </label>}
        <Link to={`/catalog/models/${c.model_id}`} className="link ml-auto">Model setup</Link>
      </div>

      <article className="datasheet max-w-[980px]">
        <SheetHead
          kind={sparesOnly ? 'Recommended spare parts' : 'Bill of materials'}
          title={c.model_code}
          sub={[
            `Size ${c.size}, type ${c.hi_type_code}`, c.num_stages > 1 && `${c.num_stages} stages`, c.impeller_trim_mm != null && `impeller ${u.val(c.impeller_trim_mm, 'length')}`,
            c.hydraulic_code && `impeller and volute ${c.hydraulic_code}`, c.construction && `construction ${c.construction}`,
          ].filter(Boolean).join(', ')}
          facts={[
            ['Project', c.project.name],
            ['Tag', c.tag_number],
            ['Service', c.service],
            ['Date', today],
          ]}
        />

        {bom.open_items.length > 0 && (
          <SheetNotice lead="Open items">
            <ul className="mt-0.5 list-disc pl-5">
              {bom.open_items.map(t => <li key={t}>{t}</li>)}
            </ul>
            {!bom.parts_list_built && (
              <p className="mt-1 print:hidden">
                Build the parts list in <Link to={`/catalog/models/${c.model_id}`} className="link">model setup</Link>.
              </p>
            )}
          </SheetNotice>
        )}

        <div className="mt-5 overflow-x-auto print:mt-3">
          <table role="table" className="sheet-table stack-table min-w-[640px]">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader" scope="col" className="w-8">#</th>
                <th role="columnheader" scope="col">Description</th>
                <th role="columnheader" scope="col" className="num w-10">Qty</th>
                <th role="columnheader" scope="col">Material</th>
                <th role="columnheader" scope="col" className="whitespace-nowrap">Part number</th>
                <th role="columnheader" scope="col">Pattern</th>
                <th role="columnheader" scope="col">Spare</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {lines.map(l => (
                <tr role="row" key={l.component_key}>
                  <td role="cell" className="stack-lead text-ink-muted">{l.line}</td>
                  <td role="cell">
                    <span className="font-semibold">{l.description}</span>
                    {l.item_code && <span className="text-ink-muted tabular-nums text-xs"> {l.item_code}</span>}
                    {l.usage === 'optional' && <span className="text-ink-muted text-xs"> (optional)</span>}
                  </td>
                  <td role="cell" className="stack-end num"><span className="sm:hidden print:hidden text-ink-muted">Qty </span>{l.quantity}</td>
                  <td role="cell" data-label="Material">
                    {l.material_name
                      ? <>{l.material_name} <span className="text-ink-muted tabular-nums text-xs">{l.material_code}</span></>
                      : <span className="text-warn">Not chosen</span>}
                  </td>
                  <td role="cell" data-label="Part number" data-empty={!l.part_number && !l.documents?.length} className="text-xs">
                    {l.part_number ? <>{l.part_number}{l.revision && <span className="text-ink-muted"> rev {l.revision}</span>}</> : dash}
                    {(l.documents ?? []).map(d => (
                      <div key={d.id} className="text-xs text-ink-muted">{DOCUMENT_KIND_LABELS[d.kind]} <DocumentRef doc={d} className="text-ink" /></div>
                    ))}
                  </td>
                  <td role="cell" data-label="Pattern" data-empty={!l.pattern_number} className="text-xs">{l.pattern_number || dash}</td>
                  <td role="cell" data-label="Spare" data-empty={!l.spare_class}>{l.spare_class ? (SPARE_LABELS[l.spare_class] ?? humanize(l.spare_class)) : dash}</td>
                </tr>
              ))}
              {lines.length === 0 && (
                <tr role="row"><td role="cell" colSpan={7} className="py-3 text-ink-muted">No parts to show.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {!sparesOnly && (
          <SheetSection title="Miscellaneous" className={bom.misc.length === 0 ? 'print:hidden' : ''}>
            {bom.misc.length === 0 ? (
              <p className="text-ink-muted py-1">No hardware or other miscellaneous items yet. Add one below, or{' '}
                <Link to={`/catalog/models/${c.model_id}?tab=misc`} className="link">set defaults for the model</Link>.</p>
            ) : (
              <div className="overflow-x-auto">
                <table role="table" className="sheet-table stack-table min-w-[560px]">
                  <thead role="rowgroup">
                    <tr role="row">
                      <th role="columnheader" scope="col">Description</th>
                      <th role="columnheader" scope="col" className="num w-16">Qty</th>
                      <th role="columnheader" scope="col">Material</th>
                      <th role="columnheader" scope="col" className="whitespace-nowrap">Part number</th>
                      <th role="columnheader" scope="col" aria-label="Actions" className="w-24 print:hidden" />
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    {bom.misc.map(m => (
                      <tr role="row" key={m.id}>
                        <td role="cell">
                          <span className="font-semibold">{m.description}</span>
                          {m.source === 'pump' && <span className="print:hidden text-ink-muted text-xs"> (this pump only)</span>}
                        </td>
                        <td role="cell" className="stack-end num whitespace-nowrap"><span className="sm:hidden print:hidden text-ink-muted">Qty </span>{m.quantity}{m.unit !== 'ea' && ` ${m.unit}`}</td>
                        <td role="cell" data-label="Material" data-empty={!m.material}>{m.material || dash}</td>
                        <td role="cell" data-label="Part number" data-empty={!m.part_number} className="text-xs">{m.part_number || dash}</td>
                        <td role="cell" className="print:hidden text-right">
                          <button type="button" disabled={busy} className="link py-1 disabled:opacity-50"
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
              <p className="print:hidden text-xs text-ink-muted mt-2">
                Left off this pump:{' '}
                {bom.misc_excluded.map((m, i) => (
                  <span key={m.id}>
                    {i > 0 && ', '}
                    {m.description}{' '}
                    <button type="button" disabled={busy} className="link disabled:opacity-50"
                      onClick={() => setExcluded(bom.misc_excluded.filter(x => x.id !== m.id).map(x => x.id))}>
                      (put back)
                    </button>
                  </span>
                ))}
              </p>
            )}
          </SheetSection>
        )}

        {!sparesOnly && bom.accessories.length > 0 && (
          <SheetSection title="Driver and accessories">
            {bom.accessories.map(a => (
              <SheetRow key={a.item} label={a.item} value={a.power_kw != null ? `${u.val(a.power_kw, 'power')}, ${humanizeText(a.description)}` : humanize(a.description)} />
            ))}
          </SheetSection>
        )}

        <SheetFooter document={sparesOnly ? 'Spare parts list' : 'Bill of materials'} reference={[c.model_code, c.tag_number].filter(Boolean).join(', ')}>
          Generated from the configuration. It follows the configuration, so it changes when the pump is changed.
        </SheetFooter>
      </article>

      {!sparesOnly && (
        <div className="print:hidden mx-auto mt-5 max-w-[980px]">
          <Fold title="Add another item" note="Hardware or anything else only this pump needs">
          <p className="text-xs text-ink-muted mb-2">For hardware and other items only this pump needs. Items every pump of the model needs belong in{' '}
            <Link to={`/catalog/models/${c.model_id}?tab=misc`} className="link">model setup</Link>.
          </p>
          <AddMiscItemForm busy={busy} add={body => change(() => apiPost<Bom>(miscBase, body))} submitText="Add to this pump" />
          </Fold>
        </div>
      )}

      {!sparesOnly && price && (
        <Fold
          title="Price build-up"
          className="mx-auto mt-5 max-w-[980px]"
          note={price.book
            ? <>{price.complete ? 'List price' : 'Priced so far'} <span className="font-semibold text-ink"><RollingMoney value={price.total} currency={price.book.currency} /></span>{price.book.is_sample ? ', sample prices' : ''}. Internal, not printed.</>
            : 'No price book is in use'}
        >
          {price.book && <p className="text-xs text-ink-muted mb-2">Price book: {price.book.name}</p>}
          {!price.book ? (
            <p className="text-sm text-ink-muted">
              No price book is in use yet. Set one up under <Link to="/catalog?tab=prices" className="link">Catalog, Prices</Link>.
            </p>
          ) : (
            <>
              {price.book.is_sample && (
                <p className="mb-3 text-sm text-ink-soft">
                  <strong className="font-semibold text-warn">Sample prices.</strong> These figures are generated for demonstration and are not market prices.
                </p>
              )}
              <div className="overflow-x-auto">
                <table role="table" className="sheet-table stack-table min-w-[480px]">
                  <thead role="rowgroup">
                    <tr role="row">
                      <th role="columnheader" scope="col">Item</th>
                      <th role="columnheader" scope="col" className="num w-14">Qty</th>
                      <th role="columnheader" scope="col" className="num w-28">Unit price</th>
                      <th role="columnheader" scope="col" className="num w-28">Total</th>
                      <th role="columnheader" scope="col" className="num w-24">Lead time</th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    {price.lines.map((l, i) => (
                      <tr role="row" key={i}>
                        <td role="cell" className="text-ink-soft">
                          {humanizeText(l.description)}
                          <span className="text-ink-muted text-xs"> {humanize(l.layer)}</span>
                        </td>
                        <td role="cell" data-label="Qty" className="num text-ink-soft">{l.quantity}</td>
                        <td role="cell" data-label="Unit price" className="num text-ink-soft">{l.unpriced ? <span className="text-warn">Not priced</span> : money(l.unit_price, price.book!.currency)}</td>
                        <td role="cell" className="stack-end num text-ink">{money(l.extended, price.book!.currency)}</td>
                        <td role="cell" data-label="Lead time" data-empty={l.lead_time_weeks == null} className={`num ${l.lead_time_weeks != null && l.lead_time_weeks === price.lead_time_weeks ? 'font-semibold' : 'text-ink-muted'}`}>{l.lead_time_weeks != null ? weeks(l.lead_time_weeks) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot role="rowgroup">
                    <tr role="row">
                      <td role="cell" colSpan={3} className="num text-ink-soft">{price.complete ? 'List price' : 'Total of priced lines'}</td>
                      <td role="cell" className="stack-end num text-base font-bold">{money(price.total, price.book.currency)}</td>
                      <td role="cell" data-label="Lead time" data-empty={price.lead_time_weeks == null} className="num font-semibold">{price.lead_time_weeks != null ? weeks(price.lead_time_weeks) : ''}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p className="mt-3 text-sm text-ink-soft">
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
