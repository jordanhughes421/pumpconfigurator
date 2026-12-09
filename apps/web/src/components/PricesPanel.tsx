import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiDelete, apiGet, apiPost, apiPut } from '../lib/api';
import { humanize } from '../lib/labels';
import { Link } from 'react-router-dom';
import { confirmDialog } from './ConfirmDialog';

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

const field = 'bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-200 w-full';
const smallButton = 'px-2 py-1 text-xs bg-zinc-800 rounded text-zinc-300 hover:text-white disabled:opacity-40';
const primaryButton = 'px-3 py-1.5 text-xs font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40';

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

  if (!books) return <p className="text-sm text-zinc-500">{error ? `Could not load: ${error}` : 'Loading price books...'}</p>;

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
    <div className="space-y-4">
      <p className="text-xs text-zinc-500 max-w-3xl">
        A pump is priced as a base price for its size plus adders for construction, driver, baseplate, seal and coupling.
        Every price is optional: an item with no price shows as "not priced" on a quote instead of as zero.
        Only the book marked "In use" prices pumps.
      </p>
      {error && <p className="text-sm text-red-400" role="alert">{error}</p>}

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-0.5 text-[11px] text-zinc-500">
          Price book
          <select
            value={book?.id ?? ''}
            onChange={e => e.target.value && run(() => apiGet<BookDetail>(`/api/price-books/${e.target.value}`))}
            className={`${field} min-w-[14rem]`}
          >
            {books.length === 0 && <option value="">No price books yet</option>}
            {books.map(b => (
              <option key={b.id} value={b.id}>{b.name} ({STATUS_LABELS[b.status]}, {b.entries} prices)</option>
            ))}
          </select>
        </label>
        <form className="flex items-end gap-2" onSubmit={async e => {
          e.preventDefault();
          if (await run(() => apiPost<BookDetail>('/api/price-books', { name: newName }))) setNewName('');
        }}>
          <label className="flex flex-col gap-0.5 text-[11px] text-zinc-500">
            New price book
            <input value={newName} onChange={e => setNewName(e.target.value)} maxLength={100} placeholder="e.g. 2027 list prices" className={field} />
          </label>
          <button type="submit" disabled={busy || !newName.trim()} className={smallButton}>Add</button>
        </form>
        <button type="button" disabled={busy} className={smallButton}
          title="Figures are made by formula from catalog data. They are not market prices."
          onClick={async () => {
            // Refreshing recalculates every sample figure, so edits to the sample book are lost
            if (sample && !(await confirmDialog('Recalculate the sample prices? Any price you changed in the sample book is replaced.', 'Recalculate'))) return;
            run(() => apiPost<BookDetail>('/api/price-books/sample', {}));
          }}>
          {sample ? 'Refresh sample prices' : 'Create sample prices'}
        </button>
        <Link to="/catalog" state={{ tab: 'Import', importKind: 'prices', bookId: book && !book.is_sample ? book.id : undefined }} className={smallButton}
          title="Load prices, costs and lead times for a whole book from a spreadsheet.">
          Import from Excel
        </Link>
      </div>

      {book && detail && (
        <>
          {book.is_sample && (
            <p className="text-xs border border-amber-800 bg-amber-950/40 text-amber-300 rounded px-3 py-2">
              Sample prices. These figures are generated by formula for demonstration and are not market prices.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-zinc-100 font-medium">{book.name}</span>
            <span className={`text-[11px] px-1.5 py-0.5 rounded ${book.status === 'active' ? 'bg-green-950 text-green-300' : 'bg-zinc-800 text-zinc-400'}`}>
              {STATUS_LABELS[book.status]}
            </span>
            <span className="text-xs text-zinc-500">{book.currency}</span>
            <span className="ml-auto flex gap-2">
              {book.status !== 'active' && (
                <button className={primaryButton} disabled={busy}
                  onClick={async () => {
                    const current = books.find(b => b.status === 'active');
                    const note = current ? ` "${current.name}" will be archived.` : '';
                    if (await confirmDialog(`Use "${book.name}" to price pumps from now on?${note}`, 'Use this book')) {
                      run(() => apiPut<BookDetail>(`/api/price-books/${book.id}`, { status: 'active' }));
                    }
                  }}>
                  Use this book
                </button>
              )}
              {book.status !== 'active' && (
                <button className={smallButton} disabled={busy}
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
              )}
            </span>
          </div>

          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Kind of price">
            {detail.coverage.map(c => (
              <button key={c.kind} role="tab" aria-selected={kind === c.kind} onClick={() => setKind(c.kind)}
                className={`px-2.5 py-1.5 rounded border text-xs text-left ${kind === c.kind ? 'border-blue-500 bg-blue-950/40 text-blue-200' : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-600'}`}>
                <span className="block">{KIND_LABELS[c.kind] ?? c.kind}</span>
                <span className={`block text-[11px] ${c.priced === c.total && c.total > 0 ? 'text-green-400' : 'text-zinc-500'}`}>
                  {c.priced} of {c.total} priced
                </span>
              </button>
            ))}
          </div>

          <div className="overflow-x-auto border border-zinc-800 rounded">
            <table className="w-full text-left text-xs min-w-[560px]">
              <thead>
                <tr className="text-[11px] uppercase tracking-wide text-zinc-500 border-b border-zinc-800">
                  <th scope="col" className="px-3 py-2 font-medium">Item</th>
                  <th scope="col" className="px-3 py-2 font-medium">Belongs to</th>
                  <th scope="col" className="px-3 py-2 font-medium w-32">Price ({book.currency})</th>
                  {showCost && <th scope="col" className="px-3 py-2 font-medium w-32">Cost ({book.currency})</th>}
                  <th scope="col" className="px-3 py-2 font-medium w-28">Lead time (weeks)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(i => (
                  <tr key={`${i.kind}-${i.ref_id}`} className="border-b border-zinc-900">
                    <td className="px-3 py-1.5 text-zinc-200">{i.kind === 'seal_type' || i.kind === 'coupling_type' ? humanize(i.label) : i.label}</td>
                    <td className="px-3 py-1.5 text-zinc-500">{i.group}</td>
                    <td className="px-3 py-1.5">
                      <input key={`p-${i.price}`} type="number" min="0" step="any" defaultValue={i.price ?? ''} placeholder="not priced" disabled={busy}
                        aria-label={`Price of ${i.label}`} onBlur={savePrice(i, 'price')} className={field} />
                    </td>
                    {showCost && <td className="px-3 py-1.5">
                      <input key={`c-${i.cost}-${i.price}`} type="number" min="0" step="any" defaultValue={i.cost ?? ''} placeholder="optional" disabled={busy || i.price === null}
                        aria-label={`Cost of ${i.label}`} onBlur={savePrice(i, 'cost')} className={field} />
                    </td>}
                    <td className="px-3 py-1.5">
                      <input key={`l-${i.lead_time_weeks}-${i.price}`} type="number" min="0" max="520" step="1" defaultValue={i.lead_time_weeks ?? ''} placeholder="optional" disabled={busy || i.price === null}
                        aria-label={`Lead time of ${i.label}`} onBlur={savePrice(i, 'lead_time_weeks')} className={field} />
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr><td colSpan={showCost ? 5 : 4} className="px-3 py-3 text-zinc-500">Nothing of this kind exists yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-zinc-500">Prices save when you leave a field. Clear a price to mark the item as not priced. The lead time of a pump is that of its slowest item, and it goes onto the quote.{showCost ? ' Cost is internal: only admins see it, and it is never printed. It gives the margin on the BOM and on quotes.' : ''}</p>
        </>
      )}
    </div>
  );
}
