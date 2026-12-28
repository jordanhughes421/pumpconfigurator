import { Loading } from '../components/Loading';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  MAX_SYSTEM_PUMPS, defaultSystemInputs, evaluateCurve, frictionCoefficient, noFlowSpeedRatio, readSystemInputs, solveSystem,
  speedForFlow, speedPoints, stagingPoints, systemDesignFlow, systemDesignHead,
  type Arrangement, type SystemInputs, type SystemPoint,
} from '@magnum-opus/shared';
import { trimLimits } from '../lib/trimLimits';
import { useUnits } from '../lib/units';
import { systemNotes, arrangementText, ARRANGEMENT_LABELS, REASON_TEXT } from '../lib/systemNotes';
import { useConfigurationStore } from '../stores/configurationStore';
import { useCurveStore, liquidFor } from '../stores/curveStore';
import { useProjectStore } from '../stores/projectStore';
import { PumpPageTabs } from '../components/PumpPageTabs';
import { SheetFooter } from '../components/SheetFooter';
import { SheetHead, SheetRow, SheetSection } from '../components/Sheet';
import { SystemChart } from '../components/SystemChart';
import { useDocumentTitle } from '../lib/useDocumentTitle';

// The system one configured pump runs against: the system curve, the same pump run in
// parallel or series, and where it runs at reduced speed. A printable sheet.

const REGION: Record<string, { text: string; tone: string }> = {
  POR: { text: 'Preferred', tone: 'text-ok' },
  AOR: { text: 'Allowable', tone: 'text-warn' },
  outside: { text: 'Outside', tone: 'text-bad' },
};

