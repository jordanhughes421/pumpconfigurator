import { Loading } from '../components/Loading';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { scaleForDuty } from '@magnum-opus/shared';
import { apiGet, apiPost } from '../lib/api';
import { useUnits, type Quantity } from '../lib/units';
import { ScaleCompare } from '../components/geometry/ScaleCompare';
import { useCountTo } from '../lib/motion';
import { UnitInput } from '../components/UnitInput';
import { CurveSetPreview, type PreviewCurve } from '../components/CurveSetPreview';
import { confirmDialog } from '../components/ConfirmDialog';
import { useDocumentTitle } from '../lib/useDocumentTitle';

export interface ScalingSource {
  id: string;
  model_code: string;
  family_name: string;
  hi_type_code: string;
  rated_speed_rpm: number;
  max_impeller_mm: number | null;
  min_impeller_mm: number | null;
  sizes: number;
  curve_sets: number;
  impellers: number;
  volutes: number;
  hydraulics: number;
  scale_factor: number | null;
  scale_speed_ratio: number | null;
  scaled_from: { id: string; model_code: string } | null;
  scaled_versions: Array<{ id: string; model_code: string; scale_factor: number | null; scale_speed_ratio: number | null; rated_speed_rpm: number }>;
}

interface Rated { flowM3h: number | null; headM: number | null; efficiencyPct: number | null; powerKw: number | null; npshrM: number | null }

interface Plan {
  size_factor: number;
  speed_ratio: number;
  ratios: { length: number; area: number; flow: number; head: number; power: number };
  model: {
    model_code: string; rated_speed_rpm: number; max_impeller_mm: number; min_impeller_mm: number;
    suction_size_mm: number | null; discharge_size_mm: number | null;
  };
  sizes: Array<{
    source_id: string; source_designation: string; size_designation: string;
    impeller_diameter_mm: number; source_impeller_diameter_mm: number;
    speed_rpm: number; source_speed_rpm: number;
    source_rated: Rated; rated: Rated;
    curve_sets: Array<{ source_id: string; is_reference: boolean; source_curves: PreviewCurve[]; curves: PreviewCurve[] }>;
  }>;
  reuses_castings: boolean;
  impellers: Array<{ source_id: string; source_pattern_number: string | null; pattern_number: string | null }>;
  volutes: Array<{ source_id: string; source_pattern_number: string | null; pattern_number: string | null }>;
  hydraulics: Array<{ code: string }>;
  warnings: string[];
  model_code_taken: boolean;
}

const INPUT = 'w-full px-3 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500';
const LABEL = 'text-xs text-zinc-400 mb-1 block';

/** "×1.25" with no trailing zeros. */
export function factorText(k: number | null | undefined): string {
  return k == null ? '' : `×${Number(k.toFixed(3))}`;
}

/** How a scaled model, impeller or volute came from its parent, e.g. "×1.25 size, ×2 speed". */
export function scalingText(sizeFactor: number | null | undefined, speedRatio?: number | null): string {
  const parts: string[] = [];
  if (sizeFactor != null && Math.abs(sizeFactor - 1) > 1e-6) parts.push(`${factorText(sizeFactor)} size`);
  if (speedRatio != null && Math.abs(speedRatio - 1) > 1e-6) parts.push(`${factorText(speedRatio)} speed`);
  return parts.join(', ');
}

