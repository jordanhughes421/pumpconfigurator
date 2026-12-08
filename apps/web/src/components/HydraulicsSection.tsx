import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiDelete, apiGet, apiPost, apiPut } from '../lib/api';
import { confirmDialog } from './ConfirmDialog';
import { UnitInput } from './UnitInput';
import { useUnits } from '../lib/units';

// Model setup: the model's impellers, its volutes (casings, diffusers), and which
// pairs of them are valid. Each carries a pattern number and a part number.

interface Impeller {
  id: string;
  pattern_number: string | null;
  part_number: string | null;
  full_diameter_mm: number | null;
}

interface Volute {
  id: string;
  pattern_number: string | null;
  part_number: string | null;
  kind: string;
}

interface Hydraulic {
  id: string;
  code: string;
  name: string | null;
  impeller_id: string;
  volute_id: string;
  min_trim_mm: number | null;
  max_trim_mm: number | null;
  status: 'development' | 'released' | 'obsolete';
  is_default: boolean;
  configurations: number;
}

interface HydraulicsData {
  model: { id: string; model_code: string; max_impeller_mm: number | null };
  impellers: Impeller[];
  volutes: Volute[];
  hydraulics: Hydraulic[];
}

const KIND_LABELS: Record<string, string> = { volute: 'Volute', casing: 'Casing', diffuser: 'Diffuser' };
const STATUS_LABELS: Record<Hydraulic['status'], string> = { development: 'In development', released: 'Released', obsolete: 'Obsolete' };

const field = 'bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-200 w-full';
const label = 'flex flex-col gap-0.5 text-[11px] text-zinc-500 min-w-0';
const smallButton = 'px-2 py-1 text-xs bg-zinc-800 rounded text-zinc-300 hover:text-white disabled:opacity-40';
const primaryButton = 'px-3 py-1.5 text-xs font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40';

function describe(item: { pattern_number: string | null; part_number: string | null }, fallback: string) {
  return item.pattern_number || item.part_number || fallback;
}

