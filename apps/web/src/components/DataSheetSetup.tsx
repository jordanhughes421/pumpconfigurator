import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiDelete, apiGet, apiPost, apiPut } from '../lib/api';
import { useUnits } from '../lib/units';
import { confirmDialog } from './ConfirmDialog';
import { Fold } from './Fold';

// Model setup, Dimensions and data sheets: the data sheet formats this model offers
// and the outline dimensions printed on them. Dimensions start from the list of the
// pump type; a model can add rows of its own.

export interface DimensionRow {
  key: string;
  label: string;
  kind: 'length' | 'text';
  value_mm: number | null;
  value_text: string | null;
  standard: boolean;
}
export interface DataSheetSetupData {
  hi_type_code: string;
  dimensions: DimensionRow[];
  formats: { code: string; name: string; description: string; offered: boolean; always: boolean; default_offered: boolean }[];
  formats_customized: boolean;
}

const field = 'field py-1.5';

/** One value, saved when the field is left. Lengths are typed in the chosen units and stored in millimetres. */
function ValueField({ row, save }: { row: DimensionRow; save: (value: number | string | null) => Promise<boolean> }) {
  const u = useUnits();
  const shown = row.kind === 'text' ? row.value_text ?? '' : row.value_mm === null ? '' : u.plain(row.value_mm, 'length');
  const [text, setText] = useState(shown);
  useEffect(() => { setText(shown); }, [shown]);

  const commit = async () => {
    const t = text.trim();
    if (t === shown) return;
    if (row.kind === 'text') { if (!(await save(t || null))) setText(shown); return; }
    const n = Number(t);
    if (t !== '' && (!Number.isFinite(n) || n <= 0)) { setText(shown); return; }
    if (!(await save(t === '' ? null : Number(u.from(n, 'length').toFixed(2))))) setText(shown);
  };

  return (
    <input
      aria-label={row.kind === 'text' ? row.label : `${row.label} (${u.label('length')})`}
      type={row.kind === 'text' ? 'text' : 'number'} inputMode={row.kind === 'text' ? undefined : 'decimal'} step="any" min={0}
      maxLength={row.kind === 'text' ? 100 : undefined}
      placeholder={row.kind === 'text' ? 'e.g. Class 150 RF' : ''}
      value={text} onChange={e => setText(e.target.value)} onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      className={`${field} ${row.kind === 'text' ? '' : 'text-right tabular-nums'}`}
    />
  );
}

export function DataSheetSetup({ modelId }: { modelId: string }) {
  const base = `/api/pumps/models/${modelId}`;
  const u = useUnits();
  const [data, setData] = useState<DataSheetSetupData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [own, setOwn] = useState({ label: '', kind: 'length' as 'length' | 'text' });

  useEffect(() => {
    setData(null);
    apiGet<DataSheetSetupData>(`${base}/data-sheet-setup`).then(setData).catch((e: Error) => setError(e.message));
  }, [base]);

  // Every change answers with the fresh setup
  const run = useCallback(async (action: () => Promise<DataSheetSetupData>) => {
    setBusy(true);
    setError(null);
    try { setData(await action()); return true; }
    catch (e) { setError((e as Error).message); return false; }
    finally { setBusy(false); }
  }, []);

  if (!data) return <p className="text-sm text-ink-muted">{error ? `Could not load: ${error}` : 'Loading dimensions and data sheets...'}</p>;

  const offered = data.formats.filter(f => f.offered).map(f => f.code);
  const toggle = (code: string) => run(() => apiPut(`${base}/data-sheet-formats`, { formats: offered.includes(code) ? offered.filter(c => c !== code) : [...offered, code] }));
  const filled = data.dimensions.filter(r => (r.kind === 'text' ? r.value_text : r.value_mm !== null)).length;

  const addOwn = async (e: FormEvent) => {
    e.preventDefault();
    if (await run(() => apiPost(`${base}/dimensions`, own))) setOwn({ label: '', kind: 'length' });
  };

  return (
    <div className="max-w-4xl space-y-8">
      {error && <p className="text-sm text-bad" role="alert">{error}</p>}

      <section>
        <h2 className="text-lg font-semibold text-ink">Dimensions: {filled} of {data.dimensions.length} filled in</h2>
        <p className="mb-4 mt-0.5 text-sm text-ink-soft">
          Fill in what you know. Only rows with a value print on the data sheets, and a value saves when you leave the field.
        </p>
        <ul className="card divide-y divide-line">
          {data.dimensions.map(row => (
            <li key={row.key} className="grid items-center gap-x-3 gap-y-1 px-4 py-1.5 grid-cols-[1fr_8rem_3.5rem] sm:grid-cols-[1fr_12rem_6rem]">
              <span className="min-w-0 break-words text-sm text-ink">
                {row.label}
                {!row.standard && <span className="block text-xs text-ink-muted sm:ml-2 sm:inline">added for this model</span>}
              </span>
              <ValueField row={row} save={value => run(() => apiPut(`${base}/dimensions/${row.key}`, { value }))} />
              <span className="text-sm text-ink-soft">
                {row.kind === 'length' ? u.label('length') : ''}
                {!row.standard && (
                  <button type="button" disabled={busy} className="text-xs text-ink-muted hover:text-bad hover:underline sm:ml-2" aria-label={`Remove ${row.label}`}
                    onClick={async () => { if (await confirmDialog(`Remove "${row.label}" from this model?`, 'Remove')) run(() => apiDelete(`${base}/dimensions/${row.key}`) as unknown as Promise<DataSheetSetupData>); }}>
                    Remove
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
        <form onSubmit={addOwn} className="mt-4 grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_10rem_auto]">
          <label><span className="field-label">Another dimension or detail</span>
            <input value={own.label} maxLength={120} onChange={e => setOwn({ ...own, label: e.target.value })} placeholder="e.g. Drain connection height" className={field} />
          </label>
          <label><span className="field-label">Kind</span>
            <select value={own.kind} onChange={e => setOwn({ ...own, kind: e.target.value as 'length' | 'text' })} className={field}>
              <option value="length">Length</option>
              <option value="text">Text</option>
            </select>
          </label>
          <button type="submit" disabled={busy || !own.label.trim()} className="btn py-1.5">Add row</button>
        </form>
      </section>

      <Fold title="Data sheet formats" note={data.formats.filter(f => f.offered).map(f => f.name).join(', ')}>
        <p className="mb-3 text-sm text-ink-soft">
          The formats a person can choose on the data sheet of a pump of this model. Only formats that fit {data.hi_type_code} pumps are listed.
        </p>
        <ul className="divide-y divide-line border-y border-line">
          {data.formats.map(f => (
            <li key={f.code}>
              <label className={`flex gap-3 py-2.5 text-sm ${f.always ? '' : 'cursor-pointer'}`}>
                <input type="checkbox" className="mt-1 self-start" checked={f.offered} disabled={f.always || busy} onChange={() => toggle(f.code)} />
                <span className="min-w-0">
                  <span className="block font-medium text-ink">{f.name}{f.always && <span className="font-normal text-ink-muted"> (always offered)</span>}</span>
                  <span className="block text-ink-soft">{f.description}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        {data.formats_customized && (
          <button type="button" disabled={busy} onClick={() => run(() => apiPut(`${base}/data-sheet-formats`, { formats: null }))} className="link mt-3 text-sm">
            Back to the defaults for {data.hi_type_code}
          </button>
        )}
      </Fold>
    </div>
  );
}
