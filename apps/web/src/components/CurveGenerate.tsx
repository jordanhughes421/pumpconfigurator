import { useMemo, useState } from 'react';
import { evaluatePolynomial, scalePolynomialCurve } from '@magnum-opus/shared';
import type { CurveCoefficients } from '@magnum-opus/shared';
import type { CurveSetWithData } from '../stores/catalogStore';
import { useUnits } from '../lib/units';
import { UnitInput } from './UnitInput';
import { CurveSetPreview, type PreviewCurve } from './CurveSetPreview';

/** Value-axis exponent of the diameter or speed ratio for each curve (flow always scales with the ratio itself). */
const TRIM_EXP: Record<string, number> = { HQ: 2, EQ: 0.1, PQ: 3, NPSHR: 2 };
const SPEED_EXP: Record<string, number> = { HQ: 2, EQ: 0, PQ: 3, NPSHR: 2 };

/**
 * Make a new curve set from an existing one with the affinity laws: a trimmed
 * impeller, another speed, or both. The result is previewed before it is saved
 * as its own curve set, which can then be reshaped in the curve builder.
 */
export function CurveGenerate({ source, onCreate, onCancel }: {
  source: CurveSetWithData;
  onCreate: (data: any) => Promise<void>;
  onCancel: () => void;
}) {
  const u = useUnits();
  const baseD = Number(source.impellerDiameterMm);
  const [diameter, setDiameter] = useState(String(baseD));
  const [speed, setSpeed] = useState(String(source.speedRpm));
  const [saving, setSaving] = useState(false);

  const d = Number(diameter), n = Number(speed);
  const valid = d > 0 && n > 0 && isFinite(d) && isFinite(n);
  const trim = valid ? d / baseD : 1;
  const speedRatio = valid ? n / source.speedRpm : 1;
  const changed = valid && (Math.abs(trim - 1) > 1e-6 || Math.abs(speedRatio - 1) > 1e-6);
  const usable = source.curves.filter(c => c.representation === 'polynomial' && c.coefficients?.length && c.validQMin != null && c.validQMax != null && TRIM_EXP[c.curveType] != null);
  const skipped = source.curves.length - usable.length;

  const generated = useMemo(() => {
    if (!valid) return [];
    return usable.map(c => {
      let curve: CurveCoefficients = {
        curve_type: c.curveType as CurveCoefficients['curve_type'], representation: 'polynomial',
        coefficients: c.coefficients!, valid_q_min: Number(c.validQMin), valid_q_max: Number(c.validQMax),
      };
      curve = scalePolynomialCurve(curve, trim, Math.pow(trim, TRIM_EXP[c.curveType]));
      curve = scalePolynomialCurve(curve, speedRatio, Math.pow(speedRatio, SPEED_EXP[c.curveType]));
      return { row: c, curve };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, trim, speedRatio, valid]);

  const preview = useMemo<PreviewCurve[]>(() => generated.map(g => ({
    curveType: g.row.curveType, representation: 'polynomial', coefficients: g.curve.coefficients,
    validQMin: g.curve.valid_q_min, validQMax: g.curve.valid_q_max, yUnit: g.row.yUnit,
  })), [generated]);

  // Shutoff head and best efficiency, before and after.
  const summary = useMemo(() => {
    const at = (list: { type: string; c: number[]; lo: number; hi: number }[]) => {
      const hq = list.find(x => x.type === 'HQ'), eq = list.find(x => x.type === 'EQ');
      let bepQ: number | null = null, bep = -Infinity;
      if (eq) {
        for (let i = 0; i <= 200; i++) {
          const q = eq.lo + ((eq.hi - eq.lo) * i) / 200;
          const e = evaluatePolynomial(eq.c, q);
          if (e > bep) { bep = e; bepQ = q; }
        }
      }
      return {
        shutoff: hq ? evaluatePolynomial(hq.c, hq.lo) : null,
        bepQ, bep: eq ? bep : null,
        bepHead: hq && bepQ != null ? evaluatePolynomial(hq.c, bepQ) : null,
      };
    };
    return {
      before: at(usable.map(c => ({ type: c.curveType, c: c.coefficients!, lo: Number(c.validQMin), hi: Number(c.validQMax) }))),
      after: at(generated.map(g => ({ type: g.row.curveType, c: g.curve.coefficients!, lo: g.curve.valid_q_min, hi: g.curve.valid_q_max }))),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generated]);

  const save = async () => {
    if (!changed || generated.length === 0) return;
    setSaving(true);
    try {
      await onCreate({
        speed_rpm: Math.round(n),
        impeller_diameter_mm: Number(d.toFixed(2)),
        source: 'affinity',
        is_reference: false,
        curves: generated.map(g => ({
          curve_type: g.row.curveType,
          representation: 'polynomial',
          coefficients: g.curve.coefficients!.map(c => Number(c.toPrecision(9))),
          y_unit: g.row.yUnit,
          valid_q_min: Number(g.curve.valid_q_min.toFixed(3)),
          valid_q_max: Number(g.curve.valid_q_max.toFixed(3)),
        })),
      });
    } finally { setSaving(false); }
  };

  const pct = (r: number) => `${(r * 100).toFixed(r * 100 % 1 === 0 ? 0 : 1)}%`;
  const row = (label: string, before: string, after: string) => (
    <div className="min-w-0">
      <dt className="text-[11px] text-zinc-500">{label}</dt>
      <dd className="text-xs tabular-nums text-zinc-200">
        <span className="text-zinc-500">{before} {'→'} </span>{after}
      </dd>
    </div>
  );

  return (
    <div className="p-3 sm:p-4 border border-zinc-700 rounded-lg bg-zinc-900/60 space-y-3">
      <div>
        <h5 className="text-sm font-medium text-zinc-100">Generate a trim or speed</h5>
        <p className="text-xs text-zinc-500 mt-0.5">
          From {source.speedRpm} rpm at {u.val(source.impellerDiameterMm, 'length')}, scaled with the affinity laws. Saved as a new curve set; the original is not changed.
        </p>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-[10rem_10rem_1fr] gap-3 items-end">
        <UnitInput label="Impeller diameter" q="length" value={diameter} onChange={setDiameter} />
        <label className="block">
          <span className="text-xs text-zinc-400 mb-1 block">Speed (rpm)</span>
          <input
            type="number" inputMode="numeric" step="1" value={speed} onChange={e => setSpeed(e.target.value)}
            className="w-full px-3 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500"
          />
        </label>
        {valid && (
          <p className="col-span-2 sm:col-span-1 text-xs text-zinc-400 sm:pb-2">
            {Math.abs(trim - 1) > 1e-6 ? `Trim ${pct(trim)} of the source diameter` : 'Same diameter'}
            {Math.abs(speedRatio - 1) > 1e-6 ? `, speed ${pct(speedRatio)}` : ''}.
          </p>
        )}
      </div>
      {valid && trim < 0.8 && (
        <p className="text-xs text-amber-400">Below 80% trim the affinity laws lose accuracy. Treat this curve as an estimate and confirm it with test data.</p>
      )}
      {valid && trim > 1.0001 && (
        <p className="text-xs text-amber-400">This is larger than the source impeller. Check that the casing accepts it.</p>
      )}
      {skipped > 0 && (
        <p className="text-xs text-zinc-500">{skipped} curve{skipped === 1 ? ' is' : 's are'} not a polynomial and will not be copied.</p>
      )}
      {generated.length > 0 && (
        <>
          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-2">
            {summary.before.shutoff != null && summary.after.shutoff != null
              && row('Shutoff head', u.fmt(summary.before.shutoff, 'head'), u.fmt(summary.after.shutoff, 'head'))}
            {summary.before.bepQ != null && summary.after.bepQ != null
              && row('Best efficiency flow', u.fmt(summary.before.bepQ, 'flow', 0), u.fmt(summary.after.bepQ, 'flow', 0))}
            {summary.before.bep != null && summary.after.bep != null
              && row('Best efficiency', `${summary.before.bep.toFixed(1)} %`, `${summary.after.bep.toFixed(1)} %`)}
          </dl>
          <CurveSetPreview curves={preview} />
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={save} disabled={!changed || generated.length === 0 || saving} className="px-4 py-1.5 bg-blue-600 text-white text-xs font-medium rounded hover:bg-blue-500 disabled:opacity-50">
          {saving ? 'Saving...' : 'Save as new curve set'}
        </button>
        <button onClick={onCancel} className="px-3 py-1.5 bg-zinc-800 text-zinc-300 text-xs rounded hover:bg-zinc-700">Cancel</button>
        {!changed && <span className="text-xs text-zinc-500">Change the diameter or the speed to generate a new set.</span>}
      </div>
    </div>
  );
}
