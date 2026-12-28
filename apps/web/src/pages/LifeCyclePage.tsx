import { Loading } from '../components/Loading';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { DEFAULT_LCC_INPUTS, ASSUMED_MOTOR_EFFICIENCY_PCT, lifeCycleCost, type LccInputs } from '@magnum-opus/shared';
import { apiGet } from '../lib/api';
import { money } from '../lib/money';
import { trimLimits } from '../lib/trimLimits';
import { useUnits } from '../lib/units';
import { useConfigurationStore } from '../stores/configurationStore';
import { useCurveStore, liquidFor } from '../stores/curveStore';
import { useProjectStore } from '../stores/projectStore';
import { PumpPageTabs } from '../components/PumpPageTabs';
import { SheetFooter } from '../components/SheetFooter';
import { SheetHead, SheetNotice, SheetRow, SheetSection, SheetTotal } from '../components/Sheet';
import { Fold } from '../components/Fold';
import { useDocumentTitle } from '../lib/useDocumentTitle';

// Life cycle cost of one configured pump: purchase, installation, energy and
// maintenance over its life, in today's money. A printable sheet for a quote.

interface PriceData {
  book: { name: string; currency: string; is_sample: boolean } | null;
  total: number;
  complete: boolean;
  unpriced: number;
}

const FIELDS: { key: keyof LccInputs; label: string; help: string; step: string; money?: boolean; suffix?: string }[] = [
  { key: 'hoursPerYear', label: 'Running hours per year', help: 'Continuous duty is 8,760', step: '100' },
  { key: 'energyPrice', label: 'Energy price', help: 'What the site pays for electricity', step: '0.01', money: true },
  { key: 'years', label: 'Years of service', help: 'The period the comparison covers', step: '1' },
  { key: 'discountRatePct', label: 'Discount rate', help: '0 adds the years up without discounting', step: '0.5', suffix: '% per year' },
  { key: 'energyInflationPct', label: 'Energy price rise', help: 'Expected yearly change of the energy price', step: '0.5', suffix: '% per year' },
  { key: 'installCost', label: 'Installation and commissioning', help: 'Once, at the start', step: '100', money: true },
  { key: 'maintenancePerYear', label: 'Maintenance per year', help: 'Routine service and repair', step: '100', money: true },
];

