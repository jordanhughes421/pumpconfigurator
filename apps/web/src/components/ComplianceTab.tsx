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

  const statusColor = { valid: 'text-ok', warning: 'text-warn', invalid: 'text-bad' };

  // Group messages by tier
  const grouped = validation?.messages.reduce((acc, m) => {
    (acc[m.tier] ??= []).push(m);
    return acc;
  }, {} as Record<string, typeof validation.messages>) ?? {};

  const tiers = [
    { key: 'hard_block', summaryKey: 'hard_blocks', label: 'Hard blocks', tag: 'tag-bad', desc: 'Fix before this pump can be quoted.' },
    { key: 'cert_block', summaryKey: 'cert_blocks', label: 'Certification blocks', tag: 'tag-bad', desc: 'A certification of the project is not met.' },
    { key: 'warning', summaryKey: 'warnings', label: 'Warnings', tag: 'tag-warn', desc: 'Look at these before you quote.' },
    { key: 'advisory', summaryKey: 'advisories', label: 'Advisories', tag: '', desc: 'Good to know.' },
  ];

  return (
    <div className="max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div>
          {validation && (
            <h2 className={`text-xl font-bold ${statusColor[validation.status as keyof typeof statusColor] ?? 'text-ink'}`}>
              {checkSummary(validation.summary).text}
            </h2>
          )}
          <p className="text-sm text-ink-muted">Checked automatically after every change.</p>
        </div>
        <button type="button" onClick={handleValidate} disabled={running} className="btn">
          {running ? 'Checking...' : 'Re-check now'}
        </button>
      </div>
      {validationError && (
        <p className="text-sm text-warn">Validation could not run: {validationError}</p>
      )}
      {!validation && !validationError && <p className="text-sm text-ink-muted">Checking configuration...</p>}

      {validation && (
        <>
          {/* Messages by tier */}
          {validation.messages.length > 0 && <div className="card divide-y divide-line">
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
                <section key={t.key} className="p-4 sm:p-5">
                  <div className="flex flex-wrap items-baseline gap-x-3">
                    <h3 className={`tag !text-sm ${t.tag}`}>{t.label}</h3>
                    <p className="text-xs text-ink-muted">{t.desc}</p>
                  </div>
                  <ul className="mt-1 divide-y divide-line">
                    {msgs.map((m, i) => (
                      <li key={i} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 py-2.5 text-sm last:pb-0">
                        <div className="min-w-0 text-ink sm:flex-1">
                          {m.component_key && (
                            <span className="mr-1.5 font-semibold">{humanize(m.component_key)}:</span>
                          )}
                          <span>{checkText(m, u)}</span>
                          {m.suggestion && (
                            <span className="mt-0.5 block text-ink-muted">{humanizeText(m.suggestion)}</span>
                          )}
                          {!simple && <span className="block break-all text-xs text-ink-muted" title="Rule code">{m.code}</span>}
                        </div>
                        {/* "Not evaluated" lacks data of the model, which no choice on this pump can supply */}
                        {m.code.endsWith('_NOT_EVALUATED') ? (
                          <Link to={`/catalog/models/${config.pumpSize.model.id}?tab=certification`} className="link shrink-0 py-1">
                            Open certification data
                          </Link>
                        ) : onFix && (
                          <button type="button" onClick={() => onFix(m.area ?? 'materials')} className="link shrink-0 py-1">
                            {t.key === 'warning' || t.key === 'advisory' ? 'Open' : 'Fix in'} {m.area === 'hydraulic' ? 'Hydraulic' : m.area === 'motor' ? 'Motor' : 'Materials'}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>}

          {validation.messages.length === 0 && (
            <p className="text-sm text-ink-muted">The duty point, NPSH, motor, materials and certifications were checked. Nothing needs attention.</p>
          )}

          {/* Configuration summary */}
          <Fold title="Configuration summary" note="Everything chosen for this pump">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-10 text-sm">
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
                <h3 className="mb-1 text-sm font-semibold text-ink">Material selections</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-10 text-sm">
                  {config.materialSelections.map(ms => {
                    let label = humanize(ms.componentKey);
                    if (ms.componentKey === 'mechanical_seal' || ms.componentKey.startsWith('mechanical_seal_')) {
                      const end = ms.componentKey.endsWith('_nde') ? ' (NDE)' : ms.componentKey.endsWith('_de') ? ' (DE)' : '';
                      if (config.sealType === 'packed') label = `Packing${end}`;
                      else if (config.sealType === 'dynamic_expeller') label = `Dynamic seal / expeller${end}`;
                    }
                    return (
                      <div key={ms.componentKey} className="flex justify-between gap-4 border-b border-line py-1.5">
                        <span className="text-ink-muted">{label}</span>
                        <span className="text-right text-ink">{ms.material.commonName}</span>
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
    <div className="flex justify-between gap-4 border-b border-line py-1.5">
      <span className="text-ink-muted shrink-0">{label}</span>
      <span className="text-ink tabular-nums text-right min-w-0 break-words">{value}</span>
    </div>
  );
}
