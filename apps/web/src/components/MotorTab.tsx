import { Loading } from './Loading';
import { useEffect, useMemo, useState } from 'react';
import { evaluateCurve, motorFit, SIZING_LABELS, type SizingBasis } from '@magnum-opus/shared';
import { trimLimits } from '../lib/trimLimits';
import { apiGet } from '../lib/api';
import { useConfigurationStore, type ConfigurationData } from '../stores/configurationStore';
import type { CertificationCode } from '@magnum-opus/shared';
import { useUnits } from '../lib/units';
import { useCurveStore, liquidFor } from '../stores/curveStore';
import { useSalesView } from '../stores/viewModeStore';
import { DriveChoice } from './DriveChoice';

const PREFS_KEY = 'magnum-opus.motorSizing';
interface Prefs { basis: SizingBasis | null; useServiceFactor: boolean; enclosure: string; vfdOnly: boolean }
function loadPrefs(): Prefs {
  const fallback: Prefs = { basis: null, useServiceFactor: false, enclosure: '', vfdOnly: false };
  try { return { ...fallback, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }; } catch { return fallback; }
}
const chip = (on: boolean) => `px-2.5 py-1 rounded-full border text-xs transition-colors ${
  on ? 'border-brand-line bg-brand-soft text-brand' : 'border-line-strong text-ink-muted hover:border-ink-muted'}`;

interface Motor {
  id: string;
  manufacturer: string;
  modelNumber: string;
  powerKw: string;
  powerHp: string;
  speedRpm: number;
  poles: number;
  voltage: string;
  enclosure: string;
  frame: string;
  efficiencyClass: string;
  fullLoadEfficiency: string;
  serviceFactor: string;
  fullLoadAmps?: string | null;
  phase?: number;
  isInverterDuty: boolean;
  domesticManufactured: boolean;
  fmApproved: boolean;
  ulListed: boolean;
  hazardousClass: string | null;
}

interface Props {
  config: ConfigurationData;
  certs: CertificationCode[];
}

