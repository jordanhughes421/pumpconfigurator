import { useCallback, useEffect, useState } from 'react';
import { Fold } from '../components/Fold';
import { Loading } from '../components/Loading';
import { RequestItem, useCanDecide, type SpecialRequest } from '../components/SpecialRequests';
import { apiGet } from '../lib/api';
import { useDocumentTitle } from '../lib/useDocumentTitle';

/** Every special request from sales in one place, for engineering to answer: the longest waiting first. */
export function SalesRequestsPage() {
  const canDecide = useCanDecide();
  const [data, setData] = useState<{ inReview: SpecialRequest[]; answered: SpecialRequest[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    Promise.all([
      apiGet<{ requests: SpecialRequest[] }>('/api/special-requests?status=pending'),
      apiGet<{ requests: SpecialRequest[] }>('/api/special-requests'),
    ]).then(([p, all]) => { setData({ inReview: p.requests, answered: all.requests.filter(r => r.status !== 'pending').slice(0, 50) }); setError(null); })
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);
  useDocumentTitle('Sales requests');
  if (!data) return error ? <p role="alert" className="text-sm text-warn">{error}</p> : <Loading>Loading sales requests...</Loading>;
  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-ink">Sales requests</h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-soft">
          Special trims, materials, tests and other extras that sales asked for. {canDecide
            ? 'Approve with a price and extra weeks, which go on the quote, or reject with a reason.'
            : 'Engineering approves or rejects them.'} A quote cannot be issued while one of its pumps has a request in review.
        </p>
      </div>
      {error && <p role="alert" className="text-sm text-warn">{error}</p>}
      <section aria-label="In review" className="card p-4 sm:p-5">
        <h2 className="text-base font-semibold text-ink">In review ({data.inReview.length})</h2>
        {data.inReview.length === 0
          ? <p className="mt-1 text-sm text-ink-muted">Nothing to answer. Sales makes requests on a pump's configurator.</p>
          : <ul className="divide-y divide-line">{data.inReview.map(r => <RequestItem key={r.id} request={r} onChanged={load} queue />)}</ul>}
      </section>
      {data.answered.length > 0 && (
        <Fold title="Answered" note={`The last ${data.answered.length}, newest request first`}>
          <ul className="divide-y divide-line">{data.answered.map(r => <RequestItem key={r.id} request={r} onChanged={load} queue />)}</ul>
        </Fold>
      )}
    </div>
  );
}
