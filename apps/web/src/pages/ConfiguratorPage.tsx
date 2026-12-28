import { Loading } from '../components/Loading';
import { PumpPageTabs } from '../components/PumpPageTabs';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useParams, useSearchParams, Link } from 'react-router-dom';
import { useConfigurationStore, type ValidationResult } from '../stores/configurationStore';
import { useProjectStore } from '../stores/projectStore';
import { CertificationBar } from '../components/CertificationBar';
import { HydraulicTab } from '../components/HydraulicTab';
import { DutyPoint } from '../components/DutyPoint';
import { MaterialsTab } from '../components/MaterialsTab';
import { MotorTab } from '../components/MotorTab';
import { BaseplateTab } from '../components/BaseplateTab';
import { ComplianceTab, SEAL_TYPE_LABELS } from '../components/ComplianceTab';
import { SpecialRequests } from '../components/SpecialRequests';
import { useSalesView } from '../stores/viewModeStore';
import { burst, reducedMotion, useEnter, usePop } from '../lib/motion';
import { useUnits } from '../lib/units';
import { humanize, count } from '../lib/labels';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { blocksIn, checkSummary } from '../lib/pumpChecks';
import type { CertificationCode } from '@magnum-opus/shared';

const TABS = ['Hydraulic', 'Materials', 'Motor', 'Baseplate', 'Compliance'] as const;
// One array for "no certifications", so the steps' effects keyed on certs do not re-run every render
const NO_CERTS: CertificationCode[] = [];
type TabName = typeof TABS[number];

