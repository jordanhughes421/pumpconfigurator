import { Loading } from '../components/Loading';
import { useEffect, useState } from 'react';
import { doeRating, isGlycol, peiText } from '@magnum-opus/shared';
import {
  DATA_SHEET_FORMATS, motorFullLoadAmps, availableFormats, chooseFormat, firePumpPoints, computeFullOperatingPoint, frictionCoefficient, perPumpSystem,
  readSystemInputs, solveSystem, speedForFlow, systemDesignFlow, systemDesignHead, type DataSheetFormat,
} from '@magnum-opus/shared';
import { arrangementText, REASON_TEXT } from '../lib/systemNotes';
import { apiGet } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { DataSheetSetupData } from '../components/DataSheetSetup';
import { LiquidDetails } from '../components/LiquidDetails';
import { trimLimits, hydraulicLabel } from '../lib/trimLimits';
import { constructionState } from '../lib/construction';
import { useParams, Link } from 'react-router-dom';
import { useConfigurationStore } from '../stores/configurationStore';
import { useProjectStore } from '../stores/projectStore';
import { useCurveStore, liquidFor } from '../stores/curveStore';
import { useUnits } from '../lib/units';
import { HQChart } from '../components/HQChart';
import { humanize } from '../lib/labels';
import { checkText } from '../lib/pumpChecks';
import { PumpPageTabs } from '../components/PumpPageTabs';
import { SheetFooter } from '../components/SheetFooter';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { SheetBrand } from '../components/SheetBrand';
import type { SavedTest } from './TestPage';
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
  const { config, loading, fetchConfiguration, validation, validate, updateConfiguration } = useConfigurationStore();
  const auth = useAuth();
  const [setup, setSetup] = useState<DataSheetSetupData | null>(null);
  const [picked, setPicked] = useState<DataSheetFormat | null>(null);
  // Shop tests of this pump; the newest is named on the sheet
  const [tests, setTests] = useState<SavedTest[]>([]);
  useEffect(() => {
    setTests([]);
    if (configId) apiGet<SavedTest[]>(`/api/configurations/${configId}/tests`).then(setTests).catch(() => {});
  }, [configId]);
  const { activeProject: loadedProject, fetchProject } = useProjectStore();
  // Not the job opened before while this one loads
  const activeProject = loadedProject?.id === projectId ? loadedProject : null;
  const {
    dutyPerformance, bepFlow, trimMm, speedRpm, fetchCurves, loading: curvesLoading, scaledCurves, referenceCurves, curveSource,
    viscous, waterDutyPerformance, waterCurves, setLiquid,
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
      { trimMm: config.impellerTrimMm ? Number(config.impellerTrimMm) : null, speedRpm: config.speedRpm, hydraulicId: config.hydraulicId, liquid: liquidFor(config), configId: config.id },
    );
    validate(config.id).catch(() => {});
    // Load once per configuration.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, configId]);

  // Liquid edits on this page re-correct the curves for viscosity
  useEffect(() => {
    if (ready && config) setLiquid(liquidFor(config));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, config?.fluidViscosityCst, config?.numStages]);

  const modelId = ready ? config?.pumpSize.model.id : undefined;
  useEffect(() => {
    setSetup(null);
    setPicked(null);
    if (modelId) apiGet<DataSheetSetupData>(`/api/pumps/models/${modelId}/data-sheet-setup`).then(setSetup).catch(() => {});
  }, [modelId, configId]);

  useDocumentTitle(config ? ['Data sheet', config.pumpSize?.model?.modelCode, config.tagNumber].filter(Boolean).join(' ') : null);

  if (loading || !ready || !config) return <Loading>Loading data sheet...</Loading>;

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
  const motorAmps = motor ? motorFullLoadAmps({
    powerKw: Number(motor.powerKw), voltage: motor.voltage, phase: motor.phase,
    fullLoadEfficiency: motor.fullLoadEfficiency != null ? Number(motor.fullLoadEfficiency) : null,
    fullLoadAmps: motor.fullLoadAmps != null ? Number(motor.fullLoadAmps) : null,
  }) : null;
  const today = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

  // Format: the one picked here, else the one saved on the pump, else what the project's certifications point to
  const type = ps.model.family.hiTypeCode;
  const formats = availableFormats(ps.model.dataSheetFormats, type);
  const format = picked && formats.includes(picked) ? picked : chooseFormat(config.dataSheetFormat, formats, certs);
  const formatName = DATA_SHEET_FORMATS.find(f => f.code === format)!.name;
  const sheetTitle = format === 'house' ? 'Pump data sheet' : format === 'nfpa20' ? 'Fire pump data sheet' : `Pump data sheet, ${formatName}`;
  const pickFormat = (f: DataSheetFormat) => {
    setPicked(f);
    updateConfiguration(config.id, { data_sheet_format: f }).catch(() => {});
  };

  const dims = (setup?.dimensions ?? []).filter(r => (r.kind === 'text' ? r.value_text : r.value_mm !== null));
  const lengths = dims.filter(r => r.kind === 'length');
  const flange = (key: string) => dims.find(r => r.key === key)?.value_text ?? null;
  const nozzle = (sizeMm: number | null | undefined, rating: string | null) =>
    [sizeMm ? u.fmt(sizeMm, 'length') : null, rating].filter(Boolean).join(', ') || notGiven;
  const dutyFlow = Number(config.dutyFlowM3h);
  const sg = Number(config.fluidSg) || 1;
  // Shutoff head, the 150 % point and the largest power, read from the curve as trimmed
  const points = scaledCurves && dutyFlow > 0 ? firePumpPoints(scaledCurves, dutyFlow) : null;
  const headBar = (m: number) => m * sg * 0.0980665;
  const headAndPressure = (m: number | null | undefined) => (m == null ? notGiven : `${u.fmt(m, 'head')} (${u.fmt(headBar(m), 'pressure', u.system === 'us' ? 0 : 2)})`);
  const pctText = (p: number | null) => (p === null ? '' : `, ${p.toFixed(0)} % of rated`);
  const yesNo = (ok: boolean | null) => (ok === null ? 'Not on the curve' : ok ? 'Yes' : 'No');
  const sealLabel = config.sealType ? (SEAL_TYPE_LABELS[config.sealType] || humanize(config.sealType)) : notSelected;
  const listings = certs.filter(c => c === 'NFPA20' || c === 'UL448' || c === 'FM');
  const testing = certs.filter(c => c === 'CMTR_31' || c === 'CMTR_32' || c === 'PMI');

  // The system the pump runs against, when one is saved with it
  const system = readSystemInputs(config.systemCurve);
  const systemFlow = system ? systemDesignFlow(system, dutyFlow) : 0;
  const systemK = system ? frictionCoefficient(system, dutyFlow) : 0;
  const systemBank = system ? { running: system.pumps, arrangement: system.arrangement } : null;
  const systemRun = system && systemBank && scaledCurves
    ? solveSystem(scaledCurves, { ...systemBank, speedRatio: 1 }, { staticHeadM: system.staticHeadM, k: systemK, sg, bepFlowM3h: bepFlow })
    : null;
  const systemSpeed = system?.variableSpeed && systemBank && scaledCurves
    ? speedForFlow(scaledCurves, systemBank, systemFlow, { staticHeadM: system.staticHeadM, k: systemK, sg, bepFlowM3h: bepFlow })
    : null;
  const onePump = system ? perPumpSystem(system, dutyFlow) : null;
  const systemSection = system && format !== 'nfpa20' && (
    <Section title="System">
      <Row label="Arrangement" value={`${arrangementText(system)}, ${system.variableSpeed ? 'variable speed' : 'fixed speed'}`} />
      <Row label="Static head" value={u.fmt(system.staticHeadM, 'head')} />
      <Row label={`Friction loss at ${u.fmt(systemFlow, 'flow', 0)}`} value={u.fmt(system.frictionHeadM, 'head')} />
      <Row label="System head at the design flow" value={u.fmt(systemDesignHead(system), 'head')} />
      {systemRun && (
        <Row
          label={system.arrangement === 'single' ? 'Runs at, full speed' : `Runs at, all ${system.pumps} pumps at full speed`}
          value={systemRun.point
            ? `${u.fmt(systemRun.point.flow_m3h, 'flow', 0)} at ${u.fmt(systemRun.point.head_m, 'head')}, ${systemRun.point.pct_of_bep.toFixed(0)} % of BEP`
            : REASON_TEXT[systemRun.reason]}
        />
      )}
      {systemSpeed && systemSpeed.point.speed_pct < 99.5 && (
        <Row
          label="Speed for the design flow"
          value={`${systemSpeed.point.speed_pct.toFixed(0)} % (${systemSpeed.point.speed_rpm} rpm), ${u.fmt(systemSpeed.point.total_power_kw, 'power')}`}
        />
      )}
    </Section>
  );
  const dutySection = (title: string) => (
    <Section title={title}>
      {format !== 'nfpa20' && <Row label="Flow" value={u.fmt(dutyFlow, 'flow')} />}
      {format !== 'nfpa20' && <Row label="Head" value={u.fmt(Number(config.dutyHeadM), 'head')} />}
      <Row label="NPSH available" value={npsha > 0 ? u.fmt(npsha, 'head') : notGiven} />
      {(format === 'house' || format === 'nfpa20') && <Row label="Specific gravity" value={String(Number(config.fluidSg))} />}
      {(format === 'house' || format === 'nfpa20') && <Row label="Fluid temperature" value={config.fluidTempC != null ? u.fmt(Number(config.fluidTempC), 'temp') : notGiven} />}
      {(format === 'api610' || config.suctionPressureBar != null) && <Row label="Suction pressure, gauge" value={config.suctionPressureBar != null ? u.fmt(Number(config.suctionPressureBar), 'pressure', u.system === 'us' ? 1 : 2) : notGiven} />}
      {format === 'house' && config.fluidName && <Row label="Liquid" value={config.fluidName} />}
      {format === 'api610' && <Row label="Service" value={config.service || notGiven} />}
    </Section>
  );
  const liquidSection = (
    <Section title="Liquid">
      <Row label="Liquid" value={[config.fluidName, isGlycol(config.liquidKind) && config.glycolPct != null ? `${Number(config.glycolPct)} % glycol by mass` : null].filter(Boolean).join(', ') || notGiven} />
      <Row label="Pumping temperature" value={config.fluidTempC != null ? u.fmt(Number(config.fluidTempC), 'temp') : notGiven} />
      <Row label="Specific gravity" value={String(Number(config.fluidSg))} />
      <Row label="Viscosity" value={config.fluidViscosityCst != null ? u.fmt(Number(config.fluidViscosityCst), 'viscosity') : notGiven} />
      {format === 'api610' && <Row label="Vapor pressure, absolute" value={config.vaporPressureBar != null ? u.fmt(Number(config.vaporPressureBar), 'pressure', u.system === 'us' ? 1 : 3) : notGiven} />}
    </Section>
  );
  // US DOE rating as entered in model setup; never calculated here
  const n = (v: string | null | undefined) => (v == null ? null : Number(v));
  const doe = doeRating(type,
    { doe_class: ps.model.doeClass ?? null, basic_model: ps.model.doeBasicModel ?? null, pei_cl: n(ps.model.peiCl), pei_vl: n(ps.model.peiVl) },
    { speed_rpm: ps.speedRpm, basic_model: ps.doeBasicModel ?? null, pei_cl: n(ps.peiCl), pei_vl: n(ps.peiVl) });
  const doeShown = doe.status === 'rated' || doe.status === 'above_limit' || doe.status === 'missing' || doe.status === 'unset';
  const doeRows = doeShown && (
    <>
      <Row label="US DOE equipment class" value={doe.equipment_class ?? notGiven} />
      {doe.basic_model && <Row label="DOE basic model" value={doe.basic_model} />}
      <Row label="Pump energy index (PEI)" value={peiText(doe) ?? notGiven} />
    </>
  );
  const pumpSection = (
    <Section title="Pump">
      {format !== 'house' && <Row label="Type" value={`${type}, ${ps.model.family.name}`} />}
      <Row label="Impeller diameter" value={u.fmt(trimMm || Number(config.impellerTrimMm), 'length')} />
      <Row label={format === 'api610' ? 'Impeller, minimum to maximum' : 'Impeller range'} value={`${u.num(trimLimits(config).minD, 'length')} to ${u.fmt(trimLimits(config).maxD, 'length')}`} />
      {config.hydraulic && <Row label="Impeller and volute" value={hydraulicLabel(config.hydraulic)} />}
      {config.hydraulic && curveSource && (
        <Row label="Curve basis" wrap value={curveSource.match === 'pairing' ? `Curves of combination ${curveSource.hydraulic_code}` : curveSource.match === 'size' ? 'Catalog curves of the pump size' : `Curves of combination ${curveSource.hydraulic_code}, not of this combination`} />
      )}
      <Row label="Speed" value={`${speedRpm || config.speedRpm || ps.speedRpm} rpm`} />
      <Row label="Stages" value={String(config.numStages)} />
      {format !== 'house' && <Row label="Suction nozzle" value={nozzle(ps.model.suctionSizeMm, flange('suction_flange'))} />}
      {format !== 'house' && <Row label="Discharge nozzle" value={nozzle(ps.model.dischargeSizeMm, flange('discharge_flange'))} />}
      {format === 'api610' && <Row label="Maximum allowable working pressure" value={ps.model.maxPressureBar != null ? u.fmt(Number(ps.model.maxPressureBar), 'pressure') : notGiven} />}
      {format === 'api610' && <Row label="Maximum allowable temperature" value={ps.model.maxTemperatureC != null ? u.fmt(Number(ps.model.maxTemperatureC), 'temp') : notGiven} />}
      {doeRows}
    </Section>
  );
  const performanceSection = (
    <Section title={format === 'house' ? 'Performance at duty flow' : 'Performance'}>
      {perf ? (
        <>
          <Row label={viscous ? 'Head on curve, on the liquid' : 'Head on curve'} value={u.fmt(perf.head_m, 'head')} />
          <Row label={viscous ? 'Efficiency, on the liquid' : 'Efficiency'} value={`${perf.efficiency_pct.toFixed(1)} %`} />
          <Row label={format === 'house' ? 'Power absorbed' : 'Rated power'} value={`${u.fmt(perf.power_kw * sg, 'power')}${sg !== 1 ? `, at SG ${sg}` : ''}`} />
          {viscous && waterDutyPerformance && (
            <Row
              label="On water"
              value={`${u.fmt(waterDutyPerformance.flow_m3h, 'flow', 0)} at ${u.fmt(waterDutyPerformance.head_m, 'head')}, ${waterDutyPerformance.efficiency_pct.toFixed(1)} %, ${u.fmt(waterDutyPerformance.power_kw, 'power')}`}
            />
          )}
          {viscous && <Row label="Viscosity correction" value={`ANSI/HI 9.6.7, B ${viscous.b.toFixed(2)}${viscous.status === 'outside' ? ', outside the range' : ''}`} />}
          {viscous && <Row label="Factors, flow / head / efficiency" value={`${viscous.cQ.toFixed(3)} / ${viscous.cH.toFixed(3)} / ${viscous.cEta.toFixed(3)}`} />}
          <Row label="NPSH required" value={u.fmt(perf.npshr_m, 'head')} />
          <Row label="NPSH margin" value={npsha > 0 ? u.fmt(npsha - perf.npshr_m, 'head') : notGiven} />
          <Row label="Best efficiency flow" value={bepFlow ? u.fmt(bepFlow, 'flow', 0) : dash} />
          <Row label="Duty as % of BEP" value={`${perf.pct_of_bep.toFixed(0)} %`} />
          <Row label="Operating region" value={REGION_LABELS[perf.operating_region] || perf.operating_region} />
          {format !== 'house' && points && <Row label="Head at shutoff" value={points.churn_head_m != null ? u.fmt(points.churn_head_m, 'head') : notGiven} />}
          {format !== 'house' && points && <Row label="Largest power on the curve" value={points.max_power_kw != null ? u.fmt(points.max_power_kw, 'power') : notGiven} />}
          {format === 'api610' && <Row label="Minimum continuous flow" value={ps.minFlowM3h ? u.fmt(Number(ps.minFlowM3h), 'flow') : notGiven} />}
        </>
      ) : (
        <p className="py-1 text-zinc-500">
          {curvesLoading ? 'Calculating…' : 'No performance curve covers the duty flow at this trim and speed.'}
        </p>
      )}
    </Section>
  );
  const firePumpSection = (
    <Section title="Fire pump rating">
      {points && points.rated_head_m != null ? (
        <>
          <Row label="Rated flow" value={u.fmt(points.rated_flow_m3h, 'flow')} />
          <Row label="Rated head (pressure)" value={headAndPressure(points.rated_head_m)} />
          <Row label="Churn, no flow" value={points.churn_head_m != null ? headAndPressure(points.churn_head_m) + pctText(points.churn_pct) : notGiven} />
          <Row label={`At 150 % flow, ${u.fmt(points.overload_flow_m3h, 'flow')}`} value={points.overload_head_m != null ? headAndPressure(points.overload_head_m) + pctText(points.overload_pct) : notGiven} />
          <Row label="Power at rated flow" value={points.rated_power_kw != null ? u.fmt(points.rated_power_kw, 'power') : notGiven} />
          <Row label="Largest power on the curve" value={points.max_power_kw != null ? `${u.fmt(points.max_power_kw, 'power')} at ${u.fmt(points.max_power_flow_m3h, 'flow', 0)}` : notGiven} />
          <Row label="Speed" value={`${speedRpm || config.speedRpm || ps.speedRpm} rpm`} />
          {points.checks.map(c => <Row key={c.rule} wrap label={c.rule} value={yesNo(c.ok)} />)}
          {motor && points.max_power_kw != null && (
            <Row wrap label="Motor covers the largest power on the curve" value={Number(motor.powerKw) >= points.max_power_kw ? 'Yes' : 'No'} />
          )}
        </>
      ) : (
        <p className="py-1 text-zinc-500">{curvesLoading ? 'Calculating…' : 'No performance curve covers the rated flow at this trim and speed.'}</p>
      )}
    </Section>
  );
  const constructionSection = (
    <Section title={format === 'api610' ? 'Seal, bearings and baseplate' : 'Construction'}>
      {(() => {
        const c = constructionState(config);
        return c ? <Row label="Materials" value={c.modified ? `${c.label} (with changes)` : c.label} /> : null;
      })()}
      <Row label="Seal" value={sealLabel} />
      {isMechSeal && <Row label={format === 'api610' ? 'Seal flush plan' : 'Seal plan'} value={config.sealPlan ? `Plan ${config.sealPlan}` : notSelected} />}
      {isMechSeal && <Row label="Seal faces" value={config.sealFaceMaterial ? (FACE_MATERIAL_LABELS[config.sealFaceMaterial] || humanize(config.sealFaceMaterial)) : notSelected} />}
      {isMechSeal && <Row label="Elastomer" value={config.sealElastomer ? (ELASTOMER_LABELS[config.sealElastomer] || humanize(config.sealElastomer)) : notSelected} />}
      <Row label="Coupling" value={config.couplingType ? (COUPLING_LABELS[config.couplingType] || humanize(config.couplingType)) : notSelected} />
      <Row label={format === 'api610' ? 'Bearing lubrication' : 'Lubrication'} value={config.lubricationType ? humanize(config.lubricationType) : notSelected} />
      {config.bearingLubrication.map(b => (
        <Row key={b.id} label={`${humanize(b.bearingGroup)} lubrication`} value={humanize(b.lubricationType)} />
      ))}
      <Row label="Baseplate" value={humanize(config.baseplate?.type || config.baseplateFrameType) || notSelected} />
    </Section>
  );
  const driverSection = (
    <Section title="Driver">
      {motor ? (
        <>
          <Row label="Motor" value={[motor.manufacturer, motor.modelNumber].filter(Boolean).join(' ') || notSelected} />
          <Row label="Rated power" value={u.fmt(Number(motor.powerKw), 'power', u.system === 'us' ? 0 : 1)} />
          <Row label="Speed" value={motor.speedRpm ? `${motor.speedRpm} rpm` : dash} />
          <Row label="Enclosure" value={motor.enclosure || dash} />
          <Row label="Frame" value={motor.frame || dash} />
          <Row label="Voltage" value={motor.voltage ? String(motor.voltage) : dash} />
          {(motor.efficiencyClass || motor.fullLoadEfficiency != null) && (
            <Row label="Efficiency" value={[motor.efficiencyClass, motor.fullLoadEfficiency != null ? `${Number(motor.fullLoadEfficiency)} % at full load` : null].filter(Boolean).join(', ')} />
          )}
          {motorAmps?.amps != null && <Row label="Full load current" value={`${motorAmps.amps} A${motorAmps.estimated ? ' (estimated)' : ''}`} />}
          <Row
            label="Speed control"
            value={config.drive
              ? `Variable speed drive ${[config.drive.manufacturer, config.drive.modelNumber].filter(Boolean).join(' ')}`
              : 'Fixed speed, no drive'}
          />
          {config.drive && (
            <Row
              label="Drive"
              value={[`${Number(config.drive.outputCurrentA)} A`, config.drive.voltage, config.drive.enclosure, config.drive.hasBypass ? 'with bypass' : null, config.drive.harmonicMitigation].filter(Boolean).join(', ')}
            />
          )}
        </>
      ) : (
        <p className="py-1 text-zinc-500">No motor selected.</p>
      )}
    </Section>
  );
  const certSection = (
    <Section title={format === 'nfpa20' ? 'Listings and approvals' : format === 'api610' ? 'Inspection and testing' : 'Certifications'}>
      {format === 'nfpa20' && <Row label="Fire pump listings required" value={listings.join(', ') || notGiven} />}
      {format === 'api610' && <Row label="Material certificates and tests" value={testing.map(c => humanize(c)).join(', ') || notGiven} />}
      {format === 'api610' && <Row label="Performance test" value={notGiven} />}
      {format === 'api610' && <Row label="NPSH test" value={notGiven} />}
      {certs.length > 0
        ? <p className="py-1">{format === 'house' ? '' : 'Project certifications: '}{certs.join(', ')}</p>
        : <p className="py-1 text-zinc-500">None required for this project.</p>}
      <Row label="Validation status" value={status} />
    </Section>
  );
  const dimensionsSection = (lengths.length > 0 || ps.model.weightKg != null || format !== 'house') && (
    <Section title="Dimensions and weight">
      <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-8">
        {format === 'house' && (ps.model.suctionSizeMm || flange('suction_flange')) && <Row label="Suction nozzle" value={nozzle(ps.model.suctionSizeMm, flange('suction_flange'))} />}
        {format === 'house' && (ps.model.dischargeSizeMm || flange('discharge_flange')) && <Row label="Discharge nozzle" value={nozzle(ps.model.dischargeSizeMm, flange('discharge_flange'))} />}
        {lengths.map(r => <Row key={r.key} wrap label={r.label} value={u.fmt(r.value_mm, 'length', u.system === 'us' ? 2 : Number.isInteger(r.value_mm) ? 0 : 1)} />)}
        {dims.filter(r => r.kind === 'text' && !r.standard).map(r => <Row key={r.key} label={r.label} value={r.value_text ?? ''} />)}
        {ps.model.weightKg != null && <Row label="Weight of bare pump" value={u.fmt(Number(ps.model.weightKg), 'mass')} />}
      </div>
      {lengths.length === 0 && <p className="py-1 text-zinc-500">No outline dimensions are entered for this model.</p>}
    </Section>
  );

  return (
    <div>
      <PumpPageTabs projectId={projectId!} configId={configId!} active="datasheet">
        {formats.length > 1 && (
          <label className="flex items-center gap-2 text-xs text-zinc-400">
            Format
            <select value={format} onChange={e => pickFormat(e.target.value as DataSheetFormat)}
              className="bg-zinc-800 border border-zinc-700 rounded px-2 py-2 text-sm text-zinc-100 focus:outline-none focus:border-blue-500">
              {formats.map(f => <option key={f} value={f}>{DATA_SHEET_FORMATS.find(x => x.code === f)!.name}</option>)}
            </select>
          </label>
        )}
        <button
          type="button"
          onClick={() => window.print()}
          className="px-4 py-2 text-sm font-medium rounded border border-zinc-700 text-zinc-200 hover:bg-zinc-800"
        >
          Print or save as PDF
        </button>
      </PumpPageTabs>
      <LiquidDetails config={config} />
      {setup && lengths.length === 0 && (
        <p className="print:hidden text-xs text-zinc-500 mb-3 max-w-[820px] mx-auto">
          No outline dimensions are entered for {ps.model.modelCode} yet.{' '}
          {auth.can('catalog')
            ? <Link to={`/catalog/models/${ps.model.id}?tab=datasheets`} className="text-blue-400 hover:text-blue-300">Add dimensions and choose formats in model setup</Link>
            : 'Engineering adds them in model setup.'}
        </p>
      )}

      <article className="datasheet mx-auto max-w-[820px] bg-white text-zinc-900 rounded-lg print:rounded-none p-5 sm:p-8 print:p-0 text-[13px] leading-snug">
        <SheetBrand />
        <header className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-zinc-900 pb-3">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider text-zinc-500">{sheetTitle}</p>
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

        <div className="sheet-cols grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-8">
          {format === 'house' && <>{dutySection('Duty conditions')}{pumpSection}{performanceSection}{systemSection}{constructionSection}{driverSection}{certSection}</>}
          {format === 'hi' && <>{liquidSection}{dutySection('Operating conditions')}{performanceSection}{systemSection}{pumpSection}{constructionSection}{driverSection}</>}
          {format === 'api610' && <>{dutySection('Operating conditions')}{liquidSection}{performanceSection}{systemSection}{pumpSection}{constructionSection}{driverSection}</>}
          {format === 'nfpa20' && <>{firePumpSection}{pumpSection}{driverSection}{certSection}{constructionSection}{dutySection('Suction conditions')}</>}
        </div>
        {format === 'api610' && certSection}
        {format === 'hi' && certSection}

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

        {dimensionsSection}

        {scaledCurves && referenceCurves && (
          <div className="print:break-before-page">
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
                operatingPoint={onePump && format !== 'nfpa20' ? computeFullOperatingPoint(scaledCurves, onePump.staticHeadM, onePump.k, bepFlow ?? undefined) : null}
                systemHStatic={onePump && format !== 'nfpa20' ? onePump.staticHeadM : null}
                systemK={onePump && format !== 'nfpa20' ? onePump.k : null}
                minImpellerMm={trimLimits(config).minD}
                maxImpellerMm={trimLimits(config).maxD}
                motorPowerKw={motor?.powerKw != null ? Number(motor.powerKw) : null}
                waterCurveSet={viscous ? waterCurves : null}
              />
            </div>
          </Section>
          </div>
        )}

        {tests.length > 0 && (
          <Section title="Performance test">
            {tests.slice(0, 3).map(t => (
              <Row
                key={t.id}
                label={[t.serial_number ? `Serial number ${t.serial_number}` : 'Shop test', t.test_date && new Date(`${t.test_date}T12:00:00`).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })].filter(Boolean).join(', ')}
                value={t.pass == null ? `Grade ${t.grade}, no verdict yet` : `${t.pass ? 'Pass' : 'Fail'}, grade ${t.grade} (ANSI/HI 14.6)`}
              />
            ))}
            <p className="print:hidden pt-1 text-[12px]">
              <Link to={`/projects/${projectId}/configure/${configId}/test`} className="text-blue-700 hover:underline">Open the test results</Link>
            </p>
          </Section>
        )}

        {(blocks.length > 0 || warnings.length > 0 || (doeShown && doe.note)) && (
          <Section title="Open items">
            <ul className="list-disc pl-5 py-1 space-y-0.5">
              {doeShown && doe.note && <li>US DOE: {doe.note}</li>}
              {[...blocks, ...warnings].slice(0, 12).map((m, i) => (
                <li key={i}>
                  {m.component_key ? `${humanize(m.component_key)}: ` : ''}{checkText(m, u)}
                </li>
              ))}
              {blocks.length + warnings.length > 12 && <li>and {blocks.length + warnings.length - 12} more</li>}
            </ul>
          </Section>
        )}

        <SheetFooter document={sheetTitle} reference={[ps.model.modelCode, config.tagNumber].filter(Boolean).join(' · ')}>
          Performance is calculated from catalog curves scaled by the affinity laws for the impeller diameter and speed shown.
          For reference only until confirmed by a certified test.
          {format !== 'house' && ` Arranged in the style of ${format === 'hi' ? 'Hydraulic Institute' : format === 'api610' ? 'API 610' : 'NFPA 20'} data sheets; it is not the published form of the standard.`}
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

function Row({ label, value, wrap }: { label: string; value: string; wrap?: boolean }) {
  const empty = value === 'Not selected' || value === 'Not given';
  return (
    <div className="flex justify-between gap-4 py-[3px] border-b border-zinc-100">
      <span className={`text-zinc-600 ${wrap ? 'min-w-0' : 'shrink-0'}`}>{label}</span>
      <span className={`text-right ${wrap ? 'shrink-0' : 'min-w-0 break-words'} ${empty ? 'text-zinc-400 italic' : 'font-medium'}`}>{value}</span>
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
