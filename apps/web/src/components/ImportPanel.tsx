import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { tabSlug } from '../lib/tabParam';
import { apiDownload, apiGet, apiUpload } from '../lib/api';
import { humanize } from '../lib/labels';

// Catalog: load data from Excel or CSV. Three steps on one screen: choose what to
// import, get a file to fill in (blank, or the current data to edit), then load it.
// The file is checked first and every change is listed before anything is saved.

interface Column {
  key: string;
  header: string;
  type: string;
  required?: boolean;
  help: string;
  example?: string | number;
  options?: string[];
}
interface Kind {
  key: string;
  label: string;
  description: string;
  matching: string;
  columns: Column[];
  needs_book?: boolean;
}
type Value = string | number | boolean | null;
interface PlannedRow {
  line: number;
  action: 'create' | 'update' | 'unchanged' | 'skip' | 'error';
  label: string;
  changes: Array<{ column: string; from: Value; to: Value }>;
  issues: Array<{ column: string | null; message: string }>;
  note?: string;
}
interface Report {
  kind: string;
  applied: boolean;
  file_problems: string[];
  ignored_columns: string[];
  summary: { total: number; create: number; update: number; unchanged: number; skip: number; error: number };
  rows: PlannedRow[];
}
interface Book { id: string; name: string; status: string; is_sample: boolean; currency: string }

const ACTION_LABELS: Record<PlannedRow['action'], string> = { create: 'New', update: 'Changed', unchanged: 'No change', skip: 'Skipped', error: 'Problem' };
const ACTION_STYLES: Record<PlannedRow['action'], string> = {
  create: 'bg-green-950 text-green-300',
  update: 'bg-blue-950 text-blue-300',
  unchanged: 'bg-zinc-800 text-zinc-400',
  skip: 'bg-zinc-800 text-zinc-400',
  error: 'bg-red-950 text-red-300',
};
// Where the imported data shows up afterwards
const SEE_IN: Record<string, { tab: string; text: string }> = {
  pumps: { tab: 'Pumps', text: 'See the pumps' },
  materials: { tab: 'Materials', text: 'See the materials' },
  motors: { tab: 'Motors', text: 'See the motors' },
  drives: { tab: 'Drives', text: 'See the drives' },
  parts_list: { tab: 'Pumps', text: 'Open a model under Pumps to see its parts' },
  part_numbers: { tab: 'Pumps', text: 'Open a model under Pumps to see its part numbers' },
  wetted_areas: { tab: 'Pumps', text: 'Open a model under Pumps to see its certification data' },
  prices: { tab: 'Prices', text: 'Open the price books' },
};
const MAX_SHOWN = 300;

const field = 'bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-200';
const smallButton = 'inline-block px-2 py-1 text-xs bg-zinc-800 rounded text-zinc-300 hover:text-white disabled:opacity-40';
const primaryButton = 'px-3 py-1.5 text-xs font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40';
const stepTitle = 'text-sm font-medium text-zinc-200';

function show(v: Value): string {
  if (v === null || v === '') return 'blank';
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  return String(v);
}

