import { useEffect, useState } from 'react';
import { apiDelete, apiGet, apiPost, apiPut } from '../lib/api';
import { safeHref } from '../lib/safeUrl';
import { confirmDialog } from './ConfirmDialog';

// Drawings, CAD models and other documents linked to a part (part number), an
// impeller or a volute. One editor for every owner: <DocumentLinks ownerKind ownerId />.
// A link has a number, a title, a revision and optionally a web address.

export type DocumentOwnerKind = 'part' | 'impeller' | 'volute';

export interface DocumentRow {
  id: string;
  kind: 'drawing' | 'cad' | 'other';
  number: string | null;
  title: string | null;
  url: string | null;
  revision: string | null;
}

interface DocumentList { owner_kind: string; owner_id: string; documents: DocumentRow[] }

export const DOCUMENT_KIND_LABELS: Record<DocumentRow['kind'], string> = { drawing: 'Drawing', cad: 'CAD model', other: 'Other' };

/** "DWG-10234 rev B" as a link when the document has an address. Used in read-only lists such as the BOM. */
export function DocumentRef({ doc, className = '' }: { doc: DocumentRow; className?: string }) {
  const text = `${doc.number || doc.title || DOCUMENT_KIND_LABELS[doc.kind]}${doc.revision ? ` rev ${doc.revision}` : ''}`;
  const title = [DOCUMENT_KIND_LABELS[doc.kind], doc.title].filter(Boolean).join(': ');
  return doc.url
    ? <a href={safeHref(doc.url)} target="_blank" rel="noopener noreferrer" title={title} className={`underline ${className}`}>{text}</a>
    : <span title={title} className={className}>{text}</span>;
}

const field = 'bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-200 w-full';
const label = 'flex flex-col gap-0.5 text-[11px] text-zinc-500 min-w-0';
const grid = 'grid gap-x-3 gap-y-2 items-end grid-cols-2 md:grid-cols-[7rem_minmax(0,1fr)_minmax(0,1.2fr)_4.5rem_minmax(0,1.6fr)_auto]';

