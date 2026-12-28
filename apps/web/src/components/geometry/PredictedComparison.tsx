// A test of an impeller and volute against the predicted curve: the size's catalog
// curve, scaled by the API to the speed and diameter of the test. The rules (what to
// scale to, the deviations and their bands) are in the shared testDeviation.ts.
import { useEffect, useMemo, useState } from 'react';
import {
  DEVIATION_BANDS, deviationBand, evaluateCurve, findBepFlow, headDeviations, sizeForTest, testConditions,
  type ApproximateReason, type CurveSet, type DeviationBand, type DeviationSummary, type FlowCheck, type HeadDeviation, type NotChecked, type TestCondition,
} from '@magnum-opus/shared';
import { apiGet } from '../../lib/api';
import { useUnits, type UnitFormat } from '../../lib/units';
import type { CurveSource } from '../../stores/curveStore';
import type { GeometryTestResult, TestDataPoint } from '../../stores/geometryStore';
import { UnitInput } from '../UnitInput';

export type CurveKey = 'h' | 'p' | 'eta' | 'npshr';
/** Shared by all four charts, clear of the colors of the measured values */
export const PREDICTED_COLOR = '#e4e4e7';

/** A point of a predicted curve, in display units. */
export interface CurvePoint { q: number; v: number }
type Series = 'before' | 'after';

interface Size { id: string; label: string; impeller_mm: number; speed_rpm: number; rated_flow: number | null }
interface ModelData { sizes: Size[]; limits: { min_mm: number; max_mm: number }; hydraulicId: string | null }
interface Scaled {
  scaling: { applied_speed_rpm: number; applied_diameter_mm: number; speed_ratio: number; trim_ratio: number };
  curve_source: CurveSource;
  curves: Pick<CurveSet, 'HQ' | 'EQ' | 'PQ' | 'NPSHR'>;
}
interface Predicted { condition: TestCondition; scaled: Scaled; bepFlow: number | null }

export interface PredictionState {
  status: 'loading' | 'ready' | 'none';
  /** Why there is nothing to compare with. */
  reason: string | null;
  sizes: Size[];
  sizeId: string;
  setSizeId: (id: string) => void;
  before: Predicted | null;
  after: Predicted | null;
  /** The series the verdict is about: after the work, or the only one there is. */
  main: Series;
  /** Predicted lines for a chart, in display units. */
  lines: (key: CurveKey) => { before: CurvePoint[] | null; after: CurvePoint[] | null };
}

const points = (r: GeometryTestResult, s: Series): TestDataPoint[] => (s === 'before' ? r.dataPointsBefore : r.dataPointsAfter) ?? [];
const num = (v: string | number | null | undefined) => (v == null ? null : Number(v));
const CURVE_OF = { h: 'HQ', p: 'PQ', eta: 'EQ', npshr: 'NPSHR' } as const;
const NO_LINES = { before: null, after: null };

