import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { apiGet, apiPost } from '../lib/api';
import { useAuth } from '../lib/auth';
import { count, humanize } from '../lib/labels';
import { checkSummary, checkText, isBlock, type CheckMessage } from '../lib/pumpChecks';
import { useUnits } from '../lib/units';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { defaultPair, versionCells, type VersionRow } from '../lib/versionText';
import type { ValidationResult } from '../stores/configurationStore';
import { Loading } from '../components/Loading';
import { PumpPageTabs } from '../components/PumpPageTabs';

// The saved versions of one pump: save the pump as it is, pick any two versions (or
// one and the pump as it is now) and read what changed, grouped, without the fields
// that stayed the same unless asked for.

interface Version {
  version: number;
  source: 'manual' | 'created' | 'quote';
  author: string | null;
  note: string | null;
  created_at: string;
  changes: number | null;
  quotes: { id: string; number: string; revision: number }[];
}
interface History { versions: Version[]; unsaved: number | null }
interface CheckRow { change: 'new' | 'resolved' | 'changed' | 'same'; before: CheckMessage | null; after: CheckMessage | null }
interface Side { label: string; checks: ValidationResult['summary'] }
interface Comparison {
  from: Side; to: Side;
  sections: { key: string; label: string }[];
  rows: VersionRow[];
  checks: CheckRow[];
  changes: number;
}

const card = 'rounded-lg border border-zinc-800 bg-zinc-900 p-4';
const field = 'w-full rounded border border-zinc-700 bg-zinc-800 px-2 py-1.5 text-sm text-zinc-100';
const fieldLabel = 'flex min-w-0 flex-col gap-1 text-xs text-zinc-400';
const heading = 'text-sm font-semibold text-zinc-100';
const link = 'text-zinc-300 underline hover:text-zinc-100';

const when = (d: string) => new Date(d).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Why a version exists: the note typed with it, else what saved it. */
const reason = (v: Version) => (v.source === 'quote' && v.quotes.length > 0 ? null : v.note) ?? (v.source === 'created' ? 'As first picked' : null);

