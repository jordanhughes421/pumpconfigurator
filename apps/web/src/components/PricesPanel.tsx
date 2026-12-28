import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiDelete, apiGet, apiPost, apiPut } from '../lib/api';
import { humanize } from '../lib/labels';
import { Link } from 'react-router-dom';
import { confirmDialog } from './ConfirmDialog';
import { Fold } from './Fold';

// Catalog: price books. A book holds a base price per pump size plus prices for
// constructions, single parts, motors, drives, baseplates, seals and couplings. Every price
// is optional; the coverage row shows what is still missing.

interface Book {
  id: string;
  name: string;
  currency: string;
  status: 'draft' | 'active' | 'archived';
  is_sample: boolean;
  entries: number;
}
interface Item {
  kind: string;
  ref_id: string;
  label: string;
  group: string;
  price: number | null;
  cost: number | null;
  lead_time_weeks: number | null;
}
interface BookDetail {
  book: Book;
  items: Item[];
  coverage: Array<{ kind: string; total: number; priced: number }>;
  /** True when the person looking may not see internal cost */
  costs_hidden?: boolean;
}

const KIND_LABELS: Record<string, string> = {
  pump_size: 'Pump sizes (base price)',
  construction: 'Constructions (adder)',
  part: 'Single parts (adder)',
  motor: 'Motors',
  drive: 'Variable speed drives',
  baseplate: 'Baseplates',
  seal_type: 'Seals',
  coupling_type: 'Couplings',
};
const STATUS_LABELS: Record<Book['status'], string> = { draft: 'Draft', active: 'In use', archived: 'Archived' };

const field = 'field py-1.5 text-right tabular-nums';

