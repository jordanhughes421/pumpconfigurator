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

const STATUS_TAG: Record<QuoteSummary['status'], string> = { draft: 'tag', issued: 'tag tag-brand', won: 'tag tag-ok', lost: 'tag' };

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

  const count = quotes && shown ? (shown.length === quotes.length ? String(quotes.length) : `${shown.length} of ${quotes.length}`) : null;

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
      <div className="flex flex-wrap items-center gap-3 mb-3 mt-8">
        {/* The page of all quotes has its own heading */}
        {projectId ? <h3 className="text-base font-semibold">Quotes{count && ` (${count})`}</h3> : <p className="text-sm text-ink-muted">{count && `${count} quote${quotes?.length === 1 ? '' : 's'}`}</p>}
        {projectId && (
          <button onClick={create} disabled={busy || !canCreate}
            title={canCreate ? 'A draft quote with every pump of this project' : 'Add a pump to the project first'}
            className="btn">
            {busy ? 'Creating...' : 'New quote'}
          </button>
        )}
        {quotes && quotes.length > 1 && (
          <div role="search" className="flex flex-wrap items-center gap-2 text-sm sm:ml-auto">
            <input
              type="search"
              aria-label="Find a quote"
              placeholder={projectId ? 'Find number, customer...' : 'Find number, customer, project...'}
              value={query}
              onChange={e => setQuery(e.target.value)}
              className="field w-full sm:w-64"
            />
            <select aria-label="Quote status" value={status} onChange={e => setStatus(e.target.value as typeof status)}
              className="field w-auto">
              <option value="">Any status</option>
              {(Object.keys(QUOTE_STATUS_LABELS) as QuoteSummary['status'][]).map(k => <option key={k} value={k}>{QUOTE_STATUS_LABELS[k]}</option>)}
            </select>
            <label className="flex items-center gap-2 text-ink-soft">
              Sort
              <select aria-label="Sort quotes" value={sort} onChange={e => setSort(e.target.value as QuoteSort)}
                className="field w-auto">
                {QUOTE_SORTS.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </label>
          </div>
        )}
      </div>
      {!quotes ? <Loading>Loading quotes...</Loading> : quotes.length === 0 ? (
        projectId ? (
          <p className="text-sm text-ink-muted">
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
          <p className="text-sm text-ink-muted">
            No quote matches.{' '}
            <button type="button" onClick={() => { setQuery(''); setStatus(''); }} className="link">Show all quotes</button>
          </p>
        ) :
        <div className="card">
        <div aria-hidden="true" className="list-head hidden grid-cols-[7.5rem_minmax(0,1fr)_4.5rem_19rem] gap-x-6 px-3 sm:grid">
          <span>Quote</span><span>Customer</span><span>Status</span><span>Pumps and revision</span>
        </div>
        <ul ref={list} className="divide-y divide-line">
          {shown!.map((q, i) => (
            <li key={q.id} data-flip={q.id} style={{ '--i': i } as CSSProperties} className="anim-rise">
              <Link to={`/quotes/${q.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 gap-y-0.5 px-3 py-2.5 hover:bg-tone/50 sm:grid-cols-[7.5rem_minmax(0,1fr)_4.5rem_19rem]">
                <span className="font-semibold tabular-nums text-brand">{q.number}</span>
                <span className="min-w-0 text-sm max-sm:order-last max-sm:col-span-2">
                  <span className="text-ink">{q.customer_name || 'No customer yet'}</span>
                  {!projectId && q.project_name && <span className="block text-ink-muted">{q.project_name}</span>}
                </span>
                <span className="justify-self-start"><span className={STATUS_TAG[q.status]}>{QUOTE_STATUS_LABELS[q.status]}</span></span>
                <span className="text-sm text-ink-soft max-sm:order-last max-sm:col-span-2">
                  {q.lines ?? 0} pump{q.lines === 1 ? '' : 's'}
                  {q.revision !== null ? `, revision ${q.revision} issued ${new Date(q.issued_at!).toLocaleDateString()}` : ', not issued'}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        </div>
      )}
    </section>
  );
}

export function QuoteListPage() {
  useDocumentTitle('Quotes');
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h1 className="text-2xl font-bold">Quotes</h1>
        <SpecialRequestsLink />
      </div>
      <p className="text-sm text-ink-muted mt-1">A new quote is started from its project.</p>
      <QuoteList />
    </div>
  );
}