export function MotorTab({ config, certs }: Props) {
  const [motors, setMotors] = useState<Motor[]>([]);
  const [loading, setLoading] = useState(true);
  const { updateConfiguration } = useConfigurationStore();
  const selectedId = config.motorOptionId;
  const u = useUnits();
  const { dutyPerformance: loadedDuty, scaledCurves: loadedCurves, curvesFor, speedRpm: loadedSpeed, fetchCurves, viscous: loadedViscous } = useCurveStore();
  // The curve store is shared by every page: curves of the pump last opened elsewhere must not size this motor.
  const own = curvesFor === config.id;
  const dutyPerformance = own ? loadedDuty : null;
  const scaledCurves = own ? loadedCurves : null;
  const curveSpeed = own ? loadedSpeed : 0;
  const viscous = own ? loadedViscous : null;
  const [prefs, setPrefsRaw] = useState<Prefs>(loadPrefs);
  // A motor range is long, so the list starts with the motors that fit
  const [showAll, setShowAll] = useState(false);
  // Simple view: once a motor is chosen the list folds away until someone wants another
  const simple = useSalesView();
  const [browse, setBrowse] = useState(false);
  const setPrefs = (p: Partial<Prefs>) => setPrefsRaw(prev => {
    const next = { ...prev, ...p };
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* keep in memory */ }
    return next;
  });
  // API 610 jobs start on the API margins; everything else on duty point plus 10%.
  const basis: SizingBasis = prefs.basis ?? (certs.includes('API610') ? 'api610' : 'duty');

  // Duty power comes from the curves; load them if this tab is opened first.
  useEffect(() => {
    if (own) return;
    fetchCurves(
      config.pumpSizeId, Number(config.dutyFlowM3h), Number(config.dutyHeadM),
      trimLimits(config).minD, trimLimits(config).maxD,
      { trimMm: config.impellerTrimMm ? Number(config.impellerTrimMm) : null, speedRpm: config.speedRpm, hydraulicId: config.hydraulicId, liquid: liquidFor(config), configId: config.id },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.id]);

  const pumpSpeed = curveSpeed || config.speedRpm || config.pumpSize.speedRpm;
  const dutyPowerKw = dutyPerformance ? dutyPerformance.power_kw * (Number(config.fluidSg) || 1) : null;
  // Highest power anywhere on the selected impeller's curve.
  const endOfCurveKw = useMemo(() => {
    if (!scaledCurves) return null;
    const c = scaledCurves.PQ;
    let max = -Infinity;
    for (let i = 0; i <= 100; i++) {
      const v = evaluateCurve(c, c.valid_q_min + ((c.valid_q_max - c.valid_q_min) * i) / 100);
      if (isFinite(v) && v > max) max = v;
    }
    return isFinite(max) ? max * (Number(config.fluidSg) || 1) : null;
  }, [scaledCurves, config.fluidSg]);
  const sizing = { basis, dutyKw: dutyPowerKw, endOfCurveKw, useServiceFactor: prefs.useServiceFactor };
  const fit = (m: Motor) => motorFit(
    sizing, { powerKw: Number(m.powerKw), serviceFactor: Number(m.serviceFactor) || 1, speedRpm: m.speedRpm }, pumpSpeed,
  );
  const canSize = basis === 'endOfCurve' ? endOfCurveKw !== null : dutyPowerKw !== null;

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams();
    params.set('modelId', config.pumpSize.model.id);
    if (certs.length > 0) params.set('certs', certs.join(','));

    // Only the answer for the current certifications is shown
    let live = true;
    apiGet<Motor[]>(`/api/motors/options?${params}`)
      .then(m => { if (live) setMotors(m); })
      .catch(() => { if (live) setMotors([]); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [config.pumpSize.model.id, certs]);

  const handleSelect = (motorId: string) => {
    setBrowse(false);
    updateConfiguration(config.id, { motor_option_id: motorId });
  };

  if (loading) return <Loading>Loading motors...</Loading>;

  const enclosures = [...new Set(motors.map(m => m.enclosure))].sort();
  const enclosure = enclosures.includes(prefs.enclosure) ? prefs.enclosure : '';
  const shown = motors.filter(m => (!enclosure || m.enclosure === enclosure) && (!prefs.vfdOnly || m.isInverterDuty));
  // Suitable motors first, smallest rating first; the smallest suitable one is the recommendation.
  const sorted = [...shown].sort((a, b) => {
    const fa = fit(a).ok ? 0 : 1, fb = fit(b).ok ? 0 : 1;
    return fa - fb || Number(a.powerKw) - Number(b.powerKw);
  });
  const recommended = canSize ? sorted.find(m => fit(m).ok) ?? null : null;
  const SHORT = 8;
  const fitting = sorted.filter(m => fit(m).ok || m.id === selectedId);
  const listed = canSize && !showAll && fitting.length > 0 ? fitting.slice(0, SHORT) : sorted;
  const recommendedId = recommended?.id ?? null;
  const showList = !simple || browse || !motors.some(m => m.id === selectedId);
  const selected = motors.find(m => m.id === selectedId) ?? null;
  const power = (kw: number) => (u.system === 'us' ? u.fmt(kw, 'power', 0) : `${Number(kw.toFixed(2))} ${u.label('power')}`);

  return (
    <div>
      {!showList && selected && (
        <div className="anim-rise mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-brand-line bg-brand-soft p-4">
          <div className="min-w-0">
            <p className="font-medium text-ink">{power(Number(selected.powerKw))} motor, {selected.speedRpm} rpm</p>
            <p className="mt-0.5 text-xs text-ink-muted break-words">{selected.manufacturer} {selected.modelNumber} {'\u00B7'} {selected.enclosure} {'\u00B7'} frame {selected.frame} {'\u00B7'} {selected.efficiencyClass}</p>
          </div>
          <button type="button" onClick={() => setBrowse(true)} className="px-3 py-1.5 text-sm rounded border border-line-strong text-ink-soft hover:bg-tone">Change motor</button>
        </div>
      )}
      <div className="mb-3 p-3 sm:p-4 border border-line rounded-lg bg-white space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <div>
              <dt className="text-xs text-ink-muted">Power at duty</dt>
              <dd className="tabular-nums text-ink">{dutyPowerKw !== null ? u.fmt(dutyPowerKw, 'power') : '--'}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Highest on the curve</dt>
              <dd className="tabular-nums text-ink">{endOfCurveKw !== null ? u.fmt(endOfCurveKw, 'power') : '--'}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Pump speed</dt>
              <dd className="tabular-nums text-ink">{pumpSpeed} rpm</dd>
            </div>
            {Number(config.fluidSg) !== 1 && (
              <div>
                <dt className="text-xs text-ink-muted">Specific gravity</dt>
                <dd className="tabular-nums text-ink">{Number(config.fluidSg)}</dd>
              </div>
            )}
            {viscous && (
              <div>
                <dt className="text-xs text-ink-muted">Viscosity correction</dt>
                <dd className="tabular-nums text-ink" title={viscous.note}>Efficiency {'\u00D7'} {viscous.cEta.toFixed(3)}</dd>
              </div>
            )}
          </dl>
          {recommended && recommended.id !== selectedId && (
            <button onClick={() => handleSelect(recommended.id)} className="px-3 py-1.5 rounded bg-brand text-white text-xs font-medium hover:bg-brand-dark">
              Use recommended: {power(Number(recommended.powerKw))} {recommended.enclosure}
            </button>
          )}
        </div>

        {showList && <SizingOptions simple={simple}>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-muted">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Size the motor for">
            <span className="mr-0.5">Size for</span>
            {(Object.keys(SIZING_LABELS) as SizingBasis[]).map(b => (
              <button key={b} type="button" aria-pressed={basis === b} onClick={() => setPrefs({ basis: b })} className={chip(basis === b)}>
                {SIZING_LABELS[b]}
              </button>
            ))}
          </div>
          {enclosures.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Enclosure">
              <span className="mr-0.5">Enclosure</span>
              <button type="button" aria-pressed={!enclosure} onClick={() => setPrefs({ enclosure: '' })} className={chip(!enclosure)}>Any</button>
              {enclosures.map(e => (
                <button key={e} type="button" aria-pressed={enclosure === e} onClick={() => setPrefs({ enclosure: e })} className={chip(enclosure === e)}>{e}</button>
              ))}
            </div>
          )}
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={prefs.vfdOnly} onChange={e => setPrefs({ vfdOnly: e.target.checked })} className="rounded border-line-strong bg-white" />
            For a VFD (inverter duty only)
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={prefs.useServiceFactor} onChange={e => setPrefs({ useServiceFactor: e.target.checked })} className="rounded border-line-strong bg-white" />
            Count the service factor
          </label>
        </div>

        <p className="text-xs leading-relaxed text-ink-muted">
          {basis === 'duty' && 'A motor fits when its rating covers the duty power plus 10%.'}
          {basis === 'endOfCurve' && 'A motor fits when its rating covers the highest power anywhere on the selected impeller curve, so it cannot be overloaded at any flow.'}
          {basis === 'api610' && `A motor fits when its rating covers the duty power times the API 610 margin: 125% up to ${u.fmt(22, 'power', 0)}, 115% up to ${u.fmt(55, 'power', 0)}, 110% above.`}
          {prefs.useServiceFactor ? ' The service factor counts as usable power.' : ''}
          {prefs.vfdOnly && prefs.useServiceFactor ? ' On a VFD the service factor is normally taken as 1.0, so check this with the motor maker.' : ''}
          {' '}The speed must be within 3% of the pump speed.
        </p>
        </SizingOptions>}
        {!canSize && <p className="text-xs text-warn">Power is not available for this pump, so motors are listed without a size check.</p>}
        {canSize && recommendedId === null && shown.length > 0 && (
          <p className="text-xs text-warn">No motor in this list meets both the power and the speed. Try another enclosure or sizing rule.</p>
        )}
        {selected && canSize && !fit(selected).ok && (
          <p className="text-xs text-warn">
            The selected motor ({selected.modelNumber}) does not meet this sizing rule
            {fit(selected).powerOk === false ? `: it is rated ${power(Number(selected.powerKw))}` : ''}
            {!fit(selected).speedOk ? `${fit(selected).powerOk === false ? ' and' : ':'} its speed is ${selected.speedRpm} rpm` : ''}.
          </p>
        )}
      </div>
      {showList && <>
      <div className="border border-line rounded-lg overflow-hidden">
        <div className="overflow-x-auto"><table className="max-lg:whitespace-nowrap w-full text-sm">
          <thead>
            <tr className="bg-white border-b border-line">
              <th className="text-left px-3 py-2 text-ink-muted font-medium">Model</th>
              <th className="text-right px-3 py-2 text-ink-muted font-medium">Power</th>
              <th className="text-right px-3 py-2 text-ink-muted font-medium">Load at duty</th>
              <th className="text-right px-3 py-2 text-ink-muted font-medium">Speed</th>
              <th className="text-left px-3 py-2 text-ink-muted font-medium">Enclosure</th>
              {!simple && <th className="text-left px-3 py-2 text-ink-muted font-medium">Frame</th>}
              {!simple && <th className="text-left px-3 py-2 text-ink-muted font-medium">Class</th>}
              <th className="text-right px-3 py-2 text-ink-muted font-medium">Eff %</th>
              {!simple && <th className="text-right px-3 py-2 text-ink-muted font-medium">SF</th>}
              {!simple && <th className="text-center px-3 py-2 text-ink-muted font-medium">VFD</th>}
              {!simple && <th className="text-center px-3 py-2 text-ink-muted font-medium">Domestic</th>}
              <th className="px-3 py-2 sticky right-0 bg-white"></th>
            </tr>
          </thead>
          <tbody>
            {listed.map(m => {
              const f = fit(m);
              const isSelected = m.id === selectedId;
              return (
                <tr
                  key={m.id}
                  className={`border-b border-line transition-colors ${
                    isSelected ? 'bg-brand-soft' : 'hover:bg-tone/50'
                  }`}
                >
                  <td className="px-3 py-2 tabular-nums text-xs text-ink">
                    {m.modelNumber}
                    <div className="md:hidden mt-0.5 text-xs text-ink-muted">
                      {u.system === 'us' ? u.fmt(Number(m.powerKw), 'power', 0) : `${Number(m.powerKw)} kW`} {'\u00B7'} {m.speedRpm} rpm {'\u00B7'} {m.enclosure}
                    </div>
                    <div className="mt-0.5 font-sans text-xs whitespace-normal max-md:max-w-[15rem]">
                      {m.id === recommendedId ? (
                        <span className="text-ok">Recommended: smallest motor that fits{f.nonOverloading ? ', non-overloading' : ''}</span>
                      ) : f.ok ? (
                        <span className="text-ink-muted">Fits{f.nonOverloading === false ? ', but can overload toward the end of the curve' : ''}</span>
                      ) : (
                        <span className="text-warn">
                          {[f.powerOk === false ? 'undersized for this sizing rule' : null, !f.speedOk ? `speed differs from the pump (${pumpSpeed} rpm)` : null]
                            .filter(Boolean).join(', ').replace(/^./, c => c.toUpperCase()) || '\u00A0'}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2 tabular-nums text-right text-ink-soft">{u.system === 'us' ? u.fmt(Number(m.powerKw), 'power', 0) : `${Number(m.powerKw)} kW`}</td>
                  <td className={`px-3 py-2 tabular-nums text-right ${f.load !== null && f.load > 1 ? 'text-warn' : 'text-ink-muted'}`}>
                    {f.load !== null ? `${Math.round(f.load * 100)}%` : ''}
                  </td>
                  <td className="px-3 py-2 tabular-nums text-right text-ink-soft">{m.speedRpm}</td>
                  <td className="px-3 py-2 text-ink-soft">{m.enclosure}</td>
                  {!simple && <td className="px-3 py-2 tabular-nums text-ink-muted">{m.frame}</td>}
                  {!simple && <td className="px-3 py-2 text-ink-muted">{m.efficiencyClass}</td>}
                  <td className="px-3 py-2 tabular-nums text-right text-ink-soft">{Number(m.fullLoadEfficiency).toFixed(1)}</td>
                  {!simple && <td className="px-3 py-2 tabular-nums text-right text-ink-muted">{Number(m.serviceFactor).toFixed(2)}</td>}
                  {!simple && <td className="px-3 py-2 text-center">{m.isInverterDuty ? '\u2713' : ''}</td>}
                  {!simple && <td className="px-3 py-2 text-center">{m.domesticManufactured ? '\u2713' : ''}</td>}
                  <td className="px-3 py-2 sticky right-0 bg-white max-lg:shadow-[-8px_0_8px_-6px_rgba(22,33,28,0.2)]">
                    <button
                      onClick={() => handleSelect(m.id)}
                      className={`px-2 py-1 text-xs rounded ${
                        isSelected
                          ? 'bg-brand text-white'
                          : 'bg-tone text-ink-soft border border-line-strong hover:bg-tone-strong'
                      }`}
                    >
                      {isSelected ? 'Selected' : 'Select'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      </div>
      {sorted.length > listed.length && (
        <button type="button" onClick={() => setShowAll(true)} className="mt-2 text-xs text-brand hover:text-brand-dark">
          Show all {sorted.length} motors
        </button>
      )}
      {showAll && canSize && fitting.length > 0 && sorted.length > SHORT && (
        <button type="button" onClick={() => setShowAll(false)} className="mt-2 text-xs text-brand hover:text-brand-dark">
          Show only the motors that fit
        </button>
      )}
      {motors.length > 0 && shown.length === 0 && (
        <p className="text-ink-muted text-sm mt-4">No motors match the enclosure and VFD choices above.</p>
      )}
      {motors.length === 0 && (
        <p className="text-ink-muted text-sm mt-4">No motors match the current filters.</p>
      )}
      </>}
      <DriveChoice config={config} motor={selected ?? (config.motor as Motor | null)} />
    </div>
  );
}

/** The sizing rule and filters: in view in Full detail, one line to open in the Simple view. */
function SizingOptions({ simple, children }: { simple: boolean; children: React.ReactNode }) {
  if (!simple) return <>{children}</>;
  return (
    <details className="text-xs">
      <summary className="cursor-pointer select-none text-brand hover:text-brand-dark">Sizing rule and filters</summary>
      <div className="mt-3 space-y-3">{children}</div>
    </details>
  );
}