/** Loads the predicted curve for each series of a test. */
export function usePrediction(result: GeometryTestResult): PredictionState {
  const u = useUnits();
  const modelId = result.impellerGeometry?.modelId ?? result.voluteGeometry?.modelId ?? null;
  const [model, setModel] = useState<ModelData | null>(null);
  const [picked, setPicked] = useState('');
  const [loaded, setLoaded] = useState<{ before: Predicted | null; after: Predicted | null } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setModel(null); setPicked(''); setFailed(null);
    if (!modelId) return;
    Promise.all([
      apiGet<{ minImpellerMm: string; maxImpellerMm: string; sizes: { id: string; sizeDesignation: string; impellerDiameterMm: string; speedRpm: number; ratedFlowM3h: string | null }[] }>(`/api/pumps/models/${modelId}`),
      apiGet<{ hydraulics: { id: string; impeller_id: string; volute_id: string }[] }>(`/api/pumps/models/${modelId}/hydraulics`),
    ]).then(([m, h]) => {
      if (!live) return;
      setModel({
        limits: { min_mm: Number(m.minImpellerMm), max_mm: Number(m.maxImpellerMm) },
        sizes: m.sizes.map(s => ({ id: s.id, label: s.sizeDesignation, impeller_mm: Number(s.impellerDiameterMm), speed_rpm: s.speedRpm, rated_flow: num(s.ratedFlowM3h) })),
        hydraulicId: h.hydraulics.find(x => x.impeller_id === result.impellerGeometryId && x.volute_id === result.voluteGeometryId)?.id ?? null,
      });
    }).catch(() => { if (live) setFailed('The pump model could not be loaded.'); });
    return () => { live = false; };
  }, [modelId, result.impellerGeometryId, result.voluteGeometryId]);

  const conditions = useMemo(() => (model ? testConditions({
    speed_rpm: result.speedRpm, d2_mm: num(result.d2ActualMm), trim_ratio: num(result.trimRatio),
    full_d2_mm: num(result.impellerGeometry?.d2MaxMm), modifications: result.modificationsApplied ?? [],
  }, model.limits) : null), [model, result]);

  const main: Series = points(result, 'after').length > 0 ? 'after' : 'before';
  const sizeId = useMemo(() => {
    if (!model || !conditions) return '';
    if (picked) return picked;
    // One size for both series: the one the larger of the two diameters is trimmed from
    const d = [points(result, 'before').length > 0 ? conditions.before.diameter_mm : null, conditions[main].diameter_mm].filter((v): v is number => v != null);
    return sizeForTest(model.sizes, d.length ? Math.max(...d) : null, conditions[main].speed_rpm)?.id ?? '';
  }, [model, conditions, picked, result, main]);

  useEffect(() => {
    if (!model || !conditions || !sizeId) return;
    let live = true;
    setLoaded(null); setFailed(null);
    const load = async (c: TestCondition): Promise<Predicted> => {
      const params = new URLSearchParams({ hydraulic_id: model.hydraulicId ?? 'none' });
      if (c.speed_rpm != null) params.set('speed', String(c.speed_rpm));
      if (c.diameter_mm != null) params.set('diameter', String(c.diameter_mm));
      const scaled = await apiGet<Scaled>(`/api/curves/${sizeId}/scaled?${params}`);
      return {
        condition: c, scaled,
        bepFlow: findBepFlow({ ...scaled.curves, speed_rpm: scaled.scaling.applied_speed_rpm, impeller_diameter_mm: scaled.scaling.applied_diameter_mm }),
      };
    };
    const { before, after } = conditions;
    const same = before.speed_rpm === after.speed_rpm && before.diameter_mm === after.diameter_mm;
    const wantBefore = points(result, 'before').length > 0, wantAfter = points(result, 'after').length > 0;
    const first = wantAfter ? load(after) : null;
    const second = !wantBefore ? null : first && same ? first.then(p => ({ ...p, condition: before })) : load(before);
    Promise.all([second, first])
      .then(([b, a]) => { if (live) setLoaded({ before: b, after: a }); })
      .catch(err => { if (live) setFailed(err instanceof Error ? `${err.message}.` : 'The predicted curve could not be loaded.'); });
    return () => { live = false; };
  }, [model, conditions, sizeId, result]);

  const lines = useMemo(() => {
    const sample = (p: Predicted | null | undefined, key: CurveKey): CurvePoint[] | null => {
      const c = p?.scaled.curves[CURVE_OF[key]];
      if (!c || !(c.valid_q_max > c.valid_q_min)) return null;
      const to = (v: number) => (key === 'eta' ? v : u.to(v, key === 'p' ? 'power' : 'head'));
      return Array.from({ length: 61 }, (_, i) => {
        // The last point exactly on the limit: a rounded one past it has no value
        const q = i === 60 ? c.valid_q_max : c.valid_q_min + ((c.valid_q_max - c.valid_q_min) * i) / 60;
        return { q: u.to(q, 'flow'), v: to(evaluateCurve(c, q)) };
      }).filter(d => Number.isFinite(d.v) && d.v >= 0);
    };
    const moved = !!loaded?.before && !!loaded.after && loaded.before.scaled !== loaded.after.scaled;
    const of = (key: CurveKey) => ({ before: moved ? sample(loaded?.before, key) : null, after: sample(loaded?.[main], key) });
    return { h: of('h'), p: of('p'), eta: of('eta'), npshr: of('npshr') };
  }, [loaded, main, u]);

  const noCurve = model && !sizeId ? 'This model has no sizes, so there is no curve to compare with.' : null;
  const reason = !modelId ? 'Assign the impeller or volute to a model to compare the test with its curve.' : failed ?? noCurve;
  const hasPoints = points(result, main).length > 0;
  return {
    status: reason || !hasPoints ? 'none' : loaded ? 'ready' : 'loading',
    reason, sizes: model?.sizes ?? [], sizeId, setSizeId: setPicked,
    before: loaded?.before ?? null, after: loaded?.after ?? null, main,
    lines: key => (loaded ? lines[key] : NO_LINES),
  };
}

// ─── Summary ───────────────────────────────────────────────────────

