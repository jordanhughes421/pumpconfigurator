import { Loading } from './Loading';
import { useEffect, useRef, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useCurveStore, liquidFor } from '../stores/curveStore';
import { useConfigurationStore, type ConfigurationData } from '../stores/configurationStore';
import { HQChart } from './HQChart';
import { useViewMode } from '../stores/viewModeStore';
import { LiveImpeller } from './Impeller';
import { sweep } from '../lib/motion';
import { EngineeringChecks } from './EngineeringChecks';
import { ViscosityCard } from './ViscosityCard';
import { LiquidDetails } from './LiquidDetails';
import { useUnits } from '../lib/units';
import type { UnitFormat } from '../lib/units';
import { apiGet } from '../lib/api';
import { trimLimits } from '../lib/trimLimits';
import {
  computeFullOperatingPoint, defaultSystemInputs, perPumpSystem, readSystemInputs, systemDesignFlow, type SystemInputs,
  speedLimits,
} from '@magnum-opus/shared';
import { arrangementText } from '../lib/systemNotes';

interface HydraulicOption {
  id: string;
  code: string;
  name: string | null;
  impeller_id: string;
  volute_id: string;
  min_trim_mm: number | null;
  max_trim_mm: number | null;
  status: string;
  is_default: boolean;
}
interface HydraulicsList {
  impellers: Array<{ id: string; pattern_number: string | null; part_number: string | null }>;
  volutes: Array<{ id: string; pattern_number: string | null; part_number: string | null; kind: string }>;
  hydraulics: HydraulicOption[];
}

interface Props {
  config: ConfigurationData;
}

