import { Loading } from './Loading';
import { SpecialRequestsLink } from './SpecialRequests';
import { EmptyState, emptyPrimary } from './EmptyState';
import { useEffect, useState, type CSSProperties } from 'react';
import { useReorder } from '../lib/motion';
import { Link, useNavigate } from 'react-router-dom';
import { apiGet, apiPost } from '../lib/api';
import { QUOTE_STATUS_LABELS, type QuoteSummary } from '../pages/QuotePage';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { usePersistentState } from '../lib/usePersistentState';

// The quotes of one project (with a "New quote" button), or every quote.

const STATUS_COLORS: Record<QuoteSummary['status'], string> = {
  draft: 'bg-zinc-800 text-zinc-300 border-zinc-700',
  issued: 'bg-blue-950/60 text-blue-300 border-blue-900',
  won: 'bg-green-900/50 text-green-400 border-green-800',
  lost: 'bg-zinc-900 text-zinc-500 border-zinc-800',
};

type QuoteSort = 'updated' | 'number' | 'customer' | 'status';
const QUOTE_SORTS: { key: QuoteSort; label: string }[] = [
  { key: 'updated', label: 'Last changed' },
  { key: 'number', label: 'Number' },
  { key: 'customer', label: 'Customer' },
  { key: 'status', label: 'Status' },
];
const STATUS_ORDER: Record<QuoteSummary['status'], number> = { draft: 0, issued: 1, won: 2, lost: 3 };

function filterQuotes(list: QuoteSummary[], query: string, status: '' | QuoteSummary['status']): QuoteSummary[] {
  const q = query.trim().toLowerCase();
  return list.filter(x => (!status || x.status === status)
    && (!q || [x.number, x.customer_name, x.project_name].some(v => v && v.toLowerCase().includes(q))));
}

function sortQuotes(list: QuoteSummary[], by: QuoteSort): QuoteSummary[] {
  const cmp: Record<QuoteSort, (a: QuoteSummary, b: QuoteSummary) => number> = {
    updated: (a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''),
    number: (a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }),
    customer: (a, b) => (a.customer_name ?? '\uffff').localeCompare(b.customer_name ?? '\uffff'),
    status: (a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status],
  };
  return [...list].sort(cmp[by]);
}

export function QuoteList({ projectId, canCreate }: { projectId?: string; canCreate?: boolean }) {
  const [quotes, setQuotes] = useState<QuoteSummary[] | null>(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'' | QuoteSummary['status']>('');
  const [sort, setSort] = usePersistentState<QuoteSort>('mo.quoteSort', 'updated', QUOTE_SORTS.map(s => s.key));
  const shown = quotes ? sortQuotes(filterQuotes(quotes, query, status), sort) : null;
  const list = useReorder<HTMLUListElement>(shown?.map(q => q.id).join() ?? '');

  useEffect(() => {
    setQuotes(null);
    apiGet<{ quotes: QuoteSummary[] }>(`/api/quotes${projectId ? `?projectId=${projectId}` : ''}`)
      .then(r => setQuotes(r.quotes))
      .catch(() => setQuotes([]));
  }, [projectId]);

  const create = async () => {
    setBusy(true);
    try {
      const r = await apiPost<{ quote: { id: string } }>('/api/quotes', { project_id: projectId });
      navigate(`/quotes/${r.quote.id}`);
    } catch { /* the failure is shown by the save notice */ } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <div className="flex flex-wrap items-center gap-3 mt-8 mb-3">
        <h3 className="text-sm font-medium text-zinc-400">
          Quotes{quotes && shown ? ` (${shown.length === quotes.length ? quotes.length : `${shown.length} of ${quotes.length}`})` : ''}
        </h3>
        {projectId && (
          <button onClick={create} disabled={busy || !canCreate}
            title={canCreate ? 'A draft quote with every pump of this project' : 'Add a pump to the project first'}
            className="px-3 py-1.5 text-xs font-medium rounded border border-zinc-700 text-zinc-200 hover:bg-zinc-800 disabled:opacity-40">
            {busy ? 'Creating...' : 'New quote'}
          </button>
        )}
        {quotes && quotes.length > 1 && (
          <div role="search" className="flex flex-wrap items-center gap-2 text-xs ml-auto">
            <input
              type="search"
              aria-label="Find a quote"
              placeholder={projectId ? 'Find number, customer...' : 'Find number, customer, project...'}
              value={query}
              onChange={e => setQuery(e.target.value)}
              className="w-48 px-2 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-zinc-100 focus:outline-none focus:border-blue-500"
            />
            <select aria-label="Quote status" value={status} onChange={e => setStatus(e.target.value as typeof status)}
              className="px-2 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-zinc-200">
              <option value="">Any status</option>
              {(Object.keys(QUOTE_STATUS_LABELS) as QuoteSummary['status'][]).map(k => <option key={k} value={k}>{QUOTE_STATUS_LABELS[k]}</option>)}
            </select>
            <label className="flex items-center gap-1 text-zinc-500">
              Sort
              <select aria-label="Sort quotes" value={sort} onChange={e => setSort(e.target.value as QuoteSort)}
                className="px-2 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-zinc-200">
                {QUOTE_SORTS.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </label>
          </div>
        )}
      </div>
      {!quotes ? <Loading>Loading quotes...</Loading> : quotes.length === 0 ? (
        projectId ? (
          <p className="text-sm text-zinc-500">
            No quotes yet. A quote gathers the pumps of this project with prices and terms, and keeps each issued revision.
          </p>
        ) : (
          <EmptyState title="No quotes yet." action={<Link to="/" className={emptyPrimary}>Go to projects</Link>}>
            <p>A quote gathers the pumps of one project with prices and terms, and keeps each issued revision.</p>
            <p>Open a project, add its pumps, then choose New quote on the project page.</p>
          </EmptyState>
        )
      ) : (
        shown!.length === 0 ? (
          <p className="text-sm text-zinc-500">
            No quote matches.{' '}
            <button type="button" onClick={() => { setQuery(''); setStatus(''); }} className="text-blue-400 hover:text-blue-300">Show all quotes</button>
          </p>
        ) :
        <ul ref={list} className="border border-zinc-800 rounded-lg bg-zinc-900 divide-y divide-zinc-800">
          {shown!.map((q, i) => (
            <li key={q.id} data-flip={q.id} style={{ '--i': i } as CSSProperties} className="anim-rise">
              <Link to={`/quotes/${q.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-zinc-800/50">
                <span className="font-mono text-zinc-100">{q.number}</span>
                <span className={`px-2 py-0.5 text-xs rounded border ${STATUS_COLORS[q.status]}`}>{QUOTE_STATUS_LABELS[q.status]}</span>
                <span className="text-sm text-zinc-300">{q.customer_name || 'No customer yet'}</span>
                {!projectId && q.project_name && <span className="text-sm text-zinc-500">{q.project_name}</span>}
                <span className="text-xs text-zinc-500 ml-auto">
                  {q.lines ?? 0} pump{q.lines === 1 ? '' : 's'}
                  {q.revision !== null ? `, revision ${q.revision} issued ${new Date(q.issued_at!).toLocaleDateString()}` : ', not issued'}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function QuoteListPage() {
  useDocumentTitle('Quotes');
  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-4">
        <h1 className="text-xl font-semibold text-zinc-100">Quotes</h1>
        <SpecialRequestsLink />
      </div>
      <p className="text-sm text-zinc-500 mt-1">Every quote, newest first. A new quote is started from its project.</p>
      <QuoteList />
    </div>
  );
}
