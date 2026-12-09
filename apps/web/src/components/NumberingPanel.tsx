import { useEffect, useState } from 'react';
import { apiGet, apiPost, apiPut } from '../lib/api';
import { useUnsavedChanges } from '../lib/unsavedChanges';

// Catalog > Part numbers: the pattern that part numbers are generated from.

type SegmentType = 'model' | 'hi_type' | 'item' | 'material' | 'sequence' | 'text';
interface Segment { type: SegmentType; value?: string; length?: number }

interface SchemesResponse {
  default: { segments: Segment[]; separator: string; saved: boolean; next_sequence: number };
}

interface Preview {
  model: { id: string; model_code: string } | null;
  samples: { part: string; number: string }[];
  total: number;
  duplicates: string[];
  repeats_across_models: boolean;
  in_use_elsewhere: number;
}

// Ready patterns to start from; every segment can still be changed afterwards
const PRESETS: { label: string; segments: Segment[] }[] = [
  { label: 'Model, item, material', segments: [{ type: 'model' }, { type: 'item', length: 4 }, { type: 'material' }] },
  { label: 'Pump type, item, material', segments: [{ type: 'hi_type' }, { type: 'item', length: 4 }, { type: 'material' }] },
  { label: 'Pump type, item, material, running number', segments: [{ type: 'hi_type' }, { type: 'item', length: 4 }, { type: 'material' }, { type: 'sequence', length: 3 }] },
];
const sameSegments = (a: Segment[], b: Segment[]) =>
  a.length === b.length && a.every((s, i) => s.type === b[i].type && (s.type !== 'text' || s.value === b[i].value));

const SEGMENT_LABELS: Record<SegmentType, string> = {
  model: 'Model code',
  hi_type: 'Pump type',
  item: 'Item code',
  material: 'Material code',
  sequence: 'Running number',
  text: 'Fixed text',
};

const SEGMENT_HELP: Record<SegmentType, string> = {
  model: 'The model code, e.g. BB1-8X6-17',
  hi_type: 'The pump type, e.g. BB1',
  item: 'The item code of the part type, or its position in the parts list',
  material: 'The short code of the material, or its material code',
  sequence: 'Counts up by one for every new part',
  text: 'The same characters on every number',
};

const SEPARATORS: [string, string][] = [['-', 'Dash'], ['.', 'Dot'], ['/', 'Slash'], ['_', 'Underscore'], [' ', 'Space'], ['', 'None']];

const inputClass = 'bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-200';

