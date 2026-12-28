import { Link } from 'react-router-dom';
import { useConfigurationStore, type ConfigurationData } from '../stores/configurationStore';
import { useUnits } from '../lib/units';
import { humanize, humanizeText } from '../lib/labels';
import { checkSummary, checkText, type CheckArea } from '../lib/pumpChecks';
import { useSalesView } from '../stores/viewModeStore';
import { Fold } from './Fold';

export const SEAL_TYPE_LABELS: Record<string, string> = {
  single_mechanical: 'Single Mechanical',
  dual_mechanical: 'Dual Mechanical',
  tandem_mechanical: 'Tandem Mechanical',
  cartridge_single: 'Cartridge Single',
  cartridge_dual: 'Cartridge Dual',
  packed: 'Packed',
  dynamic_expeller: 'Dynamic / Expeller',
};

export const FACE_MATERIAL_LABELS: Record<string, string> = {
  SiC_sintered: 'SiC Sintered',
  SiC_reaction_bonded: 'SiC Reaction Bonded',
  carbon_resin: 'Carbon (Resin)',
  carbon_antimony: 'Carbon (Antimony)',
  tungsten_carbide_co: 'WC (Co)',
  tungsten_carbide_ni: 'WC (Ni)',
  alumina: 'Alumina',
};

export const ELASTOMER_LABELS: Record<string, string> = {
  FKM_A: 'FKM Type A',
  FKM_B: 'FKM Type B',
  EPDM: 'EPDM',
  NBR: 'NBR',
  FFKM: 'FFKM',
  PTFE: 'PTFE',
};

export const COUPLING_LABELS: Record<string, string> = {
  flexible_jaw: 'Flexible Jaw',
  flexible_disc: 'Flexible Disc',
  flexible_grid: 'Flexible Grid',
  flexible_gear: 'Flexible Gear',
  rigid_flange: 'Rigid Flange',
  rigid_sleeve: 'Rigid Sleeve',
  magnetic: 'Magnetic Drive',
  spacer: 'Spacer',
};

interface Props {
  config: ConfigurationData;
  /** Jump to the Materials tab, where every current validation message is fixed. */
  /** Open the step a message belongs to */
  onFix?: (area: CheckArea) => void;
}