export function SystemPage() {
  const { projectId, configId } = useParams<{ projectId: string; configId: string }>();
  const { config, loading, fetchConfiguration, updateConfiguration } = useConfigurationStore();
  const { activeProject: loadedProject, fetchProject } = useProjectStore();
  // Not the job opened before while this one loads
  const activeProject = loadedProject?.id === projectId ? loadedProject : null;
  const { scaledCurves, bepFlow, fetchCurves, loading: curvesLoading } = useCurveStore();
  const u = useUnits();
  // What was just chosen, shown at once while the save is on its way
  const [pending, setPending] = useState<SystemInputs | null>(null);

  useEffect(() => {
    if (configId) fetchConfiguration(configId);
    if (projectId) fetchProject(projectId);
  }, [configId, projectId, fetchConfiguration, fetchProject]);

  const ready = !!config && config.id === configId;
  useEffect(() => {
    if (!ready || !config) return;
    fetchCurves(
      config.pumpSizeId, Number(config.dutyFlowM3h), Number(config.dutyHeadM),
      trimLimits(config).minD, trimLimits(config).maxD,
      { trimMm: config.impellerTrimMm ? Number(config.impellerTrimMm) : null, speedRpm: config.speedRpm, hydraulicId: config.hydraulicId, liquid: liquidFor(config), configId: config.id },
    );
    // Load once per configuration.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, configId]);

  useDocumentTitle(config ? ['System', config.pumpSize?.model?.modelCode, config.tagNumber].filter(Boolean).join(' ') : null);

  if (loading || !ready || !config) return <Loading>Loading the system...</Loading>;

  const dutyFlow = Number(config.dutyFlowM3h);
  const dutyHead = Number(config.dutyHeadM);
  const saved = readSystemInputs(config.systemCurve);
  const sys: SystemInputs = pending ?? saved ?? defaultSystemInputs(dutyHead);
  const sg = Number(config.fluidSg) || 1;
  const ps = config.pumpSize;
  const base = `/projects/${projectId}/configure/${configId}`;
  const today = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  const multi = sys.arrangement !== 'single';

  const save = (patch: Partial<SystemInputs>) => {
    const next = { ...sys, ...patch };
    if (next.arrangement === 'single') next.pumps = 1;
    else if (next.pumps < 2) next.pumps = 2;
    setPending(next);
    return updateConfiguration(config.id, { system_curve: next }).finally(() => setPending(null));
  };
  /** Switching between parallel and series changes what the heads mean, so start again from the duty point. */
  const setArrangement = (arrangement: Arrangement, pumps: number) => {
    if (arrangement === sys.arrangement) return save({ pumps });
    const factor = arrangement === 'series' ? pumps : 1;
    const was = sys.arrangement === 'series' ? sys.pumps : 1;
    return save({
      arrangement, pumps,
      staticHeadM: round1((sys.staticHeadM / was) * factor),
      frictionHeadM: round1((sys.frictionHeadM / was) * factor),
      staticRangeM: round1((sys.staticRangeM / was) * factor),
    });
  };

  const opts = { sg, bepFlowM3h: bepFlow };
  const k = frictionCoefficient(sys, dutyFlow);
  const designFlow = systemDesignFlow(sys, dutyFlow);
  const designHead = systemDesignHead(sys);
  const staging = scaledCurves ? stagingPoints(scaledCurves, sys, dutyFlow, opts) : [];
  const speeds = scaledCurves && sys.variableSpeed ? speedPoints(scaledCurves, sys, dutyFlow, opts) : [];
  const allBank = { running: sys.pumps, arrangement: sys.arrangement };
  const forDesign = scaledCurves && sys.variableSpeed ? speedForFlow(scaledCurves, allBank, designFlow, { staticHeadM: sys.staticHeadM, k, ...opts }) : null;
  const stopRatio = scaledCurves ? noFlowSpeedRatio(scaledCurves, sys) : null;
  const range = scaledCurves && sys.staticRangeM > 0 ? {
    low: solveSystem(scaledCurves, { ...allBank, speedRatio: 1 }, { staticHeadM: Math.max(sys.staticHeadM - sys.staticRangeM, 0), k, ...opts }).point,
    high: solveSystem(scaledCurves, { ...allBank, speedRatio: 1 }, { staticHeadM: sys.staticHeadM + sys.staticRangeM, k, ...opts }).point,
  } : null;
  const notes = scaledCurves ? systemNotes({
    system: sys, staging, speeds, designFlowM3h: designFlow, npshaM: Number(config.npshaM),
    motorPowerKw: config.motor?.powerKw != null ? Number(config.motor.powerKw) : null,
    maxPressureBar: ps.model.maxPressureBar != null ? Number(ps.model.maxPressureBar) : null,
    shutoffHeadM: evaluateCurve(scaledCurves.HQ, scaledCurves.HQ.valid_q_min), sg, stopRatio, range,
  }, u) : [];
  const power = (kw: number) => u.fmt(kw, 'power');
  const arrangementLine = arrangementText(sys);

  return (
    <div>
      <PumpPageTabs projectId={projectId!} configId={configId!} active="system">
        <button type="button" onClick={() => window.print()} className="btn">
          Print or save as PDF
        </button>
      </PumpPageTabs>

      <section className="card print:hidden mx-auto mb-5 max-w-[820px] p-5">
        <h2 className="text-base font-semibold">The system this pump runs against</h2>
        <p className="mb-4 text-xs text-ink-muted">
          {saved
            ? 'Saved with this pump as you leave each field.'
            : 'Nothing is saved yet, so half of the duty head is assumed to be static. Change any value to save your own system with this pump.'}
        </p>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3">
          <div role="group" aria-label="Arrangement" className="inline-flex rounded border border-line-strong bg-white text-sm">
            {(['single', 'parallel', 'series'] as Arrangement[]).map(a => (
              <button
                key={a} type="button" aria-pressed={sys.arrangement === a}
                onClick={() => setArrangement(a, a === 'single' ? 1 : Math.max(2, sys.pumps))}
                className={`rounded px-3.5 py-2 font-medium ${sys.arrangement === a ? 'bg-brand-soft text-brand' : 'text-ink-soft hover:bg-tone'}`}
              >
                {ARRANGEMENT_LABELS[a]}
              </button>
            ))}
          </div>
          {multi && (
            <label className="flex items-center gap-2 text-sm text-ink-soft">
              Pumps
              <select
                value={sys.pumps}
                onChange={e => setArrangement(sys.arrangement, Number(e.target.value))}
                className="field w-auto"
              >
                {Array.from({ length: MAX_SYSTEM_PUMPS - 1 }, (_, i) => i + 2).map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          )}
          <label className="flex items-center gap-2 text-sm text-ink-soft cursor-pointer">
            <input type="checkbox" checked={sys.variableSpeed} onChange={e => save({ variableSpeed: e.target.checked })} className="rounded border-line-strong bg-white" />
            Variable speed
          </label>
        </div>

        <div className="grid grid-cols-1 items-start gap-4 min-[360px]:grid-cols-2 md:grid-cols-4">
          <HeadField
            label="Static head" help="Lift and pressure difference with no flow"
            metric={sys.staticHeadM} onSave={v => save({ staticHeadM: v })} allowNegative
          />
          <HeadField
            label={`Friction loss at ${u.fmt(designFlow, 'flow', 0)}`}
            help={sys.arrangement === 'parallel' ? `The design flow: ${sys.pumps} pumps at the duty flow` : 'The design flow is the duty flow'}
            metric={sys.frictionHeadM} onSave={v => save({ frictionHeadM: v })}
          />
          <HeadField
            label="Static head varies by ±" help="Tank levels or seasons; 0 if it is steady"
            metric={sys.staticRangeM} onSave={v => save({ staticRangeM: v })}
          />
          {sys.variableSpeed && (
            <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-ink-soft">
              <span>Lowest speed (%)</span>
              <input
                key={`min-${sys.minSpeedPct}`}
                type="number" min={10} max={100} step={5} inputMode="decimal" defaultValue={sys.minSpeedPct}
                onBlur={e => {
                  const v = Number(e.target.value);
                  if (e.target.value.trim() === '' || !Number.isFinite(v) || v < 10 || v > 100) { e.target.value = String(sys.minSpeedPct); return; }
                  if (v !== sys.minSpeedPct) save({ minSpeedPct: v });
                }}
                className="field"
              />
              <span className="font-normal text-ink-muted">What the drive and motor allow</span>
            </label>
          )}
        </div>
        <p className="mt-4 text-sm text-ink-soft">
          The system needs {u.fmt(designHead, 'head')} at {u.fmt(designFlow, 'flow', 0)}
          {Math.abs(designHead - dutyHead * (sys.arrangement === 'series' ? sys.pumps : 1)) < 0.05
            ? `, which is ${multi ? `the duty point of each pump (${u.fmt(dutyFlow, 'flow', 0)} at ${u.fmt(dutyHead, 'head')})` : 'the duty point'}.`
            : `. Each pump was selected for ${u.fmt(dutyFlow, 'flow', 0)} at ${u.fmt(dutyHead, 'head')}.`}{' '}
          Impeller trim and speed are set on the <Link to={base} className="link">Hydraulic step</Link>.
          {sys.variableSpeed && (
            <>
              {' '}
              {config.drive ? `Drive: ${config.drive.modelNumber}, chosen on the ` : 'No drive is chosen yet. Choose one on the '}
              <Link to={`${base}?tab=motor`} className="link">Motor step</Link>.
            </>
          )}
          {saved && (
            <>
              {' '}
              <button type="button" onClick={() => updateConfiguration(config.id, { system_curve: null })} className="link">
                Remove the system
              </button>
            </>
          )}
        </p>
      </section>

      <article className="datasheet max-w-[820px]">
        <SheetHead
          kind="System analysis"
          title={ps.model.modelCode}
          sub={`${ps.model.family.name}, size ${ps.sizeDesignation}. ${arrangementLine}.`}
          facts={[
            ['Project', activeProject?.name],
            ['Tag', config.tagNumber],
            ['Service', config.service],
            ['Date', today],
          ]}
        />

        {!scaledCurves ? (
          <p className="mt-4 text-ink-muted">{curvesLoading ? 'Calculating...' : 'This pump has no curves, so the system cannot be worked out.'}</p>
        ) : (
          <>
            <div className="sheet-cols grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-10">
              <SheetSection title="System">
                <SheetRow label="Static head" value={u.fmt(sys.staticHeadM, 'head')} />
                <SheetRow label={`Friction loss at ${u.fmt(designFlow, 'flow', 0)}`} value={u.fmt(sys.frictionHeadM, 'head')} />
                <SheetRow label="Head at the design flow" value={u.fmt(designHead, 'head')} />
                {sys.staticRangeM > 0 && <SheetRow label="Static head varies by" value={`± ${u.fmt(sys.staticRangeM, 'head')}`} />}
              </SheetSection>
              <SheetSection title="Pumps">
                <SheetRow label="Arrangement" value={arrangementLine} />
                <SheetRow label="Each pump" value={`${u.fmt(dutyFlow, 'flow', 0)} at ${u.fmt(dutyHead, 'head')}`} />
                <SheetRow label="Impeller and speed" value={`${u.fmt(scaledCurves.impeller_diameter_mm, 'length')}, ${scaledCurves.speed_rpm} rpm`} />
                <SheetRow label="Speed control" value={sys.variableSpeed ? `Variable speed, down to ${sys.minSpeedPct} %` : 'Fixed speed'} />
              </SheetSection>
            </div>

            <SheetSection title="System and pump curves">
              <div className="pt-2">
                <SystemChart
                  curves={scaledCurves} system={sys} dutyFlow={dutyFlow}
                  stagingPoints={staging.flatMap(r => (r.point ? [r.point] : []))}
                  speedPoints={speeds.flatMap(r => (r.point && r.speed_pct < 100 ? [r.point] : []))}
                />
              </div>
            </SheetSection>

            <SheetSection title={multi ? 'Pumps running, at full speed' : 'Operating point, at full speed'}>
              <div className="overflow-x-auto">
                <table className="sheet-table max-sm:whitespace-nowrap">
                  <thead>
                    <tr>
                      {multi && <th scope="col">Running</th>}
                      <th scope="col" className="num">{sys.arrangement === 'parallel' ? 'Total flow' : 'Flow'}</th>
                      <th scope="col" className="num">Head</th>
                      {sys.arrangement === 'parallel' && <th scope="col" className="num">Flow each</th>}
                      {sys.arrangement === 'series' && <th scope="col" className="num">Head each</th>}
                      <th scope="col" className="num">% of BEP</th>
                      <th scope="col" className="num">Efficiency</th>
                      <th scope="col" className="num">{multi ? 'Power each' : 'Power'}</th>
                      {multi && <th scope="col" className="num">Total power</th>}
                      <th scope="col" className="num">NPSH required</th>
                      <th scope="col">Region</th>
                    </tr>
                  </thead>
                  <tbody>
                    {staging.map(r => (
                      <tr key={r.running}>
                        {multi && <td className="font-semibold">{r.running} of {sys.pumps}</td>}
                        {r.point ? (
                          <PointCells p={r.point} sys={sys} power={power} />
                        ) : (
                          <td colSpan={9} className="text-bad whitespace-normal">{REASON_TEXT[r.reason]}</td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SheetSection>

            {sys.variableSpeed && (
              <SheetSection title={multi ? `Variable speed, ${sys.pumps} pumps running` : 'Variable speed'}>
                <div className="overflow-x-auto">
                  <table className="sheet-table max-sm:whitespace-nowrap">
                    <thead>
                      <tr>
                        <th scope="col">Speed</th>
                        <th scope="col" className="num">{sys.arrangement === 'parallel' ? 'Total flow' : 'Flow'}</th>
                        <th scope="col" className="num">Head</th>
                        <th scope="col" className="num">% of BEP</th>
                        <th scope="col" className="num">Efficiency</th>
                        <th scope="col" className="num">{multi ? 'Total power' : 'Power'}</th>
                        <th scope="col" className="num">NPSH required</th>
                        <th scope="col">Region</th>
                      </tr>
                    </thead>
                    <tbody>
                      {speeds.map(r => (
                        <tr key={r.speed_pct}>
                          <td className="font-semibold whitespace-nowrap">{r.speed_pct} %, {Math.round((scaledCurves.speed_rpm * r.speed_pct) / 100)} rpm</td>
                          {r.point ? (
                            <>
                              <td className="num">{u.fmt(r.point.flow_m3h, 'flow', 0)}</td>
                              <td className="num">{u.fmt(r.point.head_m, 'head')}</td>
                              <td className="num">{r.point.pct_of_bep.toFixed(0)} %</td>
                              <td className="num">{r.point.efficiency_pct.toFixed(1)} %</td>
                              <td className="num">{power(r.point.total_power_kw)}</td>
                              <td className="num">{u.fmt(r.point.npshr_m, 'head')}</td>
                              <td className={`${REGION[r.point.operating_region].tone}`}>{REGION[r.point.operating_region].text}</td>
                            </>
                          ) : (
                            <td colSpan={7} className="text-bad whitespace-normal">{REASON_TEXT[r.reason]}</td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {forDesign && (
                  <p className="mt-2">
                    {forDesign.point.speed_pct > 100.5
                      ? `The design flow of ${u.fmt(designFlow, 'flow', 0)} would need ${forDesign.point.speed_pct.toFixed(0)} % speed, so the pump as trimmed cannot reach it.`
                      : forDesign.point.speed_pct >= 99.5
                        ? `The design flow of ${u.fmt(designFlow, 'flow', 0)} needs full speed, so there is nothing to save by slowing down at that flow.`
                        : (
                          <>
                            To deliver the design flow of {u.fmt(designFlow, 'flow', 0)} the {multi ? 'pumps run' : 'pump runs'} at{' '}
                            <strong>{forDesign.point.speed_pct.toFixed(0)} % speed ({forDesign.point.speed_rpm} rpm)</strong> and{' '}
                            {multi ? 'draw' : 'draws'} {power(forDesign.point.total_power_kw)}
                            {forDesign.saving_pct !== null && forDesign.throttled_power_kw !== null && forDesign.saving_pct >= 0.5
                              ? `, ${forDesign.saving_pct.toFixed(0)} % less than holding the flow back with a valve at full speed (${power(forDesign.throttled_power_kw)}).`
                              : '.'}
                          </>
                        )}
                  </p>
                )}
              </SheetSection>
            )}

            {notes.length > 0 && (
              <SheetSection title="Things to check">
                <ul className="list-disc pl-5 py-1 space-y-0.5">
                  {notes.map((n, i) => <li key={i}>{n}</li>)}
                </ul>
              </SheetSection>
            )}
          </>
        )}

        <SheetFooter document="System analysis" reference={[ps.model.modelCode, config.tagNumber].filter(Boolean).join(', ')}>
          The system curve is static head plus friction that grows with the square of flow. Pumps in parallel or series are taken as
          identical and sharing equally. Reduced speed follows the affinity laws, with efficiency unchanged along the scaled curve.
          Calculated from catalog curves; an estimate until the piping losses and a certified test confirm it.
        </SheetFooter>
      </article>
    </div>
  );
}

const round1 = (v: number) => Math.round(v * 10) / 10;

function PointCells({ p, sys, power }: { p: SystemPoint; sys: SystemInputs; power: (kw: number) => string }) {
  const u = useUnits();
  const multi = sys.arrangement !== 'single';
  return (
    <>
      <td className="num">{u.fmt(p.flow_m3h, 'flow', 0)}</td>
      <td className="num">{u.fmt(p.head_m, 'head')}</td>
      {sys.arrangement === 'parallel' && <td className="num">{u.fmt(p.pump_flow_m3h, 'flow', 0)}</td>}
      {sys.arrangement === 'series' && <td className="num">{u.fmt(p.pump_head_m, 'head')}</td>}
      <td className="num">{p.pct_of_bep.toFixed(0)} %</td>
      <td className="num">{p.efficiency_pct.toFixed(1)} %</td>
      <td className="num">{power(p.pump_power_kw)}</td>
      {multi && <td className="num">{power(p.total_power_kw)}</td>}
      <td className="num">{u.fmt(p.npshr_m, 'head')}</td>
      <td className={`${REGION[p.operating_region].tone}`}>{REGION[p.operating_region].text}</td>
    </>
  );
}

function HeadField({ label, help, metric, onSave, allowNegative }: {
  label: string; help: string; metric: number; onSave: (metric: number) => void; allowNegative?: boolean;
}) {
  const u = useUnits();
  const shown = u.num(metric, 'head');
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-ink-soft">
      <span>{label} ({u.label('head')})</span>
      <input
        key={`${shown}-${u.system}`}
        type="number" step="0.5" inputMode="decimal" defaultValue={shown}
        onBlur={e => {
          const v = Number(e.target.value);
          if (e.target.value.trim() === '' || !Number.isFinite(v) || (!allowNegative && v < 0)) { e.target.value = shown; return; }
          if (e.target.value === shown) return;
          onSave(Math.round(u.from(v, 'head') * 1000) / 1000);
        }}
        className="field"
      />
      <span className="font-normal text-ink-muted">{help}</span>
    </label>
  );
}