export function HydraulicsSection({ modelId }: { modelId: string }) {
  const base = `/api/pumps/models/${modelId}/hydraulics`;
  const [data, setData] = useState<HydraulicsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const u = useUnits();

  const reload = useCallback(() => apiGet<HydraulicsData>(base).then(setData), [base]);
  useEffect(() => {
    setData(null);
    reload().catch((e: Error) => setError(e.message));
  }, [reload]);

  // Run a change, then show the fresh state
  const run = useCallback(async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await reload();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, [reload]);

  if (!data) return <p className="text-sm text-zinc-500">{error ? `Could not load: ${error}` : 'Loading impellers and volutes...'}</p>;

  // A diameter typed in the shown unit, as millimetres. Untouched text keeps the
  // stored value, so switching to US units and tabbing through never drifts it.
  const typedLength = (text: string, stored: number | null): number | null => {
    if (text === u.plain(stored, 'length')) return stored;
    if (text.trim() === '' || !isFinite(Number(text))) return null;
    return Number(u.from(Number(text), 'length').toFixed(2));
  };

  // Save a text field when the user leaves it, only if it changed
  const saveOnBlur = (url: string, key: string, current: string | null) =>
    (e: React.FocusEvent<HTMLInputElement>) => {
      const next = e.target.value.trim();
      if (next !== (current ?? '')) run(() => apiPut(url, { [key]: next || null }));
    };

  const impellerName = (id: string) => {
    const i = data.impellers.find(x => x.id === id);
    return i ? describe(i, 'Impeller') : 'Removed impeller';
  };
  const voluteName = (id: string) => {
    const v = data.volutes.find(x => x.id === id);
    return v ? `${KIND_LABELS[v.kind] ?? 'Volute'} ${describe(v, '')}`.trim() : 'Removed volute';
  };

  return (
    <div className="space-y-8">
      {error && <p className="text-sm text-red-400" role="alert">{error}</p>}

      <section>
        <h3 className="text-sm font-semibold text-zinc-100 mb-1">Impellers</h3>
        <p className="text-xs text-zinc-500 mb-3">The pattern number identifies the casting pattern. The part number is the machined part. One pattern can serve several part numbers.</p>
        <ul className="space-y-2 mb-3">
          {data.impellers.map(i => (
            <li key={i.id} className="grid gap-x-3 gap-y-2 items-end grid-cols-2 md:grid-cols-[1fr_1fr_8rem_auto] border border-zinc-800 rounded bg-zinc-900 p-3">
              <label className={label}>
                Pattern number
                <input key={`pt-${i.pattern_number}`} defaultValue={i.pattern_number ?? ''} maxLength={50} disabled={busy} placeholder="e.g. D-5727"
                  onBlur={saveOnBlur(`/api/geometry/impellers/${i.id}`, 'patternNumber', i.pattern_number)} className={`${field} font-mono`} />
              </label>
              <label className={label}>
                Part number
                <input key={`pn-${i.part_number}`} defaultValue={i.part_number ?? ''} maxLength={100} disabled={busy}
                  onBlur={saveOnBlur(`/api/geometry/impellers/${i.id}`, 'partNumber', i.part_number)} className={`${field} font-mono`} />
              </label>
              <div className={label}>
                Full diameter
                <span className="text-xs text-zinc-200 py-1">{u.val(i.full_diameter_mm, 'length')}</span>
              </div>
              <Link to={`/geometry/impellers/${i.id}`} className={`${smallButton} text-center`}>Geometry</Link>
            </li>
          ))}
          {data.impellers.length === 0 && <li className="text-xs text-zinc-500">No impellers yet.</li>}
        </ul>
        <AddImpeller modelId={modelId} busy={busy} defaultDiameter={data.model.max_impeller_mm} run={run} />
      </section>

      <section>
        <h3 className="text-sm font-semibold text-zinc-100 mb-1">Volutes, casings and diffusers</h3>
        <p className="text-xs text-zinc-500 mb-3">The stationary part the impeller runs in. Each has its own pattern number and part number.</p>
        <ul className="space-y-2 mb-3">
          {data.volutes.map(v => (
            <li key={v.id} className="grid gap-x-3 gap-y-2 items-end grid-cols-2 md:grid-cols-[8rem_1fr_1fr_auto] border border-zinc-800 rounded bg-zinc-900 p-3">
              <label className={label}>
                Kind
                <select value={v.kind} disabled={busy} className={field}
                  onChange={e => run(() => apiPut(`/api/geometry/volutes/${v.id}`, { componentKind: e.target.value }))}>
                  {Object.entries(KIND_LABELS).map(([k, text]) => <option key={k} value={k}>{text}</option>)}
                </select>
              </label>
              <label className={label}>
                Pattern number
                <input key={`pt-${v.pattern_number}`} defaultValue={v.pattern_number ?? ''} maxLength={50} disabled={busy} placeholder="e.g. C02-166782"
                  onBlur={saveOnBlur(`/api/geometry/volutes/${v.id}`, 'patternNumber', v.pattern_number)} className={`${field} font-mono`} />
              </label>
              <label className={label}>
                Part number
                <input key={`pn-${v.part_number}`} defaultValue={v.part_number ?? ''} maxLength={100} disabled={busy}
                  onBlur={saveOnBlur(`/api/geometry/volutes/${v.id}`, 'partNumber', v.part_number)} className={`${field} font-mono`} />
              </label>
              <Link to={`/geometry/volutes/${v.id}`} className={`${smallButton} text-center`}>Geometry</Link>
            </li>
          ))}
          {data.volutes.length === 0 && <li className="text-xs text-zinc-500">No volutes, casings or diffusers yet.</li>}
        </ul>
        <AddVolute modelId={modelId} busy={busy} run={run} />
      </section>

      <section>
        <h3 className="text-sm font-semibold text-zinc-100 mb-1">Valid combinations</h3>
        <p className="text-xs text-zinc-500 mb-3">
          Which impeller runs in which volute on this model. Each combination has its own trim range. Only released
          combinations are meant for quoting, and one is the default.
        </p>
        <ul className="space-y-2 mb-3">
          {data.hydraulics.map(h => (
            <li key={h.id} className={`border border-zinc-800 rounded bg-zinc-900 p-3 ${h.status === 'obsolete' ? 'opacity-60' : ''}`}>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-2">
                <span className="text-sm font-mono text-zinc-100">{h.code}</span>
                <span className="text-xs text-zinc-300">{impellerName(h.impeller_id)} <span className="text-zinc-600">in</span> {voluteName(h.volute_id)}</span>
                {h.is_default && <span className="text-[11px] px-1.5 py-0.5 rounded bg-blue-950 text-blue-300">Default</span>}
                {h.configurations > 0 && <span className="text-[11px] text-zinc-500">used by {h.configurations} configured pump{h.configurations === 1 ? '' : 's'}</span>}
              </div>
              <div className="grid gap-x-3 gap-y-2 items-end grid-cols-2 md:grid-cols-[6rem_1fr_7rem_7rem_9rem_auto]">
                <label className={label}>
                  Code
                  <input key={`c-${h.code}`} defaultValue={h.code} maxLength={20} disabled={busy} className={`${field} font-mono`}
                    onBlur={e => { const v = e.target.value.trim(); if (v && v.toUpperCase() !== h.code) run(() => apiPut(`${base}/${h.id}`, { code: v })); else e.target.value = h.code; }} />
                </label>
                <label className={label}>
                  Name
                  <input key={`n-${h.name}`} defaultValue={h.name ?? ''} maxLength={100} disabled={busy} placeholder="e.g. Low flow" className={field}
                    onBlur={e => { const v = e.target.value.trim(); if (v !== (h.name ?? '')) run(() => apiPut(`${base}/${h.id}`, { name: v || null })); }} />
                </label>
                <label className={label}>
                  Min diameter ({u.label('length')})
                  <input key={`mn-${h.min_trim_mm}-${u.system}`} type="number" step="any" defaultValue={u.plain(h.min_trim_mm, 'length')} disabled={busy} className={field}
                    onBlur={e => { const v = typedLength(e.target.value, h.min_trim_mm); if (v !== h.min_trim_mm) run(() => apiPut(`${base}/${h.id}`, { min_trim_mm: v })); }} />
                </label>
                <label className={label}>
                  Max diameter ({u.label('length')})
                  <input key={`mx-${h.max_trim_mm}-${u.system}`} type="number" step="any" defaultValue={u.plain(h.max_trim_mm, 'length')} disabled={busy} className={field}
                    onBlur={e => { const v = typedLength(e.target.value, h.max_trim_mm); if (v !== h.max_trim_mm) run(() => apiPut(`${base}/${h.id}`, { max_trim_mm: v })); }} />
                </label>
                <label className={label}>
                  Status
                  <select value={h.status} disabled={busy} className={field}
                    onChange={e => run(() => apiPut(`${base}/${h.id}`, { status: e.target.value }))}>
                    {Object.entries(STATUS_LABELS).map(([k, text]) => <option key={k} value={k}>{text}</option>)}
                  </select>
                </label>
                <div className="col-span-2 md:col-span-1 flex gap-1">
                  <button disabled={busy || h.is_default || h.status === 'obsolete'} className={smallButton}
                    onClick={() => run(() => apiPut(`${base}/${h.id}`, { is_default: true }))}>
                    Make default
                  </button>
                  <button disabled={busy} className={`${smallButton} text-red-400 hover:text-red-300`}
                    onClick={async () => {
                      if (await confirmDialog(`Remove combination ${h.code} from this model? The impeller and volute themselves are kept.`, 'Remove')) {
                        run(() => apiDelete(`${base}/${h.id}`));
                      }
                    }}>
                    Remove
                  </button>
                </div>
              </div>
            </li>
          ))}
          {data.hydraulics.length === 0 && <li className="text-xs text-zinc-500">No combinations yet. Add an impeller and a volute above, then pair them here.</li>}
        </ul>
        <AddHydraulic data={data} busy={busy} impellerName={impellerName} voluteName={voluteName} run={action => run(action)} base={base} />
      </section>
    </div>
  );
}

