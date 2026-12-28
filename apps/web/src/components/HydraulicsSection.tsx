import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiDelete, apiGet, apiPost, apiPut } from '../lib/api';
import { confirmDialog } from './ConfirmDialog';
import { UnitInput } from './UnitInput';
import { useUnits } from '../lib/units';
import { count, humanize } from '../lib/labels';
import { Fold } from './Fold';
import { ROW_ACTION, ROW_DELETE } from './catalog/fields';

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

const field = 'field py-1.5';
const label = 'min-w-0 text-xs font-medium text-ink-soft [&>:is(input,select)]:mt-1 [&>:is(input,select)]:font-normal';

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
  const [editing, setEditing] = useState<string | null>(null);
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

  if (!loaded) return <p className="text-sm text-ink-muted">{error ? `Could not load: ${error}` : 'Loading impellers and volutes...'}</p>;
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

  const noCastings = data.impellers.length === 0 || data.volutes.length === 0;
  const trimText = (h: Hydraulic) => {
    const lo = h.min_trim_mm == null ? null : u.val(h.min_trim_mm, 'length');
    const hi = h.max_trim_mm == null ? null : u.val(h.max_trim_mm, 'length');
    return lo && hi ? `trim ${lo} to ${hi}` : lo ? `trim from ${lo}` : hi ? `trim up to ${hi}` : 'no trim range';
  };

  return (
    <div className="space-y-4">
      {error && <p className="text-sm text-bad" role="alert">{error}</p>}

      <section className="pb-4">
        <h2 className="text-lg font-semibold text-ink">Valid combinations</h2>
        <p className="mb-4 mt-0.5 max-w-3xl text-sm text-ink-soft">
          Which impeller runs in which volute, and how far it may be trimmed. Only released combinations are meant for quoting, and one is the default.
        </p>
        {data.hydraulics.length === 0 && (
          <p className="mb-4 text-sm text-ink-soft">
            {noCastings ? 'No combinations yet. Add an impeller and a volute below, then pair them here.' : 'No combinations yet. Pair the first impeller and volute here.'}
          </p>
        )}
        <ul className={data.hydraulics.length > 0 ? 'card mb-5 divide-y divide-line' : ''}>
          {data.hydraulics.map(h => (
            <li key={h.id} className="text-sm">
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3">
                <span className="min-w-0">
                  <span className="font-medium text-ink">{h.code}{h.name && `, ${h.name}`}</span>
                  {h.is_default && <span className="tag tag-brand ml-2">Default</span>}
                  <span className="mt-0.5 block text-ink">{impellerName(h.impeller_id)} in {voluteName(h.volute_id)}</span>
                  <span className="block text-ink-soft">
                    {STATUS_LABELS[h.status]}, {trimText(h)}, {curveSets.some(c => c.hydraulic_id === h.id) ? `own curves for ${ownSizes(h.id)}` : "uses the size's catalog curves"}
                    {h.configurations > 0 && `, used by ${h.configurations} configured pump${h.configurations === 1 ? '' : 's'}`}
                  </span>
                </span>
                <span className="flex flex-wrap gap-5 sm:ml-auto">
                  {!h.is_default && h.status !== 'obsolete' && (
                    <button disabled={busy} className={ROW_ACTION} onClick={() => run(() => apiPut(`${base}/${h.id}`, { is_default: true }))}>Make default</button>
                  )}
                  <button className={ROW_ACTION} aria-expanded={editing === h.id} onClick={() => setEditing(editing === h.id ? null : h.id)}>{editing === h.id ? 'Close' : 'Edit'}</button>
                  <button disabled={busy} className={ROW_DELETE}
                    onClick={async () => {
                      if (await confirmDialog(`Remove combination ${h.code} from this model? The impeller and volute themselves are kept.`, 'Remove')) {
                        run(() => apiDelete(`${base}/${h.id}`));
                      }
                    }}>
                    Remove
                  </button>
                </span>
              </div>
              {editing === h.id && (
                <div className="grid grid-cols-2 items-end gap-x-4 gap-y-3 border-t border-line bg-ground p-4 md:grid-cols-[6rem_1fr_10rem_10rem_10rem]">
                  <label className={label}>
                    Code
                    <input key={`c-${h.code}`} defaultValue={h.code} maxLength={20} disabled={busy} className={field}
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
                  <p className="col-span-full text-xs text-ink-muted">A change saves when you leave the field.</p>
                </div>
              )}
            </li>
          ))}
        </ul>
        <AddHydraulic data={data} busy={busy} impellerName={impellerName} voluteName={voluteName} run={action => run(action)} base={base} />
      </section>

      <Fold title="Impellers" note={count(data.impellers.length, 'impeller')} open={data.impellers.length === 0 ? true : undefined}>
        <p className="mb-3 text-sm text-ink-soft">The pattern number is the casting pattern, the part number the machined part. One pattern can serve several part numbers.</p>
        <ul className="mb-4 divide-y divide-line border-y border-line">
          {data.impellers.map(i => (
            <li key={i.id} className="grid grid-cols-2 items-end gap-x-4 gap-y-2 py-3 md:grid-cols-[1fr_1fr_8rem_7rem]">
              <label className={label}>
                Pattern number
                <input key={`pt-${i.pattern_number}`} defaultValue={i.pattern_number ?? ''} maxLength={50} disabled={busy} placeholder="e.g. D-5727"
                  onBlur={saveOnBlur(`/api/geometry/impellers/${i.id}`, 'patternNumber', i.pattern_number)} className={field} />
              </label>
              <label className={label}>
                Part number
                <input key={`pn-${i.part_number}`} defaultValue={i.part_number ?? ''} maxLength={100} disabled={busy}
                  onBlur={saveOnBlur(`/api/geometry/impellers/${i.id}`, 'partNumber', i.part_number)} className={field} />
              </label>
              <div className={label}>
                Full diameter
                <span className="block py-1.5 text-sm font-normal text-ink">{u.val(i.full_diameter_mm, 'length')}</span>
              </div>
              <Link to={`/geometry/impellers/${i.id}`} className="link py-1.5 text-sm md:text-right">Geometry</Link>
              <SharedNote item={i} what="impeller" />
            </li>
          ))}
          {data.impellers.length === 0 && <li className="py-3 text-sm text-ink-muted">No impellers yet.</li>}
        </ul>
        <AddImpeller modelId={modelId} busy={busy} defaultDiameter={data.model.max_impeller_mm} run={run} />
        <BorrowCasting kind="impeller" modelId={modelId} have={data.impellers.map(i => i.id)} onPick={borrow} />
      </Fold>

      <Fold title="Volutes, casings and diffusers" note={`${data.volutes.length} on this model`} open={data.volutes.length === 0 ? true : undefined}>
        <p className="mb-3 text-sm text-ink-soft">The stationary part the impeller runs in.</p>
        <ul className="mb-4 divide-y divide-line border-y border-line">
          {data.volutes.map(v => (
            <li key={v.id} className="grid grid-cols-2 items-end gap-x-4 gap-y-2 py-3 md:grid-cols-[8rem_1fr_1fr_7rem]">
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
                  onBlur={saveOnBlur(`/api/geometry/volutes/${v.id}`, 'patternNumber', v.pattern_number)} className={field} />
              </label>
              <label className={label}>
                Part number
                <input key={`pn-${v.part_number}`} defaultValue={v.part_number ?? ''} maxLength={100} disabled={busy}
                  onBlur={saveOnBlur(`/api/geometry/volutes/${v.id}`, 'partNumber', v.part_number)} className={field} />
              </label>
              <Link to={`/geometry/volutes/${v.id}`} className="link py-1.5 text-sm md:text-right">Geometry</Link>
              <SharedNote item={v} what={(KIND_LABELS[v.kind] ?? 'Volute').toLowerCase()} />
            </li>
          ))}
          {data.volutes.length === 0 && <li className="py-3 text-sm text-ink-muted">No volutes, casings or diffusers yet.</li>}
        </ul>
        <AddVolute modelId={modelId} busy={busy} run={run} />
        <BorrowCasting kind="volute" modelId={modelId} have={data.volutes.map(v => v.id)} onPick={borrow} />
      </Fold>

      <Fold title="Performance curves" note="Which combination each set of curves belongs to">
        <p className="mb-3 max-w-3xl text-sm text-ink-soft">
          Tie a set of curves to the combination it was tested or calculated for, and pumps with that combination use it.
          A combination without curves of its own uses the size's catalog curves, and the configurator says so. Curves are
          drawn and edited under <Link to="/catalog?tab=pumps" className="link">Catalog, Pumps</Link>.
        </p>
        {curveSets.length === 0 ? (
          <p className="text-sm text-ink-muted">The sizes of this model have no curves yet.</p>
        ) : (
          <div className="overflow-x-auto border-y border-line">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs text-ink-muted">
                  <th scope="col" className="px-3 py-2 font-medium">Size</th>
                  <th scope="col" className="px-3 py-2 font-medium text-right">Impeller</th>
                  <th scope="col" className="px-3 py-2 font-medium text-right">Speed</th>
                  <th scope="col" className="px-3 py-2 font-medium">Source</th>
                  <th scope="col" className="px-3 py-2 font-medium w-72">Belongs to</th>
                </tr>
              </thead>
              <tbody>
                {curveSets.map(c => (
                  <tr key={c.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-1.5 font-medium text-ink">{c.size}</td>
                    <td className="px-3 py-1.5 text-right text-ink-soft tabular-nums">{u.fmt(c.impeller_diameter_mm, 'length')}</td>
                    <td className="px-3 py-1.5 text-right text-ink-soft tabular-nums">{c.speed_rpm} rpm</td>
                    <td className="px-3 py-1.5 text-ink-soft">
                      {humanize(c.source)}{c.is_reference ? ', reference' : ''}
                      {!c.complete && <span className="text-warn" title="Head, efficiency, power and NPSHr are all needed before a pump can use these curves">, incomplete</span>}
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
      </Fold>
    </div>
  );
}

// Says when an impeller or volute belongs to, or is also used by, another model
function SharedNote({ item, what }: { item: Impeller | Volute; what: string }) {
  const owner = item.owner_model;
  const users = item.used_by_models ?? [];
  if (!owner && users.length === 0) return null;
  const link = (m: ModelRef) => m.id
    ? <Link key={m.id} to={`/catalog/models/${m.id}?tab=hydraulics`} className="tabular-nums link">{m.model_code}</Link>
    : <span key={m.model_code} className="tabular-nums">{m.model_code}</span>;
  const alsoUsed = users.filter(m => m.id !== owner?.id);
  return (
    <p className="col-span-full text-xs text-ink">
      {owner && <>Shared {what} of model {link(owner)}. </>}
      {alsoUsed.length > 0 && <>Also used by {alsoUsed.map((m, n) => <span key={m.id}>{n > 0 ? ', ' : ''}{link(m)}</span>)}. </>}
      <span className="text-ink-muted">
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
      <button onClick={() => setOpen(true)} className="link mt-3 text-sm">
        Use {article} {noun} of another model
      </button>
    );
  }
  const results = (found ?? []).filter(f => !have.includes(f.id));
  return (
    <div className="mt-4 rounded bg-ground p-4 text-sm">
      <label className={label}>
        Find {article} {noun} of another model by pattern number or part number
        <input autoFocus value={query} onChange={e => setQuery(e.target.value)} className={`${field} block max-w-sm`} />
      </label>
      {found && results.length === 0 && <p className="text-ink-muted mt-2">Nothing on another model matches.</p>}
      {results.length > 0 && (
        <ul className="mt-3 divide-y divide-line border-y border-line">
          {results.map(f => (
            <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="tabular-nums text-ink">{f.pattern_number || f.part_number}</span>
              {f.pattern_number && f.part_number && <span className="text-ink-muted">part <span className="tabular-nums">{f.part_number}</span></span>}
              <span className="text-ink-muted">
                {kind === 'volute' ? `${KIND_LABELS[f.kind] ?? 'Volute'}, ` : ''}model <span className="tabular-nums">{f.model_code ?? 'none'}</span>
                {f.full_diameter_mm ? `, ${u.val(f.full_diameter_mm, 'length')}` : ''}
              </span>
              <button onClick={() => { onPick(f); setQuery(''); setOpen(false); }} className="btn btn-sm ml-auto">Use on this model</button>
            </li>
          ))}
        </ul>
      )}
      <button onClick={() => { setOpen(false); setQuery(''); }} className="link mt-3">Cancel</button>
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
        <input value={pattern} onChange={e => setPattern(e.target.value)} maxLength={50} className={field} />
      </label>
      <label className={label}>Part number
        <input value={part} onChange={e => setPart(e.target.value)} maxLength={100} className={field} />
      </label>
      <UnitInput label="Full diameter" q="length" value={diameter} onChange={setDiameter}
        className={field} wrapperClassName={label} labelClassName="block" />
      <button type="submit" disabled={busy || !ok} className="btn py-1.5">Add impeller</button>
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
        <input value={pattern} onChange={e => setPattern(e.target.value)} maxLength={50} className={field} />
      </label>
      <label className={label}>Part number
        <input value={part} onChange={e => setPart(e.target.value)} maxLength={100} className={field} />
      </label>
      <button type="submit" disabled={busy || !ok} className="btn py-1.5">Add</button>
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
      className="grid max-w-4xl gap-x-4 gap-y-2 items-end grid-cols-1 sm:grid-cols-[1fr_1fr_auto]"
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
      <button type="submit" disabled={busy || exists} className="btn btn-primary py-1.5">{exists ? 'Already paired' : 'Add combination'}</button>
    </form>
  );
}