export function ConfiguratorPage() {
  const { projectId, configId } = useParams<{ projectId: string; configId: string }>();
  const {
    config, loading, error: configError, fetchConfiguration, updateConfiguration, saving,
    validation, validating, validationError, revision, validate,
  } = useConfigurationStore();
  const u = useUnits();
  // Set when Duplicate opened this pump: the name of the pump it was copied from
  const copiedFrom = (useLocation().state as { copiedFrom?: string } | null)?.copiedFrom;
  const simple = useSalesView();
  const { activeProject: loadedProject, fetchProject, error: projectError } = useProjectStore();
  // The store may still hold the project opened before (another job's certifications)
  const activeProject = loadedProject?.id === projectId ? loadedProject : null;
  useDocumentTitle(config ? ['Configure', config.pumpSize?.model?.modelCode, config.tagNumber].filter(Boolean).join(' ') : 'Configure');

  // The active tab lives in the URL so a refresh or a shared link lands on it.
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const activeTab: TabName = TABS.find(t => t.toLowerCase() === tabParam) ?? 'Hydraulic';
  const setActiveTab = (tab: TabName) => setSearchParams(tab === 'Hydraulic' ? {} : { tab: tab.toLowerCase() }, { replace: true });

  useEffect(() => {
    if (configId) fetchConfiguration(configId);
  }, [configId, fetchConfiguration]);
  const haveProject = !!activeProject;
  useEffect(() => {
    if (projectId && !haveProject) fetchProject(projectId);
  }, [projectId, haveProject, fetchProject]);

  // Re-validate shortly after anything that can change the outcome: a saved
  // configuration change, a project certification change, or a side save.
  const certKey = (activeProject?.certifications || []).join(',');
  useEffect(() => {
    if (!config || config.id !== configId || !haveProject) return;
    const t = setTimeout(() => { validate(config.id).catch(() => {}); }, 600);
    return () => clearTimeout(t);
  }, [config, configId, certKey, haveProject, revision, validate]);

  const lastIndex = useRef(TABS.indexOf(activeTab));
  const content = useEnter<HTMLDivElement>(activeTab, () => {
    const now = TABS.indexOf(activeTab), forward = now > lastIndex.current;
    lastIndex.current = now;
    return { x: forward ? 12 : -12 };
  });

  // Wait for this pump and its project: the steps filter materials, motors and baseplates by
  // the project's certifications. A re-fetch of the same pump keeps the steps (and what is typed in them) mounted.
  if (!config || config.id !== configId || !activeProject) {
    const failed = !loading && ((!config || config.id !== configId) ? configError : projectError);
    return failed
      ? <p role="alert" className="text-amber-300 text-sm">This pump could not be loaded: {failed}</p>
      : <Loading>Loading configuration...</Loading>;
  }

  const ps = config.pumpSize;
  const modelCode = ps.model.modelCode;
  const hiType = ps.model.family.hiTypeCode;
  const certs = activeProject.certifications ?? NO_CERTS;

  // Step status for the guided tab bar: what is finished and what still needs a choice.
  const missingMaterials = validation ? validation.messages.filter(m => m.code === 'MISSING_MATERIAL').length : null;
  // Every tick, the chip and the Compliance step read the same check
  const blocks = blocksIn(validation)?.length ?? null;
  const hydraulicBlocks = blocksIn(validation, 'hydraulic')?.length ?? 0;
  const materialBlocks = blocksIn(validation, 'materials', 'certifications')?.length ?? 0;
  const motorBlocks = blocksIn(validation, 'motor')?.length ?? 0;
  const toFix = (n: number, hint: string) => (n > 0 ? `${count(n, 'problem')} to fix` : hint);
  const steps: Record<TabName, { done: boolean; hint: string }> = {
    Hydraulic: { done: !!config.impellerTrimMm && hydraulicBlocks === 0, hint: toFix(hydraulicBlocks, 'Check the duty point on the curve and set trim and speed') },
    Materials: {
      done: missingMaterials === 0 && materialBlocks === 0 && !!config.sealType && !!config.couplingType,
      hint: missingMaterials ? `${count(missingMaterials, 'component')} still ${missingMaterials === 1 ? 'needs' : 'need'} a material` : toFix(materialBlocks, 'Choose seal, coupling, lubrication and materials'),
    },
    Motor: { done: !!config.motorOptionId && motorBlocks === 0, hint: toFix(motorBlocks, 'Select a motor, and a drive if the pump runs at variable speed') },
    Baseplate: { done: !!(config.baseplateId || config.baseplateFrameType), hint: 'Choose a baseplate' },
    Compliance: { done: blocks === 0, hint: blocks ? `${count(blocks, 'problem')} to fix before this pump can be quoted` : 'Review the validation result' },
  };
  // What was chosen in each step, shown under its name so the steps are also the summary.
  const chosen: Record<TabName, string | null> = {
    Hydraulic: config.impellerTrimMm ? `${u.fmt(Number(config.impellerTrimMm), 'length')}${config.speedRpm ? `, ${config.speedRpm} rpm` : ''}` : null,
    Materials: config.sealType ? `${SEAL_TYPE_LABELS[config.sealType] ?? humanize(config.sealType)} seal` : null,
    Motor: config.motor
      ? `${config.motor.powerKw != null ? u.fmt(Number(config.motor.powerKw), 'power', u.system === 'us' ? 0 : 1) : config.motor.modelNumber ?? 'Selected'}${config.drive ? ' with drive' : ''}`
      : null,
    Baseplate: config.baseplateFrameType ? humanize(config.baseplateFrameType) : null,
    Compliance: validation ? checkSummary(validation.summary).text : null,
  };
  const tabIndex = TABS.indexOf(activeTab);
  const nextTab = tabIndex < TABS.length - 1 ? TABS[tabIndex + 1] : null;
  const prevTab = tabIndex > 0 ? TABS[tabIndex - 1] : null;
  const remaining = TABS.filter(t => !steps[t].done);

  return (
    <div>
      <PumpPageTabs projectId={projectId!} configId={configId!} active="configure" />

      {copiedFrom && (
        <p role="status" className="mb-4 rounded border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-300">
          This is a copy of {copiedFrom}. Quotes, engineering approvals and test results stayed with the original.
        </p>
      )}

      {/* Which pump this is: tag and service first, then the model and its duty */}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 mb-1">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-3 text-lg font-semibold text-zinc-100">
            <EditableField
              value={config.tagNumber || ''}
              placeholder="Add a tag"
              onSave={v => updateConfiguration(configId!, { tag_number: v })}
            />
            <EditableField
              value={config.service || ''}
              placeholder="Add a service"
              muted
              onSave={v => updateConfiguration(configId!, { service: v })}
            />
            {saving && <span className="text-xs font-normal text-zinc-500">saving...</span>}
          </div>
          <div className="mt-0.5 text-sm text-zinc-400 break-words">
            {modelCode} {'\u00B7'} {ps.sizeDesignation} {'\u00B7'} {hiType} {'\u00B7'}{' '}
            <DutyPoint key={configId} config={config} startOpen={!!copiedFrom} onSaved={() => setActiveTab('Hydraulic')} />
          </div>
        </div>
        <ValidationChip
          validation={validation}
          validating={validating}
          error={validationError}
          onClick={() => setActiveTab('Compliance')}
        />
      </div>

      {/* The project's certifications: in the Simple view only when there are any, or on the last step */}
      {(!simple || certs.length > 0 || activeTab === 'Compliance') && <CertificationBar projectId={projectId!} activeCerts={certs} />}

      {/* Steps: name, state and what was chosen. All five fit a phone. */}
      <div role="navigation" aria-label="Configuration steps" className="relative mt-3 grid grid-cols-5 border-b border-zinc-800">
        {TABS.map((tab, i) => (
          <button
            key={tab}
            aria-current={activeTab === tab ? 'step' : undefined}
            onClick={() => setActiveTab(tab)}
            title={steps[tab].done ? `${tab}: done` : `${tab}: ${steps[tab].hint}`}
            className={`min-w-0 flex flex-col items-center gap-1 px-0.5 py-2 text-[11px] font-medium sm:grid sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center sm:gap-x-2 sm:gap-y-0 sm:px-3 sm:text-left sm:text-sm ${
              activeTab === tab ? 'text-blue-400' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <StepDot done={steps[tab].done} number={i + 1} />
            <span className="max-w-full truncate">
              {tab}
              <span className="sr-only">{steps[tab].done ? ' (done)' : ' (to do)'}</span>
            </span>
            <span className="col-start-2 max-sm:hidden truncate text-xs font-normal text-zinc-500">{chosen[tab] ?? 'Not chosen'}</span>
          </button>
        ))}
        <AllDone key={configId} known={!!validation} done={remaining.length === 0} />
        {/* One marker that slides to the open step */}
        <span aria-hidden="true" className="absolute -bottom-px left-0 h-0.5 w-1/5 bg-blue-500 transition-transform duration-200 ease-out" style={{ transform: `translateX(${tabIndex * 100}%)` }} />
      </div>

      {/* Tab content: slides in from the side it is on */}
      <div ref={content} className="mt-4">
        {activeTab === 'Hydraulic' && <HydraulicTab config={config} />}
        {activeTab === 'Materials' && <MaterialsTab config={config} certs={certs} />}
        {activeTab === 'Motor' && <MotorTab config={config} certs={certs} />}
        {activeTab === 'Baseplate' && <BaseplateTab config={config} certs={certs} />}
        {activeTab === 'Compliance' && <ComplianceTab config={config} onFix={area => setActiveTab(area === 'hydraulic' ? 'Hydraulic' : area === 'motor' ? 'Motor' : 'Materials')} />}
      </div>

      {configError && <p role="alert" className="mt-4 text-sm text-amber-300">Not saved: {configError}</p>}

      <SpecialRequests configId={configId!} quiet={simple && activeTab !== 'Compliance'} />

      {/* Step footer: what this step still needs, and where to go next */}
      <div className="mt-6 pt-4 border-t border-zinc-800 flex flex-wrap items-center gap-3">
        {prevTab && (
          <button
            type="button"
            onClick={() => { setActiveTab(prevTab); window.scrollTo({ top: 0 }); }}
            className="px-3 py-2 text-sm rounded bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
          >
            {'\u2190'} {prevTab}
          </button>
        )}
        <p className="text-xs text-zinc-500 min-w-0 flex-1">
          {activeTab === 'Compliance'
            ? remaining.length === 0
              ? 'Every step is complete.'
              : `Still to do: ${remaining.join(', ')}.`
            : steps[activeTab].done
              ? `${activeTab} is complete.`
              : `${steps[activeTab].hint}.`}
        </p>
        {nextTab && (
          <button
            type="button"
            onClick={() => { setActiveTab(nextTab); window.scrollTo({ top: 0 }); }}
            className="ml-auto px-3 py-2 text-sm rounded bg-blue-600 text-white hover:bg-blue-500"
          >
            Next: {nextTab} {'\u2192'}
          </button>
        )}
        {!nextTab && (
          <div className="ml-auto flex flex-wrap gap-2">
            <Link
              to={`/projects/${projectId}`}
              className="px-3 py-2 text-sm rounded bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
              title="Quotes for this project are on the project page"
            >
              Project and quotes
            </Link>
            <Link
              to={`/projects/${projectId}/configure/${configId}/datasheet`}
              className="px-3 py-2 text-sm rounded bg-blue-600 text-white hover:bg-blue-500"
            >
              Next: Data sheet {'\u2192'}
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

/** Marks the moment the last open step is finished. Nothing when a finished pump is opened. */
function AllDone({ known, done }: { known: boolean; done: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const was = useRef<boolean | null>(null);
  useEffect(() => {
    if (!known) return;
    if (done && was.current === false) burst(ref.current);
    was.current = done;
  }, [known, done]);
  return <span ref={ref} aria-hidden="true" className="pointer-events-none absolute inset-0" />;
}

/** The number of a step, or its tick. The tick pops in when the step is finished while you watch. */
function StepDot({ done, number }: { done: boolean; number: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const was = useRef(done);
  useEffect(() => {
    if (done && !was.current && !reducedMotion()) {
      ref.current?.animate([{ transform: 'scale(.4)' }, { transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 380, easing: 'ease-out' });
    }
    was.current = done;
  }, [done]);
  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-[11px] leading-none transition-colors ${
        done ? 'bg-green-700 text-green-100' : 'border border-zinc-600 text-zinc-400'
      }`}
    >
      {done ? '\u2713' : number}
    </span>
  );
}

/** Always-visible validation status; click to open the Compliance tab. */
function ValidationChip({ validation, validating, error, onClick }: {
  validation: ValidationResult | null; validating: boolean; error: string | null; onClick: () => void;
}) {
  let tone = 'bg-zinc-800 text-zinc-400 border-zinc-700';
  let text = 'Checking\u2026';
  if (validation) {
    const result = checkSummary(validation.summary);
    text = result.text;
    tone = {
      bad: 'bg-red-900/50 text-red-300 border-red-700',
      warn: 'bg-amber-900/50 text-amber-300 border-amber-700',
      good: 'bg-green-900/50 text-green-300 border-green-700',
    }[result.tone];
  } else if (error && !validating) {
    tone = 'bg-zinc-800 text-amber-300 border-zinc-700';
    text = 'Validation unavailable';
  }
  const chip = usePop<HTMLButtonElement>(text);
  return (
    <button
      ref={chip}
      type="button"
      onClick={onClick}
      title="Open the Compliance tab"
      aria-live="polite"
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-opacity ${tone} ${validating && validation ? 'opacity-60' : ''}`}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
      {text}
      {validating && validation && <span className="font-normal">{'\u00B7'} checking</span>}
    </button>
  );
}

function EditableField({ value, placeholder, muted = false, onSave }: { value: string; placeholder: string; muted?: boolean; onSave: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value);

  if (!editing) {
    return (
      <button
        onClick={() => { setText(value); setEditing(true); }}
        title="Click to change"
        className={`text-left hover:underline decoration-dotted decoration-zinc-500 underline-offset-4 ${muted ? 'font-normal text-zinc-400' : ''}`}
      >
        {value || <span className="text-sm font-normal text-zinc-500">{placeholder}</span>}
      </button>
    );
  }

  return (
    <input
      value={text}
      onChange={e => setText(e.target.value)}
      onBlur={() => { onSave(text); setEditing(false); }}
      onKeyDown={e => { if (e.key === 'Enter') { onSave(text); setEditing(false); } }}
      placeholder={placeholder}
      className="px-2 py-0.5 bg-zinc-800 border border-zinc-600 rounded text-sm font-mono text-zinc-100 focus:outline-none focus:border-blue-500"
      autoFocus
    />
  );
}
