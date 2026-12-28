import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { tabSlug } from '../lib/tabParam';
import { apiDownload, apiGet, apiUpload } from '../lib/api';
import { humanize } from '../lib/labels';
import { MoreMenu } from './MoreMenu';
import { Pick } from './catalog/fields';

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
const ACTION_STYLES: Record<PlannedRow['action'], string> = { create: 'tag-ok', update: 'tag-brand', unchanged: '', skip: '', error: 'tag-bad' };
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

const stepTitle = 'text-base font-semibold text-ink';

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

  if (!kinds || !kind) return <p className="text-sm text-ink-muted">{error ? `Could not load: ${error}` : 'Loading...'}</p>;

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
    <div className="max-w-5xl">
      <p className="mb-6 max-w-3xl text-sm text-ink-soft">
        Load catalog data from Excel or CSV instead of typing it in. You see every change before anything is saved.
        Importing only adds and updates: nothing is deleted, and a blank cell leaves the current value as it is.
      </p>

      <div className="card divide-y divide-line [&>section]:px-4 [&>section]:py-5 sm:[&>section]:px-6">
      <section className="space-y-3">
        <h2 className={stepTitle}>1. What to import</h2>
        <div role="group" aria-label="What to import" className="flex flex-wrap gap-2">
          {kinds.map(k => <Pick key={k.key} on={k.key === kind.key} onClick={() => setKindKey(k.key)}>{k.label}</Pick>)}
        </div>
        <p className="max-w-3xl text-sm text-ink-soft">{kind.description} {kind.matching}</p>
        {kind.needs_book && (
          books.length === 0 ? (
            <p className="rounded bg-warn-soft px-4 py-2.5 text-sm text-warn">
              Prices are loaded into a price book, and there is none of your own yet.{' '}
              <Link to="/catalog?tab=prices" className="underline">Add a price book under Prices</Link>, then come back here.
            </p>
          ) : (
            <label className="block max-w-sm">
              <span className="field-label">Price book to load into</span>
              <select value={bookId} onChange={e => setBookId(e.target.value)} className="field">
                {books.map(b => <option key={b.id} value={b.id}>{b.name} ({b.status === 'active' ? 'in use' : b.status}, {b.currency})</option>)}
              </select>
            </label>
          )
        )}
        {kind.needs_book && book?.status === 'active' && (
          <p className="text-sm text-warn">This book is in use, so imported prices apply to quotes straight away.</p>
        )}
      </section>

      <section className="space-y-3">
        <h2 className={stepTitle}>2. Get a file to fill in</h2>
        <p className="max-w-3xl text-sm text-ink-soft">
          The current data is the easiest start: change or add rows, then load the file back in step 3.
        </p>
        {ready ? (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn max-sm:whitespace-normal" onClick={download('xlsx', true)}>Download current {kind.label.toLowerCase()} (Excel)</button>
            <button type="button" className="btn" onClick={download('xlsx', false)}>Blank template (Excel)</button>
            <MoreMenu label="Files in CSV format" align="left" button="CSV instead" buttonClassName="px-2 py-2 text-sm text-brand hover:underline"
              items={[
                { label: 'Current data (CSV)', onClick: download('csv', true) },
                { label: 'Blank template (CSV)', onClick: download('csv', false) },
              ]} />
          </div>
        ) : <p className="text-sm text-ink-muted">Choose a price book first.</p>}
        <button type="button" className="link text-sm" aria-expanded={showColumns} onClick={() => setShowColumns(v => !v)}>
          {showColumns ? 'Hide the columns' : 'Show the columns'}
        </button>
        {showColumns && (
          <p className="max-w-3xl text-sm text-ink-soft">
            Your own spreadsheet works too, as long as the first row has these headings; extra columns are ignored. The Excel files
            have pick lists, number checks, an Example sheet with one filled-in row, and the instructions.
          </p>
        )}
        {showColumns && (
          <div className="border-y border-line">
            <table role="table" className="stack-table w-full text-sm [&_td]:sm:px-3 [&_td]:sm:py-1.5">
              <thead role="rowgroup" className="text-left text-xs text-ink-muted">
                <tr role="row"><th role="columnheader" scope="col" className="px-3 py-2 font-medium">Column</th><th role="columnheader" scope="col" className="px-3 py-2 font-medium">Required</th><th role="columnheader" scope="col" className="px-3 py-2 font-medium min-w-[16rem]">What goes in it</th><th role="columnheader" scope="col" className="px-3 py-2 font-medium">Example</th></tr>
              </thead>
              <tbody role="rowgroup">
                {kind.columns.map(c => (
                  <tr role="row" key={c.key} className="border-t border-line align-top">
                    <td role="cell" className="font-medium text-ink sm:whitespace-nowrap">{c.header}</td>
                    <td role="cell" data-label="Required" data-empty={!c.required} className="text-ink-muted">{c.required ? 'Yes' : ''}</td>
                    <td role="cell" data-label="What goes in it" className="text-ink-soft">
                      {c.help}
                      {c.options && <span className="block">One of: {c.options.map(o => humanize(o)).join(', ')}</span>}
                    </td>
                    <td role="cell" data-label="Example" data-empty={!c.example} className="tabular-nums text-ink-soft sm:whitespace-nowrap">{c.example ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className={stepTitle}>3. Load the file and check it</h2>
        <div
          onDragOver={e => { e.preventDefault(); if (ready) setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={e => {
            e.preventDefault(); setDragging(false);
            const f = e.dataTransfer.files[0];
            if (f && ready) check(f);
          }}
          className={`rounded border border-dashed px-4 py-8 text-center ${dragging ? 'border-brand bg-brand-soft' : 'border-line-strong bg-ground'}`}
        >
          <input ref={input} id="import-file" type="file" accept=".xlsx,.csv,.txt,.tsv" className="peer sr-only" disabled={!ready || busy}
            onChange={e => { const f = e.target.files?.[0]; if (f) check(f); }} />
          <label htmlFor="import-file" className={`btn cursor-pointer peer-focus-visible:ring-2 peer-focus-visible:ring-brand peer-focus-visible:ring-offset-2 ${report && canApply ? '' : 'btn-primary'} ${!ready || busy ? 'pointer-events-none opacity-50' : ''}`}>
            {file ? 'Choose another file' : 'Choose a file'}
          </label>
          <p className="mt-3 text-sm text-ink-soft">
            {file ? <>Loaded <span className="font-medium text-ink">{file.name}</span>. Nothing is saved until you press Import.</> : 'or drop an .xlsx or .csv file here. Nothing is saved at this step.'}
          </p>
        </div>

        {busy && <p className="text-sm text-ink-muted" role="status">{report ? 'Importing...' : 'Checking the file...'}</p>}
        {error && <p className="text-sm text-bad" role="alert">{error}</p>}

        {report && report.file_problems.length > 0 && (
          <div role="alert" className="rounded bg-bad-soft px-4 py-3 text-sm text-bad space-y-1">
            <p className="font-medium">This file cannot be imported as it is.</p>
            {report.file_problems.map(p => <p key={p}>{p}</p>)}
            {report.ignored_columns.length > 0 && <p className="text-bad">Headings found: {report.ignored_columns.join(', ')}.</p>}
            <p className="text-bad">Download a template above to see the headings that are expected.</p>
          </div>
        )}

        {usable && s && (
          <>
            {report.applied ? (
              <div role="status" className="rounded bg-ok-soft px-4 py-3 text-sm text-ok flex flex-wrap items-center gap-x-4 gap-y-1">
                <span>
                  Imported: {s.create} added, {s.update} updated.
                  {s.error > 0 && ` ${s.error} row${s.error === 1 ? '' : 's'} with problems left out.`}
                </span>
                <Link to={`/catalog?tab=${tabSlug(SEE_IN[kind.key]?.tab ?? 'Pumps')}`} className="underline">{SEE_IN[kind.key]?.text}</Link>
                <button type="button" className="underline" onClick={reset}>Import another file</button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <p className="text-sm text-ink" role="status">
                  {s.total} row{s.total === 1 ? '' : 's'} read: {s.create} new, {s.update} changed, {s.unchanged} with no change
                  {s.skip > 0 && `, ${s.skip} skipped`}
                  {s.error > 0 && <span className="text-bad">, {s.error} with problems</span>}.
                </p>
                <button type="button" className="btn btn-primary" disabled={!canApply || busy} onClick={apply}>
                  {toSave > 0 ? `Import ${toSave} row${toSave === 1 ? '' : 's'}` : 'Nothing to import'}
                </button>
                {s.error > 0 && toSave > 0 && (
                  <label className="flex items-center gap-2 text-sm text-ink">
                    <input type="checkbox" checked={skipErrors} onChange={e => setSkipErrors(e.target.checked)} />
                    Leave out the {s.error} row{s.error === 1 ? '' : 's'} with problems and import the rest
                  </label>
                )}
              </div>
            )}
            {!report.applied && s.error > 0 && !skipErrors && (
              <p className="text-sm text-ink-soft">Fix the rows marked Problem in your file and load it again, or leave them out.</p>
            )}
            {!report.applied && toSave === 0 && s.error === 0 && (
              <p className="text-sm text-ink-soft">The file matches what is already in the catalog.</p>
            )}
            {report.ignored_columns.length > 0 && (
              <p className="text-sm text-warn">Ignored column{report.ignored_columns.length === 1 ? '' : 's'} with headings that are not recognised: {report.ignored_columns.join(', ')}.</p>
            )}

            <div role="group" aria-label="Rows to show" className="flex flex-wrap gap-x-5 border-b border-line text-sm">
              {([['all', `All (${s.total})`], ['changes', `New and changed (${toSave})`], ['problems', `Problems (${s.error})`]] as const).map(([key, text]) => (
                <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}
                  className={`border-b-[3px] py-2 ${filter === key ? 'border-marker font-semibold text-ink' : 'border-transparent text-ink-soft hover:text-ink'}`}>
                  {text}
                </button>
              ))}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-ink-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium w-14">Row</th>
                    <th className="px-3 py-2 font-medium w-24">Result</th>
                    <th className="px-3 py-2 font-medium">Item</th>
                    <th className="px-3 py-2 font-medium">What changes</th>
                  </tr>
                </thead>
                <tbody>
                  {shownRows.slice(0, MAX_SHOWN).map(r => (
                    <tr key={r.line} className="border-t border-line align-top">
                      <td className="px-3 py-1.5 tabular-nums text-ink-muted">{r.line}</td>
                      <td className="px-3 py-1.5"><span className={`tag ${ACTION_STYLES[r.action]}`}>{ACTION_LABELS[r.action]}</span></td>
                      <td className="px-3 py-1.5 text-ink">{r.label}</td>
                      <td className="px-3 py-1.5 text-ink-soft">
                        {r.issues.map((i, n) => <p key={n} className="text-bad">{i.message}</p>)}
                        {r.action !== 'error' && r.changes.map(c => (
                          <p key={c.column}>
                            <span className="text-ink-muted">{headerOf.get(c.column) ?? humanize(c.column)}:</span>{' '}
                            {r.action === 'update' && <><span className="text-ink-muted">{show(c.from)}</span> <span aria-hidden="true">→</span><span className="sr-only">becomes</span> </>}
                            <span className="text-ink">{show(c.to)}</span>
                          </p>
                        ))}
                        {r.note && <p>{r.note}</p>}
                      </td>
                    </tr>
                  ))}
                  {shownRows.length === 0 && (
                    <tr className="border-t border-line"><td colSpan={4} className="px-3 py-3 text-ink-muted">No rows of this kind.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            {shownRows.length > MAX_SHOWN && (
              <p className="text-xs text-ink-muted">Showing the first {MAX_SHOWN} of {shownRows.length} rows. Use the buttons above to narrow the list.</p>
            )}
          </>
        )}
      </section>
      </div>
    </div>
  );
}