export function HydraulicTab({ config }: Props) {
  const { mode, setMode } = useViewMode();
  const sales = mode === 'sales';
  const ps = config.pumpSize;
  // The chosen impeller and volute combination narrows the model's trim range.
  const { minD, maxD } = trimLimits(config);
  const refSpeed = ps.speedRpm;

  const {
    referenceCurves, scaledCurves, operatingPoint, dutyPerformance, bepFlow, trimMm, speedRpm,
    loading,
    fetchCurves, setTrim, setSpeed, setSystemCurve, setLiquid,
    curveSource, waterCurves, viscous, waterDutyPerformance,
  } = useCurveStore();
  const sg = Number(config.fluidSg) || 1;
  // The liquid's viscosity corrects the curves; follow edits to the liquid details.
  useEffect(() => {
    setLiquid(liquidFor(config));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.fluidViscosityCst, config.numStages, setLiquid]);
  const { updateConfiguration } = useConfigurationStore();
  const u = useUnits();

  // Impeller and volute combinations of this model; the card is hidden when it has none.
  const [hydraulics, setHydraulics] = useState<HydraulicsList | null>(null);
  const modelId = ps.model.id;
  useEffect(() => {
    let live = true;
    apiGet<HydraulicsList>(`/api/pumps/models/${modelId}/hydraulics`)
      .then(d => { if (live) setHydraulics(d); })
      .catch(() => { if (live) setHydraulics(null); });
    return () => { live = false; };
  }, [modelId]);
  const hydraulicOptions = (hydraulics?.hydraulics ?? [])
    .filter(h => h.status !== 'obsolete' || h.id === config.hydraulicId);
  const hydraulicText = (h: HydraulicOption) => {
    const imp = hydraulics?.impellers.find(i => i.id === h.impeller_id);
    const vol = hydraulics?.volutes.find(v => v.id === h.volute_id);
    const bits = [h.name ? `${h.code} (${h.name})` : h.code];
    const impNo = imp?.pattern_number || imp?.part_number;
    const volNo = vol?.pattern_number || vol?.part_number;
    if (impNo) bits.push(`impeller ${impNo}`);
    if (volNo) bits.push(`${vol?.kind ?? 'volute'} ${volNo}`);
    if (h.status !== 'released') bits.push(h.status);
    return bits.join(' · ');
  };

  // System curve H = static + k·Q². People know the static lift and the friction
  // loss at the design flow, not k, so that is what they type; k is derived.
  // The system is saved with the pump and shared with the System page, where pumps
  // in parallel or series and variable speed are worked out. This chart shows one
  // pump, so it draws the system as one pump of the set sees it.
  const dutyFlow = Number(config.dutyFlowM3h);
  const dutyHead = Number(config.dutyHeadM);
  const savedSystem = readSystemInputs(config.systemCurve);
  const [sys, setSys] = useState<SystemInputs>(savedSystem ?? defaultSystemInputs(dutyHead));
  const [showSystem, setShowSystem] = useState(savedSystem !== null);
  const staticM = sys.staticHeadM;
  const frictionM = sys.frictionHeadM;
  const seriesN = sys.arrangement === 'series' ? sys.pumps : 1;
  const onePump = perPumpSystem(sys, dutyFlow);
  const designFlow = systemDesignFlow(sys, dutyFlow);
  const [staticText, setStaticText] = useState('');
  const [frictionText, setFrictionText] = useState('');
  const [rangeText, setRangeText] = useState('');
  useEffect(() => {
    setStaticText(u.num(staticM, 'head'));
    setFrictionText(u.num(frictionM, 'head'));
    setRangeText(sys.staticRangeM > 0 ? u.num(sys.staticRangeM, 'head') : '');
    // Re-format only when the unit system changes; typing keeps its own text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [u.system]);
  useEffect(() => {
    if (showSystem) setSystemCurve(onePump.staticHeadM, onePump.k);
    else setSystemCurve(null, null);
  }, [showSystem, onePump.staticHeadM, onePump.k, setSystemCurve]);

  // Debounced save of the system. Leaving the step (or the page) within the
  // delay saves at once instead of dropping the change.
  const systemTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSystem = useRef<(() => void) | null>(null);
  const changeSystem = (next: SystemInputs) => {
    setSys(next);
    if (systemTimer.current) clearTimeout(systemTimer.current);
    const id = config.id;
    pendingSystem.current = () => { pendingSystem.current = null; updateConfiguration(id, { system_curve: next }); };
    systemTimer.current = setTimeout(() => pendingSystem.current?.(), 500);
  };
  useEffect(() => () => { if (systemTimer.current) clearTimeout(systemTimer.current); pendingSystem.current?.(); }, []);

  // Load curves, then persist the trim/speed in effect so every tab (and the
  // saved configuration) agrees with what this chart shows.
  // A change of liquid viscosity re-trims for the duty on the corrected curve
  const loadedViscosity = useRef<string | null>(null);
  const loadCurves = useCallback(async (forceAutoAsked: boolean) => {
    const visc = String(config.fluidViscosityCst ?? '');
    const forceAuto = forceAutoAsked || (loadedViscosity.current !== null && loadedViscosity.current !== visc);
    loadedViscosity.current = visc;
    const savedTrim = config.impellerTrimMm ? Number(config.impellerTrimMm) : null;
    const result = await fetchCurves(
      config.pumpSizeId,
      Number(config.dutyFlowM3h),
      Number(config.dutyHeadM),
      minD,
      maxD,
      { trimMm: savedTrim, speedRpm: config.speedRpm, forceAuto, hydraulicId: config.hydraulicId, liquid: liquidFor(config), configId: config.id },
    );
    // Compared with what is saved now: the slider may have saved since this function was made
    const now = useConfigurationStore.getState().config;
    const saved = now?.id === config.id ? now : config;
    if (result && (result.trimMm !== (saved.impellerTrimMm ? Number(saved.impellerTrimMm) : null) || result.speedRpm !== saved.speedRpm)) {
      updateConfiguration(config.id, { impeller_trim_mm: result.trimMm, speed_rpm: result.speedRpm });
    }
    // Saved trim/speed are read once per load on purpose; they are outputs of this effect too.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.id, config.pumpSizeId, config.hydraulicId, config.dutyFlowM3h, config.dutyHeadM, config.fluidViscosityCst, minD, maxD, fetchCurves, updateConfiguration]);

  useEffect(() => { loadCurves(false); }, [loadCurves]);

  // Debounced save on trim/speed change
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSave = useRef<(() => void) | null>(null);
  const debouncedSave = useCallback((trimVal: number, speedVal: number) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const save = () => {
      pendingSave.current = null;
      updateConfiguration(config.id, { impeller_trim_mm: trimVal, speed_rpm: speedVal });
    };
    pendingSave.current = save;
    saveTimer.current = setTimeout(save, 500);
  }, [config.id, updateConfiguration]);
  // Leaving the step right after moving the slider still saves the last position
  useEffect(() => () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    pendingSave.current?.();
  }, []);

  // Auto trim runs the curve to its new diameter instead of jumping there
  const [autoTrimming, setAutoTrimming] = useState(false);
  const stopSweep = useRef<(() => void) | null>(null);
  useEffect(() => () => stopSweep.current?.(), []);
  const autoTrim = async () => {
    const from = trimMm;
    // A save still waiting from the slider must not land on top of the new trim
    if (saveTimer.current) clearTimeout(saveTimer.current);
    pendingSave.current = null;
    setAutoTrimming(true);
    try {
      await loadCurves(true);
      stopSweep.current = sweep(from, useCurveStore.getState().trimMm, setTrim, () => { stopSweep.current = null; });
    } finally {
      setAutoTrimming(false);
    }
  };

  const handleTrimChange = (mm: number) => {
    stopSweep.current?.();
    setTrim(mm);
    debouncedSave(mm, speedRpm);
  };

  const handleSpeedChange = (rpm: number) => {
    setSpeed(rpm);
    debouncedSave(trimMm, rpm);
  };

  const handleSystemCurveToggle = (on: boolean) => {
    setShowSystem(on);
    // Turning it on for the first time saves the assumed system, so the other pages show it too
    if (on && !savedSystem) changeSystem(sys);
  };

  const handleStaticText = (text: string) => {
    setStaticText(text);
    const v = Number(text);
    if (text.trim() === '' || !isFinite(v)) return;
    changeSystem({ ...sys, staticHeadM: u.from(v, 'head') });
  };

  const handleFrictionText = (text: string) => {
    setFrictionText(text);
    const v = Number(text);
    if (text.trim() === '' || !isFinite(v) || v < 0) return;
    changeSystem({ ...sys, frictionHeadM: u.from(v, 'head') });
  };

  const handleRangeText = (text: string) => {
    setRangeText(text);
    const v = Number(text);
    if (text.trim() !== '' && (!isFinite(v) || v < 0)) return;
    changeSystem({ ...sys, staticRangeM: text.trim() === '' ? 0 : u.from(v, 'head') });
  };

  const systemAtDuty = staticM + frictionM;
  const systemDutyHead = dutyHead * seriesN;

  // Where the pump runs at the lowest and highest static head (tank levels, seasons).
  const rangeM = sys.staticRangeM;
  const rangeEnds = showSystem && rangeM > 0 && scaledCurves
    ? {
      // Percent of BEP and the operating region are measured against the BEP flow, not the duty flow.
      low: computeFullOperatingPoint(scaledCurves, Math.max(staticM - rangeM, 0) / seriesN, onePump.k, bepFlow ?? undefined),
      high: computeFullOperatingPoint(scaledCurves, (staticM + rangeM) / seriesN, onePump.k, bepFlow ?? undefined),
    }
    : null;

  const trimRatio = maxD > 0 ? trimMm / maxD : 1;

  if (loading && !autoTrimming) return <Loading>Loading curves...</Loading>;
  if (!scaledCurves) return <p className="text-zinc-500 text-sm">No curve data available.</p>;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] gap-4 sm:gap-6">
      {/* Chart */}
      <div className="space-y-4 min-w-0">
        <HQChart
          curveSet={scaledCurves}
          referenceCurves={referenceCurves ?? scaledCurves}
          bepFlow={bepFlow}
          dutyPerformance={dutyPerformance}
          dutyFlow={Number(config.dutyFlowM3h)}
          dutyHead={Number(config.dutyHeadM)}
          npshaM={Number(config.npshaM)}
          operatingPoint={operatingPoint}
          systemHStatic={showSystem ? onePump.staticHeadM : null}
          systemK={showSystem ? onePump.k : null}
          minImpellerMm={minD}
          maxImpellerMm={maxD}
          motorPowerKw={config.motor?.powerKw != null ? Number(config.motor.powerKw) : null}
          systemStaticRange={showSystem ? rangeM / seriesN : 0}
          waterCurveSet={viscous ? waterCurves : null}
          simple={sales}
        />
        <LiquidDetails config={config} compact />
      </div>

      {/* Control Panel. On a phone the trim and its result come before the chart. */}
      <div className="max-sm:contents grid gap-4 content-start items-start sm:grid-cols-2 xl:grid-cols-1">
        {/* Impeller and volute combination */}
        {hydraulicOptions.length > 0 && (
          <div className="p-4 border border-zinc-800 rounded-lg bg-zinc-900">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <label htmlFor="hydraulic-choice" className="text-xs text-zinc-400 font-medium">Impeller and volute</label>
              <Link to={`/catalog/models/${modelId}?tab=hydraulics`} className="text-[10px] text-blue-400 hover:text-blue-300">
                Manage
              </Link>
            </div>
            <select
              id="hydraulic-choice"
              value={config.hydraulicId ?? ''}
              onChange={e => updateConfiguration(config.id, { hydraulic_id: e.target.value || null })}
              className="w-full px-2 py-1 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500"
            >
              <option value="">Not chosen (model limits)</option>
              {hydraulicOptions.map(h => (
                <option key={h.id} value={h.id}>{hydraulicText(h)}</option>
              ))}
            </select>
            <p className="text-xs text-zinc-500 mt-2">
              Sets the impeller diameter range: {u.num(minD, 'length')} to {u.fmt(maxD, 'length')}.
              {config.hydraulic?.status === 'obsolete' && (
                <span className="text-amber-400"> This combination is obsolete.</span>
              )}
            </p>
            {curveSource && config.hydraulicId && (
              <p className={`text-xs mt-1 ${curveSource.match === 'pairing' ? 'text-zinc-500' : 'text-amber-400'}`}>
                {curveSource.note}.{' '}
                {curveSource.match !== 'pairing' && (
                  <Link to={`/catalog/models/${modelId}?tab=hydraulics`} className="underline">Assign curves</Link>
                )}
              </p>
            )}
          </div>
        )}

        {/* Impeller trim and speed */}
        <div className="max-sm:-order-1 p-4 border border-zinc-800 rounded-lg bg-zinc-900">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <h4 className="text-xs text-zinc-400 font-medium">Impeller trim</h4>
            <button
              onClick={autoTrim}
              disabled={autoTrimming}
              className="text-[10px] text-blue-400 hover:text-blue-300"
            >
              Auto trim
            </button>
          </div>
          <div className="flex items-center gap-4">
          <LiveImpeller trimMm={trimMm} minMm={minD} maxMm={maxD} speedRpm={speedRpm}
            cavitating={Number(config.npshaM) > 0 && !!dutyPerformance && dutyPerformance.npshr_m > Number(config.npshaM)} />
          <div className="min-w-0 flex-1">
          <input
            type="range"
            aria-label="Impeller trim diameter"
            aria-valuetext={u.fmt(trimMm, 'length')}
            min={minD}
            max={maxD}
            step={1}
            value={trimMm}
            onChange={e => handleTrimChange(Number(e.target.value))}
            className="w-full accent-blue-500"
          />
          <div className="flex justify-between text-xs font-mono mt-1">
            <span className="text-zinc-500">{u.fmt(minD, 'length')}</span>
            <span className="text-zinc-100 text-sm">{u.fmt(trimMm, 'length')}</span>
            <span className="text-zinc-500">{u.fmt(maxD, 'length')}</span>
          </div>
          </div>
          </div>
          {trimRatio < 0.80 && (
            <p className="mt-2 text-xs text-amber-400">
              Trim ratio {trimRatio.toFixed(3)} is below 0.80 — affinity law accuracy degraded
            </p>
          )}
          <div className="mt-3 pt-3 border-t border-zinc-800 flex items-center gap-2">
            <h4 className="text-xs text-zinc-400 font-medium mr-1">Speed</h4>
            <SpeedInput value={speedRpm} limits={speedLimits(Math.max(refSpeed, ps.model.ratedSpeedRpm ?? 0))} onChange={handleSpeedChange} />
            {speedRpm !== refSpeed && (
              <button
                onClick={() => handleSpeedChange(refSpeed)}
                className="ml-auto text-xs text-blue-400 hover:text-blue-300"
              >
                Reset ({refSpeed})
              </button>
            )}
          </div>
        </div>

        {/* Performance at the duty flow — always shown */}
        <div className="max-sm:-order-1 p-4 border border-zinc-800 rounded-lg bg-zinc-900">
          <h4 className="text-xs text-zinc-400 font-medium mb-2">
            At duty flow <span className="text-zinc-600 font-normal">({u.fmt(Number(config.dutyFlowM3h), 'flow')})</span>
          </h4>
          {dutyPerformance ? (
            <>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <Readout
                  label="Head on curve"
                  value={u.fmt(dutyPerformance.head_m, 'head')}
                  note={headNote(dutyPerformance.head_m, Number(config.dutyHeadM), u)}
                />
                <Readout label="Efficiency" value={`${dutyPerformance.efficiency_pct.toFixed(1)}%`} />
                <Readout label="Power" value={u.fmt(dutyPerformance.power_kw * sg, 'power')} note={sg !== 1 ? `at SG ${sg}` : undefined} />
                <Readout label="NPSH required" value={u.fmt(dutyPerformance.npshr_m, 'head')} />
                <NpshMargin npsha={Number(config.npshaM)} npshr={dutyPerformance.npshr_m} u={u} />
                <Readout
                  label="% of BEP flow"
                  value={`${dutyPerformance.pct_of_bep.toFixed(0)}%`}
                  note={bepFlow ? `BEP ${u.fmt(bepFlow, 'flow', 0)}` : undefined}
                />
              </div>
              <div className="mt-2">
                <RegionBadge region={dutyPerformance.operating_region} />
              </div>
            </>
          ) : (
            <p className="text-xs text-amber-400">
              The duty flow is outside this curve's range at the current trim and speed.
            </p>
          )}
        </div>

        {viscous && (
          <ViscosityCard viscous={viscous} water={waterDutyPerformance} liquid={dutyPerformance} sg={sg} viscosityCst={Number(config.fluidViscosityCst)} />
        )}

        {scaledCurves && <EngineeringChecks config={config} curves={scaledCurves} bepFlow={bepFlow} compact={sales} />}

        {/* Operating Point Readout */}
        {operatingPoint && (
          <div className="p-4 border border-zinc-800 rounded-lg bg-zinc-900">
            <h4 className="text-xs text-zinc-400 font-medium mb-2">Operating point <span className="text-zinc-600 font-normal">(on system curve)</span></h4>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <Readout label="Flow" value={u.fmt(operatingPoint.flow_m3h, 'flow')} />
              <Readout label="Head" value={u.fmt(operatingPoint.head_m, 'head')} />
              <Readout label="Efficiency" value={`${operatingPoint.efficiency_pct.toFixed(1)}%`} />
              <Readout label="Power" value={u.fmt(operatingPoint.power_kw * sg, 'power')} note={sg !== 1 ? `at SG ${sg}` : undefined} />
              <Readout label="NPSH required" value={u.fmt(operatingPoint.npshr_m, 'head')} />
              <Readout label="BEP %" value={`${operatingPoint.pct_of_bep.toFixed(0)}%`} />
            </div>
            <div className="mt-2">
              <RegionBadge region={operatingPoint.operating_region} />
            </div>
          </div>
        )}

        {/* System Curve */}
        {(!sales || showSystem) && <div className="p-4 border border-zinc-800 rounded-lg bg-zinc-900">
          <label className="flex items-center gap-2 text-sm text-zinc-300 mb-2">
            <input
              type="checkbox"
              checked={showSystem}
              onChange={e => handleSystemCurveToggle(e.target.checked)}
              className="rounded border-zinc-600 bg-zinc-800"
            />
            System curve
          </label>
          {!showSystem && (
            <p className="text-xs text-zinc-500">
              Turn on to see where this pump will actually run against your piping.
            </p>
          )}
          {showSystem && (
            <>
              <div className="grid grid-cols-2 gap-3 mt-2 items-end">
                <div>
                  <label htmlFor="sys-static" className="text-xs text-zinc-400 block mb-1">
                    Static head ({u.label('head')})
                  </label>
                  <input
                    id="sys-static"
                    type="number"
                    inputMode="decimal"
                    value={staticText}
                    onChange={e => handleStaticText(e.target.value)}
                    className="w-full px-2 py-1 bg-zinc-800 border border-zinc-700 rounded text-sm font-mono text-zinc-100 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label htmlFor="sys-friction" className="text-xs text-zinc-400 block mb-1">
                    Friction loss at {sys.arrangement === 'parallel' ? u.fmt(designFlow, 'flow', 0) : 'duty flow'} ({u.label('head')})
                  </label>
                  <input
                    id="sys-friction"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    value={frictionText}
                    onChange={e => handleFrictionText(e.target.value)}
                    className="w-full px-2 py-1 bg-zinc-800 border border-zinc-700 rounded text-sm font-mono text-zinc-100 focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>
              <label className="block mt-3">
                <span className="text-xs text-zinc-400 block mb-1">
                  Static head varies by {'\u00B1'} ({u.label('head')}), optional
                </span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={rangeText}
                  onChange={e => handleRangeText(e.target.value)}
                  placeholder="0"
                  className="w-full px-2 py-1 bg-zinc-800 border border-zinc-700 rounded text-sm font-mono text-zinc-100 focus:outline-none focus:border-blue-500"
                />
              </label>
              {rangeEnds && (
                rangeEnds.low && rangeEnds.high ? (
                  <p className="text-xs text-zinc-300 mt-2">
                    Runs between {u.fmt(rangeEnds.high.flow_m3h, 'flow', 0)} and {u.fmt(rangeEnds.low.flow_m3h, 'flow', 0)}
                    {bepFlow ? ` (${Math.round((rangeEnds.high.flow_m3h / bepFlow) * 100)}% to ${Math.round((rangeEnds.low.flow_m3h / bepFlow) * 100)}% of BEP)` : ''}.
                    {[rangeEnds.low, rangeEnds.high].some(p => p.operating_region === 'outside') && (
                      <span className="text-amber-400"> Part of that range is outside the allowable operating region.</span>
                    )}
                  </p>
                ) : (
                  <p className="text-xs text-amber-400 mt-2">
                    At one end of that range the system curve does not cross the pump curve.
                  </p>
                )
              )}
              <p className="text-xs text-zinc-500 mt-2">
                System needs {u.fmt(systemAtDuty, 'head')} at {u.fmt(designFlow, 'flow')}
                {Math.abs(systemAtDuty - systemDutyHead) < 0.05
                  ? `, matching the duty head${sys.arrangement === 'single' ? '' : ' of the pumps together'}.`
                  : `; the duty head is ${u.fmt(systemDutyHead, 'head')}${sys.arrangement === 'series' ? ` for the ${sys.pumps} pumps` : ''}.`}{' '}
                Static head is the lift and pressure difference with no flow. Friction loss grows with the square of flow.
              </p>
              <p className="text-xs text-zinc-400 mt-2">
                {sys.arrangement !== 'single' && `${arrangementText(sys)}: the chart shows one pump with all of them running. `}
                <Link to={`/projects/${config.projectId}/configure/${config.id}/system`} className="text-blue-400 hover:text-blue-300">
                  {sys.arrangement === 'single' ? 'Pumps in parallel or series, and variable speed' : 'Open the system'}
                </Link>
              </p>
            </>
          )}
        </div>}
        {sales && !showSystem && (
          <p className="text-xs text-zinc-500 sm:col-span-2 xl:col-span-1 px-1">
            The system curve, catalog curve tools and every check are in Full detail.{' '}
            <button type="button" onClick={() => setMode('engineering')} className="text-blue-400 hover:text-blue-300">Show full detail</button>
          </p>
        )}
        {!sales && <p className="text-xs text-zinc-500 sm:col-span-2 xl:col-span-1 px-1">
          These curves come from the catalog.{' '}
          <Link to="/catalog?tab=pumps" state={{ size: config.pumpSizeId }} className="text-blue-400 hover:text-blue-300">
            Open the curves for {config.pumpSize.sizeDesignation}
          </Link>{' '}
          to reshape them, add trims or check a factory test.
        </p>}
      </div>
    </div>
  );
}

