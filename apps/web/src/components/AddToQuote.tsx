import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiGet, apiPost, apiPut } from '../lib/api';
import { useAuth } from '../lib/auth';
import { QUOTE_STATUS_LABELS, type QuoteSummary } from '../pages/QuotePage';

/**
 * "Add to quote" on a pump's pages: puts this pump on an open quote of its
 * project, or starts a new quote with only this pump, then opens the quote.
 * Won and lost quotes are closed and not offered.
 */
export function AddToQuote({ projectId, configId }: { projectId: string; configId: string }) {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [quotes, setQuotes] = useState<QuoteSummary[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuotes(null);
    setError(null);
    apiGet<{ quotes: QuoteSummary[] }>(`/api/quotes?projectId=${projectId}`)
      .then(r => setQuotes(r.quotes.filter(q => q.status === 'draft' || q.status === 'issued')))
      .catch((e: Error) => setError(e.message));
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open, projectId]);

  if (!can('projects')) return null;

  const addTo = async (quote: QuoteSummary) => {
    setBusy(true);
    try {
      if (!quote.configuration_ids?.includes(configId)) await apiPut(`/api/quotes/${quote.id}/lines`, { configuration_id: configId });
      navigate(`/quotes/${quote.id}`);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const startNew = async () => {
    setBusy(true);
    try {
      const r = await apiPost<{ quote: { id: string } }>('/api/quotes', { project_id: projectId, configuration_ids: [configId] });
      navigate(`/quotes/${r.quote.id}`);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const item = 'w-full text-left px-3 py-2 text-sm hover:bg-zinc-800 disabled:opacity-50';
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-haspopup="menu"
        className="px-3 py-2 text-sm font-medium rounded bg-blue-600 text-white hover:bg-blue-500">
        Add to quote
      </button>
      {open && (
        <div role="menu" aria-label="Add this pump to a quote"
          className="anim-pop absolute right-0 z-30 mt-1 w-72 max-w-[90vw] rounded-md border border-zinc-700 bg-zinc-900 shadow-lg py-1">
          {error && <p role="alert" className="px-3 py-2 text-xs text-red-400">{error}</p>}
          {!quotes && !error && <p className="px-3 py-2 text-xs text-zinc-500">Loading quotes...</p>}
          {quotes?.map(q => {
            const on = q.configuration_ids?.includes(configId);
            return (
              <button key={q.id} type="button" role="menuitem" disabled={busy} onClick={() => addTo(q)} className={item}>
                <span className="font-mono text-zinc-100">{q.number}</span>
                <span className="text-zinc-400"> {q.customer_name || 'No customer yet'}</span>
                <span className="block text-xs text-zinc-500">
                  {QUOTE_STATUS_LABELS[q.status]}, {q.lines ?? 0} pump{q.lines === 1 ? '' : 's'}{on ? ', this pump is on it' : ''}
                </span>
              </button>
            );
          })}
          <button type="button" role="menuitem" disabled={busy || (!quotes && !error)} onClick={startNew} className={`${item} text-blue-300 ${quotes?.length ? 'border-t border-zinc-800' : ''}`}>
            {busy ? 'Working...' : 'New quote with this pump'}
          </button>
        </div>
      )}
    </div>
  );
}
