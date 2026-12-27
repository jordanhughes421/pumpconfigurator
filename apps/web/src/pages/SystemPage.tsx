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
import { SheetBrand } from '../components/SheetBrand';
import { SheetFooter } from '../components/SheetFooter';
import { SystemChart } from '../components/SystemChart';
import { useDocumentTitle } from '../lib/useDocumentTitle';

// The system one configured pump runs against: the system curve, the same pump run in
// parallel or series, and where it runs at reduced speed. A printable sheet.

const REGION: Record<string, { text: string; tone: string }> = {
  POR: { text: 'Preferred', tone: 'text-green-700' },
  AOR: { text: 'Allowable', tone: 'text-amber-700' },
  outside: { text: 'Outside', tone: 'text-red-700' },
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
  const dash = '—';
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
        <button type="button" onClick={() => window.print()} className="px-4 py-2 text-sm font-medium rounded border border-zinc-700 text-zinc-200 hover:bg-zinc-800">
          Print or save as PDF
        </button>
      </PumpPageTabs>

      <section className="print:hidden mx-auto max-w-[820px] border border-zinc-800 rounded-lg bg-zinc-900 p-4 mb-4">
        <h2 className="text-sm font-semibold text-zinc-100 mb-1">The system this pump runs against</h2>
        <p className="text-xs text-zinc-500 mb-3">
          {saved
            ? 'Saved with this pump as you leave each field.'
            : 'Nothing is saved yet, so half of the duty head is assumed to be static. Change any value to save your own system with this pump.'}
        </p>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3">
          <div role="group" aria-label="Arrangement" className="inline-flex rounded-md border border-zinc-700 bg-zinc-800 p-0.5 text-sm">
            {(['single', 'parallel', 'series'] as Arrangement[]).map(a => (
              <button
                key={a} type="button" aria-pressed={sys.arrangement === a}
                onClick={() => setArrangement(a, a === 'single' ? 1 : Math.max(2, sys.pumps))}
                className={`rounded px-3 py-1.5 font-medium ${sys.arrangement === a ? 'bg-blue-600 text-white' : 'text-zinc-300 hover:bg-zinc-700'}`}
              >
                {ARRANGEMENT_LABELS[a]}
              </button>
            ))}
          </div>
          {multi && (
            <label className="flex items-center gap-2 text-xs text-zinc-400">
              Pumps
              <select
                value={sys.pumps}
                onChange={e => setArrangement(sys.arrangement, Number(e.target.value))}
                className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1.5 text-sm text-zinc-100"
              >
                {Array.from({ length: MAX_SYSTEM_PUMPS - 1 }, (_, i) => i + 2).map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          )}
          <label className="flex items-center gap-2 text-sm text-zinc-300 cursor-pointer">
            <input type="checkbox" checked={sys.variableSpeed} onChange={e => save({ variableSpeed: e.target.checked })} className="rounded border-zinc-600 bg-zinc-800" />
            Variable speed
          </label>
        </div>

        <div className="grid gap-x-4 gap-y-3 grid-cols-2 md:grid-cols-4">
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
            <label className="flex flex-col gap-0.5 text-[11px] text-zinc-400 min-w-0">
              <span>Lowest speed (%)</span>
              <input
                key={`min-${sys.minSpeedPct}`}
                type="number" min={10} max={100} step={5} inputMode="decimal" defaultValue={sys.minSpeedPct}
                onBlur={e => {
                  const v = Number(e.target.value);
                  if (e.target.value.trim() === '' || !Number.isFinite(v) || v < 10 || v > 100) { e.target.value = String(sys.minSpeedPct); return; }
                  if (v !== sys.minSpeedPct) save({ minSpeedPct: v });
                }}
                className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-sm text-zinc-100 w-full"
              />
              <span className="text-zinc-600">What the drive and motor allow</span>
            </label>
          )}
        </div>
        <p className="mt-3 text-xs text-zinc-500">
          The system needs {u.fmt(designHead, 'head')} at {u.fmt(designFlow, 'flow', 0)}
          {Math.abs(designHead - dutyHead * (sys.arrangement === 'series' ? sys.pumps : 1)) < 0.05
            ? `, which is ${multi ? `the duty point of each pump (${u.fmt(dutyFlow, 'flow', 0)} at ${u.fmt(dutyHead, 'head')})` : 'the duty point'}.`
            : `. Each pump was selected for ${u.fmt(dutyFlow, 'flow', 0)} at ${u.fmt(dutyHead, 'head')}.`}{' '}
          Impeller trim and speed are set on the <Link to={base} className="text-blue-400 hover:text-blue-300">Hydraulic step</Link>.
          {sys.variableSpeed && (
            <>
              {' '}
              {config.drive ? `Drive: ${config.drive.modelNumber}, chosen on the ` : 'No drive is chosen yet. Choose one on the '}
              <Link to={`${base}?tab=motor`} className="text-blue-400 hover:text-blue-300">Motor step</Link>.
            </>
          )}
          {saved && (
            <>
              {' '}
              <button type="button" onClick={() => updateConfiguration(config.id, { system_curve: null })} className="underline hover:text-zinc-300">
                Remove the system
              </button>
            </>
          )}
        </p>
      </section>

      <article className="datasheet mx-auto max-w-[820px] bg-white text-zinc-900 rounded-lg print:rounded-none p-5 sm:p-8 print:p-0 text-[13px] leading-snug">
        <SheetBrand />
        <header className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-zinc-900 pb-3">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider text-zinc-500">System analysis</p>
            <h1 className="text-xl font-semibold break-words">{ps.model.modelCode}</h1>
            <p className="text-zinc-600 break-words">{ps.model.family.name} {'·'} {ps.sizeDesignation} {'·'} {arrangementLine}</p>
          </div>
          <dl className="text-right text-[12px]">
            <Meta label="Project" value={activeProject?.name || dash} />
            <Meta label="Tag" value={config.tagNumber || dash} />
            <Meta label="Service" value={config.service || dash} />
            <Meta label="Date" value={today} />
          </dl>
        </header>

        {!scaledCurves ? (
          <p className="mt-4 text-zinc-600">{curvesLoading ? 'Calculating...' : 'This pump has no curves, so the system cannot be worked out.'}</p>
        ) : (
          <>
            <div className="sheet-cols grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-8">
              <Section title="System">
                <Row label="Static head" value={u.fmt(sys.staticHeadM, 'head')} />
                <Row label={`Friction loss at ${u.fmt(designFlow, 'flow', 0)}`} value={u.fmt(sys.frictionHeadM, 'head')} />
                <Row label="Head at the design flow" value={u.fmt(designHead, 'head')} />
                {sys.staticRangeM > 0 && <Row label="Static head varies by" value={`± ${u.fmt(sys.staticRangeM, 'head')}`} />}
              </Section>
              <Section title="Pumps">
                <Row label="Arrangement" value={arrangementLine} />
                <Row label="Each pump" value={`${u.fmt(dutyFlow, 'flow', 0)} at ${u.fmt(dutyHead, 'head')}`} />
                <Row label="Impeller and speed" value={`${u.fmt(scaledCurves.impeller_diameter_mm, 'length')}, ${scaledCurves.speed_rpm} rpm`} />
                <Row label="Speed control" value={sys.variableSpeed ? `Variable speed, down to ${sys.minSpeedPct} %` : 'Fixed speed'} />
              </Section>
            </div>

            <Section title="System and pump curves">
              <div className="pt-2">
                <SystemChart
                  curves={scaledCurves} system={sys} dutyFlow={dutyFlow}
                  stagingPoints={staging.flatMap(r => (r.point ? [r.point] : []))}
                  speedPoints={speeds.flatMap(r => (r.point && r.speed_pct < 100 ? [r.point] : []))}
                />
              </div>
            </Section>

            <Section title={multi ? 'Pumps running, at full speed' : 'Operating point, at full speed'}>
              <div className="overflow-x-auto">
                <table className="w-full text-left tabular-nums max-sm:whitespace-nowrap">
                  <thead>
                    <tr className="text-[11px] text-zinc-500 border-b border-zinc-200">
                      {multi && <Th>Running</Th>}
                      <Th right>{sys.arrangement === 'parallel' ? 'Total flow' : 'Flow'}</Th>
                      <Th right>Head</Th>
                      {sys.arrangement === 'parallel' && <Th right>Flow each</Th>}
                      {sys.arrangement === 'series' && <Th right>Head each</Th>}
                      <Th right>% of BEP</Th>
                      <Th right>Efficiency</Th>
                      <Th right>{multi ? 'Power each' : 'Power'}</Th>
                      {multi && <Th right>Total power</Th>}
                      <Th right>NPSH required</Th>
                      <Th>Region</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {staging.map(r => (
                      <tr key={r.running} className="border-b border-zinc-100">
                        {multi && <td className="py-1 pr-3 font-medium">{r.running} of {sys.pumps}</td>}
                        {r.point ? (
                          <PointCells p={r.point} sys={sys} power={power} />
                        ) : (
                          <td colSpan={9} className="py-1 text-red-700 whitespace-normal">{REASON_TEXT[r.reason]}</td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>

            {sys.variableSpeed && (
              <Section title={multi ? `Variable speed, ${sys.pumps} pumps running` : 'Variable speed'}>
                <div className="overflow-x-auto">
                  <table className="w-full text-left tabular-nums max-sm:whitespace-nowrap">
                    <thead>
                      <tr className="text-[11px] text-zinc-500 border-b border-zinc-200">
                        <Th>Speed</Th>
                        <Th right>{sys.arrangement === 'parallel' ? 'Total flow' : 'Flow'}</Th>
                        <Th right>Head</Th>
                        <Th right>% of BEP</Th>
                        <Th right>Efficiency</Th>
                        <Th right>{multi ? 'Total power' : 'Power'}</Th>
                        <Th right>NPSH required</Th>
                        <Th>Region</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {speeds.map(r => (
                        <tr key={r.speed_pct} className="border-b border-zinc-100">
                          <td className="py-1 pr-3 font-medium whitespace-nowrap">{r.speed_pct} %, {Math.round((scaledCurves.speed_rpm * r.speed_pct) / 100)} rpm</td>
                          {r.point ? (
                            <>
                              <Td>{u.fmt(r.point.flow_m3h, 'flow', 0)}</Td>
                              <Td>{u.fmt(r.point.head_m, 'head')}</Td>
                              <Td>{r.point.pct_of_bep.toFixed(0)} %</Td>
                              <Td>{r.point.efficiency_pct.toFixed(1)} %</Td>
                              <Td>{power(r.point.total_power_kw)}</Td>
                              <Td>{u.fmt(r.point.npshr_m, 'head')}</Td>
                              <td className={`py-1 ${REGION[r.point.operating_region].tone}`}>{REGION[r.point.operating_region].text}</td>
                            </>
                          ) : (
                            <td colSpan={7} className="py-1 text-red-700 whitespace-normal">{REASON_TEXT[r.reason]}</td>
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
              </Section>
            )}

            {notes.length > 0 && (
              <Section title="Things to check">
                <ul className="list-disc pl-5 py-1 space-y-0.5">
                  {notes.map((n, i) => <li key={i}>{n}</li>)}
                </ul>
              </Section>
            )}
          </>
        )}

        <SheetFooter document="System analysis" reference={[ps.model.modelCode, config.tagNumber].filter(Boolean).join(' · ')}>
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
      <Td>{u.fmt(p.flow_m3h, 'flow', 0)}</Td>
      <Td>{u.fmt(p.head_m, 'head')}</Td>
      {sys.arrangement === 'parallel' && <Td>{u.fmt(p.pump_flow_m3h, 'flow', 0)}</Td>}
      {sys.arrangement === 'series' && <Td>{u.fmt(p.pump_head_m, 'head')}</Td>}
      <Td>{p.pct_of_bep.toFixed(0)} %</Td>
      <Td>{p.efficiency_pct.toFixed(1)} %</Td>
      <Td>{power(p.pump_power_kw)}</Td>
      {multi && <Td>{power(p.total_power_kw)}</Td>}
      <Td>{u.fmt(p.npshr_m, 'head')}</Td>
      <td className={`py-1 ${REGION[p.operating_region].tone}`}>{REGION[p.operating_region].text}</td>
    </>
  );
}

function HeadField({ label, help, metric, onSave, allowNegative }: {
  label: string; help: string; metric: number; onSave: (metric: number) => void; allowNegative?: boolean;
}) {
  const u = useUnits();
  const shown = u.num(metric, 'head');
  return (
    <label className="flex flex-col gap-0.5 text-[11px] text-zinc-400 min-w-0">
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
        className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-sm text-zinc-100 w-full"
      />
      <span className="text-zinc-600">{help}</span>
    </label>
  );
}

function Th({ children, right }: { children: React.ReactNode; right?: boolean }) {
  return <th scope="col" className={`py-1 pr-3 font-medium ${right ? 'text-right' : ''}`}>{children}</th>;
}
function Td({ children }: { children: React.ReactNode }) {
  return <td className="py-1 pr-3 text-right">{children}</td>;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-4 break-inside-avoid">
      <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 border-b border-zinc-300 pb-1 mb-1">{title}</h2>
      {children}
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 py-[3px] border-b border-zinc-100">
      <span className="text-zinc-600">{label}</span>
      <span className="text-right font-medium min-w-0 break-words">{value}</span>
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  const empty = !value || value === '—';
  return (
    <div className={`flex justify-end gap-2 ${empty ? 'print:hidden' : ''}`}>
      <dt className="text-zinc-500">{label}</dt>
      <dd className={empty ? 'text-zinc-400 italic' : 'font-medium break-words'}>{empty ? 'Not set' : value}</dd>
    </div>
  );
}