export function ComplianceTab({ config, onFix }: Props) {
  // Validation runs automatically from the configurator page; this tab reads the shared result.
  const { validate, validation, validating: running, validationError } = useConfigurationStore();

  const u = useUnits();
  const simple = useSalesView();
  const handleValidate = () => { validate(config.id).catch(() => {}); };

  const isMechSeal = !!config.sealType && config.sealType !== 'packed' && config.sealType !== 'dynamic_expeller';

  const statusColor = (status: string) => ({
    valid: 'bg-ok-soft text-ok border-ok-line',
    warning: 'bg-warn-soft text-warn border-warn-line',
    invalid: 'bg-bad-soft text-bad border-bad-line',
  }[status] || 'bg-tone text-ink-muted border-line-strong');

  // Group messages by tier
  const grouped = validation?.messages.reduce((acc, m) => {
    (acc[m.tier] ??= []).push(m);
    return acc;
  }, {} as Record<string, typeof validation.messages>) ?? {};

  const tiers = [
    { key: 'hard_block', summaryKey: 'hard_blocks', label: 'Hard blocks', icon: '\uD83D\uDD34', desc: 'Must fix before proceeding' },
    { key: 'cert_block', summaryKey: 'cert_blocks', label: 'Certification blocks', icon: '\uD83D\uDFE0', desc: 'Certification violation' },
    { key: 'warning', summaryKey: 'warnings', label: 'Warnings', icon: '\uD83D\uDFE1', desc: 'Should review' },
    { key: 'advisory', summaryKey: 'advisories', label: 'Advisories', icon: '\uD83D\uDD35', desc: 'Informational' },
  ];

  return (
    <div className="max-w-4xl space-y-6">
      {/* Section 1: Overall Status */}
      <div className="flex flex-wrap items-center gap-4">
        {validation && (
          <span className={`px-4 py-2 text-base font-semibold rounded border ${statusColor(validation.status)}`}>
            {checkSummary(validation.summary).text}
          </span>
        )}
        <button
          onClick={handleValidate}
          disabled={running}
          className="px-3 py-1.5 bg-tone text-ink-soft text-sm rounded border border-line-strong hover:bg-tone-strong disabled:opacity-50 transition-colors"
        >
          {running ? 'Checking...' : 'Re-check now'}
        </button>
        <span className="text-xs text-ink-muted">Checked automatically after every change.</span>
      </div>
      {validationError && (
        <p className="text-sm text-warn">Validation could not run: {validationError}</p>
      )}
      {!validation && !validationError && <p className="text-sm text-ink-muted">Checking configuration...</p>}

      {validation && (
        <>
          {/* Section 3: Messages by tier */}
          <div className="space-y-4">
            {tiers.map(t => {
              const all = grouped[t.key];
              if (!all || all.length === 0) return null;
              // Many components failing the same rule read better as one line than as a wall of cards.
              const byCode = new Map<string, typeof all>();
              for (const m of all) byCode.set(m.code, [...(byCode.get(m.code) ?? []), m]);
              const msgs = [...byCode.values()].flatMap(group => {
                if (group.length < 4 || group.some(m => !m.component_key)) return group;
                const names = group.map(m => humanize(m.component_key)).join(', ');
                const what = group[0].code === 'MISSING_MATERIAL'
                  ? `${group.length} required components have no material selected`
                  : `${group.length} components: ${humanizeText(group[0].message)}`;
                return [{ ...group[0], component_key: undefined, message: `${what}: ${names}.` }];
              });
              return (
                <div key={t.key}>
                  <h4 className="text-sm font-medium text-ink-soft mb-2">{t.icon} {t.label}</h4>
                  <div className="space-y-1">
                    {msgs.map((m, i) => (
                      <div key={i} className={`px-3 py-2 rounded text-sm ${tierBg(t.key)}`}>
                        {m.component_key && (
                          <span className="font-medium mr-2">{humanize(m.component_key)}:</span>
                        )}
                        <span>{checkText(m, u)}</span>
                        {m.suggestion && (
                          <span className="block text-xs text-ink-muted mt-0.5">{humanizeText(m.suggestion)}</span>
                        )}
                        {!simple && <span className="block text-xs tabular-nums text-ink-muted mt-1 break-all" title="Rule code">{m.code}</span>}
                        {/* "Not evaluated" lacks data of the model, which no choice on this pump can supply */}
                        {m.code.endsWith('_NOT_EVALUATED') ? (
                          <Link to={`/catalog/models/${config.pumpSize.model.id}?tab=certification`} className="block text-xs text-brand hover:text-brand-dark mt-1">
                            Open certification data {'\u2192'}
                          </Link>
                        ) : onFix && (
                          <button
                            type="button"
                            onClick={() => onFix(m.area ?? 'materials')}
                            className="block text-xs text-brand hover:text-brand-dark mt-1"
                          >
                            {t.key === 'warning' || t.key === 'advisory' ? 'Open' : 'Fix in'} {m.area === 'hydraulic' ? 'Hydraulic' : m.area === 'motor' ? 'Motor' : 'Materials'} {'\u2192'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {validation.messages.length === 0 && (
            <p className="text-sm text-ink-muted">The duty point, NPSH, motor, materials and certifications were checked. Nothing needs attention.</p>
          )}

          {/* Section 4: Configuration Summary */}
          <Fold title="Configuration summary" note="Everything chosen for this pump">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 text-sm">
              <SummaryRow label="Pump" value={`${config.pumpSize.model.modelCode} ${config.pumpSize.sizeDesignation}`} />
              <SummaryRow label="HI type" value={config.pumpSize.model.family.hiTypeCode} />
              <SummaryRow label="Duty flow" value={u.fmt(Number(config.dutyFlowM3h), 'flow')} />
              <SummaryRow label="Duty head" value={u.fmt(Number(config.dutyHeadM), 'head')} />
              <SummaryRow label="NPSH available" value={u.fmt(Number(config.npshaM), 'head')} />
              <SummaryRow label="Impeller trim" value={config.impellerTrimMm ? u.fmt(Number(config.impellerTrimMm), 'length') : '--'} />
              <SummaryRow label="Speed" value={config.speedRpm ? `${config.speedRpm} rpm` : '--'} />
              <SummaryRow label="Stages" value={String(config.numStages)} />
              <SummaryRow label="Tag" value={config.tagNumber || '--'} />
              <SummaryRow label="Service" value={config.service || '--'} />
              <SummaryRow label="Seal type" value={config.sealType ? (SEAL_TYPE_LABELS[config.sealType] || config.sealType) : '--'} />
              {isMechSeal && <SummaryRow label="Seal plan" value={config.sealPlan ? `Plan ${config.sealPlan}` : '--'} />}
              {isMechSeal && <SummaryRow label="Face material" value={config.sealFaceMaterial ? (FACE_MATERIAL_LABELS[config.sealFaceMaterial] || config.sealFaceMaterial) : '--'} />}
              {isMechSeal && <SummaryRow label="Elastomer" value={config.sealElastomer ? (ELASTOMER_LABELS[config.sealElastomer] || config.sealElastomer) : '--'} />}
              <SummaryRow label="Coupling" value={config.couplingType ? (COUPLING_LABELS[config.couplingType] || config.couplingType) : '--'} />
              <SummaryRow label="Motor" value={config.motor?.modelNumber || '--'} />
              <SummaryRow label="Baseplate" value={humanize(config.baseplate?.type) || '--'} />
            </div>

            {config.materialSelections.length > 0 && (
              <div className="mt-4">
                <h5 className="text-xs text-ink-muted mb-2">Material selections</h5>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-xs">
                  {config.materialSelections.map(ms => {
                    let label = humanize(ms.componentKey);
                    if (ms.componentKey === 'mechanical_seal' || ms.componentKey.startsWith('mechanical_seal_')) {
                      const end = ms.componentKey.endsWith('_nde') ? ' (NDE)' : ms.componentKey.endsWith('_de') ? ' (DE)' : '';
                      if (config.sealType === 'packed') label = `Packing${end}`;
                      else if (config.sealType === 'dynamic_expeller') label = `Dynamic seal / expeller${end}`;
                    }
                    return (
                      <div key={ms.componentKey} className="flex justify-between gap-3 py-0.5">
                        <span className="text-ink-muted">{label}</span>
                        <span className="text-ink-soft text-right">{ms.material.commonName}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </Fold>
        </>
      )}
    </div>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-ink-muted shrink-0">{label}</span>
      <span className="text-ink tabular-nums text-right min-w-0 break-words">{value}</span>
    </div>
  );
}

function tierBg(tier: string) {
  return {
    hard_block: 'bg-bad-soft text-bad',
    cert_block: 'bg-warn-soft text-warn',
    warning: 'bg-warn-soft text-warn',
    advisory: 'bg-brand-soft text-brand',
  }[tier] || 'bg-tone text-ink-soft';
}
