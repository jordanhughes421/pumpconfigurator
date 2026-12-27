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
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { SheetBrand } from '../components/SheetBrand';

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
  const dash = '—';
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
    { label: partial ? 'Purchase price, priced items only' : 'Purchase price', value: result.purchase, color: 'bg-zinc-700' },
    { label: 'Installation', value: result.install, color: 'bg-zinc-400' },
    { label: `Energy, ${inputs.years} years`, value: result.energy, color: 'bg-blue-600' },
    { label: `Maintenance, ${inputs.years} years`, value: result.maintenance, color: 'bg-amber-500' },
  ] : [];
  const largest = Math.max(1, ...bars.map(b => b.value ?? 0));

  return (
    <div>
      <PumpPageTabs projectId={projectId!} configId={configId!} active="life-cycle">
        <button type="button" onClick={() => window.print()} className="px-4 py-2 text-sm font-medium rounded border border-zinc-700 text-zinc-200 hover:bg-zinc-800">
          Print or save as PDF
        </button>
      </PumpPageTabs>

      <section className="print:hidden mx-auto max-w-[820px] border border-zinc-800 rounded-lg bg-zinc-900 p-4 mb-4">
        <h2 className="text-sm font-semibold text-zinc-100 mb-1">Assumptions</h2>
        <p className="text-xs text-zinc-500 mb-3">Saved with this pump as you leave each field. They print in the sheet below.</p>
        <div className="grid gap-x-4 gap-y-3 grid-cols-2 md:grid-cols-4">
          {FIELDS.map(f => (
            <label key={f.key} className="flex flex-col gap-0.5 text-[11px] text-zinc-400 min-w-0">
              <span>
                {f.label}
                {f.key === 'energyPrice' ? ` (${currency} per ${u.label('energy')})` : f.money ? ` (${currency})` : f.suffix ? ` (${f.suffix})` : ''}
              </span>
              <input
                key={`${f.key}-${inputs[f.key]}`}
                type="number" step={f.step} inputMode="decimal"
                defaultValue={inputs[f.key]}
                onBlur={e => save(f.key, e.target.value, e.target)}
                className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-sm text-zinc-100 w-full"
              />
              <span className="text-zinc-600">{f.help}</span>
            </label>
          ))}
        </div>
        {config.lccInputs && (
          <button onClick={() => updateConfiguration(config.id, { lcc_inputs: null })} className="mt-3 text-xs text-zinc-500 hover:text-zinc-300 underline">
            Back to the standard assumptions
          </button>
        )}
      </section>

      <article className="datasheet mx-auto max-w-[820px] bg-white text-zinc-900 rounded-lg print:rounded-none p-5 sm:p-8 print:p-0 text-[13px] leading-snug">
        <SheetBrand />
        <header className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-zinc-900 pb-3">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider text-zinc-500">Life cycle cost</p>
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

        {price?.book?.is_sample && (
          <p className="mt-3 border border-amber-400 bg-amber-50 text-amber-900 rounded px-3 py-2 text-[12px]">
            Sample prices. The purchase price is generated for demonstration and is not a market price.
          </p>
        )}

        {!result ? (
          <p className="mt-4 text-zinc-600">
            {curvesLoading ? 'Calculating...' : 'The duty flow is off this pump\'s curve, so the power at the duty point is not known. Check the hydraulic selection.'}
          </p>
        ) : (
          <>
            <div className="sheet-cols grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-8">
              <Section title="Duty point">
                <Row label="Flow" value={u.fmt(Number(config.dutyFlowM3h), 'flow')} />
                <Row label="Head" value={u.fmt(Number(config.dutyHeadM), 'head')} />
                <Row label="Pump efficiency" value={`${perf!.efficiency_pct.toFixed(1)} %`} />
                <Row label="Power absorbed" value={`${u.fmt(perf!.power_kw * sg, 'power')}${sg !== 1 ? `, at SG ${sg}` : ''}`} />
                <Row label="Motor efficiency" value={motorEff != null ? `${motorEff.toFixed(1)} %` : `${ASSUMED_MOTOR_EFFICIENCY_PCT} % (assumed, no motor data)`} />
                <Row label="Electrical input power" value={u.fmt(result.inputPowerKw, 'power')} />
              </Section>
              <Section title="Assumptions">
                <Row label="Running hours per year" value={inputs.hoursPerYear.toLocaleString()} />
                <Row label="Energy price" value={`${money(inputs.energyPrice, currency)} per ${u.label('energy')}`} />
                <Row label="Years of service" value={String(inputs.years)} />
                <Row label="Discount rate" value={`${inputs.discountRatePct} % per year`} />
                <Row label="Energy price rise" value={`${inputs.energyInflationPct} % per year`} />
                <Row label="Maintenance" value={`${cash(inputs.maintenancePerYear)} per year`} />
              </Section>
            </div>

            <Section title="Energy">
              <Row label="Energy used per year" value={`${Math.round(result.energyKwhPerYear).toLocaleString()} ${u.label('energy')}`} />
              <Row label="Energy cost in the first year" value={cash(result.energyCostPerYear)} />
              {result.savingPerEfficiencyPoint !== null && (
                <Row label="Worth of one more point of pump efficiency, over the life" value={cash(result.savingPerEfficiencyPoint)} />
              )}
            </Section>

            <Section title={`Cost over ${inputs.years} years, in today's money`}>
              <ul className="py-2 space-y-2">
                {bars.map(b => (
                  <li key={b.label} className="grid grid-cols-[minmax(0,11rem)_1fr_auto] items-center gap-3">
                    <span className="text-zinc-600">{b.label}</span>
                    <span className="h-3 bg-zinc-100 rounded-sm overflow-hidden" aria-hidden="true">
                      <span className={`anim-grow block h-full ${b.color} print:[print-color-adjust:exact]`} style={{ width: `${((b.value ?? 0) / largest) * 100}%` }} />
                    </span>
                    <span className="font-medium text-right tabular-nums">{b.value === null ? 'Not priced' : cash(b.value)}</span>
                  </li>
                ))}
              </ul>
              <div className="flex justify-between gap-4 border-t-2 border-zinc-900 pt-2 text-[15px] font-semibold">
                <span>{result.purchase === null ? 'Life cycle cost without the purchase price' : partial ? 'Life cycle cost, incomplete' : 'Life cycle cost'}</span>
                <span className="tabular-nums">{cash(result.total)}</span>
              </div>
              <p className="mt-2 text-zinc-600">
                Energy is {result.energySharePct.toFixed(0)} % of {result.purchase === null ? 'the costs shown' : 'the life cycle cost'}.
                {result.purchase !== null && result.purchase > 0 && ` The energy cost is ${(result.energy / result.purchase).toFixed(1)} times the purchase price.`}
              </p>
              {(result.purchase === null || partial) && (
                <p className="mt-1 text-zinc-600">
                  {!price?.book
                    ? 'There is no active price book, so the purchase price is left out.'
                    : partial
                      ? `${price.unpriced} item${price.unpriced === 1 ? ' has' : 's have'} no price yet and ${price.unpriced === 1 ? 'is' : 'are'} not in the purchase price.`
                      : 'The pump has no price yet, so the purchase price is left out.'}
                  <span className="print:hidden"> See the <Link to={`${base}/bom`} className="underline">price build-up on the bill of materials</Link>.</span>
                </p>
              )}
            </Section>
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
