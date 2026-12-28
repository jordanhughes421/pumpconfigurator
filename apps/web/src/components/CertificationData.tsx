import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiGet, apiPost, apiPut } from '../lib/api';
import { count } from '../lib/labels';
import { useUnits } from '../lib/units';

// Model setup, Certification data: what NSF 372 and BABA need beyond the chosen
// materials. Entered once per model and used by the checks of every pump of it.

interface CertPart {
  id: string;
  component_key: string;
  display_name: string;
  is_wetted: boolean;
  is_per_stage: boolean;
  quantity: number;
  is_domestic: boolean | null;
  /** Absent when the person may not see cost */
  component_cost?: number | null;
}
interface CertData {
  built: boolean;
  sees_cost: boolean;
  manufactured_in_us: boolean | null;
  sizes: { id: string; size_designation: string; wetted_areas: Record<string, number> }[];
  parts: CertPart[];
}

const field = 'field py-1.5';
const linkClass = 'link';

/** A number saved when the field is left; a refused value goes back to what was saved. */
function NumberField({ label, shown, save }: { label: string; shown: string; save: (v: number | null) => Promise<boolean> }) {
  const [text, setText] = useState(shown);
  useEffect(() => { setText(shown); }, [shown]);
  const commit = async () => {
    const t = text.trim();
    if (t === shown) return;
    const n = Number(t);
    if (!Number.isFinite(n) || n < 0 || !(await save(t === '' ? null : n))) setText(shown);
  };
  return (
    <input aria-label={label} type="number" inputMode="decimal" step="any" min={0} value={text}
      onChange={e => setText(e.target.value)} onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      className={`${field} text-right tabular-nums`} />
  );
}

function YesNo({ label, value, yes, no, disabled, onChange }: {
  label: string; value: boolean | null; yes: string; no: string; disabled: boolean; onChange: (v: boolean | null) => void;
}) {
  return (
    <select aria-label={label} disabled={disabled} className={field}
      value={value === null ? '' : value ? 'yes' : 'no'}
      onChange={e => onChange(e.target.value === '' ? null : e.target.value === 'yes')}>
      <option value="">Not known</option>
      <option value="yes">{yes}</option>
      <option value="no">{no}</option>
    </select>
  );
}

