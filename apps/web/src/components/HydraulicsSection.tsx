import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiDelete, apiGet, apiPost, apiPut } from '../lib/api';
import { confirmDialog } from './ConfirmDialog';
import { UnitInput } from './UnitInput';
import { useUnits } from '../lib/units';
import { humanize } from '../lib/labels';

// Model setup: the model's impellers, its volutes (casings, diffusers), and which
// pairs of them are valid. Each carries a pattern number and a part number.

interface Impeller {
  id: string;
  pattern_number: string | null;
  part_number: string | null;
  full_diameter_mm: number | null;
  owner_model?: ModelRef | null;
  used_by_models?: ModelRef[];
  /** Picked from another model in this visit and not paired yet */
  pending?: boolean;
}

interface Volute {
  id: string;
  pattern_number: string | null;
  part_number: string | null;
  kind: string;
  owner_model?: ModelRef | null;
  used_by_models?: ModelRef[];
  pending?: boolean;
}

interface ModelRef { id: string; model_code: string }

interface FoundCasting {
  id: string;
  pattern_number: string | null;
  part_number: string | null;
  model_code: string | null;
  full_diameter_mm: number | null;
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
  curve_sets?: CurveSetRow[];
}

/** A set of performance curves of one of the model's sizes */
interface CurveSetRow {
  id: string;
  size: string;
  speed_rpm: number;
  impeller_diameter_mm: number;
  source: string;
  is_reference: boolean;
  hydraulic_id: string | null;
  complete: boolean;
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
  const [loaded, setData] = useState<HydraulicsData | null>(null);
  // Impellers and volutes picked from other models, shown until they are paired
  const [borrowed, setBorrowed] = useState<{ impellers: Impeller[]; volutes: Volute[] }>({ impellers: [], volutes: [] });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const u = useUnits();