export function PricesPanel() {
  const [books, setBooks] = useState<Book[] | null>(null);
  const [detail, setDetail] = useState<BookDetail | null>(null);
  const [kind, setKind] = useState('pump_size');
  const [newName, setNewName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadBooks = useCallback(async () => {
    const d = await apiGet<{ books: Book[] }>('/api/price-books');
    setBooks(d.books);
    return d.books;
  }, []);
  useEffect(() => {
    loadBooks()
      .then(async list => {
        const first = list.find(b => b.status === 'active') ?? list[0];
        if (first) setDetail(await apiGet<BookDetail>(`/api/price-books/${first.id}`));
      })
      .catch((e: Error) => setError(e.message));
  }, [loadBooks]);

  // Run a change that answers with a book, then refresh the list of books
  const run = useCallback(async (action: () => Promise<BookDetail | null>) => {
    setBusy(true);
    setError(null);
    try {
      setDetail(await action());
      await loadBooks();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, [loadBooks]);

  const rows = useMemo(() => (detail ? detail.items.filter(i => i.kind === kind) : []), [detail, kind]);

  if (!books) return <p className="text-sm text-ink-muted">{error ? `Could not load: ${error}` : 'Loading price books...'}</p>;

  const sample = books.find(b => b.is_sample);
  const book = detail?.book;
  const showCost = !detail?.costs_hidden;

  const savePrice = (item: Item, key: 'price' | 'cost' | 'lead_time_weeks') => (e: React.FocusEvent<HTMLInputElement>) => {
    if (!book) return;
    const text = e.target.value.trim();
    const next = text === '' ? null : Number(text);
    if (next === item[key] || (next !== null && !isFinite(next))) return;
    if (key === 'lead_time_weeks' && next !== null && (!Number.isInteger(next) || next < 0 || next > 520)) { e.target.value = item.lead_time_weeks === null ? '' : String(item.lead_time_weeks); return; }
    if (key === 'price' && next === null) {
      run(() => apiDelete(`/api/price-books/${book.id}/entries?kind=${item.kind}&ref_id=${encodeURIComponent(item.ref_id)}`) as unknown as Promise<BookDetail>);
      return;
    }
    // A cost or a lead time needs a price to sit beside
    if (key !== 'price' && item.price === null) return;
    run(() => apiPut<BookDetail>(`/api/price-books/${book.id}/entries`, {
      entries: [{ kind: item.kind, ref_id: item.ref_id, price: key === 'price' ? next : item.price, cost: key === 'cost' ? next : item.cost, lead_time_weeks: key === 'lead_time_weeks' ? next : item.lead_time_weeks }],
    }));
  };

  return (
    <div>
      {error && <p className="mb-4 text-sm text-bad" role="alert">{error}</p>}

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="w-full sm:w-96">
          <span className="field-label">Price book</span>
          <select
            value={book?.id ?? ''}
            onChange={e => e.target.value && run(() => apiGet<BookDetail>(`/api/price-books/${e.target.value}`))}
            className="field"
          >
            {books.length === 0 && <option value="">No price books yet</option>}
            {books.map(b => (
              <option key={b.id} value={b.id}>{b.name} ({STATUS_LABELS[b.status]}, {b.entries} prices)</option>
            ))}
          </select>
        </label>
        {book && book.status !== 'active' && (
          <>
            <button className="btn btn-primary" disabled={busy}
              onClick={async () => {
                const current = books.find(b => b.status === 'active');
                const note = current ? ` "${current.name}" will be archived.` : '';
                if (await confirmDialog(`Use "${book.name}" to price pumps from now on?${note}`, 'Use this book')) {
                  run(() => apiPut<BookDetail>(`/api/price-books/${book.id}`, { status: 'active' }));
                }
              }}>
              Use this book
            </button>
            <button className="btn btn-danger" disabled={busy}
              onClick={async () => {
                if (await confirmDialog(`Delete price book "${book.name}" and its ${book.entries} prices?`, 'Delete')) {
                  run(async () => {
                    await apiDelete(`/api/price-books/${book.id}`);
                    return null;
                  });
                }
              }}>
              Delete
            </button>
          </>
        )}
        <Link to="/catalog?tab=import" state={{ importKind: 'prices', bookId: book && !book.is_sample ? book.id : undefined }} className="btn sm:ml-auto"
          title="Load prices, costs and lead times for a whole book from a spreadsheet.">
          Import from Excel
        </Link>
      </div>

      {book?.is_sample && (
        <p className="mb-4 rounded bg-warn-soft px-4 py-2.5 text-sm text-warn">
          Sample prices. These figures are generated by formula for demonstration and are not market prices.
        </p>
      )}

      <Fold title="New price book and sample prices" note="Start a book of your own, or make example figures" open={books.length === 0} className="mb-6">
        <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
          <form className="flex items-end gap-2" onSubmit={async e => {
            e.preventDefault();
            if (await run(() => apiPost<BookDetail>('/api/price-books', { name: newName }))) setNewName('');
          }}>
            <label>
              <span className="field-label">New price book</span>
              <input value={newName} onChange={e => setNewName(e.target.value)} maxLength={100} placeholder="e.g. 2027 list prices" className="field" />
            </label>
            <button type="submit" disabled={busy || !newName.trim()} className="btn">Add</button>
          </form>
          <button type="button" disabled={busy} className="btn"
            title="Figures are made by formula from catalog data. They are not market prices."
            onClick={async () => {
              // Refreshing recalculates every sample figure, so edits to the sample book are lost
              if (sample && !(await confirmDialog('Recalculate the sample prices? Any price you changed in the sample book is replaced.', 'Recalculate'))) return;
              run(() => apiPost<BookDetail>('/api/price-books/sample', {}));
            }}>
            {sample ? 'Refresh sample prices' : 'Create sample prices'}
          </button>
        </div>
      </Fold>

      <p className="mb-5 max-w-3xl text-sm text-ink-soft">
        A pump costs the base price of its size plus the adders for what is chosen on it. An item without a price shows as
        "not priced" on a quote, never as zero. Only the book marked "In use" prices pumps.
      </p>

      {book && detail && (
        <div className="grid grid-cols-1 gap-x-8 gap-y-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <div className="flex overflow-x-auto max-lg:border-b max-lg:border-line lg:flex-col lg:self-start" role="tablist" aria-label="Kind of price">
            {detail.coverage.map(c => (
              <button key={c.kind} role="tab" aria-selected={kind === c.kind} onClick={() => setKind(c.kind)}
                className={`shrink-0 px-3 py-2 text-left text-sm max-lg:border-b-[3px] lg:border-l-[3px] ${kind === c.kind ? 'border-marker bg-white font-semibold text-ink' : 'border-transparent text-ink-soft hover:text-ink'}`}>
                <span className="block whitespace-nowrap">{KIND_LABELS[c.kind] ?? c.kind}</span>
                <span className="block text-xs font-normal text-ink-muted">{c.priced} of {c.total} priced</span>
              </button>
            ))}
          </div>

          <div className="min-w-0">
            <div className="card">
              <table role="table" className="stack-table w-full text-left text-sm max-sm:px-4 max-sm:[&_td[data-label]]:!pl-32 [&_td]:sm:px-3 [&_td]:sm:py-1.5 [&_th]:px-3 [&_th]:py-2.5 [&_th]:font-medium">
                <thead role="rowgroup">
                  <tr role="row" className="border-b border-line text-xs text-ink-muted">
                    <th role="columnheader" scope="col">Item</th>
                    <th role="columnheader" scope="col">Belongs to</th>
                    <th role="columnheader" scope="col" className="w-36 text-right">Price ({book.currency})</th>
                    {showCost && <th role="columnheader" scope="col" className="w-36 text-right">Cost ({book.currency})</th>}
                    <th role="columnheader" scope="col" className="w-36 text-right">Lead time (weeks)</th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {rows.map(i => (
                    <tr role="row" key={`${i.kind}-${i.ref_id}`} className="border-b border-line last:border-0">
                      <td role="cell" className="font-medium text-ink">{i.kind === 'seal_type' || i.kind === 'coupling_type' ? humanize(i.label) : i.label}</td>
                      <td role="cell" data-label="Belongs to" data-empty={!i.group} className="text-ink-soft">{i.group}</td>
                      <td role="cell" data-label="Price">
                        <input key={`p-${i.price}`} type="number" min="0" step="any" defaultValue={i.price ?? ''} placeholder="not priced" disabled={busy}
                          aria-label={`Price of ${i.label}`} onBlur={savePrice(i, 'price')} className={field} />
                      </td>
                      {showCost && <td role="cell" data-label="Cost">
                        <input key={`c-${i.cost}-${i.price}`} type="number" min="0" step="any" defaultValue={i.cost ?? ''} placeholder="optional" disabled={busy || i.price === null}
                          aria-label={`Cost of ${i.label}`} onBlur={savePrice(i, 'cost')} className={field} />
                      </td>}
                      <td role="cell" data-label="Lead time (weeks)">
                        <input key={`l-${i.lead_time_weeks}-${i.price}`} type="number" min="0" max="520" step="1" defaultValue={i.lead_time_weeks ?? ''} placeholder="optional" disabled={busy || i.price === null}
                          aria-label={`Lead time of ${i.label}`} onBlur={savePrice(i, 'lead_time_weeks')} className={field} />
                      </td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr><td colSpan={showCost ? 5 : 4} className="py-4 text-ink-muted">Nothing of this kind exists yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-ink-muted">Prices save when you leave a field. Clear a price to mark the item as not priced. The lead time of a pump is that of its slowest item, and it goes onto the quote.{showCost ? ' Cost is internal: only admins see it, and it is never printed. It gives the margin on the BOM and on quotes.' : ''}</p>
          </div>
        </div>
      )}
    </div>
  );
}
