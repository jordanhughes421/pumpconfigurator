import { useEffect, useState } from 'react';
import { apiGet, apiPost, apiPut } from '../lib/api';
import { useUnsavedChanges } from '../lib/unsavedChanges';
import { Pick, ROW_DELETE } from './catalog/fields';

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

const inputClass = 'field w-auto py-1.5';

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

  if (!segments) return <p className="text-sm text-ink-muted">{problem ? `Could not load the pattern: ${problem}` : 'Loading...'}</p>;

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
    <div>
      <h2 className="text-lg font-semibold text-ink">Part number pattern</h2>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-soft">
        New part numbers are built from these segments, in order. A new pattern never renumbers parts that already have a
        number, and a number typed in by hand always wins.
        {!saved && ' This is the starting pattern; it has not been changed yet.'}
      </p>

      <div className="grid grid-cols-1 items-start gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div>
          <p className="field-label">Start from</p>
          <div className="mb-5 flex flex-wrap gap-2">
            {PRESETS.map(p => (
              <Pick key={p.label} on={sameSegments(segments, p.segments)} onClick={() => change(p.segments.map(seg => ({ ...seg })))}>{p.label}</Pick>
            ))}
          </div>

          <ol className="card mb-4 divide-y divide-line">
            {segments.map((seg, i) => (
              <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 text-sm">
                <span className="w-4 text-ink-muted">{i + 1}</span>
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
                  <input value={seg.value ?? ''} maxLength={20} aria-label="Fixed text" onChange={e => update(i, { value: e.target.value })} className="field w-28 py-1.5" />
                )}
                {(seg.type === 'sequence' || seg.type === 'item') && (
                  <label className="flex items-center gap-2 text-ink-soft">
                    Digits
                    <input
                      type="number" min={1} max={10}
                      value={seg.length ?? (seg.type === 'sequence' ? 6 : 4)}
                      onChange={e => update(i, { length: Number(e.target.value) })}
                      className="field w-16 py-1.5"
                    />
                  </label>
                )}
                <div className="ml-auto flex items-center gap-1">
                  <button onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up" className="rounded px-2.5 py-1.5 text-ink-soft hover:bg-tone disabled:opacity-30">&uarr;</button>
                  <button onClick={() => move(i, 1)} disabled={i === segments.length - 1} aria-label="Move down" className="rounded px-2.5 py-1.5 text-ink-soft hover:bg-tone disabled:opacity-30">&darr;</button>
                  <button onClick={() => change(segments.filter((_, j) => j !== i))} disabled={segments.length === 1} className={`${ROW_DELETE} pl-2 disabled:opacity-30`}>Remove</button>
                </div>
                <p className="basis-full pl-7 text-xs text-ink-muted">{SEGMENT_HELP[seg.type]}</p>
              </li>
            ))}
          </ol>

          <div className="mb-6 flex flex-wrap items-end gap-x-6 gap-y-4">
            <label>
              <span className="field-label">Add a segment</span>
              <select value="" disabled={segments.length >= 8} onChange={e => add(e.target.value as SegmentType)} className="field w-52">
                <option value="">Choose...</option>
                {(Object.keys(SEGMENT_LABELS) as SegmentType[]).map(t => (
                  <option key={t} value={t} disabled={t === 'sequence' && hasSequence}>{SEGMENT_LABELS[t]}</option>
                ))}
              </select>
            </label>
            <label>
              <span className="field-label">Between segments</span>
              <select value={separator} onChange={e => { setSeparator(e.target.value); setDirty(true); setSavedNote(false); }} className="field w-40">
                {SEPARATORS.map(([v, label]) => <option key={label} value={v}>{label}</option>)}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button onClick={save} disabled={saving || !dirty || !!problem} className="btn btn-primary">
              {saving ? 'Saving...' : 'Save pattern'}
            </button>
            {savedNote && <span className="text-sm text-ok" role="status">Saved. New part numbers will use this pattern.</span>}
          </div>
        </div>

        <div className="lg:border-l lg:border-line lg:pl-8">
          <h3 className="mb-2 text-base font-semibold text-ink">Preview</h3>
        {problem && <p className="text-sm text-warn" role="alert">{problem}</p>}
        {!problem && preview && preview.model === null && (
          <p className="text-sm text-ink-muted">Build a model's parts list to see sample numbers here.</p>
        )}
        {!problem && preview && preview.model && (
          <>
            <p className="mb-2 text-sm text-ink-soft">
              First {preview.samples.length} of {preview.total} numbers for model <span className="tabular-nums text-ink-soft">{preview.model.model_code}</span>
            </p>
            <ul className="divide-y divide-line border-y border-line">
              {preview.samples.map(s => (
                <li key={s.part} className="flex flex-wrap justify-between gap-x-3 py-1.5 text-sm">
                  <span className="text-ink-soft">{s.part}</span>
                  <span className="font-medium text-ink">{s.number}</span>
                </li>
              ))}
            </ul>
            {preview.duplicates.length > 0 && (
              <p className="text-sm text-warn mt-2" role="alert">
                {preview.duplicates.length} number{preview.duplicates.length === 1 ? ' repeats' : 's repeat'} within this model, e.g. {preview.duplicates[0]}.
                Give the part types or materials different codes, or add a running number.
              </p>
            )}
            {preview.repeats_across_models && (
              <p className="mt-3 text-sm text-ink-soft">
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
      </div>
    </div>
  );
}