export function VersionsPage() {
  const { projectId, configId } = useParams<{ projectId: string; configId: string }>();
  const [params, setParams] = useSearchParams();
  const canEdit = useAuth().can('projects');
  const base = `/api/configurations/${configId}/versions`;
  const [history, setHistory] = useState<History | null>(null);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [all, setAll] = useState(false);
  useDocumentTitle('Versions');

  useEffect(() => {
    let stale = false;
    setHistory(null);
    setError(null);
    apiGet<History>(base).then(h => { if (!stale) setHistory(h); }).catch((e: Error) => { if (!stale) setError(e.message); });
    return () => { stale = true; };
  }, [base]);

  const suggested = history && defaultPair(history.versions.map(v => v.version), history.unsaved);
  const from = params.get('from') ?? suggested?.from ?? null;
  const to = params.get('to') ?? suggested?.to ?? null;
  const pick = (f: string, t: string) => setParams({ from: f, to: t }, { replace: true });
  const compareBox = useRef<HTMLElement>(null);
  /** From the list below the comparison: bring the comparison into view. */
  const open = (f: string, t: string) => { pick(f, t); compareBox.current?.scrollIntoView({ block: 'start' }); };

  useEffect(() => {
    if (!history || !from || !to) { setComparison(null); return; }
    let stale = false;
    setCompareError(null);
    apiGet<Comparison>(`${base}/compare?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)
      .then(c => { if (!stale) setComparison(c); })
      .catch((e: Error) => { if (!stale) { setComparison(null); setCompareError(e.message); } });
    return () => { stale = true; };
  }, [base, history, from, to]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      setHistory(await apiPost<History>(base, { note }));
      setNote('');
      // Back to the suggested pair, which now ends at the version just saved
      setParams({}, { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const versions = history?.versions ?? [];
  const last = versions[versions.length - 1];
  const option = (v: Version) => [`Version ${v.version}`, when(v.created_at), v.note ?? reason(v)].filter(Boolean).join(', ');

  return (
    <div>
      <PumpPageTabs projectId={projectId!} configId={configId!} active="versions" />
      <h1 className="text-lg font-semibold text-zinc-100">Versions of this pump</h1>
      <p className="mb-4 mt-1 max-w-2xl text-sm text-zinc-400">
        A version keeps the whole pump as it was. One is saved when the pump is first picked and each time a quote with it is
        issued, and you can save one whenever you want to compare with it later.
      </p>

      {error && <p role="alert" className="mb-4 text-sm text-red-400">{error}</p>}
      {!history ? !error && <Loading>Loading versions...</Loading> : (
        <div className="max-w-4xl space-y-6">
          <section className={card}>
            <h2 className={heading} data-testid="version-state">
              {!last ? 'No version saved yet'
                : history.unsaved === 0 ? `Nothing has changed since version ${last.version}`
                : `${count(history.unsaved ?? 0, 'change')} since version ${last.version}`}
            </h2>
            {!last && <p className="mt-1 text-sm text-zinc-400">This pump was made before versions were kept. Save one now, and later changes can be compared with it.</p>}
            {canEdit && (!last || history.unsaved !== 0) && (
              <form onSubmit={save} className="mt-3 flex flex-wrap items-end gap-3">
                <label className={`${fieldLabel} flex-1 basis-56`}>Note (optional)
                  <input value={note} onChange={e => setNote(e.target.value)} maxLength={300} placeholder="e.g. Before changing to stainless" className={field} />
                </label>
                <button type="submit" disabled={saving} className="rounded bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-40">
                  Save version {(last?.version ?? 0) + 1}
                </button>
              </form>
            )}
          </section>

          {last && (
            <section ref={compareBox} className={`${card} scroll-mt-4`} aria-label="Compare versions">
              <h2 className={heading}>Compare</h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className={fieldLabel}>From
                  <select aria-label="Compare from" value={from ?? ''} onChange={e => pick(e.target.value, to ?? 'live')} className={field}>
                    {!from && <option value="">Choose a version</option>}
                    {versions.map(v => <option key={v.version} value={v.version}>{option(v)}</option>)}
                    <option value="live">The pump as it is now</option>
                  </select>
                </label>
                <label className={fieldLabel}>To
                  <select aria-label="Compare to" value={to ?? ''} onChange={e => pick(from ?? String(last.version), e.target.value)} className={field}>
                    {!to && <option value="">Choose a version</option>}
                    {versions.map(v => <option key={v.version} value={v.version}>{option(v)}</option>)}
                    <option value="live">The pump as it is now</option>
                  </select>
                </label>
              </div>
              {compareError && <p role="alert" className="mt-3 text-sm text-red-400">{compareError}</p>}
              {comparison && <Changes comparison={comparison} all={all} onAll={setAll} />}
            </section>
          )}

          {last && (
            <section>
              <h2 className={`${heading} mb-2`}>Saved versions</h2>
              <ul className="divide-y divide-zinc-800 rounded-lg border border-zinc-800 bg-zinc-900">
                {[...versions].reverse().map(v => (
                  <li key={v.version} className="p-3">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span className="text-sm font-medium text-zinc-100">Version {v.version}</span>
                      <span className="text-xs text-zinc-400">{when(v.created_at)}{v.author ? `, ${v.author}` : ''}</span>
                      <span className="flex flex-wrap gap-x-3 text-xs sm:ml-auto">
                        {v.version > 1 && (
                          <button type="button" onClick={() => open(String(v.version - 1), String(v.version))} className={link}>
                            {count(v.changes ?? 0, 'change')} from version {v.version - 1}
                          </button>
                        )}
                        <button type="button" onClick={() => open(String(v.version), 'live')} className={link}>Compare with now</button>
                      </span>
                    </div>
                    {reason(v) && <p className="mt-1 break-words text-sm text-zinc-300">{reason(v)}</p>}
                    {v.quotes.length > 0 && (
                      <p className="mt-1 text-xs text-zinc-400">
                        Offered on {v.quotes.map((q, i) => (
                          <span key={`${q.id}-${q.revision}`}>{i > 0 && ', '}<Link to={`/quotes/${q.id}?rev=${q.revision}`} className={link}>{q.number} revision {q.revision}</Link></span>
                        ))}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-zinc-500">Prices, life cycle cost and test results are not part of a version. Compare prices between the revisions of a quote.</p>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

const CHANGE_WORDS: Record<CheckRow['change'], string> = { new: 'New', changed: 'Changed', resolved: 'Resolved', same: 'Unchanged' };

function Changes({ comparison: c, all, onAll }: { comparison: Comparison; all: boolean; onAll: (v: boolean) => void }) {
  const u = useUnits();
  const same = c.rows.filter(r => !r.changed).length + c.checks.filter(r => r.change === 'same').length;
  const checks = c.checks.filter(r => all || r.change !== 'same');
  return (
    <div className="mt-4" data-testid="version-changes">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-sm text-zinc-100" aria-live="polite">
          {c.changes === 0 ? `No differences between ${c.from.label.toLowerCase()} and ${c.to.label.toLowerCase()}` : `${count(c.changes, 'change')} from ${c.from.label.toLowerCase()} to ${c.to.label.toLowerCase()}`}
        </p>
        <label className="flex items-center gap-2 text-xs text-zinc-300">
          <input type="checkbox" checked={all} onChange={e => onAll(e.target.checked)} />
          Show {same} unchanged
        </label>
      </div>
      {c.sections.map(s => {
        const rows = c.rows.filter(r => r.section === s.key && (all || r.changed));
        return rows.length > 0 && (
          <div key={s.key} className="mt-4">
            <h3 className="mb-1 text-sm font-medium text-zinc-300">{s.label}</h3>
            <table role="table" aria-label={s.label} className="stack-table w-full table-fixed text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-800 text-xs text-zinc-500">
                  <th scope="col" className="w-1/3 py-1 pr-3 font-medium">{s.key === 'materials' ? 'Component' : 'Field'}</th>
                  <th scope="col" className="py-1 pr-3 font-medium">{c.from.label}</th>
                  <th scope="col" className="py-1 font-medium">{c.to.label}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const [before, after] = versionCells(r, u);
                  return (
                    <tr key={i} className="border-b border-zinc-800/60 align-top">
                      <td className="py-1.5 pr-3 text-zinc-300">{r.where ? <>{r.where}{r.what !== 'Material' && <span className="text-zinc-400">, {r.what}</span>}</> : r.what}</td>
                      <td data-label={c.from.label} className="break-words py-1.5 pr-3 text-zinc-400">{before}</td>
                      <td data-label={c.to.label} className={`break-words py-1.5 ${r.changed ? 'font-medium text-zinc-100' : 'text-zinc-400'}`}>{after}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
      })}
      {(checks.length > 0 || c.changes > 0) && (
        <div className="mt-4">
          <h3 className="mb-1 text-sm font-medium text-zinc-300">Checks</h3>
          <p className="text-sm text-zinc-400">
            {c.from.label}: {checkSummary(c.from.checks).text}. {c.to.label}: {checkSummary(c.to.checks).text}.
          </p>
          <ul aria-label="Checks" className="mt-1 divide-y divide-zinc-800/60">
            {checks.map((r, i) => {
              const m = (r.after ?? r.before)!;
              const tier = (x: CheckMessage) => (isBlock(x) ? 'Problem' : humanize(x.tier));
              return (
                <li key={i} className="grid gap-x-3 py-1.5 text-sm sm:grid-cols-[6rem_minmax(0,1fr)]">
                  <span className={r.change === 'new' && isBlock(m) ? 'text-red-400' : r.change === 'resolved' ? 'text-green-400' : 'text-zinc-400'}>{CHANGE_WORDS[r.change]}</span>
                  <span className={`break-words ${r.change === 'same' ? 'text-zinc-400' : 'text-zinc-100'}`}>
                    {tier(m)}: {checkText(m, u)}
                    {r.change === 'changed' && <span className="block text-zinc-400">Was {tier(r.before!).toLowerCase()}: {checkText(r.before!, u)}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
