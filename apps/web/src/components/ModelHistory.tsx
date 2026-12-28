import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../lib/auth';
import { apiGet, apiPost } from '../lib/api';
import { confirmDialog } from './ConfirmDialog';
import { ROW_ACTION } from './catalog/fields';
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
const field = 'field';
const label = 'block min-w-0 text-xs font-medium text-ink-soft [&>input]:mt-1 [&>input]:font-normal';
const when = (d: string) => new Date(d).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function GroupedChanges({ changes, sections }: { changes: ModelChange[]; sections: History['sections'] }) {
  if (changes.length === 0) return <p className="text-sm text-ink-muted">No differences.</p>;
  return (
    <div className="space-y-3">
      {sections.filter(s => changes.some(c => c.section === s.key)).map(s => (
        <div key={s.key}>
          <h4 className="mb-1 text-sm font-semibold text-ink">{s.label}</h4>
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
    <div className="max-w-4xl space-y-8">
      {error && <p className="text-sm text-bad" role="alert">{error}</p>}
      {kept && kept.length > 0 && (
        <div className="rounded bg-warn-soft px-4 py-3 text-sm text-warn" role="status">
          Restored, with these exceptions:
          <ul className="list-disc pl-5 mt-1 text-xs text-warn">{kept.map((k, i) => <li key={i}>{k}</li>)}</ul>
        </div>
      )}

      <section className="card p-4 sm:p-5">
        <h2 className="text-lg font-semibold text-ink">
          {!last ? 'Nothing recorded yet' : pending === 0 ? `Up to date with revision ${last.revision}` : `${pending} change${pending === 1 ? '' : 's'} since revision ${last.revision}`}
        </h2>
        {!last && <p className="mb-4 mt-0.5 max-w-2xl text-sm text-ink-soft">Record the data as it stands now as revision 0, the baseline that later changes are compared with.</p>}
        {last && pending > 0 && <div className="mb-5 mt-3"><GroupedChanges changes={history.unrecorded} sections={history.sections} /></div>}
        {(!last || pending > 0) && (
          <form onSubmit={record} className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[12rem_1fr_auto]">
            {signedIn
              ? <p className="pb-2 text-sm text-ink-soft">Recorded as <span className="text-ink-soft">{signedIn.name}</span></p>
              : <label className={label}>Your name
                <input value={author} onChange={e => setAuthor(e.target.value)} maxLength={100} className={field} />
              </label>}
            <label className={label}>Reason for the change
              <input value={reason} onChange={e => setReason(e.target.value)} maxLength={500} placeholder={last ? 'e.g. New impeller pattern released' : 'e.g. Baseline'} className={field} />
            </label>
            <button type="submit" disabled={busy || !canRecord} className="btn btn-primary">
              Record revision {next}
            </button>
          </form>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold text-ink">Revisions</h2>
        <p className="mb-3 mt-0.5 max-w-3xl text-sm text-ink-soft">
          Each one is a complete record of this model's engineering data. Record one when a change is finished. Issuing a quote records
          one automatically, so a quote can always be traced to the data it was built on.
        </p>
        {history.revisions.length === 0 ? <p className="text-sm text-ink-muted">No revisions yet.</p> : (
          <ul className="card divide-y divide-line">
            {[...history.revisions].reverse().map(r => (
              <li key={r.revision} className="px-4 py-3">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="text-sm font-medium text-ink">Revision {r.revision}</span>
                  <span className="text-sm text-ink-soft">
                    {when(r.created_at)}, {r.author}{r.changes !== null && `, ${r.changes} change${r.changes === 1 ? '' : 's'}`}
                  </span>
                  <span className="flex flex-wrap gap-x-5 sm:ml-auto">
                    {r.revision > 0 && <button onClick={() => compare(r.revision - 1, r.revision)} className={ROW_ACTION}>What changed</button>}
                    {(r.revision !== last!.revision || pending > 0) && <button onClick={() => compare(r.revision, 'live')} className={ROW_ACTION}>Compare with current</button>}
                    {(r.revision !== last!.revision || pending > 0) && (
                      <button onClick={() => { setRestoring(restoring === r.revision ? null : r.revision); setChosen(history.sections.map(s => s.key)); }} className={ROW_ACTION}>
                        Restore
                      </button>
                    )}
                  </span>
                </div>
                <p className="mt-0.5 text-sm text-ink">{r.reason}</p>
                {restoring === r.revision && (
                  <div className="mt-3 rounded bg-ground p-4">
                    <p className="mb-2 text-sm text-ink-soft">Choose what to put back to revision {r.revision}. Parts, combinations and constructions that configured pumps use are never deleted.</p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 mb-3">
                      {history.sections.map(s => (
                        <label key={s.key} className="flex items-center gap-2 text-sm text-ink">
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
                        className="btn btn-primary">
                        Restore revision {r.revision}
                      </button>
                      <button onClick={() => setRestoring(null)} className="btn">Cancel</button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {comparison && (
        <section className="card p-4 sm:p-5" id="model-compare">
          <div className="flex flex-wrap items-baseline gap-x-3 mb-3">
            <h2 className="text-lg font-semibold text-ink">{comparison.from} to {comparison.to.toLowerCase()}</h2>
            <span className="text-sm text-ink-muted">{comparison.changes.length} difference{comparison.changes.length === 1 ? '' : 's'}</span>
            <button onClick={() => setComparison(null)} className="link ml-auto text-sm">Close</button>
          </div>
          <GroupedChanges changes={comparison.changes} sections={history.sections} />
        </section>
      )}
    </div>
  );
}