  const reload = useCallback(() => apiGet<HydraulicsData>(base).then(setData), [base]);
  useEffect(() => {
    setData(null);
    setBorrowed({ impellers: [], volutes: [] });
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

  if (!loaded) return <p className="text-sm text-zinc-500">{error ? `Could not load: ${error}` : 'Loading impellers and volutes...'}</p>;
  // Once paired, a borrowed item comes back from the server and the pending copy is dropped
  const data: HydraulicsData = {
    ...loaded,
    impellers: [...loaded.impellers, ...borrowed.impellers.filter(b => !loaded.impellers.some(i => i.id === b.id))],
    volutes: [...loaded.volutes, ...borrowed.volutes.filter(b => !loaded.volutes.some(v => v.id === b.id))],
  };
  const borrow = (f: FoundCasting) => {
    const from = { pattern_number: f.pattern_number, part_number: f.part_number, owner_model: f.model_code ? { id: '', model_code: f.model_code } : null, pending: true };
    if (f.kind === 'impeller') setBorrowed(b => ({ ...b, impellers: [...b.impellers.filter(i => i.id !== f.id), { id: f.id, full_diameter_mm: f.full_diameter_mm, ...from }] }));
    else setBorrowed(b => ({ ...b, volutes: [...b.volutes.filter(v => v.id !== f.id), { id: f.id, kind: f.kind, ...from }] }));
  };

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
  const curveSets = data.curve_sets ?? [];
  const ownSizes = (hydraulicId: string) => [...new Set(curveSets.filter(c => c.hydraulic_id === hydraulicId).map(c => c.size))].join(', ');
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
              <SharedNote item={i} what="impeller" />
            </li>
          ))}
          {data.impellers.length === 0 && <li className="text-xs text-zinc-500">No impellers yet.</li>}
        </ul>
        <AddImpeller modelId={modelId} busy={busy} defaultDiameter={data.model.max_impeller_mm} run={run} />
        <BorrowCasting kind="impeller" modelId={modelId} have={data.impellers.map(i => i.id)} onPick={borrow} />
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
              <SharedNote item={v} what={(KIND_LABELS[v.kind] ?? 'Volute').toLowerCase()} />
            </li>
          ))}
          {data.volutes.length === 0 && <li className="text-xs text-zinc-500">No volutes, casings or diffusers yet.</li>}
        </ul>
        <AddVolute modelId={modelId} busy={busy} run={run} />
        <BorrowCasting kind="volute" modelId={modelId} have={data.volutes.map(v => v.id)} onPick={borrow} />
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
                {curveSets.some(c => c.hydraulic_id === h.id)
                  ? <span className="text-[11px] text-emerald-400">own curves for {ownSizes(h.id)}</span>
                  : <span className="text-[11px] text-zinc-500">uses the size's catalog curves</span>}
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

      <section>
        <h3 className="text-sm font-semibold text-zinc-100 mb-1">Performance curves</h3>
        <p className="text-xs text-zinc-500 mb-3 max-w-3xl">
          Tie each set of curves to the combination it was tested or calculated for. A pump with that combination is then
          selected, drawn and printed on those curves. A combination without curves of its own uses the size's catalog
          curves, the ones that belong to no combination, and the configurator says so. Curves are drawn and edited
          under <Link to="/catalog" state={{ tab: 'Pumps' }} className="text-blue-400 hover:text-blue-300 underline">Catalog, Pumps</Link>.
        </p>
        {curveSets.length === 0 ? (
          <p className="text-xs text-zinc-500">The sizes of this model have no curves yet.</p>
        ) : (
          <div className="overflow-x-auto border border-zinc-800 rounded">
            <table className="w-full text-left text-xs min-w-[560px]">
              <thead>
                <tr className="text-zinc-500 border-b border-zinc-800 bg-zinc-900">
                  <th scope="col" className="px-3 py-2 font-medium">Size</th>
                  <th scope="col" className="px-3 py-2 font-medium text-right">Impeller</th>
                  <th scope="col" className="px-3 py-2 font-medium text-right">Speed</th>
                  <th scope="col" className="px-3 py-2 font-medium">Source</th>
                  <th scope="col" className="px-3 py-2 font-medium w-64">Belongs to</th>
                </tr>
              </thead>
              <tbody>
                {curveSets.map(c => (
                  <tr key={c.id} className="border-b border-zinc-900 last:border-0">
                    <td className="px-3 py-1.5 text-zinc-200">{c.size}</td>
                    <td className="px-3 py-1.5 text-right text-zinc-300 tabular-nums">{u.fmt(c.impeller_diameter_mm, 'length')}</td>
                    <td className="px-3 py-1.5 text-right text-zinc-300 tabular-nums">{c.speed_rpm} rpm</td>
                    <td className="px-3 py-1.5 text-zinc-400">
                      {humanize(c.source)}{c.is_reference ? ', reference' : ''}
                      {!c.complete && <span className="text-amber-400" title="Head, efficiency, power and NPSHr are all needed before a pump can use these curves">, incomplete</span>}
                    </td>
                    <td className="px-3 py-1.5">
                      <select value={c.hydraulic_id ?? ''} disabled={busy || data.hydraulics.length === 0} className={field}
                        aria-label={`Combination of the ${c.size} curves at ${c.impeller_diameter_mm} mm and ${c.speed_rpm} rpm`}
                        onChange={e => run(() => apiPut(`/api/pumps/models/${modelId}/curve-sets/${c.id}`, { hydraulic_id: e.target.value || null }))}>
                        <option value="">No combination (catalog curves of the size)</option>
                        {data.hydraulics.map(h => <option key={h.id} value={h.id}>{h.name ? `${h.code} (${h.name})` : h.code}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

// Says when an impeller or volute belongs to, or is also used by, another model
function SharedNote({ item, what }: { item: Impeller | Volute; what: string }) {
  const owner = item.owner_model;
  const users = item.used_by_models ?? [];
  if (!owner && users.length === 0) return null;
  const link = (m: ModelRef) => m.id
    ? <Link key={m.id} to={`/catalog/models/${m.id}`} state={{ view: 'hydraulics' }} className="font-mono underline hover:text-white">{m.model_code}</Link>
    : <span key={m.model_code} className="font-mono">{m.model_code}</span>;
  const alsoUsed = users.filter(m => m.id !== owner?.id);
  return (
    <p className="col-span-full text-[11px] text-blue-300">
      {owner && <>Shared {what} of model {link(owner)}. </>}
      {alsoUsed.length > 0 && <>Also used by {alsoUsed.map((m, n) => <span key={m.id}>{n > 0 ? ', ' : ''}{link(m)}</span>)}. </>}
      <span className="text-zinc-500">
        {item.pending ? 'Pair it in a combination below to keep it on this model.' : 'A change to its numbers or geometry shows on every model that uses it.'}
      </span>
    </p>
  );
}

// Find an impeller or volute that another model already has, to pair it on this model
function BorrowCasting({ kind, modelId, have, onPick }: { kind: 'impeller' | 'volute'; modelId: string; have: string[]; onPick: (f: FoundCasting) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<FoundCasting[] | null>(null);
  const u = useUnits();
  const noun = kind === 'impeller' ? 'impeller' : 'volute, casing or diffuser';
  const article = kind === 'impeller' ? 'an' : 'a';

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) { setFound(null); return; }
    let stale = false;
    const timer = setTimeout(() => {
      apiGet<{ items: FoundCasting[] }>(`/api/pumps/hydraulic-parts/search?kind=${kind}&q=${encodeURIComponent(term)}&excludeModelId=${modelId}`)
        .then(r => { if (!stale) setFound(r.items); })
        .catch(() => { if (!stale) setFound([]); });
    }, 250);
    return () => { stale = true; clearTimeout(timer); };
  }, [query, kind, modelId]);

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="mt-2 text-xs text-zinc-400 hover:text-zinc-200 underline">
        Use {article} {noun} of another model
      </button>
    );
  }
  const results = (found ?? []).filter(f => !have.includes(f.id));
  return (
    <div className="mt-3 border border-zinc-800 rounded bg-zinc-900 p-3 text-xs">
      <label className={label}>
        Find {article} {noun} of another model by pattern number or part number
        <input autoFocus value={query} onChange={e => setQuery(e.target.value)} className={`${field} max-w-sm font-mono`} />
      </label>
      {found && results.length === 0 && <p className="text-zinc-500 mt-2">Nothing on another model matches.</p>}
      {results.length > 0 && (
        <ul className="mt-2 divide-y divide-zinc-800 border border-zinc-800 rounded">
          {results.map(f => (
            <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1.5">
              <span className="font-mono text-zinc-100">{f.pattern_number || f.part_number}</span>
              {f.pattern_number && f.part_number && <span className="text-zinc-500">part <span className="font-mono">{f.part_number}</span></span>}
              <span className="text-zinc-400">
                {kind === 'volute' ? `${KIND_LABELS[f.kind] ?? 'Volute'}, ` : ''}model <span className="font-mono">{f.model_code ?? 'none'}</span>
                {f.full_diameter_mm ? `, ${u.val(f.full_diameter_mm, 'length')}` : ''}
              </span>
              <button onClick={() => { onPick(f); setQuery(''); setOpen(false); }} className={`${primaryButton} ml-auto`}>Use on this model</button>
            </li>
          ))}
        </ul>
      )}
      <button onClick={() => { setOpen(false); setQuery(''); }} className="mt-2 text-zinc-500 hover:text-zinc-300">Cancel</button>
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