const limit = (f: number) => `±${Number((f * 100).toFixed(1))} %`;
const VERDICT: Record<DeviationBand, string> = {
  close: `Within ${limit(DEVIATION_BANDS.close)} of the predicted head`,
  fair: `Within ${limit(DEVIATION_BANDS.fair)} of the predicted head`,
  outside: `Outside ${limit(DEVIATION_BANDS.fair)} of the predicted head`,
};
const TONE: Record<DeviationBand, { box: string; text: string }> = {
  close: { box: 'border-green-800 bg-green-900/25', text: 'text-green-400' },
  fair: { box: 'border-amber-800 bg-amber-900/25', text: 'text-amber-400' },
  outside: { box: 'border-red-800 bg-red-900/25', text: 'text-red-400' },
};
const NEUTRAL = { box: 'border-zinc-700 bg-zinc-900', text: 'text-zinc-300' };
const APPROXIMATE: Record<ApproximateReason, string> = {
  no_speed: 'the test speed was not recorded, so the curve is at its catalog speed',
  speed_out_of_range: 'the test speed is outside what curves can be scaled to, so the curve is at its catalog speed',
  no_trim: 'the tested diameter was not recorded, so the curve is at its catalog diameter',
  trim_out_of_range: "the tested diameter is outside this model's trim range, so the curve is at its catalog diameter",
  before_trim_unknown: 'the diameter before the modification is not known, so the curve is at its catalog diameter',
};
const NOT_CHECKED: Record<NotChecked, string> = {
  no_flow: 'no flow given',
  too_few_readings: 'needs three readings at different flows',
  outside_test: 'outside the tested flows',
  outside_curve: 'outside the predicted curve',
};
const signed = (dev: number) => {
  const t = Math.abs(dev * 100).toFixed(1);
  return `${t === '0.0' ? '' : dev > 0 ? '+' : '−'}${t} %`;
};

/** Everything that keeps a comparison from being exact, in words. */
const doubts = (p: Predicted) => [
  ...p.condition.approximate.map(r => APPROXIMATE[r]),
  ...(p.scaled.curve_source.match === 'other' ? ['the curve belongs to another impeller and volute combination'] : []),
];

