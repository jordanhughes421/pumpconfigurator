import { useEffect, useMemo, useRef, useState } from 'react';
import { evaluatePolynomial } from '@magnum-opus/shared';
import type { CurveDataRow } from '../stores/catalogStore';
import { useUnits, unitFormat, type Quantity } from '../lib/units';
import { fitPolynomial, fitStats, parsePoints } from '../lib/polyfit';
import { CurveSetPreview, type PreviewMarker } from './CurveSetPreview';

const CURVE_TYPES = ['HQ', 'EQ', 'PQ', 'NPSHR'] as const;
const CURVE_NAMES: Record<string, string> = { HQ: 'Head', EQ: 'Efficiency', PQ: 'Power', NPSHR: 'NPSH required' };
const Y_QUANTITY: Record<string, Quantity> = { HQ: 'head', PQ: 'power', NPSHR: 'head' };
const Y_UNIT: Record<string, string> = { HQ: 'm', EQ: '%', PQ: 'kW', NPSHR: 'm' };

type Weight = 'normal' | 'high' | 'pin';
/** One point as typed, in the units on screen. */
interface Row { id: number; q: string; v: string; w: Weight; on: boolean }

const WEIGHTS: Record<Weight, number> = { normal: 1, high: 8, pin: 1e5 };
const SHAPES: { degree: number; label: string }[] = [
  { degree: 2, label: 'Smoothest' },
  { degree: 3, label: 'Smooth' },
  { degree: 4, label: 'Close' },
  { degree: 5, label: 'Closest' },
];

let nextId = 1;
const trimNum = (v: number, digits = 2) => String(Number(v.toFixed(digits)));

const inputCls = 'w-full min-w-0 px-2 py-1 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 tabular-nums focus:outline-none focus:border-blue-500';
const smallBtn = 'px-2.5 py-1 text-xs rounded border border-zinc-700 text-zinc-300 hover:border-zinc-500 hover:text-zinc-100';

/**
 * Build one performance curve from points. Points are typed, pasted from a
 * spreadsheet or dragged on the preview; the curve is refitted on every change
 * and checked against the points. Coefficients are stored in metric and stay
 * out of the way under "Advanced".
 */
