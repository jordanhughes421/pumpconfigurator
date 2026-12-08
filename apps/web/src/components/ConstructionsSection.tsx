import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiDelete, apiGet, apiPost, apiPut } from '../lib/api';
import { confirmDialog } from './ConfirmDialog';

// Model setup: constructions, the named sets of materials ("Bronze fitted",
// "All 316SS") that a configured pump can take in one step.

interface PartMaterial { material_id: string; material_code: string; common_name: string }
interface Part {
  id: string;
  component_key: string;
  display_name: string;
  usage: string;
  materials: PartMaterial[];
}
interface Construction {
  id: string;
  code: string;
  name: string;
  description: string | null;
  is_default: boolean;
  configurations: number;
  materials: Array<{ model_part_id: string; material_id: string; display_name: string; material_code: string }>;
}

const field = 'bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-200 w-full';
const label = 'flex flex-col gap-0.5 text-[11px] text-zinc-500 min-w-0';
const smallButton = 'px-2 py-1 text-xs bg-zinc-800 rounded text-zinc-300 hover:text-white disabled:opacity-40';
const primaryButton = 'px-3 py-1.5 text-xs font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40';

export function ConstructionsSection({ modelId, onGoToParts }: { modelId: string; onGoToParts: () => void }) {
  const base = `/api/pumps/models/${modelId}/constructions`;
  const [parts, setParts] = useState<Part[] | null>(null);
  const [built, setBuilt] = useState(true);
  const [list, setList] = useState<Construction[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const [p, c] = await Promise.all([
      apiGet<{ built: boolean; parts: Part[] }>(`/api/pumps/models/${modelId}/parts`),
      apiGet<{ constructions: Construction[] }>(base),
    ]);
    setBuilt(p.built);
    setParts(p.parts.filter(x => x.usage !== 'not_used' && x.materials.length > 0));
    setList(c.constructions);
  }, [base, modelId]);
  useEffect(() => {
    setList(null);
    reload().catch((e: Error) => setError(e.message));
  }, [reload]);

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

  if (!list || !parts) return <p className="text-sm text-zinc-500">{error ? `Could not load: ${error}` : 'Loading constructions...'}</p>;

  if (!built) {
    return (
      <div className="border border-zinc-800 rounded bg-zinc-900 p-4 text-sm text-zinc-400">
        Constructions pick a material for each part of this model, so the parts list comes first.{' '}
        <button onClick={onGoToParts} className="text-blue-400 hover:text-blue-300 underline">Build the parts list</button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-zinc-500">
        A construction is a named set of materials, such as "Bronze fitted" or "All 316SS". On a configured pump it fills in
        every part it covers in one step. Each part offers only the materials allowed for it on this model.
        A construction can carry a price adder under <Link to="/catalog" state={{ tab: 'Prices' }} className="text-blue-400 hover:text-blue-300 underline">Catalog, Prices</Link>.
      </p>
      {error && <p className="text-sm text-red-400" role="alert">{error}</p>}

      <ul className="space-y-2">
        {list.map(c => (
          <li key={c.id} className="border border-zinc-800 rounded bg-zinc-900">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
              <span className="font-mono text-sm text-zinc-100">{c.code}</span>
              <span className="text-sm text-zinc-200">{c.name}</span>
              {c.is_default && <span className="text-[11px] px-1.5 py-0.5 rounded bg-blue-950 text-blue-300">Default</span>}
              <span className="text-xs text-zinc-500">
                {c.materials.length} of {parts.length} parts set
                {c.configurations > 0 && `, used by ${c.configurations} configured pump${c.configurations === 1 ? '' : 's'}`}
              </span>
              <span className="ml-auto flex flex-wrap gap-2">
                {!c.is_default && (
                  <button className={smallButton} disabled={busy} onClick={() => run(() => apiPut(`${base}/${c.id}`, { is_default: true }))}>
                    Make default
                  </button>
                )}
                <button className={smallButton} aria-expanded={openId === c.id} onClick={() => setOpenId(openId === c.id ? null : c.id)}>
                  {openId === c.id ? 'Close' : 'Edit'}
                </button>
                <button className={smallButton} disabled={busy}
                  onClick={async () => {
                    const used = c.configurations > 0 ? ' Pumps already configured with it keep their materials.' : '';
                    if (await confirmDialog(`Remove construction ${c.code} (${c.name}) from this model?${used}`, 'Remove')) {
                      run(() => apiDelete(`${base}/${c.id}`));
                    }
                  }}>
                  Remove
                </button>
              </span>
            </div>
            {openId === c.id && (
              <Editor key={c.id} construction={c} parts={parts} busy={busy}
                save={async body => { if (await run(() => apiPut(`${base}/${c.id}`, body))) setOpenId(null); }} />
            )}
          </li>
        ))}
        {list.length === 0 && <li className="text-xs text-zinc-500">No constructions yet.</li>}
      </ul>

      <AddConstruction busy={busy} create={body => run(() => apiPost(base, body))} />
    </div>
  );
}

