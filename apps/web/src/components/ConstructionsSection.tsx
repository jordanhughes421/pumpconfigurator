import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiDelete, apiGet, apiPost, apiPut } from '../lib/api';
import { confirmDialog } from './ConfirmDialog';
import { ROW_ACTION, ROW_DELETE } from './catalog/fields';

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

const field = 'field';
const label = 'min-w-0 text-xs font-medium text-ink-soft [&>*]:mt-1 [&>*]:font-normal';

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

  if (!list || !parts) return <p className="text-sm text-ink-muted">{error ? `Could not load: ${error}` : 'Loading constructions...'}</p>;

  if (!built) {
    return (
      <div className="card max-w-2xl p-5 text-sm text-ink-soft sm:p-6">
        <h2 className="mb-1 text-lg font-semibold text-ink">The parts list comes first</h2>
        <p className="mb-5">Constructions pick a material for each part of this model.</p>
        <button onClick={onGoToParts} className="btn btn-primary">Build the parts list</button>
      </div>
    );
  }

  return (
    <div>
      <h2 className="text-lg font-semibold text-ink">Named sets of materials</h2>
      <p className="mb-5 mt-0.5 max-w-3xl text-sm text-ink-soft">
        Such as "Bronze fitted" or "All 316SS". Picking one on a pump fills in every part it covers in one step.
        A construction can carry a price adder under <Link to="/catalog?tab=prices" className="link">Catalog, Prices</Link>.
      </p>
      {error && <p className="mb-4 text-sm text-bad" role="alert">{error}</p>}

      {list.length === 0 && <p className="mb-5 text-sm text-ink-soft">No constructions yet. Give the first one a code and a name, then choose its materials.</p>}
      <ul className={list.length > 0 ? 'card mb-6 divide-y divide-line' : ''}>
        {list.map(c => (
          <li key={c.id}>
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3 text-sm">
              <span className="font-medium text-ink sm:w-16">{c.code}</span>
              <span className="text-ink">{c.name}</span>
              {c.is_default && <span className="tag tag-brand">Default</span>}
              <span className="text-ink-soft">
                {c.materials.length} of {parts.length} parts set
                {c.configurations > 0 && `, used by ${c.configurations} configured pump${c.configurations === 1 ? '' : 's'}`}
              </span>
              <span className="flex flex-wrap gap-5 sm:ml-auto">
                {!c.is_default && (
                  <button className={ROW_ACTION} disabled={busy} onClick={() => run(() => apiPut(`${base}/${c.id}`, { is_default: true }))}>
                    Make default
                  </button>
                )}
                <button className={ROW_ACTION} aria-expanded={openId === c.id} onClick={() => setOpenId(openId === c.id ? null : c.id)}>
                  {openId === c.id ? 'Close' : 'Edit'}
                </button>
                <button className={ROW_DELETE} disabled={busy}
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
      className="grid max-w-2xl grid-cols-1 items-end gap-3 sm:grid-cols-[8rem_1fr_auto]"
      onSubmit={async e => {
        e.preventDefault();
        if (await create({ code, name })) { setCode(''); setName(''); }
      }}
    >
      <label className={label}>
        Code
        <input value={code} onChange={e => setCode(e.target.value)} maxLength={20} required placeholder="e.g. BF" className={`${field} tabular-nums`} />
      </label>
      <label className={label}>
        Name
        <input value={name} onChange={e => setName(e.target.value)} maxLength={100} required placeholder="e.g. Bronze fitted" className={field} />
      </label>
      <button type="submit" disabled={busy || !code.trim() || !name.trim()} className="btn btn-primary">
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
      className="space-y-5 border-t border-line bg-ground p-4 sm:p-5"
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
          <input value={code} onChange={e => setCode(e.target.value)} maxLength={20} required className={`${field} tabular-nums`} />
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
      <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
        {parts.map(p => (
          <label key={p.id} className={label}>
            {p.display_name}
            <select value={chosen[p.id] ?? ''} onChange={e => setChosen(prev => ({ ...prev, [p.id]: e.target.value }))} className={field}>
              <option value="">Leave as is</option>
              {p.materials.map(m => (
                <option key={m.material_id} value={m.material_id}>{m.material_code}, {m.common_name}</option>
              ))}
              {chosen[p.id] && !p.materials.some(m => m.material_id === chosen[p.id]) && (
                <option value={chosen[p.id]}>No longer allowed on this part</option>
              )}
            </select>
          </label>
        ))}
      </div>
      <button type="submit" disabled={busy || !code.trim() || !name.trim()} className="btn btn-primary">Save construction</button>
    </form>
  );
}