export function CurveBuilder({ curveSetId, initial, existingTypes, onSave, onCancel }: {
  curveSetId: string;
  initial?: CurveDataRow;
  existingTypes: string[];
  onSave: (d: any) => Promise<void>;
  onCancel: () => void;
}) {
  const u = useUnits();
  const availableTypes = initial ? [initial.curveType] : CURVE_TYPES.filter(t => !existingTypes.includes(t));
  const [curveType, setCurveType] = useState<string>(initial?.curveType || availableTypes[0] || 'HQ');
  const yq = Y_QUANTITY[curveType] ?? null;
  const yLabel = yq ? u.label(yq) : '%';
  const toMetricY = (v: number) => (yq ? u.from(v, yq) : v);
  const toDisplayY = (v: number) => (yq ? u.to(v, yq) : v);
  const name = CURVE_NAMES[curveType] ?? curveType;

  const storedCoefficients = initial?.representation === 'polynomial' && initial.coefficients?.length ? initial.coefficients : null;
  const storedMin = initial?.validQMin != null ? Number(initial.validQMin) : null;
  const storedMax = initial?.validQMax != null ? Number(initial.validQMax) : null;

  // Points: the saved ones, or seven taken from the stored curve so it can be reshaped.
  const [sampled] = useState(() => !Array.isArray(initial?.dataPoints) && !!storedCoefficients && storedMin != null && storedMax != null);
  const [rows, setRowsRaw] = useState<Row[]>(() => {
    const mk = (q: number, v: number, w: Weight = 'normal', on = true): Row => ({
      id: nextId++, q: trimNum(u.to(q, 'flow'), u.system === 'us' ? 0 : 1), v: trimNum(toDisplayY(v)), w, on,
    });
    if (Array.isArray(initial?.dataPoints) && initial.dataPoints.length > 0) {
      return initial.dataPoints
        .filter((p: any) => isFinite(Number(p?.Q)) && isFinite(Number(p?.value)))
        .map((p: any) => mk(Number(p.Q), Number(p.value), (['normal', 'high', 'pin'] as Weight[]).includes(p.weight) ? p.weight : 'normal', p.on !== false));
    }
    if (storedCoefficients && storedMin != null && storedMax != null && storedMax > storedMin) {
      return Array.from({ length: 7 }, (_, i) => {
        const q = storedMin + ((storedMax - storedMin) * i) / 6;
        return mk(q, evaluatePolynomial(storedCoefficients, q));
      });
    }
    return [];
  });
  const [degree, setDegreeRaw] = useState(() => Math.max(2, Math.min(5, storedCoefficients ? storedCoefficients.length - 1 : 3)));
  // Where the curve comes from: untouched stored coefficients, a fit of the points, or coefficients typed under Advanced.
  const [source, setSource] = useState<'stored' | 'fit' | 'typed'>(storedCoefficients ? 'stored' : 'fit');
  const [coeffText, setCoeffText] = useState('');
  const [range, setRange] = useState<{ min: string; max: string } | null>(
    storedMin != null && storedMax != null ? { min: trimNum(u.to(storedMin, 'flow')), max: trimNum(u.to(storedMax, 'flow')) } : null,
  );
  const [showPaste, setShowPaste] = useState(rows.length === 0);
  const [pasteText, setPasteText] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);
  const tableRef = useRef<HTMLDivElement>(null);

  // The unit system was switched while the form is open: carry the typed numbers over.
  const shownIn = useRef(u.system);
  useEffect(() => {
    if (shownIn.current === u.system) return;
    const old = unitFormat(shownIn.current);
    shownIn.current = u.system;
    const conv = (t: string, q: Quantity | null) =>
      (t.trim() === '' || !isFinite(Number(t)) || !q ? t : String(Number(u.to(old.from(Number(t), q), q).toPrecision(5))));
    setRowsRaw(rs => rs.map(r => ({ ...r, q: conv(r.q, 'flow'), v: conv(r.v, yq) })));
    setRange(r => (r ? { min: conv(r.min, 'flow'), max: conv(r.max, 'flow') } : r));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [u.system]);

  const setRows = (next: Row[] | ((r: Row[]) => Row[])) => { setRowsRaw(next); setSource('fit'); };
  const setDegree = (d: number) => { setDegreeRaw(d); setSource('fit'); };
  const patch = (id: number, p: Partial<Row>) => setRows(rs => rs.map(r => (r.id === id ? { ...r, ...p } : r)));

  // Points in metric, in table order. `index` ties a preview marker back to its row.
  const points = useMemo(() => rows
    .map((r, index) => ({ index, row: r, q: Number(r.q), v: Number(r.v) }))
    .filter(p => p.row.q.trim() !== '' && p.row.v.trim() !== '' && isFinite(p.q) && isFinite(p.v))
    .map(p => ({ ...p, q: u.from(p.q, 'flow'), v: toMetricY(p.v) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, u.system, curveType]);
  const used = points.filter(p => p.row.on);
  const distinct = new Set(used.map(p => p.q)).size;
  const fitDegree = Math.min(degree, distinct - 1);

  const fitted = useMemo(() => {
    if (fitDegree < 1) return null;
    return fitPolynomial(used.map(p => [p.q, p.v]), fitDegree, used.map(p => WEIGHTS[p.row.w]))?.coefficients ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, fitDegree]);
  const typed = useMemo(() => {
    const list = coeffText.split(/[,\s]+/).filter(Boolean).map(Number);
    return list.length > 0 && list.every(isFinite) ? list : null;
  }, [coeffText]);
  const coefficients = source === 'stored' ? storedCoefficients : source === 'typed' ? typed : fitted;

  // Valid flow range in metric: typed, or the span of the points.
  const span = used.length > 0 ? { min: Math.min(...used.map(p => p.q)), max: Math.max(...used.map(p => p.q)) } : null;
  const num = (t: string) => (t.trim() === '' || !isFinite(Number(t)) ? null : u.from(Number(t), 'flow'));
  const qMin = range ? num(range.min) : span?.min ?? null;
  const qMax = range ? num(range.max) : span?.max ?? null;
  const rangeOk = qMin != null && qMax != null && qMax > qMin;
  const rangeDiffers = !!range && !!span && (Math.abs((qMin ?? 0) - span.min) > 1e-6 || Math.abs((qMax ?? 0) - span.max) > 1e-6);

  const stats = coefficients && used.length > 0 ? fitStats(used.map(p => [p.q, p.v]), coefficients) : null;
  const gapOf = (q: number, v: number) => (coefficients ? evaluatePolynomial(coefficients, q) - v : null);
  // A gap is worth a second look above 2 % of the largest value.
  const scaleY = Math.max(...used.map(p => Math.abs(p.v)), 1e-9);

  // What the curve does over its range, in plain numbers.
  const facts = useMemo(() => {
    if (!coefficients || !rangeOk) return null;
    const n = 120;
    let peakQ = qMin!, peak = -Infinity, low = Infinity, rises = false;
    let prev = evaluatePolynomial(coefficients, qMin!);
    for (let i = 0; i <= n; i++) {
      const q = qMin! + ((qMax! - qMin!) * i) / n;
      const v = evaluatePolynomial(coefficients, q);
      if (v > peak) { peak = v; peakQ = q; }
      if (v < low) low = v;
      if (i > 0 && v > prev + Math.abs(prev) * 0.0005) rises = true;
      prev = v;
    }
    return {
      start: evaluatePolynomial(coefficients, qMin!), end: evaluatePolynomial(coefficients, qMax!),
      peak, peakQ, low, rises,
    };
  }, [coefficients, qMin, qMax, rangeOk]);

  const fmtY = (v: number, digits = 1) => (yq ? u.fmt(v, yq, digits) : `${v.toFixed(digits)} %`);
  const warnings: string[] = [];
  if (facts) {
    if (curveType === 'HQ' && facts.rises) warnings.push('Head rises with flow over part of the range. A pump with this shape can be unstable near shutoff; check the points at low flow or use a smoother fit.');
    if (curveType === 'EQ' && facts.peak > 100) warnings.push('Efficiency goes above 100 % inside the range.');
    if (facts.low < 0) warnings.push(`${name} goes below zero inside the range. Shorten the range or add a point near the end.`);
    if (span && rangeOk && qMax! > span.max + (span.max - span.min) * 0.1) warnings.push('The range runs well past your last point, so the end of the curve is a projection.');
  }
  if (stats && used.length > fitDegree + 1 && stats.rSquared < 0.98) warnings.push('The curve does not follow the points closely. Try a closer fit, or check for a mistyped point.');

  const markers = useMemo<Record<string, PreviewMarker[]>>(() => ({
    [curveType]: points.map(p => ({ q: p.q, v: p.v, kind: !p.row.on ? 'off' : p.row.w === 'pin' ? 'pin' : undefined })),
  }), [points, curveType]);
  const previewCurves = useMemo(
    () => (coefficients && rangeOk ? [{ curveType, representation: 'polynomial', coefficients, validQMin: qMin, validQMax: qMax }] : []),
    [coefficients, rangeOk, curveType, qMin, qMax],
  );
  const onDrag = (_type: string, markerIndex: number, value: number) => {
    const p = points[markerIndex];
    if (p) patch(p.row.id, { v: trimNum(toDisplayY(Math.max(value, 0))) });
  };

  const addPoints = (list: [number, number][], replace: boolean) => {
    const made = list.map(([q, v]) => ({ id: nextId++, q: String(q), v: String(v), w: 'normal' as Weight, on: true }));
    setRows(rs => (replace ? made : [...rs.filter(r => r.q.trim() !== '' || r.v.trim() !== ''), ...made]));
  };
  const focusCell = (rowIndex: number, col: 'q' | 'v') => {
    requestAnimationFrame(() => {
      tableRef.current?.querySelector<HTMLInputElement>(`[data-cell="${rowIndex}-${col}"]`)?.focus();
    });
  };
  const addRow = () => {
    setRows(rs => [...rs, { id: nextId++, q: '', v: '', w: 'normal', on: true }]);
    focusCell(rows.length, 'q');
  };
  const cellKey = (e: React.KeyboardEvent, i: number, col: 'q' | 'v') => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    // Enter walks across then down, like a spreadsheet; a new row appears at the end.
    if (col === 'q') focusCell(i, 'v');
    else if (i === rows.length - 1) addRow();
    else focusCell(i + 1, 'q');
  };
  const cellPaste = (e: React.ClipboardEvent, i: number) => {
    const text = e.clipboardData.getData('text');
    if (!/[\t\n]/.test(text.trim())) return;
    const list = parsePoints(text);
    if (list.length === 0) return;
    e.preventDefault();
    const made = list.map(([q, v]) => ({ id: nextId++, q: String(q), v: String(v), w: 'normal' as Weight, on: true }));
    setRows(rs => [...rs.slice(0, i), ...made, ...rs.slice(i + made.length)]);
  };
  const pasted = parsePoints(pasteText);

  const canSave = !!coefficients && rangeOk && !saving;
  const handleSave = async () => {
    if (!coefficients || !rangeOk) return;
    setSaving(true);
    try {
      const data: any = {
        representation: 'polynomial',
        coefficients: source === 'fit' ? coefficients.map(c => Number(c.toPrecision(9))) : coefficients,
        y_unit: initial?.yUnit || Y_UNIT[curveType] || null,
        valid_q_min: Number(qMin!.toFixed(3)),
        valid_q_max: Number(qMax!.toFixed(3)),
      };
      // Keep the points with the curve, unless they were only sampled from it and never touched.
      if (!(sampled && source === 'stored')) {
        data.data_points = points.map(p => ({
          Q: Number(p.q.toFixed(4)), value: Number(p.v.toFixed(4)), weight: p.row.w, on: p.row.on,
        }));
      }
      if (!initial) { data.curve_set_id = curveSetId; data.curve_type = curveType; }
      await onSave(data);
    } finally { setSaving(false); }
  };

  const status = !coefficients
    ? used.length === 0 ? 'Add points to draw the curve.' : `Add ${Math.max(3 - distinct, 1)} more point${3 - distinct > 1 ? 's' : ''} at different flows to draw the curve.`
    : null;

  return (
    <div className="p-3 sm:p-4 border border-zinc-700 rounded-lg bg-zinc-900/60 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="text-sm font-medium text-zinc-100">
          {initial ? `${name} curve` : 'New curve'}
        </h5>
        {!initial && availableTypes.length > 1 && (
          <div className="flex gap-1" role="group" aria-label="Curve type">
            {availableTypes.map(t => (
              <button
                key={t} type="button" aria-pressed={curveType === t}
                onClick={() => { setCurveType(t); setSource('fit'); }}
                className={`px-2.5 py-1 text-xs rounded-full border ${curveType === t ? 'border-blue-500/60 bg-blue-500/15 text-blue-200' : 'border-zinc-700 text-zinc-400 hover:border-zinc-500'}`}
              >
                {CURVE_NAMES[t]}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] gap-4">
        {/* Points */}
        <div className="space-y-2 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-zinc-300">Points</span>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={addRow} className={smallBtn}>Add point</button>
              <button type="button" onClick={() => setShowPaste(v => !v)} aria-expanded={showPaste} className={smallBtn}>Paste from spreadsheet</button>
              {rows.length > 1 && (
                <button type="button" onClick={() => setRows(rs => [...rs].sort((a, b) => Number(a.q) - Number(b.q)))} className={smallBtn}>Sort</button>
              )}
            </div>
          </div>

          {showPaste && (
            <div className="rounded border border-zinc-700/70 bg-zinc-800/40 p-2 space-y-2">
              <label className="block">
                <span className="text-xs text-zinc-400 mb-1 block">
                  Two columns: flow ({u.label('flow')}), then {name.toLowerCase()} ({yLabel}). Header rows are ignored.
                </span>
                <textarea
                  value={pasteText}
                  onChange={e => setPasteText(e.target.value)}
                  rows={5}
                  spellCheck={false}
                  placeholder={'0\t80\n50\t78.5\n100\t74\n150\t66.5'}
                  className={`${inputCls} font-mono`}
                />
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button" disabled={pasted.length === 0}
                  onClick={() => { addPoints(pasted, true); setRange(null); setPasteText(''); setShowPaste(false); }}
                  className="px-3 py-1 bg-blue-600 text-white text-xs rounded hover:bg-blue-500 disabled:opacity-40"
                >
                  {rows.length > 0 ? 'Replace points' : 'Use these points'}
                </button>
                {rows.length > 0 && (
                  <button type="button" disabled={pasted.length === 0} onClick={() => { addPoints(pasted, false); setPasteText(''); setShowPaste(false); }} className={`${smallBtn} disabled:opacity-40`}>
                    Add to points
                  </button>
                )}
                <span className="text-xs text-zinc-500">{pasteText.trim() ? `${pasted.length} point${pasted.length === 1 ? '' : 's'} found` : ''}</span>
              </div>
            </div>
          )}

          {rows.length > 0 && (
            <div ref={tableRef} className="rounded border border-zinc-700/60 overflow-hidden">
              <div className="grid grid-cols-[1.5rem_minmax(0,1fr)_minmax(0,1fr)_1.5rem] sm:grid-cols-[1.5rem_minmax(0,1fr)_minmax(0,1fr)_5.25rem_3.25rem_1.5rem] gap-x-1.5 items-center px-2 py-1.5 bg-zinc-800/70 text-[11px] text-zinc-400">
                <span className="sr-only">Use</span><span aria-hidden="true" />
                <span>Flow ({u.label('flow')})</span>
                <span>{name} ({yLabel})</span>
                <span className="hidden sm:block">Pull</span>
                <span className="hidden sm:block text-right">Gap</span>
                <span />
              </div>
              <div className="max-h-[19rem] overflow-y-auto divide-y divide-zinc-800">
                {rows.map((r, i) => {
                  const p = points.find(pt => pt.row.id === r.id);
                  const gap = p ? gapOf(p.q, p.v) : null;
                  const big = gap != null && r.on && Math.abs(gap) > scaleY * 0.02;
                  return (
                    <div key={r.id} className={`grid grid-cols-[1.5rem_minmax(0,1fr)_minmax(0,1fr)_1.5rem] sm:grid-cols-[1.5rem_minmax(0,1fr)_minmax(0,1fr)_5.25rem_3.25rem_1.5rem] gap-x-1.5 gap-y-1 items-center px-2 py-1.5 sm:py-1 ${r.on ? '' : 'opacity-50'}`}>
                      <input
                        type="checkbox" checked={r.on} onChange={e => patch(r.id, { on: e.target.checked })}
                        aria-label={`Use point ${i + 1} in the fit`}
                        className="rounded border-zinc-600 bg-zinc-800"
                      />
                      <input
                        data-cell={`${i}-q`} type="number" inputMode="decimal" step="any" value={r.q}
                        aria-label={`Point ${i + 1} flow`}
                        onChange={e => patch(r.id, { q: e.target.value })}
                        onKeyDown={e => cellKey(e, i, 'q')} onPaste={e => cellPaste(e, i)}
                        className={inputCls}
                      />
                      <input
                        data-cell={`${i}-v`} type="number" inputMode="decimal" step="any" value={r.v}
                        aria-label={`Point ${i + 1} ${name.toLowerCase()}`}
                        onChange={e => patch(r.id, { v: e.target.value })}
                        onKeyDown={e => cellKey(e, i, 'v')} onPaste={e => cellPaste(e, i)}
                        className={inputCls}
                      />
                      <select
                        value={r.w} onChange={e => patch(r.id, { w: e.target.value as Weight })}
                        aria-label={`Point ${i + 1} pull on the curve`}
                        className="order-5 col-start-2 sm:order-none sm:col-start-auto w-full px-1 py-1 bg-zinc-800 border border-zinc-700 rounded text-xs text-zinc-200 focus:outline-none focus:border-blue-500"
                      >
                        <option value="normal">Normal</option>
                        <option value="high">Strong</option>
                        <option value="pin">Pinned</option>
                      </select>
                      <span className={`order-6 sm:order-none text-right text-xs tabular-nums ${big ? 'text-amber-400' : 'text-zinc-500'}`}>
                        {gap == null ? '' : <><span className="sm:hidden text-zinc-500">gap </span>{fmtSigned(toDisplayGap(gap, yq, u))}</>}
                      </span>
                      <button
                        type="button" onClick={() => setRows(rs => rs.filter(x => x.id !== r.id))}
                        aria-label={`Remove point ${i + 1}`}
                        className="order-4 sm:order-none text-zinc-500 hover:text-red-400 text-base leading-none"
                      >
                        {'×'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {rows.length > 0 && (
            <p className="text-[11px] leading-relaxed text-zinc-500">
              {sampled && source === 'stored' ? 'These points were taken from the saved curve. ' : ''}
              Drag a point on the chart to move it. A pinned point is one the curve must pass through, such as shutoff or the best efficiency point.
              Untick a point to leave it out. Gap is curve minus point.
            </p>
          )}
        </div>

        {/* Shape and preview */}
        <div className="space-y-2 min-w-0">
          <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
            <div>
              <span className="text-xs text-zinc-400 mb-1 block">Fit</span>
              <div className="flex rounded border border-zinc-700 overflow-hidden" role="group" aria-label="How closely the curve follows the points">
                {SHAPES.map(s => (
                  <button
                    key={s.degree} type="button" aria-pressed={degree === s.degree}
                    onClick={() => setDegree(s.degree)}
                    title={`Order ${s.degree} polynomial`}
                    className={`px-2.5 py-1 text-xs border-r border-zinc-700 last:border-r-0 ${degree === s.degree ? 'bg-blue-500/20 text-blue-200' : 'text-zinc-400 hover:text-zinc-200'}`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="block w-24">
              <span className="text-xs text-zinc-400 mb-1 block">From ({u.label('flow')})</span>
              <input
                type="number" inputMode="decimal" step="any" className={inputCls}
                value={range ? range.min : span ? trimNum(u.to(span.min, 'flow')) : ''}
                onChange={e => setRange({ min: e.target.value, max: range ? range.max : span ? trimNum(u.to(span.max, 'flow')) : '' })}
              />
            </label>
            <label className="block w-24">
              <span className="text-xs text-zinc-400 mb-1 block">Runout ({u.label('flow')})</span>
              <input
                type="number" inputMode="decimal" step="any" className={inputCls}
                value={range ? range.max : span ? trimNum(u.to(span.max, 'flow')) : ''}
                onChange={e => setRange({ min: range ? range.min : span ? trimNum(u.to(span.min, 'flow')) : '', max: e.target.value })}
              />
            </label>
            {rangeDiffers && (
              <button type="button" onClick={() => setRange(null)} className="pb-1.5 text-xs text-blue-400 hover:text-blue-300">
                Match the points
              </button>
            )}
          </div>

          {previewCurves.length > 0 ? (
            <CurveSetPreview curves={previewCurves} markers={markers} onMarkerDrag={onDrag} />
          ) : (
            <div className="h-40 flex items-center justify-center border border-dashed border-zinc-700/60 rounded bg-zinc-800/20 px-4 text-center">
              <span className="text-xs text-zinc-500">{status ?? 'Set a flow range where runout is above the start.'}</span>
            </div>
          )}

          {coefficients && facts && (
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-2 text-xs">
              {stats && (
                <Fact label="Fit quality" value={`R² ${stats.rSquared.toFixed(4)}`} warn={used.length > fitDegree + 1 && stats.rSquared < 0.98} />
              )}
              {stats && (
                <Fact label="Largest gap" value={`${fmtGap(stats.maxError, yq, u)} at ${u.fmt(stats.maxErrorAt, 'flow', 0)}`} />
              )}
              {curveType === 'EQ' || curveType === 'PQ' ? (
                <Fact label={curveType === 'EQ' ? 'Best efficiency' : 'Peak power'} value={`${fmtY(facts.peak)} at ${u.fmt(facts.peakQ, 'flow', 0)}`} />
              ) : (
                <Fact label={qMin === 0 ? (curveType === 'HQ' ? 'Shutoff head' : 'At zero flow') : 'At start'} value={fmtY(facts.start)} />
              )}
              <Fact label="At runout" value={fmtY(facts.end)} />
            </dl>
          )}
          {fitDegree >= 1 && fitDegree < degree && source === 'fit' && (
            <p className="text-xs text-zinc-500">With {distinct} points the fit is limited to order {fitDegree}. Add points for a closer fit.</p>
          )}
          {warnings.map(w => <p key={w} className="text-xs text-amber-400">{w}</p>)}
        </div>
      </div>

      <div>
        <button type="button" onClick={() => setShowAdvanced(v => !v)} aria-expanded={showAdvanced} className="text-xs text-zinc-400 hover:text-zinc-200">
          {showAdvanced ? '▾' : '▸'} Advanced: coefficients
        </button>
        {showAdvanced && (
          <div className="mt-2 space-y-1.5">
            <label className="block">
              <span className="text-xs text-zinc-400 mb-1 block">
                Polynomial coefficients, constant term first. Always metric: flow in m³/h, {name.toLowerCase()} in {Y_UNIT[curveType] ?? 'its stored unit'}.
              </span>
              <input
                value={source === 'typed' ? coeffText : (coefficients ?? []).map(c => String(Number(c.toPrecision(7)))).join(', ')}
                onChange={e => { setCoeffText(e.target.value); setSource('typed'); }}
                spellCheck={false}
                className={`${inputCls} font-mono`}
              />
            </label>
            {source === 'typed' && (
              <p className="text-xs text-zinc-500">
                Using the typed coefficients{typed ? '' : ' (not valid yet)'}.{' '}
                <button type="button" onClick={() => setSource('fit')} className="text-blue-400 hover:text-blue-300">Fit the points again</button>
              </p>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button onClick={handleSave} disabled={!canSave} className="px-4 py-1.5 bg-blue-600 text-white text-xs font-medium rounded hover:bg-blue-500 disabled:opacity-50">
          {saving ? 'Saving...' : 'Save curve'}
        </button>
        <button onClick={onCancel} className="px-3 py-1.5 bg-zinc-800 text-zinc-300 text-xs rounded hover:bg-zinc-700">Cancel</button>
        {!canSave && !saving && <span className="text-xs text-zinc-500">{status ?? 'Set a valid flow range to save.'}</span>}
      </div>
    </div>
  );
}

type Units = ReturnType<typeof useUnits>;
/** A difference converts by the factor only (no offset). */
const toDisplayGap = (gap: number, yq: Quantity | null, u: Units) => gap * (yq ? u.factor(yq) : 1);
const fmtGap = (gap: number, yq: Quantity | null, u: Units) =>
  `${toDisplayGap(gap, yq, u).toFixed(2)} ${yq ? u.label(yq) : '%'}`;

/** "+0.26", "\u22120.10", and a plain "0.00" when the gap rounds away. */
function fmtSigned(v: number): string {
  const text = Math.abs(v).toFixed(Math.abs(v) >= 10 ? 1 : 2);
  return Number(text) === 0 ? text : `${v > 0 ? '+' : '\u2212'}${text}`;
}

function Fact({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-zinc-500">{label}</dt>
      <dd className={`tabular-nums ${warn ? 'text-amber-400' : 'text-zinc-200'}`}>{value}</dd>
    </div>
  );
}