type Run = (action: () => Promise<unknown>) => Promise<boolean>;

function AddImpeller({ modelId, busy, defaultDiameter, run }: { modelId: string; busy: boolean; defaultDiameter: number | null; run: Run }) {
  const [pattern, setPattern] = useState('');
  const [part, setPart] = useState('');
  const [diameter, setDiameter] = useState(defaultDiameter != null ? String(defaultDiameter) : '');
  const d = Number(diameter);
  const ok = diameter !== '' && Number.isFinite(d) && d > 0 && (pattern.trim() !== '' || part.trim() !== '');
  return (
    <form
      className="grid gap-x-3 gap-y-2 items-end grid-cols-2 md:grid-cols-[1fr_1fr_8rem_auto]"
      onSubmit={async e => {
        e.preventDefault();
        if (!ok) return;
        const done = await run(() => apiPost('/api/geometry/impellers', {
          modelId, d2MaxMm: d, patternNumber: pattern.trim() || null, partNumber: part.trim() || null, source: 'catalog',
        }));
        if (done) { setPattern(''); setPart(''); }
      }}
    >
      <label className={label}>New impeller: pattern number
        <input value={pattern} onChange={e => setPattern(e.target.value)} maxLength={50} className={`${field} font-mono`} />
      </label>
      <label className={label}>Part number
        <input value={part} onChange={e => setPart(e.target.value)} maxLength={100} className={`${field} font-mono`} />
      </label>
      <UnitInput label="Full diameter" q="length" value={diameter} onChange={setDiameter}
        className={field} wrapperClassName={label} labelClassName="" />
      <button type="submit" disabled={busy || !ok} className={primaryButton}>Add impeller</button>
    </form>
  );
}