export function DocumentLinks({
  ownerKind, ownerId, sharedNote, onCount,
}: {
  ownerKind: DocumentOwnerKind;
  ownerId: string;
  /** Shown when the documents belong to a record other models also use */
  sharedNote?: string;
  onCount?: (count: number) => void;
}) {
  const query = `?ownerKind=${ownerKind}&ownerId=${ownerId}`;
  const [docs, setDocs] = useState<DocumentRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState({ kind: 'drawing', number: '', title: '', revision: '', url: '' });

  const show = (r: DocumentList) => { setDocs(r.documents); onCount?.(r.documents.length); };
  useEffect(() => {
    setDocs(null);
    apiGet<DocumentList>(`/api/documents${query}`).then(show).catch((e: Error) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const run = async (action: () => Promise<DocumentList>) => {
    setBusy(true);
    setError(null);
    try {
      show(await action());
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  // Save a field when the user leaves it, only if it changed
  const saveOnBlur = (d: DocumentRow, key: 'number' | 'title' | 'revision' | 'url') =>
    (e: React.FocusEvent<HTMLInputElement>) => {
      const next = e.target.value.trim();
      const input = e.target;
      if (next !== (d[key] ?? '')) run(() => apiPut<DocumentList>(`/api/documents/${d.id}`, { [key]: next || null })).then(ok => { if (!ok) input.value = d[key] ?? ''; });
    };
  const canAdd = draft.number.trim() !== '' || draft.title.trim() !== '' || draft.url.trim() !== '';
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAdd) return;
    const ok = await run(() => apiPost<DocumentList>(`/api/documents${query}`, {
      kind: draft.kind, number: draft.number || null, title: draft.title || null, revision: draft.revision || null, url: draft.url || null,
    }));
    if (ok) setDraft({ kind: draft.kind, number: '', title: '', revision: '', url: '' });
  };

  if (!docs) return <p className="text-xs text-zinc-500">{error ? `Could not load the documents: ${error}` : 'Loading documents...'}</p>;

  return (
    <div className="text-xs space-y-3">
      {sharedNote && <p className="text-zinc-500">{sharedNote}</p>}
      {docs.length === 0 && <p className="text-zinc-500">No drawings or documents yet.</p>}
      <ul className="space-y-2">
        {docs.map(d => (
          <li key={d.id} className={grid}>
            <label className={label}>Kind
              <select value={d.kind} disabled={busy} className={field} onChange={e => run(() => apiPut<DocumentList>(`/api/documents/${d.id}`, { kind: e.target.value }))}>
                {Object.entries(DOCUMENT_KIND_LABELS).map(([k, text]) => <option key={k} value={k}>{text}</option>)}
              </select>
            </label>
            <label className={label}>Number
              <input key={`n-${d.number}`} defaultValue={d.number ?? ''} maxLength={100} disabled={busy} onBlur={saveOnBlur(d, 'number')} className={`${field} font-mono`} />
            </label>
            <label className={label}>Title
              <input key={`t-${d.title}`} defaultValue={d.title ?? ''} maxLength={200} disabled={busy} onBlur={saveOnBlur(d, 'title')} className={field} />
            </label>
            <label className={label}>Rev
              <input key={`r-${d.revision}`} defaultValue={d.revision ?? ''} maxLength={10} disabled={busy} onBlur={saveOnBlur(d, 'revision')} className={`${field} font-mono`} />
            </label>
            <label className={label}>Link
              <input key={`u-${d.url}`} defaultValue={d.url ?? ''} maxLength={1000} disabled={busy} placeholder="https://" onBlur={saveOnBlur(d, 'url')} className={field} />
            </label>
            <div className="col-span-2 md:col-span-1 flex gap-1">
              {d.url
                ? <a href={safeHref(d.url)} target="_blank" rel="noopener noreferrer" className="px-2 py-1 bg-zinc-800 rounded text-blue-300 hover:text-blue-200">Open</a>
                : <span className="px-2 py-1 text-zinc-600">No link</span>}
              <button disabled={busy} className="px-2 py-1 bg-zinc-800 rounded text-red-400 hover:text-red-300 disabled:opacity-40"
                onClick={async () => {
                  if (await confirmDialog(`Remove ${d.number || d.title || 'this document'} from the list? The file itself is not touched.`, 'Remove')) {
                    run(() => apiDelete(`/api/documents/${d.id}`) as unknown as Promise<DocumentList>);
                  }
                }}>
                Remove
              </button>
            </div>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className={grid}>
        <label className={label}>Add: kind
          <select value={draft.kind} onChange={e => setDraft({ ...draft, kind: e.target.value })} className={field}>
            {Object.entries(DOCUMENT_KIND_LABELS).map(([k, text]) => <option key={k} value={k}>{text}</option>)}
          </select>
        </label>
        <label className={label}>Number
          <input value={draft.number} onChange={e => setDraft({ ...draft, number: e.target.value })} maxLength={100} placeholder="e.g. DWG-10234" className={`${field} font-mono`} />
        </label>
        <label className={label}>Title
          <input value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} maxLength={200} className={field} />
        </label>
        <label className={label}>Rev
          <input value={draft.revision} onChange={e => setDraft({ ...draft, revision: e.target.value })} maxLength={10} className={`${field} font-mono`} />
        </label>
        <label className={label}>Link
          <input value={draft.url} onChange={e => setDraft({ ...draft, url: e.target.value })} maxLength={1000} placeholder="https://" className={field} />
        </label>
        <button type="submit" disabled={busy || !canAdd} className="col-span-2 md:col-span-1 px-3 py-1.5 text-xs font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40">Add</button>
      </form>
      {error && <p className="text-amber-300" role="alert">{error}</p>}
      <p className="text-zinc-600">The link is the web address of the file in your document system or shared drive. Files are not uploaded here.</p>
    </div>
  );
}
