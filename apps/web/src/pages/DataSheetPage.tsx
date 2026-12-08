import { useEffect } from 'react';
import { trimLimits, hydraulicLabel } from '../lib/trimLimits';
import { constructionState } from '../lib/construction';
import { useParams, Link } from 'react-router-dom';
import { useConfigurationStore } from '../stores/configurationStore';
import { useProjectStore } from '../stores/projectStore';
import { useCurveStore } from '../stores/curveStore';
import { useUnits } from '../lib/units';
import { HQChart } from '../components/HQChart';
import { humanize, humanizeText } from '../lib/labels';
import { PumpPageTabs } from '../components/PumpPageTabs';
import { SheetFooter } from '../components/SheetFooter';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { SheetBrand } from '../components/SheetBrand';
import {
  SEAL_TYPE_LABELS, FACE_MATERIAL_LABELS, ELASTOMER_LABELS, COUPLING_LABELS,
} from '../components/ComplianceTab';

const REGION_LABELS: Record<string, string> = {
  POR: 'Preferred operating region',
  AOR: 'Allowable operating region',
  outside: 'Outside the allowable operating region',
};

/**
 * Printable data sheet for one configuration. Rendered as a light page so it
 * prints cleanly; the browser's print dialog saves it as a PDF.
 */
export function DataSheetPage() {
  const { projectId, configId } = useParams<{ projectId: string; configId: string }>();
  const { config, loading, fetchConfiguration, validation, validate } = useConfigurationStore();
  const { activeProject, fetchProject } = useProjectStore();
  const {
    dutyPerformance, bepFlow, trimMm, speedRpm, fetchCurves, loading: curvesLoading, scaledCurves, referenceCurves,
  } = useCurveStore();
  const u = useUnits();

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
      { trimMm: config.impellerTrimMm ? Number(config.impellerTrimMm) : null, speedRpm: config.speedRpm },
    );
    validate(config.id).catch(() => {});
    // Load once per configuration.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, configId]);

  useDocumentTitle(config ? ['Data sheet', config.pumpSize?.model?.modelCode, config.tagNumber].filter(Boolean).join(' ') : null);

  if (loading || !ready || !config) return <p className="text-zinc-500 text-sm">Loading data sheet...</p>;

  const ps = config.pumpSize;
  const certs: string[] = activeProject?.certifications || [];
  const isMechSeal = !!config.sealType && config.sealType !== 'packed' && config.sealType !== 'dynamic_expeller';
  const npsha = Number(config.npshaM);
  const perf = dutyPerformance;
  const dash = '—';
  const notSelected = 'Not selected';
  const notGiven = 'Not given';
  const blocks = validation ? validation.messages.filter(m => m.tier === 'hard_block' || m.tier === 'cert_block') : [];
  const warnings = validation ? validation.messages.filter(m => m.tier === 'warning') : [];
  const status = !validation ? 'Not checked' : blocks.length > 0 ? 'Not valid' : warnings.length > 0 ? 'Valid with warnings' : 'Valid';
  const motor = config.motor;
  const today = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

  return (
    <div>
      <PumpPageTabs projectId={projectId!} configId={configId!} active="datasheet">
        <button
          type="button"
          onClick={() => window.print()}
          className="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded hover:bg-blue-500"
        >
          Print or save as PDF
        </button>
      </PumpPageTabs>

      <article className="datasheet mx-auto max-w-[820px] bg-white text-zinc-900 rounded-lg print:rounded-none p-5 sm:p-8 print:p-0 text-[13px] leading-snug">
        <SheetBrand />
        <header className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-zinc-900 pb-3">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider text-zinc-500">Pump data sheet</p>
            <h1 className="text-xl font-semibold break-words">{ps.model.modelCode}</h1>
            <p className="text-zinc-600 break-words">{ps.model.family.name} {'·'} {ps.sizeDesignation} {'·'} {ps.model.family.hiTypeCode}</p>
          </div>
          <dl className="text-right text-[12px]">
            <Meta label="Project" value={activeProject?.name || dash} />
            <Meta label="Tag" value={config.tagNumber || dash} />
            <Meta label="Service" value={config.service || dash} />
            <Meta label="Date" value={today} />
          </dl>
        </header>

        <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-8">
          <Section title="Duty conditions">
            <Row label="Flow" value={u.fmt(Number(config.dutyFlowM3h), 'flow')} />
            <Row label="Head" value={u.fmt(Number(config.dutyHeadM), 'head')} />
            <Row label="NPSH available" value={npsha > 0 ? u.fmt(npsha, 'head') : notGiven} />
            <Row label="Specific gravity" value={String(Number(config.fluidSg))} />
            <Row label="Fluid temperature" value={config.fluidTempC != null ? u.fmt(Number(config.fluidTempC), 'temp') : notGiven} />
          </Section>

          <Section title="Pump">
            <Row label="Impeller diameter" value={u.fmt(trimMm || Number(config.impellerTrimMm), 'length')} />
            <Row label="Impeller range" value={`${u.num(trimLimits(config).minD, 'length')} to ${u.fmt(trimLimits(config).maxD, 'length')}`} />
            {config.hydraulic && <Row label="Impeller and volute" value={hydraulicLabel(config.hydraulic)} />}
            <Row label="Speed" value={`${speedRpm || config.speedRpm || ps.speedRpm} rpm`} />
            <Row label="Stages" value={String(config.numStages)} />
          </Section>

          <Section title="Performance at duty flow">
            {perf ? (
              <>
                <Row label="Head on curve" value={u.fmt(perf.head_m, 'head')} />
                <Row label="Efficiency" value={`${perf.efficiency_pct.toFixed(1)} %`} />
                <Row label="Power absorbed" value={u.fmt(perf.power_kw, 'power')} />
                <Row label="NPSH required" value={u.fmt(perf.npshr_m, 'head')} />
                <Row label="NPSH margin" value={npsha > 0 ? u.fmt(npsha - perf.npshr_m, 'head') : notGiven} />
                <Row label="Best efficiency flow" value={bepFlow ? u.fmt(bepFlow, 'flow', 0) : dash} />
                <Row label="Duty as % of BEP" value={`${perf.pct_of_bep.toFixed(0)} %`} />
                <Row label="Operating region" value={REGION_LABELS[perf.operating_region] || perf.operating_region} />
              </>
            ) : (
              <p className="py-1 text-zinc-500">
                {curvesLoading ? 'Calculating…' : 'No performance curve covers the duty flow at this trim and speed.'}
              </p>
            )}
          </Section>

          <Section title="Construction">
            {(() => {
              const c = constructionState(config);
              return c ? <Row label="Materials" value={c.modified ? `${c.label} (with changes)` : c.label} /> : null;
            })()}
            <Row label="Seal" value={config.sealType ? (SEAL_TYPE_LABELS[config.sealType] || humanize(config.sealType)) : notSelected} />
            {isMechSeal && <Row label="Seal plan" value={config.sealPlan ? `Plan ${config.sealPlan}` : notSelected} />}
            {isMechSeal && <Row label="Seal faces" value={config.sealFaceMaterial ? (FACE_MATERIAL_LABELS[config.sealFaceMaterial] || humanize(config.sealFaceMaterial)) : notSelected} />}
            {isMechSeal && <Row label="Elastomer" value={config.sealElastomer ? (ELASTOMER_LABELS[config.sealElastomer] || humanize(config.sealElastomer)) : notSelected} />}
            <Row label="Coupling" value={config.couplingType ? (COUPLING_LABELS[config.couplingType] || humanize(config.couplingType)) : notSelected} />
            <Row label="Lubrication" value={config.lubricationType ? humanize(config.lubricationType) : notSelected} />
            {config.bearingLubrication.map(b => (
              <Row key={b.id} label={`${humanize(b.bearingGroup)} lubrication`} value={humanize(b.lubricationType)} />
            ))}
            <Row label="Baseplate" value={humanize(config.baseplate?.type || config.baseplateFrameType) || notSelected} />
          </Section>

          <Section title="Driver">
            {motor ? (
              <>
                <Row label="Motor" value={[motor.manufacturer, motor.modelNumber].filter(Boolean).join(' ') || notSelected} />
                <Row label="Rated power" value={u.fmt(Number(motor.powerKw), 'power', u.system === 'us' ? 0 : 1)} />
                <Row label="Speed" value={motor.speedRpm ? `${motor.speedRpm} rpm` : dash} />
                <Row label="Enclosure" value={motor.enclosure || dash} />
                <Row label="Frame" value={motor.frame || dash} />
                <Row label="Voltage" value={motor.voltage ? String(motor.voltage) : dash} />
              </>
            ) : (
              <p className="py-1 text-zinc-500">No motor selected.</p>
            )}
          </Section>

          <Section title="Certifications">
            {certs.length > 0
              ? <p className="py-1">{certs.join(', ')}</p>
              : <p className="py-1 text-zinc-500">None required for this project.</p>}
            <Row label="Validation status" value={status} />
          </Section>
        </div>

        <Section title="Materials of construction">
          {config.materialSelections.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-8">
              {config.materialSelections.map(ms => (
                <Row
                  key={ms.componentKey}
                  label={humanize(ms.componentKey)}
                  value={ms.material.commonName + (ms.partNumber ? ` (${ms.partNumber.partNumber})` : '')}
                />
              ))}
            </div>
          ) : (
            <p className="py-1 text-zinc-500">No materials selected yet.</p>
          )}
        </Section>

        {scaledCurves && referenceCurves && (
          <Section title="Performance curves">
            {/* Narrower than the page so the fixed-size drawing also fits a printed sheet. */}
            <div className="mx-auto max-w-[640px] pt-2">
              <HQChart
                light
                curveSet={scaledCurves}
                referenceCurves={referenceCurves}
                bepFlow={bepFlow}
                dutyPerformance={dutyPerformance}
                dutyFlow={Number(config.dutyFlowM3h)}
                dutyHead={Number(config.dutyHeadM)}
                npshaM={npsha}
                operatingPoint={null}
                systemHStatic={null}
                systemK={null}
                minImpellerMm={trimLimits(config).minD}
                maxImpellerMm={trimLimits(config).maxD}
                motorPowerKw={motor?.powerKw != null ? Number(motor.powerKw) : null}
              />
            </div>
          </Section>
        )}

        {(blocks.length > 0 || warnings.length > 0) && (
          <Section title="Open items">
            <ul className="list-disc pl-5 py-1 space-y-0.5">
              {[...blocks, ...warnings].slice(0, 12).map((m, i) => (
                <li key={i}>
                  {m.component_key ? `${humanize(m.component_key)}: ` : ''}{humanizeText(m.message)}
                </li>
              ))}
              {blocks.length + warnings.length > 12 && <li>and {blocks.length + warnings.length - 12} more</li>}
            </ul>
          </Section>
        )}

        <SheetFooter document="Pump data sheet" reference={[ps.model.modelCode, config.tagNumber].filter(Boolean).join(' · ')}>
          Performance is calculated from catalog curves scaled by the affinity laws for the impeller diameter and speed shown.
          For reference only until confirmed by a certified test.
        </SheetFooter>
      </article>
    </div>
  );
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
  const empty = value === 'Not selected' || value === 'Not given';
  return (
    <div className="flex justify-between gap-4 py-[3px] border-b border-zinc-100">
      <span className="text-zinc-600 shrink-0">{label}</span>
      <span className={`text-right min-w-0 break-words ${empty ? 'text-zinc-400 italic' : 'font-medium'}`}>{value}</span>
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
