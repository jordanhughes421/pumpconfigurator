import { PumpPageTabs } from '../components/PumpPageTabs';
import { useEffect, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { useConfigurationStore, type ValidationResult } from '../stores/configurationStore';
import { useProjectStore } from '../stores/projectStore';
import { CertificationBar } from '../components/CertificationBar';
import { HydraulicTab } from '../components/HydraulicTab';
import { MaterialsTab } from '../components/MaterialsTab';
import { MotorTab } from '../components/MotorTab';
import { BaseplateTab } from '../components/BaseplateTab';
import { ComplianceTab, SEAL_TYPE_LABELS } from '../components/ComplianceTab';
import { SpecialRequests } from '../components/SpecialRequests';
import { useUnits } from '../lib/units';
import { humanize, count } from '../lib/labels';
import { useDocumentTitle } from '../lib/useDocumentTitle';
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

  // Wait for this pump and its project: the steps filter materials, motors and baseplates by
  // the project's certifications. A re-fetch of the same pump keeps the steps (and what is typed in them) mounted.
  if (!config || config.id !== configId || !activeProject) {
    const failed = !loading && ((!config || config.id !== configId) ? configError : projectError);
    return failed
      ? <p role="alert" className="text-amber-300 text-sm">This pump could not be loaded: {failed}</p>
      : <p className="text-zinc-500 text-sm">Loading configuration...</p>;
  }

  const ps = config.pumpSize;
  const modelCode = ps.model.modelCode;
  const hiType = ps.model.family.hiTypeCode;
  const certs = activeProject.certifications ?? NO_CERTS;

  // Step status for the guided tab bar: what is finished and what still needs a choice.
  const missingMaterials = validation ? validation.messages.filter(m => m.code === 'MISSING_MATERIAL').length : null;
  const blocks = validation ? (validation.summary.hard_blocks ?? 0) + (validation.summary.cert_blocks ?? 0) : null;
  const steps: Record<TabName, { done: boolean; hint: string }> = {
    Hydraulic: { done: !!config.impellerTrimMm, hint: 'Check the duty point on the curve and set trim and speed' },
    Materials: {
      done: missingMaterials === 0 && !!config.sealType && !!config.couplingType,
      hint: missingMaterials ? `${count(missingMaterials, 'component')} still ${missingMaterials === 1 ? 'needs' : 'need'} a material` : 'Choose seal, coupling, lubrication and materials',
    },
    Motor: { done: !!config.motorOptionId, hint: 'Select a motor, and a drive if the pump runs at variable speed' },
    Baseplate: { done: !!(config.baseplateId || config.baseplateFrameType), hint: 'Choose a baseplate' },
    Compliance: { done: blocks === 0, hint: blocks ? `${blocks} blocking issue${blocks === 1 ? '' : 's'} to resolve` : 'Review the validation result' },
  };
  const summaryItems: { label: string; value: string | null; tab: TabName }[] = [
    { label: 'Duty', value: `${u.fmt(Number(config.dutyFlowM3h), 'flow')} at ${u.fmt(Number(config.dutyHeadM), 'head')}`, tab: 'Hydraulic' },
    {
      label: 'Impeller',
      value: config.impellerTrimMm ? `${u.fmt(Number(config.impellerTrimMm), 'length')}${config.speedRpm ? ` at ${config.speedRpm} rpm` : ''}` : null,
      tab: 'Hydraulic',
    },
    { label: 'Seal', value: config.sealType ? (SEAL_TYPE_LABELS[config.sealType] ?? humanize(config.sealType)) : null, tab: 'Materials' },
    {
      label: 'Motor',
      value: config.motor ? `${config.motor.modelNumber ?? 'Selected'}${config.motor.powerKw != null ? ` (${u.fmt(Number(config.motor.powerKw), 'power', u.system === 'us' ? 0 : 1)})` : ''}${config.drive ? ' with drive' : ''}` : null,
      tab: 'Motor',
    },
    {
      label: 'Baseplate',
      value: config.baseplateFrameType ? `${humanize(config.baseplateFrameType)}${config.baseplateMaterial ? `, ${config.baseplateMaterial}` : ''}` : null,
      tab: 'Baseplate',
    },
  ];
  const tabIndex = TABS.indexOf(activeTab);
  const nextTab = tabIndex < TABS.length - 1 ? TABS[tabIndex + 1] : null;
  const prevTab = tabIndex > 0 ? TABS[tabIndex - 1] : null;
  const remaining = TABS.filter(t => !steps[t].done);

  return (
    <div>
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm text-zinc-500 mb-4">
        <Link to="/" className="hover:text-zinc-300">Projects</Link>
        <span>/</span>
        <Link to={`/projects/${projectId}`} className="hover:text-zinc-300">{activeProject?.name || '...'}</Link>
        <span>/</span>
        <span className="text-zinc-100">Configure</span>
      </div>

      <PumpPageTabs projectId={projectId!} configId={configId!} active="configure" />

      {/* Header */}
      <div className="flex flex-wrap items-center gap-4 mb-2">
        <span className="text-lg font-semibold text-zinc-100 font-mono">{modelCode}</span>
        <span className="text-sm text-zinc-400 font-mono">{ps.sizeDesignation}</span>
        <span className="px-1.5 py-0.5 text-xs bg-zinc-800 text-zinc-400 rounded border border-zinc-700">{hiType}</span>
        <span className="text-zinc-600">|</span>
        <EditableField
          value={config.tagNumber || ''}
          placeholder="Tag #"
          onSave={v => updateConfiguration(configId!, { tag_number: v })}
        />
        <EditableField
          value={config.service || ''}
          placeholder="Service"
          onSave={v => updateConfiguration(configId!, { service: v })}
        />
        {saving && <span className="text-xs text-zinc-500">saving...</span>}
<span className="sm:ml-auto" />
        <ValidationChip
          validation={validation}
          validating={validating}
          error={validationError}
          onClick={() => setActiveTab('Compliance')}
        />
      </div>

      {/* Certification bar */}
      <CertificationBar projectId={projectId!} activeCerts={certs} />

      {/* At-a-glance summary of the choices so far; each item opens its step. */}
      <div aria-label="Configuration summary" role="group" className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-xs">
        {summaryItems.map(item => (
          <button
            key={item.label}
            type="button"
            onClick={() => setActiveTab(item.tab)}
            className="flex items-baseline gap-1.5 text-left rounded hover:bg-zinc-900"
            title={`Open the ${item.tab} step`}
          >
            <span className="text-zinc-500">{item.label}</span>
            <span className={item.value ? 'text-zinc-200 font-mono' : 'text-zinc-500 italic'}>{item.value || 'not chosen'}</span>
          </button>
        ))}
      </div>

      {/* Tab bar */}
      <div role="navigation" aria-label="Configuration steps" className="relative flex overflow-x-auto border-b border-zinc-800 mt-4">
        {TABS.map((tab, i) => (
          <button
            key={tab}
            aria-current={activeTab === tab ? 'step' : undefined}
            onClick={() => setActiveTab(tab)}
            title={steps[tab].done ? `${tab}: done` : `${tab}: ${steps[tab].hint}`}
            className={`flex items-center gap-1.5 px-3 sm:px-4 py-2 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
              activeTab === tab
                ? 'border-blue-500 text-blue-400'
                : 'border-transparent text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <span
              aria-hidden="true"
              className={`inline-flex items-center justify-center w-4 h-4 rounded-full text-[10px] leading-none ${
                steps[tab].done ? 'bg-green-700 text-green-100' : 'border border-zinc-600 text-zinc-400'
              }`}
            >
              {steps[tab].done ? '\u2713' : i + 1}
            </span>
            {tab}
            <span className="sr-only">{steps[tab].done ? ' (done)' : ' (to do)'}</span>
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div className="mt-4">
        {activeTab === 'Hydraulic' && <HydraulicTab config={config} />}
        {activeTab === 'Materials' && <MaterialsTab config={config} certs={certs} />}
        {/* A new configuration has no saved materials until the Materials tab applies the
            defaults. Mount it out of sight so the defaults are saved (and validation is
            meaningful) whichever tab the person opens first. */}
        {activeTab !== 'Materials' && config.materialSelections.length === 0 && (
          <div className="hidden" aria-hidden="true"><MaterialsTab config={config} certs={certs} /></div>
        )}
        {activeTab === 'Motor' && <MotorTab config={config} certs={certs} />}
        {activeTab === 'Baseplate' && <BaseplateTab config={config} certs={certs} />}
        {activeTab === 'Compliance' && <ComplianceTab config={config} onFixInMaterials={() => setActiveTab('Materials')} />}
      </div>

      <SpecialRequests configId={configId!} />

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

/** Always-visible validation status; click to open the Compliance tab. */
function ValidationChip({ validation, validating, error, onClick }: {
  validation: ValidationResult | null; validating: boolean; error: string | null; onClick: () => void;
}) {
  let tone = 'bg-zinc-800 text-zinc-400 border-zinc-700';
  let text = 'Checking\u2026';
  if (validation) {
    const s = validation.summary;
    const blocks = (s.hard_blocks ?? 0) + (s.cert_blocks ?? 0);
    const warnings = s.warnings ?? 0;
    const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
    if (blocks > 0) {
      tone = 'bg-red-900/50 text-red-300 border-red-700';
      text = plural(blocks, 'block') + (warnings > 0 ? `, ${plural(warnings, 'warning')}` : '');
    } else if (warnings > 0) {
      tone = 'bg-amber-900/50 text-amber-300 border-amber-700';
      text = plural(warnings, 'warning');
    } else {
      tone = 'bg-green-900/50 text-green-300 border-green-700';
      text = 'Valid';
    }
  } else if (error && !validating) {
    tone = 'bg-zinc-800 text-amber-300 border-zinc-700';
    text = 'Validation unavailable';
  }
  return (
    <button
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

function EditableField({ value, placeholder, onSave }: { value: string; placeholder: string; onSave: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value);

  if (!editing) {
    return (
      <button
        onClick={() => { setText(value); setEditing(true); }}
        className="text-sm text-zinc-400 hover:text-zinc-200 font-mono"
      >
        {value || <span className="italic text-zinc-600">{placeholder}</span>}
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