function AddConstruction({ busy, create }: { busy: boolean; create: (body: object) => Promise<boolean> }) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  return (
    <form
      className="grid gap-3 items-end grid-cols-2 sm:grid-cols-[8rem_1fr_auto] border border-dashed border-zinc-700 rounded p-3"
      onSubmit={async e => {
        e.preventDefault();
        if (await create({ code, name })) { setCode(''); setName(''); }
      }}
    >
      <label className={label}>
        Code
        <input value={code} onChange={e => setCode(e.target.value)} maxLength={20} required placeholder="e.g. BF" className={`${field} font-mono`} />
      </label>
      <label className={label}>
        Name
        <input value={name} onChange={e => setName(e.target.value)} maxLength={100} required placeholder="e.g. Bronze fitted" className={field} />
      </label>
      <button type="submit" disabled={busy || !code.trim() || !name.trim()} className={`${primaryButton} col-span-2 sm:col-span-1`}>
        Add construction
      </button>
    </form>
  );
}

function Editor({ construction, parts, busy, save }: {
  construction: Construction;
  parts: Part[];
  busy: boolean;
  save: (body: object) => void;
}) {
  const [code, setCode] = useState(construction.code);
  const [name, setName] = useState(construction.name);
  const [description, setDescription] = useState(construction.description ?? '');
  const [chosen, setChosen] = useState<Record<string, string>>(
    () => Object.fromEntries(construction.materials.map(m => [m.model_part_id, m.material_id])),
  );

  return (
    <form
      className="border-t border-zinc-800 p-3 space-y-3"
      onSubmit={e => {
        e.preventDefault();
        save({
          code, name, description: description || null,
          materials: Object.entries(chosen).filter(([, m]) => m).map(([model_part_id, material_id]) => ({ model_part_id, material_id })),
        });
      }}
    >
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-[8rem_1fr]">
        <label className={label}>
          Code
          <input value={code} onChange={e => setCode(e.target.value)} maxLength={20} required className={`${field} font-mono`} />
        </label>
        <label className={label}>
          Name
          <input value={name} onChange={e => setName(e.target.value)} maxLength={100} required className={field} />
        </label>
        <label className={`${label} col-span-2`}>
          Description (optional)
          <input value={description} onChange={e => setDescription(e.target.value)} maxLength={2000} className={field} />
        </label>
      </div>
      <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2 xl:grid-cols-3">
        {parts.map(p => (
          <label key={p.id} className={label}>
            {p.display_name}
            <select value={chosen[p.id] ?? ''} onChange={e => setChosen(prev => ({ ...prev, [p.id]: e.target.value }))} className={field}>
              <option value="">Leave as is</option>
              {p.materials.map(m => (
                <option key={m.material_id} value={m.material_id}>{m.material_code} · {m.common_name}</option>
              ))}
              {chosen[p.id] && !p.materials.some(m => m.material_id === chosen[p.id]) && (
                <option value={chosen[p.id]}>No longer allowed on this part</option>
              )}
            </select>
          </label>
        ))}
      </div>
      <button type="submit" disabled={busy || !code.trim() || !name.trim()} className={primaryButton}>Save construction</button>
    </form>
  );
}
