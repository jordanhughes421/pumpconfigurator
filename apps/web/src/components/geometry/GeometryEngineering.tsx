import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as d3 from 'd3';
import {
  SHOP_MODIFICATIONS, applyCalibration, applyEffectToCurve, calibrate, designChecks, impellerDims, modificationEffect,
  isDoubleSuctionType, predictPerformance, specificSpeed, throatCount, voluteDims, NQ_TO_NS_US,
  type Calibration, type CheckStatus, type CurvePoint, type DesignCheck, type GeometryChange, type Prediction, type ShopModificationKind,
} from '@magnum-opus/shared';
import { apiGet, apiPost } from '../../lib/api';
import { useMorph } from '../../lib/motion';
import { useUnits, type UnitFormat } from '../../lib/units';
import { FlowLab } from './FlowLab';
import { ImpellerPlanSketch, VolutePlanSketch, type ImpellerSketchDims, type VoluteSketchDims } from './Sketches';
import { CHART } from '../../lib/palette';
import { Fold } from '../Fold';
import { UnitInput } from '../UnitInput';
import type { GeometryTestResult, ImpellerGeometry, VoluteGeometry } from '../../stores/geometryStore';

// Engineering on top of a recorded impeller and volute: performance predicted
// from the geometry and calibrated on the model's tests, design checks against
// published guidance, and a what-if for shop modifications.

interface ModelInfo { id: string; model_code: string; hi_type_code: string; rated_speed_rpm: number }

const CARD = 'card p-4 sm:p-5';
const INPUT = 'field';
const LABEL = 'field-label';

const n = (v: unknown): number | null => (v == null || v === '' || !isFinite(Number(v)) ? null : Number(v));
const asRecord = (o: object) => o as unknown as Record<string, unknown>;

/** Field on the record to the key used in a modification's before and after values. */
const FIELD_KEYS: Record<string, string> = {
  t2Mm: 't2_mm', beta2Deg: 'beta2_deg', d1Mm: 'D1_mm', d2MaxMm: 'D2_max_mm', a3Mm2: 'A3_mm2', d3Mm: 'D3_mm',
};

function pctChange(ratio: number | null | undefined): string {
  if (ratio == null) return '--';
  const p = (ratio - 1) * 100;
  return `${p >= 0 ? '+' : ''}${p.toFixed(1)}%`;
}