export function CertificationData({ modelId, onGoToParts }: { modelId: string; onGoToParts: () => void }) {
  const base = `/api/pumps/models/${modelId}/certification-data`;
  const u = useUnits();
  const [data, setData] = useState<CertData | null>(null);
  const [sizeId, setSizeId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setData(null);
    apiGet<CertData>(base).then(setData).catch((e: Error) => setError(e.message));
  }, [base]);

  // Every change answers with the fresh data
  const run = useCallback(async (action: () => Promise<CertData>) => {
    setBusy(true);
    setError(null);
    try { setData(await action()); return true; }
    catch (e) { setError((e as Error).message); return false; }
    finally { setBusy(false); }
  }, []);

  if (!data) return <p className="text-sm text-ink-muted">{error ? `Could not load: ${error}` : 'Loading certification data...'}</p>;
  if (!data.built) {
    return (
      <div className="card max-w-2xl p-5 text-sm text-ink-soft sm:p-6">
        <h2 className="mb-1 text-lg font-semibold text-ink">The parts list comes first</h2>
        <p className="mb-5">This model has no parts list yet. Build it, then enter its certification data here.</p>
        <button type="button" onClick={onGoToParts} className="btn btn-primary">Build it under Parts and materials</button>
      </div>
    );
  }

  const size = data.sizes.find(s => s.id === sizeId) ?? data.sizes[0];
  const wetted = data.parts.filter(p => p.is_wetted);
  const withArea = size ? wetted.filter(p => size.wetted_areas[p.component_key] !== undefined).length : 0;
  const withOrigin = data.parts.filter(p => p.is_domestic !== null).length;
  const withCost = data.parts.filter(p => p.component_cost != null).length;
  const setPart = (id: string, change: Record<string, unknown>) => run(() => apiPut(`${base}/parts/${id}`, change));
  const importLink = (kind: string, text: string) => (
    <Link to="/catalog?tab=import" state={{ importKind: kind }} className={linkClass}>{text}</Link>
  );
  const columns = data.sees_cost ? 'md:grid-cols-[minmax(0,1.6fr)_9rem_9rem_9rem]' : 'md:grid-cols-[minmax(0,1.6fr)_9rem_9rem]';

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-ink">What NSF 372 and BABA need to know</h2>
        <p className="mt-0.5 max-w-3xl text-sm text-ink-soft">
          NSF 372 averages the lead of every wetted part by its surface. BABA needs the pump made in the US and more than 55% of the
          cost of its parts from the US. Until the data is complete, those checks read "not evaluated".
        </p>
        <p className="mt-1 max-w-3xl text-sm text-ink-soft">
          A value saves when you leave the field. From Excel: {importLink('wetted_areas', 'import wetted areas')} or{' '}
          {importLink('parts_list', 'import origin and cost')}.
        </p>
      </div>
      {error && <p className="text-sm text-bad" role="alert">{error}</p>}

      <div className="flex flex-wrap items-end gap-4">
        <label className="w-full sm:w-64">
          <span className="field-label">Bare pump made in the US (BABA)</span>
          <YesNo label="Bare pump made in the US" value={data.manufactured_in_us} yes="Yes" no="No" disabled={busy}
            onChange={v => run(() => apiPut(base, { manufactured_in_us: v }))} />
        </label>
        {size && (
          <label className="w-full sm:w-64">
            <span className="field-label">Wetted areas of size</span>
            <select aria-label="Wetted areas of size" value={size.id} onChange={e => setSizeId(e.target.value)} className={field}>
              {data.sizes.map(s => <option key={s.id} value={s.id}>{s.size_designation}</option>)}
            </select>
          </label>
        )}
        {size && data.sizes.length > 1 && (
          <button type="button" disabled={busy || withArea === 0}
            onClick={() => run(() => apiPost(`${base}/sizes/${size.id}/copy-areas`, {}))}
            className="btn py-1.5"
            title="Areas already entered on other sizes are kept">
            Copy to sizes without an area
          </button>
        )}
      </div>

      <p className="text-sm font-medium text-ink" role="status">
        {size ? `Wetted area: ${withArea} of ${wetted.length} parts for size ${size.size_designation}. ` : 'This model has no sizes yet. '}
        {`Origin: ${withOrigin} of ${count(data.parts.length, 'part')}. `}
        {data.sees_cost ? `Cost: ${withCost} of ${data.parts.length}.` : 'Part costs are entered by an admin.'}
      </p>

      <ul className="card divide-y divide-line">
        <li aria-hidden className={`hidden gap-3 px-4 py-2.5 text-xs font-medium md:grid text-ink-muted ${columns}`}>
          <span>Part</span><span className="text-right">Wetted area ({u.label('surface')})</span><span>Origin</span>
          {data.sees_cost && <span className="text-right">Cost of one</span>}
        </li>
        {data.parts.map(p => (
          <li key={p.id} className={`grid items-center gap-x-3 gap-y-2 px-4 py-2 grid-cols-2 ${columns}`}>
            <span className="col-span-2 md:col-span-1 min-w-0">
              <span className="text-sm font-medium text-ink">{p.display_name}</span>
              {(p.quantity > 1 || p.is_per_stage) && (
                <span className="text-xs text-ink-muted"> {p.quantity} per {p.is_per_stage ? 'stage' : 'pump'}, enter one</span>
              )}
            </span>
            <span>
              <span className="md:hidden text-xs text-ink-muted">Wetted area ({u.label('surface')})</span>
              {p.is_wetted && size ? (
                <NumberField label={`Wetted area of ${p.display_name} (${u.label('surface')})`}
                  shown={u.plain(size.wetted_areas[p.component_key], 'surface')}
                  save={v => run(() => apiPut(`${base}/sizes/${size.id}/areas/${p.component_key}`, { wetted_area_cm2: v === null ? null : u.from(v, 'surface') }))} />
              ) : <span className="block text-sm text-ink-muted md:text-right">{p.is_wetted ? 'No sizes' : 'Not wetted'}</span>}
            </span>
            <span>
              <span className="md:hidden text-xs text-ink-muted">Origin</span>
              <YesNo label={`Origin of ${p.display_name}`} value={p.is_domestic} yes="US" no="Not US" disabled={busy} onChange={v => setPart(p.id, { is_domestic: v })} />
            </span>
            {data.sees_cost && (
              <span>
                <span className="md:hidden text-xs text-ink-muted">Cost of one</span>
                <NumberField label={`Cost of ${p.display_name}`} shown={p.component_cost == null ? '' : String(p.component_cost)} save={v => setPart(p.id, { component_cost: v })} />
              </span>
            )}
          </li>
        ))}
      </ul>
      {data.sees_cost && <p className="text-xs text-ink-muted">Costs are internal and seen only by admins. Use one currency for the whole model.</p>}
    </div>
  );
}