export function PredictedSummary({ result, prediction }: { result: GeometryTestResult; prediction: PredictionState }) {
  const u = useUnits();
  const { status, reason, sizes, sizeId, setSizeId, main } = prediction;
  const mainPrediction = prediction[main];
  // Another size has another rated flow, so a typed duty belongs to the size it was typed for
  const [duty, setDuty] = useState<{ sizeId: string; flow: string } | null>(null);

  // The size's rated flow, carried to the speed and diameter of the test
  const rated = sizes.find(s => s.id === sizeId)?.rated_flow ?? null;
  const ratedHere = rated && mainPrediction ? rated * mainPrediction.scaled.scaling.speed_ratio * mainPrediction.scaled.scaling.trim_ratio : null;
  const dutyText = duty?.sizeId === sizeId ? duty.flow : ratedHere ? String(Number(ratedHere.toFixed(1))) : '';
  const dutyFlow = Number(dutyText) > 0 ? Number(dutyText) : null;

  const series = useMemo(() => (['before', 'after'] as const).flatMap(key => {
    const p = prediction[key];
    return p ? [{ key, p, d: headDeviations(points(result, key), p.scaled.curves.HQ, p.bepFlow, dutyFlow), doubts: doubts(p) }] : [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [prediction.before, prediction.after, result, dutyFlow]);
  const lead = series.find(s => s.key === main);

  if (status === 'none') return reason ? <p className="text-xs text-zinc-500">No comparison with the predicted curve. {reason}</p> : null;
  if (status === 'loading' || !lead) return <p className="text-xs text-zinc-500">Loading the predicted curve...</p>;

  const approximate = lead.doubts.length > 0;
  const tone = lead.d.band && !approximate ? TONE[lead.d.band] : NEUTRAL;
  const rows: { label: string; cell: (d: DeviationSummary, exact: boolean) => React.ReactNode }[] = [
    { label: 'Best efficiency point', cell: (d, exact) => <Checked check={d.bep} exact={exact} u={u} /> },
    { label: 'Duty flow', cell: (d, exact) => <Checked check={d.duty} exact={exact} u={u} /> },
    { label: 'Worst reading', cell: (d, exact) => (d.worst ? <Deviation at={d.worst} exact={exact} u={u} /> : <NotCheckedText reason="outside_curve" />) },
  ];

  return (
    <section data-testid="predicted-comparison" aria-label="Test against the predicted curve" className="space-y-3">
      <div data-testid="predicted-verdict" className={`rounded border px-3 py-2 ${tone.box}`}>
        <p className={`text-sm font-medium ${tone.text}`}>
          {approximate && 'Approximate comparison: '}
          {lead.d.band ? (approximate ? VERDICT[lead.d.band].replace(/^./, c => c.toLowerCase()) : VERDICT[lead.d.band]) : 'no reading can be compared'}
        </p>
        <p className="text-xs text-zinc-400 mt-0.5">
          {lead.d.largest && `Largest difference ${signed(lead.d.largest.dev)}, at ${u.fmt(lead.d.largest.flow_m3h, 'flow', 0)}. `}
          Predicted at {conditionText(lead.p, u)}.
        </p>
        {series.map(s => s.doubts.length > 0 && (
          <p key={s.key} className="text-xs text-amber-400 mt-1">
            {series.length > 1 && (s.key === 'before' ? 'Before the modification: ' : 'After the modification: ')}
            Approximate, because {s.doubts.join('; ')}.
          </p>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        {sizes.length > 1 && (
          <label className="block text-xs min-w-0 max-w-full">
            <span className="text-zinc-400">Predicted from size</span>
            <select value={sizeId} onChange={e => setSizeId(e.target.value)}
              className="mt-0.5 block max-w-full bg-zinc-800 border border-zinc-700 rounded px-2 py-1.5 text-zinc-100 text-xs">
              {sizes.map(s => <option key={s.id} value={s.id}>{s.label}, {u.val(s.impeller_mm, 'length')}, {s.speed_rpm} rpm</option>)}
            </select>
          </label>
        )}
        <div className="w-36" data-no-guard>
          <UnitInput label="Duty flow" q="flow" value={dutyText} onChange={flow => setDuty({ sizeId, flow })}
            wrapperClassName="block text-xs" labelClassName="text-zinc-400"
            className="mt-0.5 w-full bg-zinc-800 border border-zinc-700 rounded px-2 py-1.5 text-zinc-100 text-xs" />
        </div>
        {duty?.sizeId !== sizeId && ratedHere != null && (
          <p className="text-xs text-zinc-500 pb-1.5">The rated flow of this size, at the speed and diameter of the curve.</p>
        )}
      </div>

      <table className="w-full max-w-2xl text-xs">
        <caption className="sr-only">Tested head against predicted head</caption>
        <thead>
          <tr className="text-left text-zinc-400 border-b border-zinc-800">
            <th className="py-1.5 pr-3 font-normal">Tested head against predicted</th>
            {series.map(s => <th key={s.key} className="py-1.5 pr-3 font-normal">{series.length === 1 ? 'Difference' : s.key === 'before' ? 'Before' : 'After'}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.label} className="border-b border-zinc-800/50 align-top">
              <th scope="row" className="py-1.5 pr-3 text-left font-normal text-zinc-300">{r.label}</th>
              {series.map(s => <td key={s.key} className="py-1.5 pr-3">{r.cell(s.d, s.doubts.length === 0)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="text-xs text-zinc-500 space-y-0.5">
        {series.length > 1 && series[0].p.scaled !== series[1].p.scaled && <p>The readings before the modification are compared at {conditionText(series[0].p, u)}.</p>}
        {series.map(s => s.d.beyond_curve > 0 && (
          <p key={s.key}>
            {s.d.beyond_curve} {s.d.beyond_curve === 1 ? 'reading' : 'readings'}{series.length > 1 ? ` ${s.key} the modification` : ''} beyond the flow range of the predicted curve {s.d.beyond_curve === 1 ? 'is' : 'are'} not compared.
          </p>
        ))}
        <p>{lead.p.scaled.curve_source.note.replace(/\.$/, '')}.</p>
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-zinc-400">
          <Key dash={undefined} width={1.75}>Predicted</Key>
          {prediction.lines('h').before && <Key dash="2,3" width={1.25}>Predicted before the modification</Key>}
          <span>Dots are the readings.</span>
        </p>
      </div>
    </section>
  );
}

const conditionText = (p: Predicted, u: UnitFormat) =>
  `${Math.round(p.scaled.scaling.applied_speed_rpm)} rpm and ${u.val(Number(p.scaled.scaling.applied_diameter_mm.toFixed(1)), 'length')}`;

function Key({ dash, width, children }: { dash?: string; width: number; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <svg width="18" height="6" aria-hidden="true"><line x1="0" x2="18" y1="3" y2="3" stroke={PREDICTED_COLOR} strokeWidth={width} strokeDasharray={dash} /></svg>
      {children}
    </span>
  );
}

/** Colored by its band only when the prediction is at the condition of the test. */
function Deviation({ at, exact, u }: { at: HeadDeviation; exact: boolean; u: UnitFormat }) {
  const tone = exact ? TONE[deviationBand(at.dev)] : NEUTRAL;
  return (
    <>
      <span className={`font-mono text-sm ${tone.text}`}>{signed(at.dev)}</span>
      <span className="block text-zinc-500">{u.num(at.tested_m, 'head')} against {u.fmt(at.predicted_m, 'head')} at {u.fmt(at.flow_m3h, 'flow', 0)}</span>
    </>
  );
}

function Checked({ check, exact, u }: { check: FlowCheck; exact: boolean; u: UnitFormat }) {
  return check.ok ? <Deviation at={check.at} exact={exact} u={u} /> : <NotCheckedText reason={check.reason} />;
}

function NotCheckedText({ reason }: { reason: NotChecked }) {
  return <span className="text-zinc-400">Not checked: {NOT_CHECKED[reason]}</span>;
}
