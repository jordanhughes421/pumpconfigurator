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
const chip = (on: boolean) => `inline-flex min-h-[2.25rem] items-center rounded border px-3 text-sm ${
  on ? 'border-brand bg-brand-soft font-medium text-brand' : 'border-line-strong bg-white text-ink-soft hover:border-ink-muted hover:bg-tone'}`;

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
  // Once a motor is chosen the list folds away until someone wants another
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
  const showList = browse || !motors.some(m => m.id === selectedId);
  const selected = motors.find(m => m.id === selectedId) ?? null;
  const power = (kw: number) => (u.system === 'us' ? u.fmt(kw, 'power', 0) : `${Number(kw.toFixed(2))} ${u.label('power')}`);

  const facts = (m: Motor) => [
    m.enclosure, `frame ${m.frame}`, m.efficiencyClass, `${Number(m.fullLoadEfficiency).toFixed(1)}% efficient`,
    ...(simple ? [] : [`service factor ${Number(m.serviceFactor).toFixed(2)}`, m.isInverterDuty && 'inverter duty', m.domesticManufactured && 'domestic']),
  ].filter(Boolean).join(', ');

  return (
    <div className={`space-y-6 ${simple ? 'max-w-5xl' : 'max-w-6xl'}`}>
      <section aria-labelledby="motor-heading" className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h2 id="motor-heading" className="text-base font-semibold text-ink">Motor</h2>
            {selected ? (
              <>
                <p className="mt-1 text-xl font-bold tabular-nums text-ink">{power(Number(selected.powerKw))}, {selected.speedRpm} rpm</p>
                <p className="text-sm text-ink-soft break-words">{selected.manufacturer} {selected.modelNumber}</p>
                <p className="text-sm text-ink-muted">{facts(selected)}</p>
              </>
            ) : (
              <p className="mt-1 text-sm text-ink-soft">
                {recommended ? 'Take the smallest motor that fits, or pick another below.' : 'Pick a motor below.'}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {recommended && recommended.id !== selectedId && (
              <button type="button" onClick={() => handleSelect(recommended.id)} className={`btn ${selected ? '' : 'btn-primary'}`}>
                Use recommended: {power(Number(recommended.powerKw))} {recommended.enclosure}
              </button>
            )}
            {selected && (showList
              ? <button type="button" onClick={() => setBrowse(false)} className="btn">Keep this motor</button>
              : <button type="button" onClick={() => setBrowse(true)} className="btn">Change motor</button>)}
          </div>
        </div>

        <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-3 border-t border-line pt-3">
          <Need label="Power at duty" value={dutyPowerKw !== null ? u.fmt(dutyPowerKw, 'power') : '--'} />
          <Need label="Highest on the curve" value={endOfCurveKw !== null ? u.fmt(endOfCurveKw, 'power') : '--'} />
          <Need label="Pump speed" value={`${pumpSpeed} rpm`} />
          {Number(config.fluidSg) !== 1 && <Need label="Specific gravity" value={String(Number(config.fluidSg))} />}
          {viscous && <Need label="Viscosity correction" value={`Efficiency \u00D7 ${viscous.cEta.toFixed(3)}`} title={viscous.note} />}
        </dl>
        {showList && <SizingOptions simple={simple} now={`${SIZING_LABELS[basis]}, ${enclosure || 'any enclosure'}${prefs.vfdOnly ? ', inverter duty only' : ''}${prefs.useServiceFactor ? ', with service factor' : ''}`}>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Size the motor for">
            <span className="w-24 text-sm text-ink-soft max-sm:w-full">Size for</span>
            {(Object.keys(SIZING_LABELS) as SizingBasis[]).map(b => (
              <button key={b} type="button" aria-pressed={basis === b} onClick={() => setPrefs({ basis: b })} className={chip(basis === b)}>
                {SIZING_LABELS[b]}
              </button>
            ))}
          </div>
          {enclosures.length > 1 && (
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Enclosure">
              <span className="w-24 text-sm text-ink-soft max-sm:w-full">Enclosure</span>
              <button type="button" aria-pressed={!enclosure} onClick={() => setPrefs({ enclosure: '' })} className={chip(!enclosure)}>Any</button>
              {enclosures.map(e => (
                <button key={e} type="button" aria-pressed={enclosure === e} onClick={() => setPrefs({ enclosure: e })} className={chip(enclosure === e)}>{e}</button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-x-6 text-sm text-ink-soft">
            <label className="flex cursor-pointer items-center gap-2 py-1.5">
              <input type="checkbox" checked={prefs.vfdOnly} onChange={e => setPrefs({ vfdOnly: e.target.checked })} className="h-4 w-4" />
              For a VFD (inverter duty only)
            </label>
            <label className="flex cursor-pointer items-center gap-2 py-1.5">
              <input type="checkbox" checked={prefs.useServiceFactor} onChange={e => setPrefs({ useServiceFactor: e.target.checked })} className="h-4 w-4" />
              Count the service factor
            </label>
          </div>

        <p className="text-xs text-ink-muted">
          {basis === 'duty' && 'A motor fits when its rating covers the duty power plus 10%.'}
          {basis === 'endOfCurve' && 'A motor fits when its rating covers the highest power anywhere on the selected impeller curve, so it cannot be overloaded at any flow.'}
          {basis === 'api610' && `A motor fits when its rating covers the duty power times the API 610 margin: 125% up to ${u.fmt(22, 'power', 0)}, 115% up to ${u.fmt(55, 'power', 0)}, 110% above.`}
          {prefs.useServiceFactor ? ' The service factor counts as usable power.' : ''}
          {prefs.vfdOnly && prefs.useServiceFactor ? ' On a VFD the service factor is normally taken as 1.0, so check this with the motor maker.' : ''}
          {' '}The speed must be within 3% of the pump speed.
        </p>
        </SizingOptions>}
        {!canSize && <p className="mt-3 text-sm text-warn">Power is not available for this pump, so motors are listed without a size check.</p>}
        {canSize && recommendedId === null && shown.length > 0 && (
          <p className="mt-3 text-sm text-warn">No motor in this list meets both the power and the speed. Try another enclosure or sizing rule.</p>
        )}
        {selected && canSize && !fit(selected).ok && (
          <p className="mt-3 text-sm text-warn">
            The selected motor ({selected.modelNumber}) does not meet this sizing rule
            {fit(selected).powerOk === false ? `: it is rated ${power(Number(selected.powerKw))}` : ''}
            {!fit(selected).speedOk ? `${fit(selected).powerOk === false ? ' and' : ':'} its speed is ${selected.speedRpm} rpm` : ''}.
          </p>
        )}
      </section>
      {showList && <div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm lg:whitespace-nowrap">
          <thead>
            <tr className="border-b border-line text-xs">
              <th className="text-left px-3 py-2.5 font-medium text-ink-muted">Motor</th>
              <th className="text-right px-3 py-2.5 font-medium text-ink-muted max-md:hidden">Power</th>
              <th className="text-right px-3 py-2.5 font-medium text-ink-muted max-md:hidden">Load at duty</th>
              <th className="text-right px-3 py-2.5 font-medium text-ink-muted max-md:hidden">Speed</th>
              <th className="text-left px-3 py-2.5 font-medium text-ink-muted max-md:hidden">Enclosure</th>
              {!simple && <th className="text-left px-3 py-2.5 font-medium text-ink-muted max-md:hidden">Frame</th>}
              {!simple && <th className="text-left px-3 py-2.5 font-medium text-ink-muted max-md:hidden">Class</th>}
              <th className="text-right px-3 py-2.5 font-medium text-ink-muted max-md:hidden">Eff %</th>
              {!simple && <th className="text-right px-3 py-2.5 font-medium text-ink-muted max-md:hidden">SF</th>}
              {!simple && <th className="text-center px-3 py-2.5 font-medium text-ink-muted max-md:hidden">VFD</th>}
              {!simple && <th className="text-center px-3 py-2.5 font-medium text-ink-muted max-md:hidden">Domestic</th>}
              <th className="px-3 py-2"><span className="sr-only">Choose</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {listed.map(m => {
              const f = fit(m);
              const isSelected = m.id === selectedId;
              return (
                <tr key={m.id} className={isSelected ? 'bg-brand-soft' : 'hover:bg-ground'}>
                  <td className="px-3 py-2.5 text-ink">
                    <div className="font-semibold md:hidden">{power(Number(m.powerKw))}, {m.speedRpm} rpm</div>
                    <div className="break-words md:font-medium">{m.modelNumber}</div>
                    <div className="text-xs text-ink-muted md:hidden">
                      {f.load !== null ? `${Math.round(f.load * 100)}% load at duty, ` : ''}{facts(m)}
                    </div>
                    <div className="text-xs">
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
                  <td className="px-3 py-2.5 max-md:hidden tabular-nums text-right font-semibold text-ink">{power(Number(m.powerKw))}</td>
                  <td className={`px-3 py-2.5 max-md:hidden tabular-nums text-right ${f.load !== null && f.load > 1 ? 'text-warn' : 'text-ink-muted'}`}>
                    {f.load !== null ? `${Math.round(f.load * 100)}%` : ''}
                  </td>
                  <td className="px-3 py-2.5 max-md:hidden tabular-nums text-right text-ink-soft">{m.speedRpm}</td>
                  <td className="px-3 py-2.5 max-md:hidden text-ink-soft">{m.enclosure}</td>
                  {!simple && <td className="px-3 py-2.5 max-md:hidden tabular-nums text-ink-muted">{m.frame}</td>}
                  {!simple && <td className="px-3 py-2.5 max-md:hidden text-ink-muted">{m.efficiencyClass}</td>}
                  <td className="px-3 py-2.5 max-md:hidden tabular-nums text-right text-ink-soft">{Number(m.fullLoadEfficiency).toFixed(1)}</td>
                  {!simple && <td className="px-3 py-2.5 max-md:hidden tabular-nums text-right text-ink-muted">{Number(m.serviceFactor).toFixed(2)}</td>}
                  {!simple && <td className="px-3 py-2.5 max-md:hidden text-center">{m.isInverterDuty ? 'Yes' : ''}</td>}
                  {!simple && <td className="px-3 py-2.5 max-md:hidden text-center">{m.domesticManufactured ? 'Yes' : ''}</td>}
                  <td className={`sticky right-0 px-3 py-2 text-right ${isSelected ? 'bg-brand-soft' : 'bg-white'}`}>
                    <button type="button" onClick={() => handleSelect(m.id)} className={isSelected ? 'btn border-brand !bg-brand-soft text-brand' : 'btn'}>
                      {isSelected ? 'Selected' : 'Select'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {sorted.length > listed.length && (
        <button type="button" onClick={() => setShowAll(true)} className="link mt-2 py-2 text-sm">
          Show all {sorted.length} motors
        </button>
      )}
      {showAll && canSize && fitting.length > 0 && sorted.length > SHORT && (
        <button type="button" onClick={() => setShowAll(false)} className="link mt-2 py-2 text-sm">
          Show only the motors that fit
        </button>
      )}
      {motors.length > 0 && shown.length === 0 && (
        <p className="text-ink-muted text-sm mt-4">No motors match the enclosure and VFD choices above.</p>
      )}
      {motors.length === 0 && (
        <p className="text-ink-muted text-sm mt-4">No motors match the current filters.</p>
      )}
      </div>}
      <DriveChoice config={config} motor={selected ?? (config.motor as Motor | null)} />
    </div>
  );
}

function Need({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <div>
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="text-sm font-semibold tabular-nums text-ink" title={title}>{value}</dd>
    </div>
  );
}

/** The sizing rule and filters behind one line that says what is set: closed in the Simple view, open in Full detail. */
function SizingOptions({ simple, now, children }: { simple: boolean; now: string; children: React.ReactNode }) {
  return (
    <details open={!simple} className="mt-3 border-t border-line pt-2">
      <summary className="flex cursor-pointer select-none list-none flex-wrap items-baseline gap-x-2 py-1.5 text-sm [&::-webkit-details-marker]:hidden">
        <span className="link">Sizing rule and filters</span>
        <span className="text-xs text-ink-muted">{now}</span>
      </summary>
      <div className="mt-2 space-y-3">{children}</div>
    </details>
  );
}
