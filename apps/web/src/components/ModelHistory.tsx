import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../lib/auth';
import { apiGet, apiPost } from '../lib/api';
import { confirmDialog } from './ConfirmDialog';
import { ChangeList, type Change } from '../pages/QuotePage';

// Model setup, History: the recorded revisions of a model's engineering data, what
// has changed since the last one, and the controls to record, compare and restore.

interface ModelChange extends Change { section: string }
interface History {
  model: { id: string; model_code: string };
  sections: { key: string; label: string }[];
  revisions: { revision: number; author: string; reason: string; created_at: string; changes: number | null }[];
  unrecorded: ModelChange[];
}
interface Comparison { from: string; to: string; changes: ModelChange[] }

const AUTHOR_KEY = 'magnum-opus.author';
const field = 'bg-tone border border-line-strong rounded px-2 py-1 text-sm text-ink w-full';
const label = 'flex flex-col gap-0.5 text-xs text-ink-muted min-w-0';
const when = (d: string) => new Date(d).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function GroupedChanges({ changes, sections }: { changes: ModelChange[]; sections: History['sections'] }) {
  if (changes.length === 0) return <p className="text-sm text-ink-muted">No differences.</p>;
  return (
    <div className="space-y-3">
      {sections.filter(s => changes.some(c => c.section === s.key)).map(s => (
        <div key={s.key}>
          <h4 className="text-xs text-ink-muted mb-1">{s.label}</h4>
          <ChangeList changes={changes.filter(c => c.section === s.key)} currency="USD" />
        </div>
      ))}
    </div>
  );
}

