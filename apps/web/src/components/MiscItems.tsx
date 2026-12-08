import { useCallback, useEffect, useState } from 'react';
import { apiDelete, apiGet, apiPost, apiPut } from '../lib/api';
import { confirmDialog } from './ConfirmDialog';
import { useAuth } from '../lib/auth';

// Miscellaneous BOM items: hardware, gaskets, O-rings, plugs and other things that
// are not one of the pump type's parts. AddMiscItemForm is shared by model setup and
// the BOM page; MiscItemsSection is the model setup tab.

export interface MiscItem {
  id: string;
  part_number: string | null;
  description: string;
  material: string | null;
  quantity: number;
  unit: string;
  unit_price: number | null;
  /** Internal cost; only sent to people who may see cost */
  unit_cost?: number | null;
  notes: string | null;
}

const field = 'bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-200 w-full';
const gridCols = (withCost: boolean) => (withCost
  ? 'grid-cols-2 md:grid-cols-[2fr_1.2fr_1.2fr_4.5rem_4.5rem_6rem_6rem_auto]'
  : 'grid-cols-2 md:grid-cols-[2fr_1.2fr_1.2fr_4.5rem_4.5rem_6rem_auto]');
const label = 'flex flex-col gap-0.5 text-[11px] text-zinc-500 min-w-0';
const smallButton = 'px-2 py-1 text-xs bg-zinc-800 rounded text-zinc-300 hover:text-white disabled:opacity-40';
const primaryButton = 'px-3 py-1.5 text-xs font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40';

export function AddMiscItemForm({ busy, add, submitText = 'Add item' }: {
  busy: boolean;
  add: (body: Record<string, unknown>) => Promise<boolean>;
  submitText?: string;
}) {
  const empty = { description: '', part_number: '', material: '', quantity: '1', unit: 'ea', unit_price: '', unit_cost: '' };
  const { seesCost } = useAuth();
  const [f, setF] = useState(empty);
  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement>) => setF(prev => ({ ...prev, [k]: e.target.value }));
  const ok = f.description.trim() !== '' && Number(f.quantity) > 0 && f.unit.trim() !== '';
  return (
    <form
      className={`grid gap-3 items-end ${gridCols(seesCost)} border border-dashed border-zinc-700 rounded p-3`}
      onSubmit={async e => {
        e.preventDefault();
        if (await add({ ...f, quantity: Number(f.quantity), unit_price: f.unit_price === '' ? null : Number(f.unit_price), unit_cost: seesCost && f.unit_cost !== '' ? Number(f.unit_cost) : undefined })) setF(empty);
      }}
    >
      <label className={`${label} col-span-2 md:col-span-1`}>
        Description
        <input value={f.description} onChange={set('description')} maxLength={200} required placeholder="e.g. Casing bolts, hex head" className={field} />
      </label>
      <label className={label}>
        Part number
        <input value={f.part_number} onChange={set('part_number')} maxLength={100} className={`${field} font-mono`} />
      </label>
      <label className={label}>
        Material
        <input value={f.material} onChange={set('material')} maxLength={100} placeholder="e.g. 18-8 SS" className={field} />
      </label>
      <label className={label}>
        Qty
        <input type="number" min="0" step="any" value={f.quantity} onChange={set('quantity')} required className={field} />
      </label>
      <label className={label}>
        Unit
        <input value={f.unit} onChange={set('unit')} maxLength={10} required className={field} />
      </label>
      <label className={label}>
        Unit price
        <input type="number" min="0" step="any" value={f.unit_price} onChange={set('unit_price')} placeholder="optional" className={field} />
      </label>
      {seesCost && (
        <label className={label}>
          Unit cost
          <input type="number" min="0" step="any" value={f.unit_cost} onChange={set('unit_cost')} placeholder="internal" className={field} />
        </label>
      )}
      <button type="submit" disabled={busy || !ok} className={`${primaryButton} col-span-2 md:col-span-1`}>{submitText}</button>
    </form>
  );
}