function AddVolute({ modelId, busy, run }: { modelId: string; busy: boolean; run: Run }) {
  const [kind, setKind] = useState('volute');
  const [pattern, setPattern] = useState('');
  const [part, setPart] = useState('');
  const ok = pattern.trim() !== '' || part.trim() !== '';
  return (
    <form
      className="grid gap-x-3 gap-y-2 items-end grid-cols-2 md:grid-cols-[8rem_1fr_1fr_auto]"
      onSubmit={async e => {
        e.preventDefault();
        if (!ok) return;
        const done = await run(() => apiPost('/api/geometry/volutes', {
          modelId, componentKind: kind, patternNumber: pattern.trim() || null, partNumber: part.trim() || null, source: 'catalog',
        }));
        if (done) { setPattern(''); setPart(''); }
      }}
    >
      <label className={label}>New: kind
        <select value={kind} onChange={e => setKind(e.target.value)} className={field}>
          {Object.entries(KIND_LABELS).map(([k, text]) => <option key={k} value={k}>{text}</option>)}
        </select>
      </label>
      <label className={label}>Pattern number
        <input value={pattern} onChange={e => setPattern(e.target.value)} maxLength={50} className={`${field} font-mono`} />
      </label>
      <label className={label}>Part number
        <input value={part} onChange={e => setPart(e.target.value)} maxLength={100} className={`${field} font-mono`} />
      </label>
      <button type="submit" disabled={busy || !ok} className={primaryButton}>Add</button>
    </form>
  );
}

function AddHydraulic({
  data, busy, impellerName, voluteName, run, base,
}: {
  data: HydraulicsData;
  busy: boolean;
  impellerName: (id: string) => string;
  voluteName: (id: string) => string;
  run: Run;
  base: string;
}) {
  const [impellerId, setImpellerId] = useState('');
  const [voluteId, setVoluteId] = useState('');
  const u = useUnits();
  if (data.impellers.length === 0 || data.volutes.length === 0) return null;

  const paired = new Set(data.hydraulics.map(h => `${h.impeller_id}|${h.volute_id}`));
  const imp = impellerId || data.impellers[0].id;
  const vol = voluteId || data.volutes[0].id;
  const exists = paired.has(`${imp}|${vol}`);

  return (
    <form
      className="grid gap-x-3 gap-y-2 items-end grid-cols-1 sm:grid-cols-[1fr_1fr_auto]"
      onSubmit={e => { e.preventDefault(); if (!exists) run(() => apiPost(base, { impeller_id: imp, volute_id: vol })); }}
    >
      <label className={label}>New combination: impeller
        <select value={imp} onChange={e => setImpellerId(e.target.value)} className={field}>
          {data.impellers.map(i => <option key={i.id} value={i.id}>{impellerName(i.id)}{i.full_diameter_mm ? `, ${u.val(i.full_diameter_mm, 'length')}` : ''}</option>)}
        </select>
      </label>
      <label className={label}>Runs in
        <select value={vol} onChange={e => setVoluteId(e.target.value)} className={field}>
          {data.volutes.map(v => <option key={v.id} value={v.id}>{voluteName(v.id)}</option>)}
        </select>
      </label>
      <button type="submit" disabled={busy || exists} className={primaryButton}>{exists ? 'Already paired' : 'Add combination'}</button>
    </form>
  );
}
