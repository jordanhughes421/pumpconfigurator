import { useEffect, useRef, useState } from 'react';
import { useUnits, type Quantity } from '../lib/units';

/**
 * Text state for a number field whose value is held in metric but typed and
 * shown in the selected unit system. Returns the text to show and a change
 * handler. In metric the value passes straight through; in US units the stored
 * metric value only changes when the person actually edits the field, so
 * opening and saving a form never drifts values through rounding.
 */
export function useUnitText(metric: string, q: Quantity, onMetric: (v: string) => void): [string, (t: string) => void] {
  const u = useUnits();
  const [text, setText] = useState(() => u.plain(metric, q));
  const lastEmitted = useRef(metric);

  // The stored value changed from outside (form reset, record loaded).
  useEffect(() => {
    if (metric !== lastEmitted.current) {
      lastEmitted.current = metric;
      setText(u.plain(metric, q));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metric]);
  // The unit system was switched while the form is open.
  useEffect(() => {
    setText(u.plain(metric, q));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [u.system]);

  if (u.system === 'metric') return [metric, onMetric];
  return [text, (t: string) => {
    setText(t);
    const n = Number(t);
    const m = t.trim() === '' || !isFinite(n) ? '' : String(Number(u.from(n, q).toFixed(4)));
    lastEmitted.current = m;
    onMetric(m);
  }];
}

/** "Max impeller" becomes "Max impeller (in)" or "Max impeller (mm)". A trailing " *" stays last. */
export function unitLabel(label: string, unit: string): string {
  return label.endsWith(' *') ? `${label.slice(0, -2)} (${unit}) *` : `${label} (${unit})`;
}

/**
 * Number input for a physical quantity. `value` and `onChange` are metric
 * strings; the label gets the current unit appended.
 */
export function UnitInput({ label, q, value, onChange, required, className, labelClassName, wrapperClassName }: {
  label: string;
  q: Quantity;
  value: string;
  onChange: (metric: string) => void;
  required?: boolean;
  className?: string;
  labelClassName?: string;
  wrapperClassName?: string;
}) {
  const u = useUnits();
  const [text, setText] = useUnitText(value, q, onChange);
  return (
    <label className={wrapperClassName ?? 'block'}>
      <span className={labelClassName ?? 'text-xs text-zinc-400 mb-1 block'}>{unitLabel(label, u.label(q))}</span>
      <input
        type="number"
        inputMode="decimal"
        step="any"
        value={text}
        required={required}
        onChange={e => setText(e.target.value)}
        className={className ?? 'w-full px-3 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500'}
      />
    </label>
  );
}
