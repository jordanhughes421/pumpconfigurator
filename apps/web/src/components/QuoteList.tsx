import { EmptyState, emptyPrimary } from './EmptyState';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiGet, apiPost } from '../lib/api';
import { QUOTE_STATUS_LABELS, type QuoteSummary } from '../pages/QuotePage';

// The quotes of one project (with a "New quote" button), or every quote.

const STATUS_COLORS: Record<QuoteSummary['status'], string> = {
  draft: 'bg-zinc-800 text-zinc-300 border-zinc-700',
  issued: 'bg-blue-950/60 text-blue-300 border-blue-900',
  won: 'bg-green-900/50 text-green-400 border-green-800',
  lost: 'bg-zinc-900 text-zinc-500 border-zinc-800',
};

export function QuoteList({ projectId, canCreate }: { projectId?: string; canCreate?: boolean }) {
  const [quotes, setQuotes] = useState<QuoteSummary[] | null>(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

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
        <h3 className="text-sm font-medium text-zinc-400">Quotes{quotes ? ` (${quotes.length})` : ''}</h3>
        {projectId && (
          <button onClick={create} disabled={busy || !canCreate}
            title={canCreate ? 'A draft quote with every pump of this project' : 'Add a pump to the project first'}
            className="px-3 py-1.5 text-xs font-medium rounded border border-zinc-700 text-zinc-200 hover:bg-zinc-800 disabled:opacity-40">
            {busy ? 'Creating...' : 'New quote'}
          </button>
        )}
      </div>
      {!quotes ? <p className="text-sm text-zinc-500">Loading quotes...</p> : quotes.length === 0 ? (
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
        <ul className="border border-zinc-800 rounded-lg bg-zinc-900 divide-y divide-zinc-800">
          {quotes.map(q => (
            <li key={q.id}>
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
  return (
    <div>
      <h2 className="text-xl font-semibold text-zinc-100">Quotes</h2>
      <p className="text-sm text-zinc-500 mt-1">Every quote, newest first. A new quote is started from its project.</p>
      <QuoteList />
    </div>
  );
}
