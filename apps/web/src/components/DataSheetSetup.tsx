import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiDelete, apiGet, apiPost, apiPut } from '../lib/api';
import { useUnits } from '../lib/units';
import { confirmDialog } from './ConfirmDialog';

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

const field = 'bg-white border border-line-strong rounded px-2 py-1 text-sm text-ink-soft w-full focus:outline-none focus:border-brand';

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
    <div className="space-y-5">
      {error && <p className="text-sm text-bad" role="alert">{error}</p>}

      <section className="border border-line rounded-lg bg-white p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1">
          <h3 className="text-sm font-semibold text-ink">Data sheet formats</h3>
          {data.formats_customized && (
            <button type="button" disabled={busy} onClick={() => run(() => apiPut(`${base}/data-sheet-formats`, { formats: null }))} className="text-xs text-ink-muted hover:text-ink-soft underline">
              Back to the defaults for {data.hi_type_code}
            </button>
          )}
        </div>
        <p className="text-xs text-ink-muted mb-3">
          The formats a person can choose on the data sheet of a pump of this model. Only formats that fit {data.hi_type_code} pumps are listed.
        </p>
        <ul className="grid gap-2 sm:grid-cols-2">
          {data.formats.map(f => (
            <li key={f.code}>
              <label className={`flex gap-3 rounded border px-3 py-2 ${f.offered ? 'border-line-strong bg-tone/60' : 'border-line'} ${f.always ? '' : 'cursor-pointer'}`}>
                <input type="checkbox" className="mt-0.5" checked={f.offered} disabled={f.always || busy} onChange={() => toggle(f.code)} />
                <span className="min-w-0">
                  <span className="block text-sm text-ink-soft">{f.name}{f.always && <span className="text-xs text-ink-muted"> (always offered)</span>}</span>
                  <span className="block text-xs text-ink-muted">{f.description}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </section>

      <section className="border border-line rounded-lg bg-white p-4">
        <h3 className="text-sm font-semibold text-ink mb-1">Dimensions</h3>
        <p className="text-xs text-ink-muted mb-3">
          The list for {data.hi_type_code} pumps. Fill in what you know: only rows with a value print on the data sheets. {filled} of {data.dimensions.length} filled in.
          Lengths are in {u.label('length')}; a value saves when you leave the field.
        </p>
        <ul className="divide-y divide-line">
          {data.dimensions.map(row => (
            <li key={row.key} className="grid items-center gap-x-3 gap-y-1 py-1.5 grid-cols-[1fr_9rem_4rem] sm:grid-cols-[1fr_12rem_4rem]">
              <span className="text-sm text-ink-soft min-w-0 break-words">
                {row.label}
                {!row.standard && <span className="ml-2 text-xs text-ink-muted">added for this model</span>}
              </span>
              <ValueField row={row} save={value => run(() => apiPut(`${base}/dimensions/${row.key}`, { value }))} />
              <span className="text-xs text-ink-muted">
                {row.kind === 'length' ? u.label('length') : ''}
                {!row.standard && (
                  <button type="button" disabled={busy} className="ml-2 text-ink-muted hover:text-bad" aria-label={`Remove ${row.label}`}
                    onClick={async () => { if (await confirmDialog(`Remove "${row.label}" from this model?`, 'Remove')) run(() => apiDelete(`${base}/dimensions/${row.key}`) as unknown as Promise<DataSheetSetupData>); }}>
                    Remove
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
        <form onSubmit={addOwn} className="mt-3 grid gap-3 items-end grid-cols-1 sm:grid-cols-[1fr_10rem_auto] border border-dashed border-line-strong rounded p-3">
          <label className="flex flex-col gap-0.5 text-xs text-ink-muted">Another dimension or detail
            <input value={own.label} maxLength={120} onChange={e => setOwn({ ...own, label: e.target.value })} placeholder="e.g. Drain connection height" className={field} />
          </label>
          <label className="flex flex-col gap-0.5 text-xs text-ink-muted">Kind
            <select value={own.kind} onChange={e => setOwn({ ...own, kind: e.target.value as 'length' | 'text' })} className={field}>
              <option value="length">Length</option>
              <option value="text">Text</option>
            </select>
          </label>
          <button type="submit" disabled={busy || !own.label.trim()} className="px-3 py-1.5 text-xs font-medium rounded bg-brand hover:bg-brand-dark text-white disabled:opacity-40">Add row</button>
        </form>
      </section>
    </div>
  );
}