export function ModelHistory({ modelId, onRestored }: { modelId: string; onRestored: () => void }) {
  const base = `/api/pumps/models/${modelId}/revisions`;
  const [history, setHistory] = useState<History | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Signed in: the server puts the person's own name on the revision, so there is nothing to type.
  const signedIn = useAuth().user;
  const [typedAuthor, setAuthor] = useState(() => { try { return localStorage.getItem(AUTHOR_KEY) ?? ''; } catch { return ''; } });
  const author = signedIn?.name ?? typedAuthor;
  const [reason, setReason] = useState('');
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [restoring, setRestoring] = useState<number | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [kept, setKept] = useState<string[] | null>(null);

  useEffect(() => {
    setHistory(null);
    setComparison(null);
    apiGet<History>(base).then(setHistory).catch((e: Error) => setError(e.message));
  }, [base]);

  const rememberAuthor = () => { if (signedIn) return; try { localStorage.setItem(AUTHOR_KEY, author.trim()); } catch { /* private mode */ } };

  const run = useCallback(async <T extends History>(action: () => Promise<T>): Promise<T | null> => {
    setBusy(true);
    setError(null);
    try {
      const r = await action();
      setHistory(r);
      return r;
    } catch (e) {
      setError((e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  if (!history) return <p className="text-sm text-ink-muted">{error ? `Could not load the history: ${error}` : 'Loading history...'}</p>;

  const last = history.revisions[history.revisions.length - 1];
  const next = last ? last.revision + 1 : 0;
  const pending = history.unrecorded.length;
  const canRecord = author.trim() !== '' && reason.trim() !== '' && (!last || pending > 0);

  const record = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canRecord) return;
    rememberAuthor();
    if (await run(() => apiPost<History>(base, { author, reason }))) setReason('');
  };
  const compare = (from: number | 'live', to: number | 'live') => {
    setComparison(null);
    apiGet<Comparison>(`${base}/compare?from=${from}&to=${to}`).then(setComparison).catch((e: Error) => setError(e.message));
  };
  const restore = async (revision: number) => {
    const names = history.sections.filter(s => chosen.includes(s.key)).map(s => s.label.toLowerCase());
    const yes = await confirmDialog(
      `Put ${names.join(', ')} of ${history.model.model_code} back to revision ${revision}? ${pending > 0 ? 'The changes not recorded yet are recorded first, so nothing is lost. ' : ''}The restored state becomes revision ${pending > 0 ? next + 1 : next}.`,
      `Restore revision ${revision}`
    );
    if (!yes) return;
    rememberAuthor();
    const r = await run(() => apiPost<History & { kept: string[] }>(`${base}/${revision}/restore`, { author, sections: chosen }));
    if (r) { setKept(r.kept); setRestoring(null); setComparison(null); onRestored(); }
  };

  return (
    <div className="max-w-4xl space-y-6">
      <p className="text-sm text-ink-muted">
        Each revision is a complete record of this model's engineering data: sizes, parts and allowed materials, part numbers,
        constructions, impeller and volute combinations, miscellaneous items and performance curves. Record a revision when a
        change is finished, with your name and the reason. Issuing a quote records one automatically, so the quote can always
        be traced to the data it was built on.
      </p>
      {error && <p className="text-sm text-bad" role="alert">{error}</p>}
      {kept && kept.length > 0 && (
        <div className="border border-warn-line bg-warn-soft rounded p-3 text-sm text-warn" role="status">
          Restored, with these exceptions:
          <ul className="list-disc pl-5 mt-1 text-xs text-warn">{kept.map((k, i) => <li key={i}>{k}</li>)}</ul>
        </div>
      )}

      <section className="border border-line rounded-lg bg-white p-4">
        <h3 className="text-sm font-semibold text-ink mb-1">
          {!last ? 'Nothing recorded yet' : pending === 0 ? `Up to date with revision ${last.revision}` : `${pending} change${pending === 1 ? '' : 's'} since revision ${last.revision}`}
        </h3>
        {!last && <p className="text-xs text-ink-muted mb-3">Record the data as it stands now as revision 0, the baseline that later changes are compared with.</p>}
        {last && pending > 0 && <div className="mb-4"><GroupedChanges changes={history.unrecorded} sections={history.sections} /></div>}
        {(!last || pending > 0) && (
          <form onSubmit={record} className="grid gap-3 items-end grid-cols-1 sm:grid-cols-[12rem_1fr_auto]">
            {signedIn
              ? <p className="text-xs text-ink-muted pb-2">Recorded as <span className="text-ink-soft">{signedIn.name}</span></p>
              : <label className={label}>Your name
                <input value={author} onChange={e => setAuthor(e.target.value)} maxLength={100} className={field} />
              </label>}
            <label className={label}>Reason for the change
              <input value={reason} onChange={e => setReason(e.target.value)} maxLength={500} placeholder={last ? 'e.g. New impeller pattern released' : 'e.g. Baseline'} className={field} />
            </label>
            <button type="submit" disabled={busy || !canRecord} className="px-4 py-1.5 text-sm font-medium rounded bg-brand hover:bg-brand-dark text-white disabled:opacity-40">
              Record revision {next}
            </button>
          </form>
        )}
      </section>

      <section>
        <h3 className="text-sm font-semibold text-ink mb-2">Revisions</h3>
        {history.revisions.length === 0 ? <p className="text-sm text-ink-muted">No revisions yet.</p> : (
          <ul className="border border-line rounded-lg bg-white divide-y divide-line">
            {[...history.revisions].reverse().map(r => (
              <li key={r.revision} className="p-3">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="text-sm font-medium text-ink">Revision {r.revision}</span>
                  <span className="text-xs text-ink-muted">{when(r.created_at)}</span>
                  <span className="text-xs text-ink-soft">{r.author}</span>
                  {r.changes !== null && <span className="text-xs text-ink-muted">{r.changes} change{r.changes === 1 ? '' : 's'}</span>}
                  <span className="ml-auto flex flex-wrap gap-x-3 text-xs">
                    {r.revision > 0 && <button onClick={() => compare(r.revision - 1, r.revision)} className="text-ink-muted hover:text-ink-soft underline">What changed</button>}
                    {(r.revision !== last!.revision || pending > 0) && <button onClick={() => compare(r.revision, 'live')} className="text-ink-muted hover:text-ink-soft underline">Compare with current</button>}
                    {(r.revision !== last!.revision || pending > 0) && (
                      <button onClick={() => { setRestoring(restoring === r.revision ? null : r.revision); setChosen(history.sections.map(s => s.key)); }} className="text-ink-muted hover:text-ink-soft underline">
                        Restore
                      </button>
                    )}
                  </span>
                </div>
                <p className="text-sm text-ink-soft mt-1">{r.reason}</p>
                {restoring === r.revision && (
                  <div className="mt-3 border border-line rounded bg-ground/40 p-3">
                    <p className="text-xs text-ink-muted mb-2">Choose what to put back to revision {r.revision}. Parts, combinations and constructions that configured pumps use are never deleted.</p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 mb-3">
                      {history.sections.map(s => (
                        <label key={s.key} className="flex items-center gap-1.5 text-xs text-ink-soft">
                          <input type="checkbox" checked={chosen.includes(s.key)} className="rounded border-line-strong bg-white"
                            onChange={e => setChosen(e.target.checked ? [...chosen, s.key] : chosen.filter(k => k !== s.key))} />
                          {s.label}
                        </label>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-end gap-3">
                      {!signedIn && <label className={`${label} w-48`}>Your name
                        <input value={author} onChange={e => setAuthor(e.target.value)} maxLength={100} className={field} />
                      </label>}
                      <button onClick={() => restore(r.revision)} disabled={busy || chosen.length === 0 || author.trim() === ''}
                        className="px-3 py-1.5 text-sm font-medium rounded bg-warn hover:bg-warn/90 text-white disabled:opacity-40">
                        Restore revision {r.revision}
                      </button>
                      <button onClick={() => setRestoring(null)} className="text-xs text-ink-muted hover:text-ink-soft">Cancel</button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {comparison && (
        <section className="border border-line rounded-lg bg-white p-4" id="model-compare">
          <div className="flex flex-wrap items-baseline gap-x-3 mb-3">
            <h3 className="text-sm font-semibold text-ink">{comparison.from} to {comparison.to.toLowerCase()}</h3>
            <span className="text-xs text-ink-muted">{comparison.changes.length} difference{comparison.changes.length === 1 ? '' : 's'}</span>
            <button onClick={() => setComparison(null)} className="ml-auto text-xs text-ink-muted hover:text-ink-soft">Close</button>
          </div>
          <GroupedChanges changes={comparison.changes} sections={history.sections} />
        </section>
      )}
    </div>
  );
}