export function MiscItemsSection({ modelId }: { modelId: string }) {
  const base = `/api/pumps/models/${modelId}/misc-items`;
  const [items, setItems] = useState<MiscItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { seesCost } = useAuth();

  useEffect(() => {
    setItems(null);
    apiGet<{ items: MiscItem[] }>(base).then(d => setItems(d.items)).catch((e: Error) => setError(e.message));
  }, [base]);

  // Every change answers with the fresh list
  const run = useCallback(async (action: () => Promise<{ items: MiscItem[] }>) => {
    setBusy(true);
    setError(null);
    try {
      setItems((await action()).items);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  if (!items) return <p className="text-sm text-zinc-500">{error ? `Could not load: ${error}` : 'Loading miscellaneous items...'}</p>;

  // Save a field when the user leaves it, only if it changed
  const saveOnBlur = (item: MiscItem, key: 'description' | 'part_number' | 'material' | 'quantity' | 'unit' | 'unit_price' | 'unit_cost') =>
    (e: React.FocusEvent<HTMLInputElement>) => {
      const text = e.target.value.trim();
      const numeric = key === 'quantity' || key === 'unit_price' || key === 'unit_cost';
      const next = numeric ? (text === '' ? null : Number(text)) : (text || null);
      if (next === (item[key] ?? null)) return;
      run(() => apiPut(`${base}/${item.id}`, { [key]: next }));
    };

  return (
    <div className="space-y-4">
      <p className="text-xs text-zinc-500 max-w-3xl">
        Hardware, gaskets, O-rings, plugs and other items that go on every pump of this model but are not one of its parts.
        They appear under "Miscellaneous" on the bill of materials. A single pump can leave one off or add its own.
        The unit price goes into the pump's price build-up and is not printed on the bill of materials.
        {seesCost && ' The unit cost is internal: only admins see it, and it gives the margin.'}
      </p>
      {error && <p className="text-sm text-red-400" role="alert">{error}</p>}

      <ul className="space-y-2">
        {items.map(i => (
          <li key={i.id} className={`grid gap-x-3 gap-y-2 items-end ${gridCols(seesCost)} border border-zinc-800 rounded bg-zinc-900 p-3`}>
            <label className={`${label} col-span-2 md:col-span-1`}>
              Description
              <input key={`d-${i.description}`} defaultValue={i.description} maxLength={200} disabled={busy} onBlur={saveOnBlur(i, 'description')} className={field} />
            </label>
            <label className={label}>
              Part number
              <input key={`p-${i.part_number}`} defaultValue={i.part_number ?? ''} maxLength={100} disabled={busy} onBlur={saveOnBlur(i, 'part_number')} className={`${field} font-mono`} />
            </label>
            <label className={label}>
              Material
              <input key={`m-${i.material}`} defaultValue={i.material ?? ''} maxLength={100} disabled={busy} onBlur={saveOnBlur(i, 'material')} className={field} />
            </label>
            <label className={label}>
              Qty
              <input key={`q-${i.quantity}`} type="number" min="0" step="any" defaultValue={i.quantity} disabled={busy} onBlur={saveOnBlur(i, 'quantity')} className={field} />
            </label>
            <label className={label}>
              Unit
              <input key={`u-${i.unit}`} defaultValue={i.unit} maxLength={10} disabled={busy} onBlur={saveOnBlur(i, 'unit')} className={field} />
            </label>
            <label className={label}>
              Unit price
              <input key={`$-${i.unit_price}`} type="number" min="0" step="any" defaultValue={i.unit_price ?? ''} placeholder="optional" disabled={busy} onBlur={saveOnBlur(i, 'unit_price')} className={field} />
            </label>
            {seesCost && (
              <label className={label}>
                Unit cost
                <input key={`c-${i.unit_cost}`} type="number" min="0" step="any" defaultValue={i.unit_cost ?? ''} placeholder="internal" disabled={busy} onBlur={saveOnBlur(i, 'unit_cost')} className={field} />
              </label>
            )}
            <button className={`${smallButton} col-span-2 md:col-span-1`} disabled={busy}
              onClick={async () => {
                if (await confirmDialog(`Remove "${i.description}" from this model? It comes off the bill of materials of every pump of this model.`, 'Remove')) {
                  run(() => apiDelete(`${base}/${i.id}`) as unknown as Promise<{ items: MiscItem[] }>);
                }
              }}>
              Remove
            </button>
          </li>
        ))}
        {items.length === 0 && <li className="text-xs text-zinc-500">No miscellaneous items yet.</li>}
      </ul>

      <AddMiscItemForm busy={busy} add={body => run(() => apiPost(base, body))} />
    </div>
  );
}