export function ImportPanel() {
  const state = useLocation().state as { importKind?: string; bookId?: string } | null;
  const [kinds, setKinds] = useState<Kind[] | null>(null);
  const [kindKey, setKindKey] = useState(state?.importKind ?? 'materials');
  const [books, setBooks] = useState<Book[]>([]);
  const [bookId, setBookId] = useState(state?.bookId ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [filter, setFilter] = useState<'all' | 'changes' | 'problems'>('all');
  const [skipErrors, setSkipErrors] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [showColumns, setShowColumns] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    apiGet<{ kinds: Kind[] }>('/api/import/kinds').then(d => setKinds(d.kinds)).catch((e: Error) => setError(e.message));
    apiGet<{ books: Book[] }>('/api/price-books')
      .then(d => {
        const own = d.books.filter(b => !b.is_sample);
        setBooks(own);
        setBookId(id => (own.some(b => b.id === id) ? id : (own.find(b => b.status === 'draft') ?? own[0])?.id ?? ''));
      })
      .catch(() => undefined);
  }, []);
  // A link can arrive while the tab is already open
  useEffect(() => { if (state?.importKind) setKindKey(state.importKind); }, [state?.importKind]);

  const kind = kinds?.find(k => k.key === kindKey) ?? kinds?.[0];
  const headerOf = useMemo(() => new Map((kind?.columns ?? []).map(c => [c.key, c.header])), [kind]);
  const query = kind?.needs_book && bookId ? `book_id=${encodeURIComponent(bookId)}` : '';
  const ready = !!kind && (!kind.needs_book || !!bookId);

  const reset = useCallback(() => {
    setFile(null); setReport(null); setError(null); setSkipErrors(false); setFilter('all');
    if (input.current) input.current.value = '';
  }, []);
  // A file checked against one kind or book says nothing about another
  useEffect(() => { reset(); }, [kindKey, bookId, reset]);

  const check = async (f: File) => {
    if (!kind) return;
    setFile(f); setReport(null); setError(null); setSkipErrors(false); setBusy(true);
    try {
      const r = await apiUpload<Report>(`/api/import/${kind.key}/preview?${query}`, f);
      setReport(r.body);
      setFilter(r.body.summary.error > 0 ? 'problems' : r.body.summary.create + r.body.summary.update > 0 ? 'changes' : 'all');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (!kind || !file) return;
    setBusy(true); setError(null);
    try {
      const r = await apiUpload<Report>(`/api/import/${kind.key}/apply?${[query, skipErrors ? 'skip_errors=1' : ''].filter(Boolean).join('&')}`, file);
      setReport(r.body);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!kinds || !kind) return <p className="text-sm text-zinc-500">{error ? `Could not load: ${error}` : 'Loading...'}</p>;

  const s = report?.summary;
  const toSave = s ? s.create + s.update : 0;
  const usable = !!report && report.file_problems.length === 0;
  const canApply = usable && !report.applied && toSave > 0 && (s!.error === 0 || skipErrors);
  const shownRows = (report?.rows ?? []).filter(r =>
    filter === 'all' ? true : filter === 'problems' ? r.action === 'error' : r.action === 'create' || r.action === 'update');
  const book = books.find(b => b.id === bookId);
  const download = (format: 'xlsx' | 'csv', filled: boolean) => () => {
    setError(null);
    apiDownload(`/api/import/${kind.key}/template?format=${format}${filled ? '&filled=1' : ''}${query ? `&${query}` : ''}`)
      .catch((e: Error) => setError(e.message));
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <p className="text-xs text-zinc-500 max-w-3xl">
        Load catalog data from Excel or CSV instead of typing it in. The file is checked first and you see every
        change before anything is saved. Importing only adds and updates: nothing is deleted, and a blank cell leaves
        the current value as it is.
      </p>

      <section className="space-y-2">
        <h3 className={stepTitle}>1. What to import</h3>
        <div role="group" aria-label="What to import" className="flex flex-wrap gap-2">
          {kinds.map(k => (
            <button key={k.key} type="button" aria-pressed={k.key === kind.key} onClick={() => setKindKey(k.key)}
              className={`px-3 py-1.5 text-sm rounded border ${k.key === kind.key ? 'border-blue-500 bg-blue-950/40 text-blue-300' : 'border-zinc-700 text-zinc-400 hover:text-zinc-200'}`}>
              {k.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-zinc-400 max-w-3xl">{kind.description} {kind.matching}</p>
        {kind.needs_book && (
          books.length === 0 ? (
            <p className="text-xs border border-amber-800 bg-amber-950/40 text-amber-300 rounded px-3 py-2">
              Prices are loaded into a price book, and there is none of your own yet.{' '}
              <Link to="/catalog?tab=prices" className="underline">Add a price book under Prices</Link>, then come back here.
            </p>
          ) : (
            <label className="flex flex-col gap-0.5 text-[11px] text-zinc-500 w-fit">
              Price book to load into
              <select value={bookId} onChange={e => setBookId(e.target.value)} className={`${field} min-w-[14rem]`}>
                {books.map(b => <option key={b.id} value={b.id}>{b.name} ({b.status === 'active' ? 'in use' : b.status}, {b.currency})</option>)}
              </select>
            </label>
          )
        )}
        {kind.needs_book && book?.status === 'active' && (
          <p className="text-xs text-amber-300">This book is in use, so imported prices apply to quotes straight away.</p>
        )}
      </section>

      <section className="space-y-2">
        <h3 className={stepTitle}>2. Get a file to fill in</h3>
        <div className="flex flex-wrap items-center gap-2">
          {ready ? (
            <>
              <button type="button" className={primaryButton} onClick={download('xlsx', true)}>Download current {kind.label.toLowerCase()} (Excel)</button>
              <button type="button" className={smallButton} onClick={download('xlsx', false)}>Blank template (Excel)</button>
              <button type="button" className={smallButton} onClick={download('csv', true)}>Current data (CSV)</button>
              <button type="button" className={smallButton} onClick={download('csv', false)}>Blank template (CSV)</button>
            </>
          ) : <span className="text-xs text-zinc-500">Choose a price book first.</span>}
          <button type="button" className={smallButton} aria-expanded={showColumns} onClick={() => setShowColumns(v => !v)}>
            {showColumns ? 'Hide the columns' : 'Show the columns'}
          </button>
        </div>
        <p className="text-xs text-zinc-500 max-w-3xl">
          Fill in the spreadsheet and load it back in step 3. The Excel files have a pick list in every cell with fixed
          choices (pump types, groups, models, materials, yes or no), number checks, an Example sheet with one filled-in
          row, and the instructions. The current data is the easiest start: change or add rows and load the file back.
          Your own spreadsheet works too, as long as the first row has these column headings. Extra columns are ignored.
        </p>
        {showColumns && (
          <div className="overflow-x-auto border border-zinc-800 rounded">
            <table className="w-full text-xs">
              <thead className="text-left text-zinc-500">
                <tr><th className="px-3 py-2 font-medium">Column</th><th className="px-3 py-2 font-medium">Required</th><th className="px-3 py-2 font-medium min-w-[16rem]">What goes in it</th><th className="px-3 py-2 font-medium">Example</th></tr>
              </thead>
              <tbody>
                {kind.columns.map(c => (
                  <tr key={c.key} className="border-t border-zinc-800 align-top">
                    <td className="px-3 py-1.5 text-zinc-200 whitespace-nowrap">{c.header}</td>
                    <td className="px-3 py-1.5 text-zinc-400">{c.required ? 'Yes' : ''}</td>
                    <td className="px-3 py-1.5 text-zinc-400">
                      {c.help}
                      {c.options && <span className="block text-zinc-500">One of: {c.options.map(o => humanize(o)).join(', ')}</span>}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-zinc-400 whitespace-nowrap">{c.example ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h3 className={stepTitle}>3. Load the file and check it</h3>
        <div
          onDragOver={e => { e.preventDefault(); if (ready) setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={e => {
            e.preventDefault(); setDragging(false);
            const f = e.dataTransfer.files[0];
            if (f && ready) check(f);
          }}
          className={`rounded border border-dashed px-4 py-6 text-center ${dragging ? 'border-blue-500 bg-blue-950/20' : 'border-zinc-700'}`}
        >
          <input ref={input} id="import-file" type="file" accept=".xlsx,.csv,.txt,.tsv" className="sr-only" disabled={!ready || busy}
            onChange={e => { const f = e.target.files?.[0]; if (f) check(f); }} />
          <label htmlFor="import-file" className={`${primaryButton} cursor-pointer inline-block ${!ready || busy ? 'opacity-40 pointer-events-none' : ''}`}>
            {file ? 'Choose another file' : 'Choose a file'}
          </label>
          <p className="mt-2 text-xs text-zinc-500">
            {file ? <>Loaded <span className="text-zinc-300">{file.name}</span>. Nothing is saved until you press Import.</> : 'or drop an .xlsx or .csv file here. Nothing is saved at this step.'}
          </p>
        </div>

        {busy && <p className="text-sm text-zinc-400" role="status">{report ? 'Importing...' : 'Checking the file...'}</p>}
        {error && <p className="text-sm text-red-400" role="alert">{error}</p>}

        {report && report.file_problems.length > 0 && (
          <div role="alert" className="text-sm border border-red-900 bg-red-950/40 text-red-300 rounded px-3 py-2 space-y-1">
            <p className="font-medium">This file cannot be imported as it is.</p>
            {report.file_problems.map(p => <p key={p}>{p}</p>)}
            {report.ignored_columns.length > 0 && <p className="text-red-300/80">Headings found: {report.ignored_columns.join(', ')}.</p>}
            <p className="text-red-300/80">Download a template above to see the headings that are expected.</p>
          </div>
        )}

        {usable && s && (
          <>
            {report.applied ? (
              <div role="status" className="text-sm border border-green-900 bg-green-950/40 text-green-300 rounded px-3 py-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                <span>
                  Imported: {s.create} added, {s.update} updated.
                  {s.error > 0 && ` ${s.error} row${s.error === 1 ? '' : 's'} with problems left out.`}
                </span>
                <Link to={`/catalog?tab=${tabSlug(SEE_IN[kind.key]?.tab ?? 'Pumps')}`} className="underline">{SEE_IN[kind.key]?.text}</Link>
                <button type="button" className="underline" onClick={reset}>Import another file</button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <p className="text-sm text-zinc-200" role="status">
                  {s.total} row{s.total === 1 ? '' : 's'} read: {s.create} new, {s.update} changed, {s.unchanged} with no change
                  {s.skip > 0 && `, ${s.skip} skipped`}
                  {s.error > 0 && <span className="text-red-300">, {s.error} with problems</span>}.
                </p>
                <button type="button" className={primaryButton} disabled={!canApply || busy} onClick={apply}>
                  {toSave > 0 ? `Import ${toSave} row${toSave === 1 ? '' : 's'}` : 'Nothing to import'}
                </button>
                {s.error > 0 && toSave > 0 && (
                  <label className="flex items-center gap-1.5 text-xs text-zinc-300">
                    <input type="checkbox" checked={skipErrors} onChange={e => setSkipErrors(e.target.checked)} />
                    Leave out the {s.error} row{s.error === 1 ? '' : 's'} with problems and import the rest
                  </label>
                )}
              </div>
            )}
            {!report.applied && s.error > 0 && !skipErrors && (
              <p className="text-xs text-zinc-400">Fix the rows marked Problem in your file and load it again, or leave them out.</p>
            )}
            {!report.applied && toSave === 0 && s.error === 0 && (
              <p className="text-xs text-zinc-400">The file matches what is already in the catalog.</p>
            )}
            {report.ignored_columns.length > 0 && (
              <p className="text-xs text-amber-300">Ignored column{report.ignored_columns.length === 1 ? '' : 's'} with headings that are not recognised: {report.ignored_columns.join(', ')}.</p>
            )}

            <div role="group" aria-label="Rows to show" className="flex flex-wrap gap-1.5 text-xs">
              {([['all', `All (${s.total})`], ['changes', `New and changed (${toSave})`], ['problems', `Problems (${s.error})`]] as const).map(([key, text]) => (
                <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}
                  className={`px-2 py-1 rounded ${filter === key ? 'bg-zinc-700 text-zinc-100' : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'}`}>
                  {text}
                </button>
              ))}
            </div>

            <div className="overflow-x-auto border border-zinc-800 rounded">
              <table className="w-full text-xs">
                <thead className="text-left text-zinc-500">
                  <tr>
                    <th className="px-3 py-2 font-medium w-14">Row</th>
                    <th className="px-3 py-2 font-medium w-24">Result</th>
                    <th className="px-3 py-2 font-medium">Item</th>
                    <th className="px-3 py-2 font-medium">What changes</th>
                  </tr>
                </thead>
                <tbody>
                  {shownRows.slice(0, MAX_SHOWN).map(r => (
                    <tr key={r.line} className="border-t border-zinc-800 align-top">
                      <td className="px-3 py-1.5 font-mono text-zinc-500">{r.line}</td>
                      <td className="px-3 py-1.5"><span className={`px-1.5 py-0.5 rounded whitespace-nowrap ${ACTION_STYLES[r.action]}`}>{ACTION_LABELS[r.action]}</span></td>
                      <td className="px-3 py-1.5 text-zinc-200">{r.label}</td>
                      <td className="px-3 py-1.5 text-zinc-400">
                        {r.issues.map((i, n) => <p key={n} className="text-red-300">{i.message}</p>)}
                        {r.action !== 'error' && r.changes.map(c => (
                          <p key={c.column}>
                            <span className="text-zinc-500">{headerOf.get(c.column) ?? humanize(c.column)}:</span>{' '}
                            {r.action === 'update' && <><span className="line-through text-zinc-500">{show(c.from)}</span> <span aria-hidden="true">→</span><span className="sr-only">becomes</span> </>}
                            <span className="text-zinc-200">{show(c.to)}</span>
                          </p>
                        ))}
                        {r.note && <p>{r.note}</p>}
                      </td>
                    </tr>
                  ))}
                  {shownRows.length === 0 && (
                    <tr className="border-t border-zinc-800"><td colSpan={4} className="px-3 py-3 text-zinc-500">No rows of this kind.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            {shownRows.length > MAX_SHOWN && (
              <p className="text-xs text-zinc-500">Showing the first {MAX_SHOWN} of {shownRows.length} rows. Use the buttons above to narrow the list.</p>
            )}
          </>
        )}
      </section>
    </div>
  );
}