export function ScaleModelPage() {
  const u = useUnits();
  const navigate = useNavigate();
  const { modelId } = useParams<{ modelId: string }>();
  const [source, setSource] = useState<ScalingSource | null>(null);
  useDocumentTitle('Scale a design');
  const [loadError, setLoadError] = useState<string | null>(null);
  // The similar designs search opens this page with the factor and speed it worked out
  const [query] = useSearchParams();
  const askedFactor = Number(query.get('factor'));
  const askedSpeed = Number(query.get('speed'));
  const [factor, setFactor] = useState(askedFactor >= 0.2 && askedFactor <= 5 ? String(askedFactor) : '1.25');
  const [speed, setSpeed] = useState('');
  const [code, setCode] = useState('');
  const [correction, setCorrection] = useState(true);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [sizeIndex, setSizeIndex] = useState(0);
  const [saving, setSaving] = useState(false);
  const [targetFlow, setTargetFlow] = useState('');
  const [targetHead, setTargetHead] = useState('');
  const requestSeq = useRef(0);

  useEffect(() => {
    if (!modelId) return;
    setSource(null);
    setPlan(null);
    apiGet<ScalingSource>(`/api/geometry/models/${modelId}/scaling`)
      .then(s => { setSource(s); setSpeed(String(askedSpeed > 0 ? Math.round(askedSpeed) : s.rated_speed_rpm)); })
      .catch(e => setLoadError(e.message));
    // The speed in the address only fills the form when the model opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelId]);

  const k = Number(factor);
  const body = useMemo(() => ({
    size_factor: k,
    speed_rpm: speed === '' ? undefined : Number(speed),
    model_code: code.trim() || undefined,
    efficiency_correction: correction,
  }), [k, speed, code, correction]);

  // Live preview, a moment after the last keystroke
  useEffect(() => {
    if (!modelId || !source) return;
    const seq = ++requestSeq.current;
    const timer = setTimeout(() => {
      fetchPreview(modelId, body)
        .then(p => { if (seq === requestSeq.current) { setPlan(p); setPlanError(null); } })
        .catch(e => { if (seq === requestSeq.current) { setPlan(null); setPlanError(e.message); } });
    }, 250);
    return () => clearTimeout(timer);
  }, [modelId, source, body]);

  if (loadError) return <p className="text-red-400 text-sm">{loadError}</p>;
  if (!source) return <Loading>Loading model...</Loading>;

  const maxImpeller = source.max_impeller_mm != null && isFinite(k) && k > 0 ? String(Number((source.max_impeller_mm * k).toFixed(2))) : '';
  const size = plan?.sizes[Math.min(sizeIndex, (plan?.sizes.length ?? 1) - 1)];
  const curveSet = size?.curve_sets.find(c => c.is_reference) ?? size?.curve_sets[0];
  const speedRatio = speed !== '' && Number(speed) > 0 ? Number(speed) / source.rated_speed_rpm : 1;

  // Sizing helper: the largest size's best efficiency point moved onto a target duty
  const reference = plan?.sizes[0]?.source_rated;
  const duty = reference?.flowM3h && reference.headM && Number(targetFlow) > 0 && Number(targetHead) > 0
    ? scaleForDuty({ flowM3h: reference.flowM3h, headM: reference.headM }, { flowM3h: Number(targetFlow), headM: Number(targetHead) }, speedRatio)
    : null;

  const create = async () => {
    if (!plan || !modelId) return;
    const what = [
      `${plan.sizes.length} size${plan.sizes.length === 1 ? '' : 's'} with curves`,
      plan.impellers.length ? `${plan.impellers.length} impeller${plan.impellers.length === 1 ? '' : 's'}` : null,
      plan.volutes.length ? `${plan.volutes.length} volute${plan.volutes.length === 1 ? '' : 's'}` : null,
      plan.hydraulics.length ? `${plan.hydraulics.length} combination${plan.hydraulics.length === 1 ? '' : 's'}` : null,
    ].filter(Boolean).join(', ');
    if (!(await confirmDialog(`Create model ${plan.model.model_code} with ${what}?`))) return;
    setSaving(true);
    try {
      const { id } = await apiPost<{ id: string }>(`/api/geometry/models/${modelId}/scale`, body);
      navigate(`/geometry/models/${id}`, { state: { justScaled: true } });
    } catch {
      setSaving(false); // the error banner says why
    }
  };

  return (
    <div className="space-y-6">
      <Breadcrumbs className="!-mb-3" items={[{ label: 'Geometry', to: '/geometry' }, { label: source.model_code, to: `/geometry/models/${source.id}` }, { label: 'Scale to a new size' }]} />
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold text-zinc-100">Scale to a new size</h1>
      </div>
      <p className="text-sm text-zinc-400 max-w-3xl">
        Makes a new model from <span className="font-mono text-zinc-200">{source.model_code}</span> by the similarity laws:
        every length is multiplied by the size factor, and the curves follow the new size and speed.
        The new model keeps a link to this one. Nothing here changes {source.model_code} itself.
      </p>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] items-start">
        {/* Inputs */}
        <div className="space-y-4">
          <div className="p-4 border border-zinc-800 rounded-lg bg-zinc-900 space-y-3">
            <h3 className="text-sm font-medium text-zinc-300">New size</h3>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className={LABEL}>Size factor</span>
                <input type="number" inputMode="decimal" step="0.05" min="0.2" max="5" value={factor}
                  onChange={e => setFactor(e.target.value)} className={INPUT} />
              </label>
              {source.max_impeller_mm != null && (
                <UnitInput label="Max impeller" q="length" value={maxImpeller}
                  onChange={v => { const n = Number(v); if (v !== '' && n > 0) setFactor(String(Number((n / source.max_impeller_mm!).toFixed(4)))); }} />
              )}
              <label className="block">
                <span className={LABEL}>Speed (rpm)</span>
                <input type="number" inputMode="numeric" step="1" value={speed}
                  onChange={e => setSpeed(e.target.value)} className={INPUT} />
              </label>
              <label className="block col-span-2">
                <span className={LABEL}>New model code</span>
                <input type="text" value={code} maxLength={50} placeholder={plan?.model.model_code ?? ''}
                  onChange={e => setCode(e.target.value)} className={`${INPUT} font-mono`} />
              </label>
            </div>
            <p className="text-xs text-zinc-500">
              Source: max impeller {u.val(source.max_impeller_mm, 'length')} at {source.rated_speed_rpm} rpm.
            </p>
            <label className="flex items-start gap-2 text-sm text-zinc-300">
              <input type="checkbox" checked={correction} onChange={e => setCorrection(e.target.checked)} className="mt-0.5" />
              <span>
                Correct efficiency for size
                <span className="block text-xs text-zinc-500">Larger and faster pumps lose relatively less to friction. Off keeps the tested efficiency.</span>
              </span>
            </label>
          </div>

          <div className="p-4 border border-zinc-800 rounded-lg bg-zinc-900 space-y-3">
            <h3 className="text-sm font-medium text-zinc-300">Size it from a target duty</h3>
            <div className="grid grid-cols-2 gap-3">
              <UnitInput label="Target flow" q="flow" value={targetFlow} onChange={setTargetFlow} />
              <UnitInput label="Target head" q="head" value={targetHead} onChange={setTargetHead} />
            </div>
            {duty ? (
              <div className="text-sm text-zinc-300 space-y-2">
                <p>
                  A factor of <span className="font-mono text-zinc-100">{duty.sizeFactor.toFixed(3)}</span> meets the head at {speed || source.rated_speed_rpm} rpm.
                  Best efficiency is then at {u.fmt(duty.flowM3h, 'flow')}, {duty.flowPctOfTarget.toFixed(0)}% of the target flow.
                </p>
                <button type="button" onClick={() => setFactor(String(Number(duty.sizeFactor.toFixed(3))))}
                  className="text-xs px-3 py-1.5 border border-zinc-700 text-zinc-200 rounded hover:bg-zinc-800">
                  Use {duty.sizeFactor.toFixed(3)}
                </button>
                {Math.abs(duty.flowPctOfTarget - 100) > 10 && (
                  <p className="text-xs text-zinc-500">
                    To put best efficiency on the target exactly, this design would need {Math.round(source.rated_speed_rpm * duty.idealSpeedRatio)} rpm
                    with a factor of {duty.idealSizeFactor.toFixed(3)}. A design with a different specific speed may fit better.
                  </p>
                )}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">
                {reference?.flowM3h && reference.headM
                  ? 'Enter the duty the new pump should meet at best efficiency to get a size factor.'
                  : 'This needs a size with a rated point or curves on the source model.'}
              </p>
            )}
          </div>
        </div>

        {/* Preview */}
        <div className="space-y-4 min-w-0">
          {planError && <p className="p-3 border border-amber-900/60 bg-amber-950/30 rounded text-sm text-amber-200">{planError}</p>}
          {plan && (
            <>
              <div className="p-4 border border-zinc-800 rounded-lg bg-zinc-900">
                <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
                  <h3 className="text-sm font-medium text-zinc-300">
                    Result: <span className="font-mono text-zinc-100">{plan.model.model_code}</span>
                  </h3>
                  <span className="text-xs text-zinc-500">{scalingText(plan.size_factor, plan.speed_ratio)}</span>
                </div>
                {source.max_impeller_mm != null && (
                  <ScaleCompare
                    from={{ code: source.model_code, d2Mm: source.max_impeller_mm, speedRpm: source.rated_speed_rpm }}
                    to={{ code: plan.model.model_code, d2Mm: plan.model.max_impeller_mm, speedRpm: plan.model.rated_speed_rpm }}
                  />
                )}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                  <Tile label="Flow" value={<Factor k={plan.ratios.flow} />} />
                  <Tile label="Head and NPSHr" value={<Factor k={plan.ratios.head} />} />
                  <Tile label="Power" value={<Factor k={plan.ratios.power} />} />
                  <Tile label="Max impeller" value={u.val(plan.model.max_impeller_mm, 'length')} />
                </div>
                {plan.model_code_taken && (
                  <p className="mt-3 text-sm text-amber-300">This model code is already used in {source.family_name}. Enter another one.</p>
                )}
                {plan.warnings.map(w => (
                  <p key={w} className="mt-3 text-sm text-amber-200/90 border-l-2 border-amber-600 pl-3">{w}</p>
                ))}
              </div>

              {plan.sizes.length > 0 && (
                <div className="p-4 border border-zinc-800 rounded-lg bg-zinc-900">
                  <h3 className="text-sm font-medium text-zinc-300 mb-3">Best efficiency point, before and after</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-xs text-zinc-500 text-left">
                          <th className="font-normal py-1 pr-3">Size</th>
                          <Th q="length" label="Impeller" />
                          <th className="font-normal py-1 px-3 text-right">Speed (rpm)</th>
                          <Th q="flow" label="Flow" />
                          <Th q="head" label="Head" />
                          <th className="font-normal py-1 px-3 text-right">Efficiency (%)</th>
                          <Th q="power" label="Power" />
                          <Th q="head" label="NPSHr" />
                        </tr>
                      </thead>
                      <tbody>
                        {plan.sizes.map((s, i) => (
                          <tr key={s.source_id}
                            onClick={() => setSizeIndex(i)}
                            className={`border-t border-zinc-800 cursor-pointer ${size === s ? 'bg-zinc-800/50' : 'hover:bg-zinc-800/30'}`}>
                            <td className="py-2 pr-3">
                              <button type="button" onClick={() => setSizeIndex(i)} aria-pressed={size === s} className="text-left">
                                <span className="block font-mono text-zinc-100">{s.size_designation}</span>
                                <span className="block text-xs text-zinc-500 font-mono">from {s.source_designation}</span>
                              </button>
                            </td>
                            <Pair a={u.plain(s.source_impeller_diameter_mm, 'length')} b={u.plain(s.impeller_diameter_mm, 'length')} />
                            <Pair a={String(s.source_speed_rpm)} b={String(s.speed_rpm)} />
                            <Pair a={u.num(s.source_rated.flowM3h, 'flow')} b={u.num(s.rated.flowM3h, 'flow')} />
                            <Pair a={u.num(s.source_rated.headM, 'head')} b={u.num(s.rated.headM, 'head')} />
                            <Pair a={pct(s.source_rated.efficiencyPct)} b={pct(s.rated.efficiencyPct)} />
                            <Pair a={u.num(s.source_rated.powerKw, 'power')} b={u.num(s.rated.powerKw, 'power')} />
                            <Pair a={u.num(s.source_rated.npshrM, 'head')} b={u.num(s.rated.npshrM, 'head')} />
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="text-xs text-zinc-500 mt-2">Top value: {source.model_code}. Bottom value: {plan.model.model_code}.</p>
                </div>
              )}

              {size && curveSet && curveSet.curves.length > 0 && (
                <div className="grid gap-4 xl:grid-cols-2">
                  <div className="p-4 border border-zinc-800 rounded-lg bg-zinc-900 min-w-0">
                    <h3 className="text-sm font-medium text-zinc-300 mb-2">Tested: <span className="font-mono">{size.source_designation}</span></h3>
                    <CurveSetPreview curves={curveSet.source_curves} />
                  </div>
                  <div className="p-4 border border-blue-900/60 rounded-lg bg-zinc-900 min-w-0">
                    <h3 className="text-sm font-medium text-zinc-300 mb-2">Scaled: <span className="font-mono">{size.size_designation}</span></h3>
                    <CurveSetPreview curves={curveSet.curves} />
                  </div>
                </div>
              )}

              <div className="p-4 border border-zinc-800 rounded-lg bg-zinc-900">
                <h3 className="text-sm font-medium text-zinc-300 mb-3">What will be created</h3>
                <ul className="text-sm text-zinc-300 space-y-1.5">
                  <li>Model <span className="font-mono text-zinc-100">{plan.model.model_code}</span> in {source.family_name}, impeller {u.plain(plan.model.min_impeller_mm, 'length')} to {u.val(plan.model.max_impeller_mm, 'length')}, {plan.model.rated_speed_rpm} rpm
                    {plan.model.suction_size_mm != null && plan.model.discharge_size_mm != null && <>, nozzles DN {plan.model.suction_size_mm} / DN {plan.model.discharge_size_mm}</>}
                  </li>
                  <li>{plan.sizes.length} size{plan.sizes.length === 1 ? '' : 's'} and {plan.sizes.reduce((n, s) => n + s.curve_sets.length, 0)} curve set{plan.sizes.reduce((n, s) => n + s.curve_sets.length, 0) === 1 ? '' : 's'}, marked as scaled</li>
                  {plan.reuses_castings ? (
                    (source.impellers > 0 || source.volutes > 0) && <li>The same impellers and volutes: a speed change needs no new castings</li>
                  ) : (
                    <>
                      {plan.impellers.length > 0 && <li>Impellers: {plan.impellers.map(i => <Mono key={i.source_id} text={i.pattern_number} />)}</li>}
                      {plan.volutes.length > 0 && <li>Volutes: {plan.volutes.map(v => <Mono key={v.source_id} text={v.pattern_number} />)}</li>}
                    </>
                  )}
                  {plan.hydraulics.length > 0 && <li>Impeller and volute combinations: {plan.hydraulics.map(h => <Mono key={h.code} text={h.code} />)}, in development status</li>}
                </ul>
                <p className="text-xs text-zinc-500 mt-3">
                  Angles, vane counts, wear ring clearances and surface finish are kept. Pattern numbers get a suffix you can change afterwards.
                  The parts list, part numbers, motors and prices are set up on the new model in Model setup.
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <button type="button" onClick={create} disabled={saving || plan.model_code_taken}
                    className="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed">
                    {saving ? 'Creating...' : 'Create scaled model'}
                  </button>
                  <span className="text-xs text-zinc-500">Predicted by similarity. Confirm by test before releasing.</span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function fetchPreview(modelId: string, body: unknown): Promise<Plan> {
  // A preview saves nothing; the API client raises no "not saved" banner for it
  return apiPost<Plan>(`/api/geometry/models/${modelId}/scale/preview`, body);
}

function pct(v: number | null): string {
  return v == null ? '--' : v.toFixed(1);
}

/** A factor that counts to its new value as the size or speed changes. */
function Factor({ k }: { k: number }) {
  return <>{factorText(useCountTo(k))}</>;
}

function Tile({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="p-3 rounded bg-zinc-950 border border-zinc-800">
      <div className="text-lg font-mono text-zinc-100">{value}</div>
      <div className="text-xs text-zinc-500">{label}</div>
    </div>
  );
}

function Th({ q, label }: { q: Quantity; label: string }) {
  const u = useUnits();
  return <th className="font-normal py-1 px-3 text-right whitespace-nowrap">{label} ({u.label(q)})</th>;
}

function Pair({ a, b }: { a: string; b: string }) {
  return (
    <td className="py-2 px-3 text-right font-mono whitespace-nowrap">
      <span className="block text-zinc-500">{a || '--'}</span>
      <span className="block text-zinc-100">{b || '--'}</span>
    </td>
  );
}

function Mono({ text }: { text: string | null }) {
  return <span className="font-mono text-zinc-100 mr-2">{text ?? '(no pattern number)'}</span>;
}