export function LifeCyclePage() {
  const { projectId, configId } = useParams<{ projectId: string; configId: string }>();
  const { config, loading, fetchConfiguration, updateConfiguration } = useConfigurationStore();
  const { activeProject: loadedProject, fetchProject } = useProjectStore();
  // Not the job opened before while this one loads
  const activeProject = loadedProject?.id === projectId ? loadedProject : null;
  const { dutyPerformance, fetchCurves, loading: curvesLoading } = useCurveStore();
  const [price, setPrice] = useState<PriceData | null>(null);
  const u = useUnits();

  useEffect(() => {
    if (configId) {
      fetchConfiguration(configId);
      apiGet<PriceData>(`/api/configurations/${configId}/price`).then(setPrice).catch(() => setPrice(null));
    }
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

  useDocumentTitle(config ? ['Life cycle cost', config.pumpSize?.model?.modelCode, config.tagNumber].filter(Boolean).join(' ') : null);

  if (loading || !ready || !config) return <Loading>Loading life cycle cost...</Loading>;

  const inputs: LccInputs = { ...DEFAULT_LCC_INPUTS, ...(config.lccInputs ?? {}) };
  const currency = price?.book?.currency ?? 'USD';
  const cash = (v: number | null) => money(v === null ? null : Math.round(v), currency).replace(/[.,]00$/, '');
  const motorEff = config.motor?.fullLoadEfficiency != null ? Number(config.motor.fullLoadEfficiency) : null;
  const perf = dutyPerformance;
  // The curves give power on water (SG 1); the pump draws more on a heavier liquid.
  const sg = Number(config.fluidSg) || 1;
  // Like the price build-up: the total of the priced lines, marked when some have no price
  const purchase = price?.book && price.total > 0 ? price.total : null;
  const partial = purchase !== null && !price!.complete;
  const result = perf
    ? lifeCycleCost({ shaftPowerKw: perf.power_kw * sg, motorEfficiencyPct: motorEff, pumpEfficiencyPct: perf.efficiency_pct, purchasePrice: purchase, inputs })
    : null;
  const ps = config.pumpSize;
  const today = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  const base = `/projects/${projectId}/configure/${configId}`;

  const save = async (key: keyof LccInputs, text: string, input: HTMLInputElement) => {
    const value = Number(text);
    if (text.trim() === '' || !Number.isFinite(value)) { input.value = String(inputs[key]); return; }
    if (value === inputs[key]) return;
    await updateConfiguration(config.id, { lcc_inputs: { ...inputs, [key]: value } });
    // A refused value (the reason is shown in the save notice) goes back to the saved one
    if (useConfigurationStore.getState().config?.lccInputs?.[key] !== value) input.value = String(inputs[key]);
  };

  const bars = result ? [
    { label: partial ? 'Purchase price, priced items only' : 'Purchase price', value: result.purchase },
    { label: 'Installation', value: result.install },
    { label: `Energy, ${inputs.years} years`, value: result.energy },
    { label: `Maintenance, ${inputs.years} years`, value: result.maintenance },
  ] : [];
  const largest = Math.max(1, ...bars.map(b => b.value ?? 0));

  return (
    <div>
      <PumpPageTabs projectId={projectId!} configId={configId!} active="life-cycle">
        <button type="button" onClick={() => window.print()} className="btn">
          Print or save as PDF
        </button>
      </PumpPageTabs>

      <Fold
        title="Change the assumptions"
        className="mx-auto mb-5 max-w-[820px]"
        note={`${inputs.hoursPerYear.toLocaleString()} hours a year, ${money(inputs.energyPrice, currency)} per ${u.label('energy')}, ${inputs.years} years`}
      >
        <p className="mb-3 text-xs text-ink-muted">Saved with this pump as you leave each field. They print in the sheet below.</p>
        <div className="grid grid-cols-2 items-start gap-4 md:grid-cols-4">
          {FIELDS.map(f => (
            <label key={f.key} className="flex min-w-0 flex-col gap-1 text-xs font-medium text-ink-soft">
              <span>
                {f.label}
                {f.key === 'energyPrice' ? ` (${currency} per ${u.label('energy')})` : f.money ? ` (${currency})` : f.suffix ? ` (${f.suffix})` : ''}
              </span>
              <input
                key={`${f.key}-${inputs[f.key]}`}
                type="number" step={f.step} inputMode="decimal"
                defaultValue={inputs[f.key]}
                onBlur={e => save(f.key, e.target.value, e.target)}
                className="field"
              />
              <span className="font-normal text-ink-muted">{f.help}</span>
            </label>
          ))}
        </div>
        {config.lccInputs && (
          <button type="button" onClick={() => updateConfiguration(config.id, { lcc_inputs: null })} className="link mt-4 text-sm">
            Back to the standard assumptions
          </button>
        )}
      </Fold>

      <article className="datasheet max-w-[820px]">
        <SheetHead
          kind="Life cycle cost"
          title={ps.model.modelCode}
          sub={`${ps.model.family.name}, size ${ps.sizeDesignation}, type ${ps.model.family.hiTypeCode}`}
          facts={[
            ['Project', activeProject?.name],
            ['Tag', config.tagNumber],
            ['Service', config.service],
            ['Date', today],
          ]}
        />

        {price?.book?.is_sample && (
          <SheetNotice lead="Sample prices.">The purchase price is generated for demonstration and is not a market price.</SheetNotice>
        )}

        {!result ? (
          <p className="mt-4 text-ink-muted">
            {curvesLoading ? 'Calculating...' : 'The duty flow is off this pump\'s curve, so the power at the duty point is not known. Check the hydraulic selection.'}
          </p>
        ) : (
          <>
            <div className="sheet-cols grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-10">
              <SheetSection title="Duty point">
                <SheetRow label="Flow" value={u.fmt(Number(config.dutyFlowM3h), 'flow')} />
                <SheetRow label="Head" value={u.fmt(Number(config.dutyHeadM), 'head')} />
                <SheetRow label="Pump efficiency" value={`${perf!.efficiency_pct.toFixed(1)} %`} />
                <SheetRow label="Power absorbed" value={`${u.fmt(perf!.power_kw * sg, 'power')}${sg !== 1 ? `, at SG ${sg}` : ''}`} />
                <SheetRow label="Motor efficiency" value={motorEff != null ? `${motorEff.toFixed(1)} %` : `${ASSUMED_MOTOR_EFFICIENCY_PCT} % (assumed, no motor data)`} />
                <SheetRow label="Electrical input power" value={u.fmt(result.inputPowerKw, 'power')} />
              </SheetSection>
              <SheetSection title="Assumptions">
                <SheetRow label="Running hours per year" value={inputs.hoursPerYear.toLocaleString()} />
                <SheetRow label="Energy price" value={`${money(inputs.energyPrice, currency)} per ${u.label('energy')}`} />
                <SheetRow label="Years of service" value={String(inputs.years)} />
                <SheetRow label="Discount rate" value={`${inputs.discountRatePct} % per year`} />
                <SheetRow label="Energy price rise" value={`${inputs.energyInflationPct} % per year`} />
                <SheetRow label="Maintenance" value={`${cash(inputs.maintenancePerYear)} per year`} />
              </SheetSection>
            </div>

            <SheetSection title="Energy">
              <SheetRow label="Energy used per year" value={`${Math.round(result.energyKwhPerYear).toLocaleString()} ${u.label('energy')}`} />
              <SheetRow label="Energy cost in the first year" value={cash(result.energyCostPerYear)} />
              {result.savingPerEfficiencyPoint !== null && (
                <SheetRow label="Worth of one more point of pump efficiency, over the life" value={cash(result.savingPerEfficiencyPoint)} />
              )}
            </SheetSection>

            <SheetSection title={`Cost over ${inputs.years} years, in today's money`}>
              <ul className="py-2 space-y-2">
                {bars.map(b => (
                  <li key={b.label} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,13rem)_1fr_auto] print:grid-cols-[minmax(0,13rem)_1fr_auto]">
                    <span>{b.label}</span>
                    <span className="h-3 overflow-hidden max-sm:order-last max-sm:col-span-2 print:order-none print:col-span-1" aria-hidden="true">
                      <span className="anim-grow block h-full bg-brand" style={{ width: `${((b.value ?? 0) / largest) * 100}%` }} />
                    </span>
                    <span className="text-right font-semibold tabular-nums">{b.value === null ? 'Not priced' : cash(b.value)}</span>
                  </li>
                ))}
              </ul>
              <dl>
                <SheetTotal label={result.purchase === null ? 'Life cycle cost without the purchase price' : partial ? 'Life cycle cost, incomplete' : 'Life cycle cost'}>
                  <dd className="tabular-nums">{cash(result.total)}</dd>
                </SheetTotal>
              </dl>
              <p className="mt-2 text-ink-soft">
                Energy is {result.energySharePct.toFixed(0)} % of {result.purchase === null ? 'the costs shown' : 'the life cycle cost'}.
                {result.purchase !== null && result.purchase > 0 && ` The energy cost is ${(result.energy / result.purchase).toFixed(1)} times the purchase price.`}
              </p>
              {(result.purchase === null || partial) && (
                <p className="mt-1 text-ink-muted">
                  {!price?.book
                    ? 'There is no active price book, so the purchase price is left out.'
                    : partial
                      ? `${price.unpriced} item${price.unpriced === 1 ? ' has' : 's have'} no price yet and ${price.unpriced === 1 ? 'is' : 'are'} not in the purchase price.`
                      : 'The pump has no price yet, so the purchase price is left out.'}
                  <span className="print:hidden"> See the <Link to={`${base}/bom`} className="link">price build-up on the bill of materials</Link>.</span>
                </p>
              )}
            </SheetSection>
          </>
        )}

        <SheetFooter document="Life cycle cost">
          Calculated at the duty point from catalog curves, for constant operation at that point. Future costs are brought to
          today's money with the discount rate shown. Downtime, environmental and disposal costs are not included.
          An estimate for comparison, not a guarantee of operating cost.
        </SheetFooter>
      </article>
    </div>
  );
}