export function GeometryEngineering({ focus, impeller, volute, modelId, nextSeq, onRecorded }: {
  /** Which record's page this is on */
  focus: 'impeller' | 'volute';
  impeller?: ImpellerGeometry;
  volute?: VoluteGeometry;
  modelId: string | null;
  /** Sequence number for a modification recorded from the what-if */
  nextSeq: number;
  onRecorded: () => void;
}) {
  const u = useUnits();
  const [model, setModel] = useState<ModelInfo | null>(null);
  const [impellers, setImpellers] = useState<ImpellerGeometry[]>([]);
  const [volutes, setVolutes] = useState<VoluteGeometry[]>([]);
  const [tests, setTests] = useState<GeometryTestResult[]>([]);
  const [otherId, setOtherId] = useState('');
  const [speed, setSpeed] = useState('');
  const [doubleSuction, setDoubleSuction] = useState(false);
  const [useCalibration, setUseCalibration] = useState(true);

  useEffect(() => {
    if (!modelId) return;
    apiGet<ModelInfo>(`/api/geometry/models/${modelId}/scaling`).then(m => {
      setModel(m);
      setDoubleSuction(isDoubleSuctionType(m.hi_type_code));
      setSpeed(s => s || String(m.rated_speed_rpm));
    }).catch(() => {});
    apiGet<GeometryTestResult[]>(`/api/geometry/test-results?modelId=${modelId}`).then(setTests).catch(() => {});
    if (focus === 'impeller') apiGet<VoluteGeometry[]>(`/api/geometry/volutes?modelId=${modelId}`).then(setVolutes).catch(() => {});
    else apiGet<ImpellerGeometry[]>(`/api/geometry/impellers?modelId=${modelId}`).then(setImpellers).catch(() => {});
  }, [modelId, focus]);

  const own = focus === 'impeller' ? impeller : volute;
  const others: Array<ImpellerGeometry | VoluteGeometry> = focus === 'impeller' ? volutes : impellers;

  // Start with the counterpart this record was last tested with, else the first on the model
  useEffect(() => {
    if (otherId || others.length === 0 || !own) return;
    const tested = tests.find(t => (focus === 'impeller' ? t.impellerGeometryId : t.voluteGeometryId) === own.id);
    const id = tested ? (focus === 'impeller' ? tested.voluteGeometryId : tested.impellerGeometryId) : null;
    setOtherId(others.some(o => o.id === id) ? id! : others[0].id);
  }, [others, tests, own, otherId, focus]);

  const imp = focus === 'impeller' ? impeller : impellers.find(i => i.id === otherId);
  const vol = focus === 'volute' ? volute : volutes.find(v => v.id === otherId);
  const speedRpm = Number(speed);

  // Tests of exactly this impeller in this volute, newest first
  const pairTests = useMemo(
    () => tests
      .filter(t => imp && vol && t.impellerGeometryId === imp.id && t.voluteGeometryId === vol.id)
      .sort((a, b) => (b.testDate ?? b.createdAt).localeCompare(a.testDate ?? a.createdAt)),
    [tests, imp, vol],
  );

  // Every test on the model with a best efficiency point, against the prediction for its own geometry
  const comparisons = useMemo(() => {
    const out: Array<{ test: GeometryTestResult; predicted: Prediction }> = [];
    for (const t of tests) {
      if (!t.impellerGeometry || !t.voluteGeometry || !n(t.qBepM3h) || !n(t.hBepM)) continue;
      const r = predictPerformance(
        impellerDims(asRecord(t.impellerGeometry), n(t.d2ActualMm)), voluteDims(asRecord(t.voluteGeometry)), t.speedRpm, { doubleSuction },
      );
      if (r.ok) out.push({ test: t, predicted: r.prediction });
    }
    return out;
  }, [tests, doubleSuction]);

  const calibration: Calibration = useMemo(() => calibrate(comparisons.map(c => ({
    predicted: c.predicted,
    tested: { qBepM3h: n(c.test.qBepM3h), hBepM: n(c.test.hBepM), etaBepPct: n(c.test.etaBepPct), npshrBepM: n(c.test.npshrAtBepM) },
  }))), [comparisons]);

  const raw = useMemo(
    () => (imp && vol && speedRpm > 0 ? predictPerformance(impellerDims(asRecord(imp)), voluteDims(asRecord(vol)), speedRpm, { doubleSuction }) : null),
    [imp, vol, speedRpm, doubleSuction],
  );
  const flowDims = useMemo(() => (imp && vol ? { imp: impellerDims(asRecord(imp)), vol: voluteDims(asRecord(vol)) } : null), [imp, vol]);
  const calibrated = calibration.n > 0 && useCalibration;
  const prediction = raw?.ok ? (calibrated ? applyCalibration(raw.prediction, calibration) : raw.prediction) : null;

  // The duty the checks are made at: a test at full diameter when there is one, else the prediction
  const fullD2 = n(imp?.d2MaxMm);
  const fullTest = pairTests.find(t => fullD2 && Math.abs(Number(t.d2ActualMm) / fullD2 - 1) < 0.01 && n(t.qBepM3h) && n(t.hBepM));
  const duty = fullTest
    ? { speedRpm: fullTest.speedRpm, qBepM3h: Number(fullTest.qBepM3h), hBepM: Number(fullTest.hBepM), source: 'tested' as const }
    : prediction
      ? { speedRpm, qBepM3h: prediction.qBepM3h, hBepM: prediction.hBepM, source: 'predicted' as const }
      : null;
  const checks = useMemo(
    () => (imp && duty ? designChecks(impellerDims(asRecord(imp)), vol ? voluteDims(asRecord(vol)) : null, { ...duty, doubleSuction }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [imp, vol, duty?.speedRpm, duty?.qBepM3h, duty?.hBepM, doubleSuction],
  );

  if (!own) return null;
  if (!modelId) {
    return <div className={CARD}><p className="text-sm text-ink-muted">Assign this {focus} to a model to predict its performance and check the design.</p></div>;
  }

  const otherLabel = focus === 'impeller' ? 'Volute' : 'Impeller';
  const testedPoints = pairTests[0] ? (pairTests[0].dataPointsAfter ?? pairTests[0].dataPointsBefore ?? []) : [];

  return (
    <div className="space-y-6">
      <div className={CARD}>
        <div className="flex flex-wrap items-end gap-3 mb-4">
          <div className="mr-auto">
            <h2 className="text-base font-semibold text-ink">Predicted performance</h2>
            <p className="mt-0.5 text-sm text-ink-muted">An estimate from the dimensions, corrected with this model's test results.</p>
          </div>
          <label className="block w-56 max-w-full">
            <span className={LABEL}>{otherLabel}</span>
            <select value={otherId} onChange={e => setOtherId(e.target.value)} className={INPUT}>
              {others.length === 0 && <option value="">None on this model</option>}
              {others.map(o => <option key={o.id} value={o.id}>{o.patternNumber || 'No pattern number'}</option>)}
            </select>
          </label>
          <label className="block w-28">
            <span className={LABEL}>Speed (rpm)</span>
            <input type="number" inputMode="numeric" value={speed} onChange={e => setSpeed(e.target.value)} className={INPUT} />
          </label>
          <label className="flex items-center gap-2 text-sm text-ink-soft pb-2">
            <input type="checkbox" checked={doubleSuction} onChange={e => setDoubleSuction(e.target.checked)} />
            Double suction
          </label>
        </div>

        {others.length === 0 ? (
          <p className="text-sm text-ink-muted">
            Add {focus === 'impeller' ? 'a volute' : 'an impeller'} on{' '}
            <Link to={`/geometry/models/${modelId}`} className="link">{model?.model_code ?? 'the model'}</Link>{' '}
            to predict performance: best efficiency is where the impeller and the volute match.
          </p>
        ) : raw && !raw.ok ? (
          <p className="text-sm text-warn">Not enough dimensions to predict. Missing: {raw.missing.join(', ')}.</p>
        ) : prediction ? (
          <>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
              <Tile label="Flow at best efficiency" value={u.fmt(prediction.qBepM3h, 'flow')} />
              <Tile label="Head" value={u.fmt(prediction.hBepM, 'head')} />
              <Tile label="Efficiency" value={`${prediction.etaBepPct.toFixed(1)}%`} />
              <Tile label="Power" value={u.fmt(prediction.pBepKw, 'power')} />
              <Tile label="NPSHr" value={prediction.npshrBepM == null ? '--' : u.fmt(prediction.npshrBepM, 'head')} />
              <Tile label="Specific speed" value={`${prediction.nq.toFixed(1)}`} sub={`${Math.round(prediction.nsUs)} US`} />
            </div>

            <div className="mt-4 max-w-3xl space-y-1 text-xs text-ink-muted">
              {calibration.n > 0 ? (
                <label className="flex items-start gap-2">
                  <input type="checkbox" checked={useCalibration} onChange={e => setUseCalibration(e.target.checked)} className="mt-0.5" />
                  <span>
                    Corrected with {calibration.n} test{calibration.n === 1 ? '' : 's'} of {model?.model_code ?? 'this model'}:
                    flow {pctChange(calibration.flow)}, head {pctChange(calibration.head)}, efficiency {pctChange(calibration.efficiency)}
                    {calibration.npshr !== 1 && <>, NPSHr {pctChange(calibration.npshr)}</>}.
                    {calibration.n > 1 && <> Tests differ from this correction by up to {calibration.spreadPct.toFixed(0)}%.</>}
                  </span>
                </label>
              ) : (
                <p>No test results on this model yet, so this is the uncorrected estimate. Expect 5 to 10% on flow and head.</p>
              )}
              {raw?.ok && raw.prediction.assumed.length > 0 && <p>Assumed: {raw.prediction.assumed.join('; ')}.</p>}
            </div>

            <div className="mt-6">
              <PredictionChart u={u} predicted={prediction.curve} tested={testedPoints} bep={{ q: prediction.qBepM3h, h: prediction.hBepM }} />
            </div>

            {comparisons.length > 0 && (
              <details className="mt-4">
                <summary className="cursor-pointer text-sm text-brand hover:text-brand-dark">Prediction against each test ({comparisons.length})</summary>
                <div className="overflow-x-auto mt-2">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs text-ink-muted">
                        <th className="font-normal py-1 pr-3">Impeller</th>
                        <th className="font-normal py-1 px-2 text-right">D2 ({u.label('length')})</th>
                        <th className="font-normal py-1 px-2 text-right">rpm</th>
                        <th className="font-normal py-1 px-2 text-right">Flow ({u.label('flow')}) tested / predicted</th>
                        <th className="font-normal py-1 px-2 text-right">Head ({u.label('head')}) tested / predicted</th>
                        <th className="font-normal py-1 px-2 text-right">Efficiency (%) tested / predicted</th>
                      </tr>
                    </thead>
                    <tbody>
                      {comparisons.map(({ test, predicted }) => (
                        <tr key={test.id} className="border-t border-line tabular-nums text-ink-soft">
                          <td className="py-1.5 pr-3">
                            <Link to={`/geometry/impellers/${test.impellerGeometryId}`} className="link">{test.impellerGeometry?.patternNumber ?? 'Impeller'}</Link>
                          </td>
                          <td className="py-1.5 px-2 text-right">{u.plain(test.d2ActualMm, 'length')}</td>
                          <td className="py-1.5 px-2 text-right">{test.speedRpm}</td>
                          <Versus a={u.num(Number(test.qBepM3h), 'flow')} b={u.num(predicted.qBepM3h, 'flow')} ratio={Number(test.qBepM3h) / predicted.qBepM3h} />
                          <Versus a={u.num(Number(test.hBepM), 'head')} b={u.num(predicted.hBepM, 'head')} ratio={Number(test.hBepM) / predicted.hBepM} />
                          <Versus a={n(test.etaBepPct)?.toFixed(1) ?? '--'} b={predicted.etaBepPct.toFixed(1)} ratio={n(test.etaBepPct) ? Number(test.etaBepPct) / predicted.etaBepPct : null} />
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-ink-muted mt-2">Predicted values here are uncorrected. The percentage is how far the test is from the prediction; the correction is their average.</p>
              </details>
            )}
          </>
        ) : null}
      </div>

      {prediction && raw?.ok && flowDims && (
        <FlowLab imp={flowDims.imp} vol={flowDims.vol} prediction={prediction} geometric={raw.prediction} doubleSuction={doubleSuction} />
      )}

      <ChecksCard u={u} checks={checks} duty={duty} doubleSuction={doubleSuction} />

      {raw?.ok && imp && vol && (
        <WhatIf
          u={u} focus={focus} imp={imp} vol={vol} speedRpm={speedRpm} doubleSuction={doubleSuction}
          baseline={testedPoints.length > 1 ? { points: testedPoints, qBep: n(pairTests[0]?.qBepM3h) ?? prediction!.qBepM3h, tested: true } : { points: prediction!.curve.map(p => ({ ...p, npshr: p.npshr ?? 0 })), qBep: prediction!.qBepM3h, tested: false }}
          nextSeq={nextSeq} onRecorded={onRecorded}
        />
      )}
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <div className="text-xs text-ink-muted">{label}</div>
      <div className="whitespace-nowrap text-lg font-semibold tabular-nums text-ink">{value}{sub && <span className="ml-1.5 text-xs font-normal text-ink-muted">{sub}</span>}</div>
    </div>
  );
}

function Versus({ a, b, ratio }: { a: string; b: string; ratio: number | null }) {
  return (
    <td className="py-1.5 px-2 text-right whitespace-nowrap">
      {a} / {b} {ratio != null && <span className="text-ink-muted">({pctChange(ratio)})</span>}
    </td>
  );
}

// --- Design checks ---------------------------------------------------------------

const STATUS_STYLE: Record<CheckStatus, { dot: string; text: string; word: string }> = {
  ok: { dot: 'bg-ok', text: 'text-ok', word: 'In range' },
  info: { dot: 'bg-ink-muted', text: 'text-ink-muted', word: 'For reference' },
  advisory: { dot: 'bg-warn', text: 'text-warn', word: 'Look at this' },
  warning: { dot: 'bg-bad', text: 'text-bad', word: 'Out of range' },
};

function checkValue(c: DesignCheck, v: number, u: UnitFormat): string {
  switch (c.unit) {
    case 'deg': return `${v.toFixed(1)}°`;
    case 'count': return String(Math.round(v));
    case 'velocity': return u.fmt(v, 'velocity');
    case 'percent': return `${v.toFixed(1)}%`;
    case 'nq': return v.toFixed(1);
    default: return v < 0.2 ? v.toFixed(3) : v.toFixed(2);
  }
}

function checkBand(c: DesignCheck, u: UnitFormat): string {
  if (c.low != null && c.high != null) return `${checkValue(c, c.low, u)} to ${checkValue(c, c.high, u)}`;
  if (c.low != null) return `at least ${checkValue(c, c.low, u)}`;
  if (c.high != null) return `up to ${checkValue(c, c.high, u)}`;
  return '';
}

/** Where the value lies against the usual range (the green part). */
function CheckGauge({ check: c }: { check: DesignCheck }) {
  // With one limit only, the other side is open: the green runs to the end of the scale
  const low = c.low ?? 0;
  const span = c.high != null ? c.high - low : Math.max(Math.abs(low), Math.abs(c.value - low), 1e-6);
  const high = c.high ?? low + span;
  const from = c.low == null ? Math.min(low, c.value) : Math.min(low - span / 2, c.value);
  const to = c.high == null ? Math.max(high, c.value) : Math.max(high + span / 2, c.value);
  const at = (v: number) => ((v - from) / (to - from)) * 100;
  return (
    // The marker's layer is as wide as the scale and slides with it, so it is clipped here
    <span className="block w-32 overflow-hidden px-2 py-0.5" aria-hidden="true">
    <span className="relative block h-3">
      <span className="absolute inset-x-0 top-[5px] h-0.5 rounded bg-tone-strong" />
      <span className="absolute top-1 h-1 rounded bg-ok-line" style={{ left: `${at(low)}%`, width: `${at(high) - at(low)}%` }} />
      <span className="anim-gauge absolute inset-0" style={{ transform: `translateX(${at(c.value)}%)` }}>
        <span className={`absolute -left-1 top-0.5 h-2 w-2 rounded-full ring-2 ring-white ${STATUS_STYLE[c.status].dot}`} />
      </span>
    </span>
    </span>
  );
}

function ChecksCard({ u, checks, duty, doubleSuction }: {
  u: UnitFormat; checks: DesignCheck[];
  duty: { speedRpm: number; qBepM3h: number; hBepM: number; source: 'tested' | 'predicted' } | null;
  doubleSuction: boolean;
}) {
  const warnings = checks.filter(c => c.status === 'warning').length;
  const advisories = checks.filter(c => c.status === 'advisory').length;
  const groups = [...new Set(checks.map(c => c.group))];
  const verdict = checks.length === 0 ? undefined : warnings === 0 && advisories === 0
    ? 'Everything in range'
    : [warnings ? `${warnings} out of range` : null, advisories ? `${advisories} to look at` : null].filter(Boolean).join(', ');
  return (
    <Fold title="Design checks" note={verdict && <span className={`font-medium ${warnings ? 'text-bad' : advisories ? 'text-warn' : 'text-ok'}`}>{verdict}</span>}>
      {duty ? (
        <p className="max-w-3xl text-sm text-ink-muted">
          Against published design guidance, at the {duty.source} best efficiency point: {u.fmt(duty.qBepM3h, 'flow')}, {u.fmt(duty.hBepM, 'head')}, {duty.speedRpm} rpm
          (specific speed {specificSpeed(duty.speedRpm, duty.qBepM3h, duty.hBepM, doubleSuction).toFixed(1)}, {Math.round(specificSpeed(duty.speedRpm, duty.qBepM3h, duty.hBepM, doubleSuction) * NQ_TO_NS_US)} US).
          A value out of range is often a typing error, so check the dimension first.
        </p>
      ) : (
        <p className="text-sm text-ink-muted">The checks need a best efficiency point: a test result at full diameter, or enough dimensions to predict one.</p>
      )}
      {groups.map(group => (
        <div key={group} className="mt-5">
          <h3 className="border-b border-line-strong pb-1 text-sm font-semibold text-ink">{group}</h3>
          <ul className="divide-y divide-line">
            {checks.filter(c => c.group === group).map(c => {
              const s = STATUS_STYLE[c.status];
              const band = checkBand(c, u);
              return (
                <li key={c.key} className="grid gap-x-5 gap-y-1 py-2.5 lg:grid-cols-[minmax(0,17rem)_12.5rem_minmax(0,1fr)]">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-sm text-ink-soft">{c.label}</span>
                    <span className="text-sm font-semibold tabular-nums text-ink">{checkValue(c, c.value, u)}</span>
                  </div>
                  <div className="max-lg:flex max-lg:flex-wrap max-lg:items-center max-lg:gap-x-3">
                    <span className={`flex items-center gap-1.5 text-xs font-medium ${s.text}`}>
                      <span className={`h-2 w-2 rounded-full ${s.dot}`} aria-hidden="true" />{s.word}
                    </span>
                    {band && <span className="block text-xs text-ink-muted">usual {band}</span>}
                    {band && <span className="-ml-2 block max-lg:ml-0"><CheckGauge check={c} /></span>}
                  </div>
                  <div className="text-xs">
                    <p className="text-ink-soft">{c.note}</p>
                    <p className="mt-0.5 text-ink-muted">{c.basis}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </Fold>
  );
}

// --- Shop modification what-if --------------------------------------------------------

function WhatIf({ u, focus, imp, vol, speedRpm, doubleSuction, baseline, nextSeq, onRecorded }: {
  u: UnitFormat; focus: 'impeller' | 'volute'; imp: ImpellerGeometry; vol: VoluteGeometry; speedRpm: number; doubleSuction: boolean;
  baseline: { points: CurvePoint[]; qBep: number; tested: boolean };
  nextSeq: number; onRecorded: () => void;
}) {
  const options = SHOP_MODIFICATIONS.filter(m => m.target === focus);
  const [kind, setKind] = useState<ShopModificationKind>(options[0].kind);
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const option = options.find(o => o.kind === kind) ?? options[0];
  const value = Number(amount);

  const result = useMemo(
    () => (value > 0 ? modificationEffect(impellerDims(asRecord(imp)), voluteDims(asRecord(vol)), speedRpm, option.kind, value, { doubleSuction }) : null),
    [imp, vol, speedRpm, option.kind, value, doubleSuction],
  );
  const effect = result?.ok ? result.effect : null;
  const modified = effect ? applyEffectToCurve(baseline.points, baseline.qBep, effect.ratios) : null;

  useEffect(() => { setSaved(false); }, [kind, amount]);

  const fmtChange = (unit: 'length' | 'area' | 'deg', v: number) => (unit === 'deg' ? `${v.toFixed(1)}°` : u.val(Number(v.toFixed(2)), unit));

  const record = async () => {
    if (!effect) return;
    setSaving(true);
    try {
      const pct = (r: number | null) => (r == null ? undefined : Number(((r - 1) * 100).toFixed(1)));
      await apiPost('/api/geometry/modifications', {
        targetType: focus,
        impellerGeometryId: focus === 'impeller' ? imp.id : null,
        voluteGeometryId: focus === 'volute' ? vol.id : null,
        modificationCode: option.code,
        modificationCategory: option.category,
        sequenceOrder: nextSeq,
        geometryBefore: Object.fromEntries(effect.changes.map(c => [FIELD_KEYS[c.field] ?? c.field, Number(c.before.toFixed(2))])),
        geometryAfter: Object.fromEntries(effect.changes.map(c => [FIELD_KEYS[c.field] ?? c.field, Number(c.after.toFixed(2))])),
        parameters: { [option.amount === 'percent' ? 'amount_pct' : 'amount_mm']: value, speed_rpm: speedRpm, method: 'predicted from geometry' },
        predictedEffect: {
          delta_Q_pct: pct(effect.ratios.flow), delta_H_pct: pct(effect.ratios.head),
          delta_eta_pct: pct(effect.ratios.efficiency), delta_P_pct: pct(effect.ratios.power), delta_NPSHr_pct: pct(effect.ratios.npshr),
        },
        notes: `${option.label}. Planned from the what-if; add the test result once it is run.`,
      });
      setSaved(true);
      onRecorded();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Fold title="Try a shop modification" note="What it should do to the curve, before any metal is cut">
      <p className="mb-3 text-sm text-ink-muted">The change is applied to the {baseline.tested ? 'latest tested curve' : 'predicted curve'}.</p>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,16rem)_minmax(0,12rem)] mb-3">
        <label className="block">
          <span className={LABEL}>Modification</span>
          <select value={kind} onChange={e => { setKind(e.target.value as ShopModificationKind); setAmount(''); }} className={INPUT}>
            {options.map(o => <option key={o.kind} value={o.kind}>{o.label}</option>)}
          </select>
        </label>
        {option.amount === 'length' ? (
          <UnitInput label={option.amountLabel} q="length" value={amount} onChange={setAmount} />
        ) : (
          <label className="block">
            <span className={LABEL}>{option.amountLabel} (%)</span>
            <input type="number" inputMode="decimal" step="any" value={amount} onChange={e => setAmount(e.target.value)} className={INPUT} />
          </label>
        )}
      </div>

      {result && !result.ok && <p className="text-sm text-warn">{result.error}.</p>}
      {!result && <p className="text-sm text-ink-muted">Enter an amount to see the effect.</p>}

      {effect && modified && (
        <>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
            <div className="space-y-3">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-ink-muted text-left">
                    <th className="font-normal py-1">Dimension</th>
                    <th className="font-normal py-1 text-right">Now</th>
                    <th className="font-normal py-1 text-right">After</th>
                  </tr>
                </thead>
                <tbody>
                  {effect.changes.map(c => (
                    <tr key={c.field} className="border-t border-line">
                      <td className="py-1.5 text-ink-soft">{c.label}</td>
                      <td className="py-1.5 text-right tabular-nums text-ink-muted">{fmtChange(c.unit, c.before)}</td>
                      <td className="py-1.5 text-right font-semibold tabular-nums text-ink">{fmtChange(c.unit, c.after)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="grid grid-cols-2 gap-2">
                <Tile label="Flow at best efficiency" value={pctChange(effect.ratios.flow)} />
                <Tile label="Head at best efficiency" value={pctChange(effect.ratios.head)} />
                <Tile label="Power" value={pctChange(effect.ratios.power)} />
                <Tile label="NPSHr at the same flow" value={pctChange(effect.ratios.npshr)} />
              </div>
              <ModifiedSketch key={kind} focus={focus} imp={imp} vol={vol} changes={effect.changes} />
              {effect.notes.map(note => <p key={note} className="text-xs text-ink-muted">{note}</p>)}
            </div>
            <div className="min-w-0">
              <PredictionChart u={u} predicted={baseline.points} modified={modified} baselineName={baseline.tested ? 'Tested' : 'Predicted'} />
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" onClick={record} disabled={saving || saved}
              className="btn btn-primary">
              {saved ? 'Added to the modification history' : saving ? 'Saving...' : 'Add to the modification history'}
            </button>
            <span className="text-xs text-ink-muted">Records the planned change and its predicted effect. The dimensions above stay as they are until you edit them.</span>
          </div>
        </>
      )}
    </Fold>
  );
}

/** The part with the change marked on it, growing from how it is now. */
function ModifiedSketch({ focus, imp, vol, changes }: { focus: 'impeller' | 'volute'; imp: ImpellerGeometry; vol: VoluteGeometry; changes: GeometryChange[] }) {
  const after = (field: string) => changes.find(c => c.field === field)?.after;
  if (focus === 'impeller') {
    const i = impellerDims(asRecord(imp));
    const b1 = [i.beta1HubDeg, i.beta1ShroudDeg].filter((b): b is number => b != null);
    const now: ImpellerSketchDims = {
      d2: i.d2Mm, b2: i.b2Mm, d1: i.d1Mm, dHub: i.dHubMm, z: i.z, wrap: i.thetaWrapDeg, t2: i.t2Mm, beta2: i.beta2Deg,
      beta1: b1.length ? b1.reduce((a, b) => a + b, 0) / b1.length : null,
      d2Marked: i.d2Mm, d1Marked: i.d1Mm,
    };
    return (
      <ImpellerPlanSketch from={now} g={{
        ...now, t2: after('t2Mm') ?? now.t2, d2Marked: after('d2MaxMm') ?? now.d2, d1Marked: after('d1Mm') ?? now.d1,
      }} />
    );
  }
  const v = voluteDims(asRecord(vol));
  const now: VoluteSketchDims = { d3: v.d3Mm, a3: v.a3Mm2, b3: v.b3Mm, throats: throatCount(v), d2: n(imp.d2MaxMm), d3Marked: v.d3Mm };
  const d3 = after('d3Mm');
  // Chipping the cutwater leaves the casing wall where it is; opening the throat moves it out
  return <VolutePlanSketch from={now} g={d3 ? { ...now, d3Marked: d3 } : { ...now, a3: after('a3Mm2') ?? now.a3 }} />;
}

// --- Chart ------------------------------------------------------------------------

interface ChartPoint { q: number; h: number; eta: number }

/** Head and efficiency against flow: a baseline curve, optionally a modified curve and measured points. */
function PredictionChart({ u, predicted, tested, modified, bep, baselineName = 'Predicted' }: {
  u: UnitFormat;
  predicted: ChartPoint[];
  tested?: ChartPoint[];
  modified?: ChartPoint[];
  bep?: { q: number; h: number };
  baselineName?: string;
}) {
  // Drawn at the real width of its box, so the text keeps its size on a phone
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    if (!box.current) return;
    const watch = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  const H = W < 480 ? 290 : 380, m = { top: 32, right: 34, bottom: 44, left: 36 };
  // Curves slide to their new shape; a modified curve sets off from the one it changes
  const shown = useMorph(predicted);
  const shownModified = useMorph(modified ?? predicted, { from: predicted });
  const all = [...predicted, ...(tested ?? []), ...(modified ?? [])];
  if (predicted.length < 2) return null;
  const x = d3.scaleLinear().domain([0, (d3.max(all, p => u.to(p.q, 'flow')) ?? 1) * 1.02]).range([m.left, W - m.right]).nice();
  const y = d3.scaleLinear().domain([0, (d3.max(all, p => u.to(p.h, 'head')) ?? 1) * 1.08]).range([H - m.bottom, m.top]).nice();
  const ye = d3.scaleLinear().domain([0, 100]).range([H - m.bottom, m.top]);
  const head = d3.line<ChartPoint>().x(p => x(u.to(p.q, 'flow'))).y(p => y(u.to(p.h, 'head'))).curve(d3.curveMonotoneX);
  const eff = d3.line<ChartPoint>().defined(p => p.eta > 0 || p.q === 0).x(p => x(u.to(p.q, 'flow'))).y(p => ye(p.eta)).curve(d3.curveMonotoneX);
  const xTicks = W < 480 ? 4 : 7;
  const legend: Array<{ name: string; color: string; dash?: string; dot?: boolean }> = [
    { name: `${baselineName} head`, color: CHART.head },
    { name: `${baselineName} efficiency`, color: CHART.efficiency, dash: '7 4' },
    ...(modified ? [{ name: 'After the modification', color: CHART.changed }] : []),
    ...(tested && tested.length ? [{ name: 'Test points', color: CHART.test, dot: true }] : []),
  ];
  // The changed curve is thinner, so the one it covers still shows where nothing changed
  const last = modified?.[modified.length - 1];
  return (
    <div ref={box} className="w-full">
      <svg width={W} height={H} className="block" role="img" aria-label="Head and efficiency against flow">
        <g fontSize="12" className="tabular-nums">
          {y.ticks(6).map(t => (
            <g key={t}>
              <line x1={m.left} x2={W - m.right} y1={y(t)} y2={y(t)} stroke={CHART.grid} />
              <text x={m.left - 8} y={y(t) + 4} fill={CHART.head} textAnchor="end">{t}</text>
            </g>
          ))}
          {x.ticks(xTicks).map(t => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={m.top} y2={H - m.bottom} stroke={CHART.grid} />
              <text x={x(t)} y={H - m.bottom + 17} fill={CHART.label} textAnchor="middle">{t}</text>
            </g>
          ))}
          {[0, 20, 40, 60, 80, 100].map(t => <text key={t} x={W - m.right + 8} y={ye(t) + 4} fill={CHART.efficiency}>{t}</text>)}
        </g>
        <line x1={m.left} x2={W - m.right} y1={H - m.bottom} y2={H - m.bottom} stroke={CHART.axis} />
        <g fontSize="13" fontWeight="600">
          <text x={0} y={15} fill={CHART.head}>Head ({u.label('head')})</text>
          <text x={W} y={15} fill={CHART.efficiency} textAnchor="end">Efficiency (%)</text>
          <text x={(m.left + W - m.right) / 2} y={H - 6} fill={CHART.ink} textAnchor="middle">Flow ({u.label('flow')})</text>
        </g>
        <path d={eff(shown) ?? ''} fill="none" stroke={CHART.efficiency} strokeWidth="2" strokeDasharray="7 4" />
        <path d={head(shown) ?? ''} pathLength={1} className="anim-draw" fill="none" stroke={CHART.head} strokeWidth={modified ? 4.5 : 3} />
        {modified && <path d={eff(shownModified) ?? ''} fill="none" stroke={CHART.changed} strokeWidth="2" strokeDasharray="7 4" />}
        {modified && <path d={head(shownModified) ?? ''} fill="none" stroke={CHART.changed} strokeWidth="2" />}
        {last && (
          <text x={x(u.to(last.q, 'flow'))} y={y(u.to(last.h, 'head')) + 20} fontSize="12" fontWeight="700" fill={CHART.changed} textAnchor="end"
            stroke="#fff" strokeWidth="3.5" strokeLinejoin="round" paintOrder="stroke">After</text>
        )}
        {tested?.map((p, k) => (
          <g key={k}>
            {p.eta > 0 && <circle cx={x(u.to(p.q, 'flow'))} cy={ye(p.eta)} r="3.5" fill="#fff" stroke={CHART.efficiency} strokeWidth="1.5" />}
            <circle cx={x(u.to(p.q, 'flow'))} cy={y(u.to(p.h, 'head'))} r="4" fill={CHART.test} stroke="#fff" strokeWidth="1.5" />
          </g>
        ))}
        {bep && <circle className="anim-dot" cx={x(u.to(bep.q, 'flow'))} cy={y(u.to(bep.h, 'head'))} r="6" fill={CHART.head} stroke="#fff" strokeWidth="2" />}
      </svg>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-soft">
        {legend.map(l => (
          <span key={l.name} className="inline-flex items-center gap-1.5">
            <svg width={l.dot ? 10 : 24} height="10" aria-hidden="true">
              {l.dot ? <circle cx="5" cy="5" r="4" fill={l.color} />
                : <line x1="0" x2="24" y1="5" y2="5" stroke={l.color} strokeWidth={l.dash || l.color === CHART.changed ? 2 : 3} strokeDasharray={l.dash} />}
            </svg>
            {l.name}
          </span>
        ))}
      </div>
    </div>
  );
}