function Readout({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <span className="text-xs text-zinc-500">{label}</span>
      <div className="font-mono text-zinc-100">{value}</div>
      {note && <div className="text-[10px] text-zinc-500">{note}</div>}
    </div>
  );
}

function headNote(curveHead: number, dutyHead: number, u: UnitFormat): string | undefined {
  if (!(dutyHead > 0)) return undefined;
  const pct = ((curveHead - dutyHead) / dutyHead) * 100;
  if (Math.abs(pct) < 0.05) return `matches duty ${u.fmt(dutyHead, 'head')}`;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}% vs duty ${u.fmt(dutyHead, 'head')}`;
}

function NpshMargin({ npsha, npshr, u }: { npsha: number; npshr: number; u: UnitFormat }) {
  if (!(npsha > 0)) return <Readout label="NPSH margin" value="--" note="No NPSHa entered" />;
  const margin = npsha - npshr;
  return (
    <div>
      <span className="text-xs text-zinc-500">NPSH margin</span>
      <div className={`font-mono ${margin < 0 ? 'text-red-400' : 'text-zinc-100'}`}>{u.fmt(margin, 'head')}</div>
      <div className="text-[10px] text-zinc-500">NPSHa {u.fmt(npsha, 'head')}</div>
    </div>
  );
}

function RegionBadge({ region }: { region: string }) {
  const styles: Record<string, string> = {
    POR: 'bg-green-900/50 text-green-400 border-green-800',
    AOR: 'bg-amber-900/50 text-amber-400 border-amber-800',
    outside: 'bg-red-900/50 text-red-400 border-red-800',
  };
  const labels: Record<string, string> = {
    POR: 'Preferred operating region',
    AOR: 'Allowable operating region',
    outside: 'Outside operating region',
  };
  return (
    <span className={`px-2 py-1 text-xs rounded border ${styles[region] || styles.outside}`}>
      {labels[region] || region}
    </span>
  );
}

/** The running speed. A speed the pump cannot have is said so and not used, so half-typed numbers never reach the curves. */
function SpeedInput({ value, limits, onChange }: { value: number; limits: { min: number; max: number }; onChange: (rpm: number) => void }) {
  const [text, setText] = useState(String(value));
  const last = useRef(value);
  useEffect(() => {
    if (value !== last.current) { last.current = value; setText(String(value)); }
  }, [value]);
  const ok = (t: string) => { const n = Number(t); return Number.isInteger(n) && n >= limits.min && n <= limits.max; };
  const wrong = !ok(text);
  return (
    <>
      <input
        type="number"
        aria-label="Speed in rpm"
        aria-invalid={wrong}
        min={limits.min}
        max={limits.max}
        value={text}
        onChange={e => {
          setText(e.target.value);
          if (ok(e.target.value)) { last.current = Number(e.target.value); onChange(last.current); }
        }}
        onBlur={() => { if (wrong) setText(String(value)); }}
        className={`w-24 px-2 py-1 bg-zinc-800 border rounded text-sm font-mono text-zinc-100 focus:outline-none ${wrong ? 'border-amber-500' : 'border-zinc-700 focus:border-blue-500'}`}
      />
      <span className="text-xs text-zinc-400" role={wrong ? 'status' : undefined}>{wrong ? `${limits.min} to ${limits.max} rpm` : 'rpm'}</span>
    </>
  );
}