export function NumberingPanel() {
  const [segments, setSegments] = useState<Segment[] | null>(null);
  const [separator, setSeparator] = useState('-');
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);
  useUnsavedChanges(dirty);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNote, setSavedNote] = useState(false);

  useEffect(() => {
    apiGet<SchemesResponse>('/api/numbering/schemes').then(r => {
      setSegments(r.default.segments);
      setSeparator(r.default.separator);
      setSaved(r.default.saved);
    }).catch((e: Error) => setProblem(e.message));
  }, []);

  // Live preview: the server checks the pattern and returns sample numbers
  useEffect(() => {
    if (!segments) return;
    let stale = false;
    const timer = setTimeout(() => {
      apiPost<Preview>('/api/numbering/preview', { segments, separator })
        .then(p => { if (!stale) { setPreview(p); setProblem(null); } })
        .catch((e: Error) => { if (!stale) { setPreview(null); setProblem(e.message); } });
    }, 250);
    return () => { stale = true; clearTimeout(timer); };
  }, [segments, separator]);

  if (!segments) return <p className="text-sm text-zinc-500">{problem ? `Could not load the pattern: ${problem}` : 'Loading...'}</p>;

  const change = (next: Segment[]) => { setSegments(next); setDirty(true); setSavedNote(false); };
  const update = (i: number, patch: Partial<Segment>) => change(segments.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= segments.length) return;
    const next = [...segments];
    [next[i], next[j]] = [next[j], next[i]];
    change(next);
  };
  const add = (type: SegmentType) =>
    change([...segments, type === 'text' ? { type, value: 'P' } : type === 'sequence' ? { type, length: 6 } : type === 'item' ? { type, length: 4 } : { type }]);

  const save = async () => {
    setSaving(true);
    try {
      await apiPut('/api/numbering/schemes/default', { segments, separator });
      setSaved(true);
      setDirty(false);
      setSavedNote(true);
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const hasSequence = segments.some(s => s.type === 'sequence');

  return (
    <div className="max-w-4xl">
      <h3 className="text-base font-semibold text-zinc-100 mb-1">Part number pattern</h3>
      <p className="text-sm text-zinc-500 mb-4">
        New part numbers are built from these segments, in order. Changing the pattern never renumbers parts
        that already have a number, and a number typed in by hand always takes precedence.
        {!saved && ' This is the starting pattern; it has not been changed yet.'}
      </p>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <span className="text-xs text-zinc-500">Start from:</span>
        {PRESETS.map(p => {
          const current = sameSegments(segments, p.segments);
          return (
            <button
              key={p.label}
              onClick={() => change(p.segments.map(seg => ({ ...seg })))}
              aria-pressed={current}
              className={`px-2 py-1 text-xs rounded border ${current ? 'border-blue-500 text-blue-300 bg-blue-950/40' : 'border-zinc-700 bg-zinc-800 text-zinc-300 hover:text-white'}`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      <ol className="space-y-2 mb-3">
        {segments.map((seg, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2 border border-zinc-800 rounded bg-zinc-900 p-2">
            <span className="text-xs text-zinc-600 w-4 text-right">{i + 1}</span>
            <select
              value={seg.type}
              aria-label={`Segment ${i + 1} type`}
              onChange={e => {
                const type = e.target.value as SegmentType;
                update(i, { type, value: type === 'text' ? 'P' : undefined, length: type === 'sequence' ? 6 : type === 'item' ? 4 : undefined });
              }}
              className={inputClass}
            >
              {(Object.keys(SEGMENT_LABELS) as SegmentType[]).map(t => (
                <option key={t} value={t} disabled={t === 'sequence' && hasSequence && seg.type !== 'sequence'}>{SEGMENT_LABELS[t]}</option>
              ))}
            </select>
            {seg.type === 'text' && (
              <input
                value={seg.value ?? ''}
                maxLength={20}
                aria-label="Fixed text"
                onChange={e => update(i, { value: e.target.value })}
                className={`${inputClass} w-28 font-mono`}
              />
            )}
            {(seg.type === 'sequence' || seg.type === 'item') && (
              <label className="flex items-center gap-1 text-xs text-zinc-500">
                Digits
                <input
                  type="number" min={1} max={10}
                  value={seg.length ?? (seg.type === 'sequence' ? 6 : 4)}
                  onChange={e => update(i, { length: Number(e.target.value) })}
                  className={`${inputClass} w-14`}
                />
              </label>
            )}
            <span className="text-xs text-zinc-500 flex-1 min-w-[10rem]">{SEGMENT_HELP[seg.type]}</span>
            <div className="flex gap-1 ml-auto">
              <button onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up" className="px-2 py-1 text-xs bg-zinc-800 rounded text-zinc-300 disabled:opacity-30">&uarr;</button>
              <button onClick={() => move(i, 1)} disabled={i === segments.length - 1} aria-label="Move down" className="px-2 py-1 text-xs bg-zinc-800 rounded text-zinc-300 disabled:opacity-30">&darr;</button>
              <button onClick={() => change(segments.filter((_, j) => j !== i))} disabled={segments.length === 1} className="px-2 py-1 text-xs bg-zinc-800 rounded text-red-400 disabled:opacity-30">Remove</button>
            </div>
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap items-center gap-2 mb-5">
        <span className="text-xs text-zinc-500">Add:</span>
        {(Object.keys(SEGMENT_LABELS) as SegmentType[]).map(t => (
          <button
            key={t}
            onClick={() => add(t)}
            disabled={segments.length >= 8 || (t === 'sequence' && hasSequence)}
            className="px-2 py-1 text-xs bg-zinc-800 rounded text-zinc-300 hover:text-white disabled:opacity-30"
          >
            {SEGMENT_LABELS[t]}
          </button>
        ))}
        <label className="flex items-center gap-2 text-xs text-zinc-500 sm:ml-auto">
          Between segments
          <select value={separator} onChange={e => { setSeparator(e.target.value); setDirty(true); setSavedNote(false); }} className={inputClass}>
            {SEPARATORS.map(([v, label]) => <option key={label} value={v}>{label}</option>)}
          </select>
        </label>
      </div>

      <div className="border border-zinc-800 rounded bg-zinc-900 p-3 mb-4">
        <div className="text-[11px] uppercase tracking-wider text-zinc-500 mb-2">Preview</div>
        {problem && <p className="text-sm text-amber-300" role="alert">{problem}</p>}
        {!problem && preview && preview.model === null && (
          <p className="text-sm text-zinc-500">Build a model's parts list to see sample numbers here.</p>
        )}
        {!problem && preview && preview.model && (
          <>
            <p className="text-xs text-zinc-500 mb-2">
              First {preview.samples.length} of {preview.total} numbers for model <span className="font-mono text-zinc-300">{preview.model.model_code}</span>
            </p>
            <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
              {preview.samples.map(s => (
                <li key={s.part} className="flex flex-wrap justify-between gap-x-3 text-xs">
                  <span className="text-zinc-500">{s.part}</span>
                  <span className="font-mono text-zinc-100">{s.number}</span>
                </li>
              ))}
            </ul>
            {preview.duplicates.length > 0 && (
              <p className="text-sm text-amber-300 mt-2" role="alert">
                {preview.duplicates.length} number{preview.duplicates.length === 1 ? ' repeats' : 's repeat'} within this model, e.g. {preview.duplicates[0]}.
                Give the part types or materials different codes, or add a running number.
              </p>
            )}
            {preview.repeats_across_models && (
              <p className="text-sm text-zinc-400 mt-2 border-t border-zinc-800 pt-2">
                Without the model code or a running number, the same part type and material gets the same number on
                every model of a pump type. That is what you want for a part those models share. When you number a
                model and a number is already in use on another model
                {preview.in_use_elsewhere > 0 ? ` (${preview.in_use_elsewhere} of these are)` : ''}, you are asked
                whether it is the same part, which is then shared, or a different part, which gets the number
                with {separator === '' || separator === ' ' ? '-' : separator}2 added.
              </p>
            )}
          </>
        )}
      </div>

      <div className="flex items-center gap-3">
        <button
          onClick={save}
          disabled={saving || !dirty || !!problem}
          className="px-4 py-2 text-sm font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40"
        >
          {saving ? 'Saving...' : 'Save pattern'}
        </button>
        {savedNote && <span className="text-xs text-green-400">Saved. New part numbers will use this pattern.</span>}
      </div>
    </div>
  );
}
