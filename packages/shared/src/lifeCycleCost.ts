// Life cycle cost of a pump: what it costs to buy, install, run and maintain over its
// life, in today's money. Follows the Hydraulic Institute / Europump life cycle cost
// method with the elements a quote can state: initial price, installation, energy and
// maintenance. Pure functions; used by the web app and checked by the API tests.

export interface LccInputs {
  /** Running hours per year */
  hoursPerYear: number;
  /** Price of electricity per kWh, in the price book's currency */
  energyPrice: number;
  /** Years of service considered */
  years: number;
  /** Discount rate, % per year (0 = no discounting) */
  discountRatePct: number;
  /** Expected rise of the energy price, % per year */
  energyInflationPct: number;
  /** Installation and commissioning, once */
  installCost: number;
  /** Routine maintenance and repair, per year */
  maintenancePerYear: number;
}

export const DEFAULT_LCC_INPUTS: LccInputs = {
  hoursPerYear: 6000,
  energyPrice: 0.12,
  years: 15,
  discountRatePct: 5,
  energyInflationPct: 2,
  installCost: 0,
  maintenancePerYear: 0,
};

/** Used when the pump has no motor chosen or the motor has no stated efficiency. */
export const ASSUMED_MOTOR_EFFICIENCY_PCT = 93;

const LIMITS: Record<keyof LccInputs, [number, number]> = {
  hoursPerYear: [0, 8784],
  energyPrice: [0, 100],
  years: [1, 50],
  discountRatePct: [0, 30],
  energyInflationPct: [-10, 30],
  installCost: [0, 1e9],
  maintenancePerYear: [0, 1e9],
};

const LABELS: Record<keyof LccInputs, string> = {
  hoursPerYear: 'Running hours per year',
  energyPrice: 'Energy price',
  years: 'Years of service',
  discountRatePct: 'Discount rate',
  energyInflationPct: 'Energy price rise',
  installCost: 'Installation cost',
  maintenancePerYear: 'Maintenance per year',
};

/** Validate inputs sent by a client. Missing fields take the defaults. */
export function parseLccInputs(raw: unknown): { error: string } | { inputs: LccInputs } {
  if (raw === null || raw === undefined) return { inputs: { ...DEFAULT_LCC_INPUTS } };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { error: 'Life cycle cost inputs must be an object' };
  const inputs = { ...DEFAULT_LCC_INPUTS };
  for (const key of Object.keys(LIMITS) as (keyof LccInputs)[]) {
    const v = (raw as Record<string, unknown>)[key];
    if (v === undefined || v === null) continue;
    const [min, max] = LIMITS[key];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) {
      return { error: `${LABELS[key]} must be a number from ${min} to ${max}` };
    }
    inputs[key] = key === 'years' ? Math.round(v) : v;
  }
  return { inputs };
}

/** Sum of ((1 + growth) / (1 + discount))^n for n = 1..years: years of cost in today's money. */
export function presentValueFactor(years: number, discountRatePct: number, growthPct = 0): number {
  const ratio = (1 + growthPct / 100) / (1 + discountRatePct / 100);
  let sum = 0;
  for (let n = 1; n <= years; n++) sum += Math.pow(ratio, n);
  return sum;
}

export interface LccResult {
  /** Electrical power drawn at the duty point, kW */
  inputPowerKw: number;
  energyKwhPerYear: number;
  /** Energy cost in the first year, before inflation */
  energyCostPerYear: number;
  /** Present values over the life */
  energy: number;
  maintenance: number;
  install: number;
  /** null when the pump has no complete price */
  purchase: number | null;
  /** Everything that is known; excludes the purchase price when it is null */
  total: number;
  /** Share of the total that is energy, 0 to 100 */
  energySharePct: number;
  /** Energy saved over the life, in today's money, by one more point of pump efficiency */
  savingPerEfficiencyPoint: number | null;
}

export function lifeCycleCost(args: {
  /** Power absorbed by the pump shaft at the duty point, kW */
  shaftPowerKw: number;
  /** Motor full load efficiency, %; null uses ASSUMED_MOTOR_EFFICIENCY_PCT */
  motorEfficiencyPct: number | null;
  /** Pump efficiency at the duty point, %, for the saving per point */
  pumpEfficiencyPct?: number | null;
  purchasePrice: number | null;
  inputs: LccInputs;
}): LccResult {
  const { inputs } = args;
  const motorEff = args.motorEfficiencyPct && args.motorEfficiencyPct > 0 ? args.motorEfficiencyPct : ASSUMED_MOTOR_EFFICIENCY_PCT;
  const inputPowerKw = args.shaftPowerKw / (motorEff / 100);
  const energyKwhPerYear = inputPowerKw * inputs.hoursPerYear;
  const energyCostPerYear = energyKwhPerYear * inputs.energyPrice;
  const energy = energyCostPerYear * presentValueFactor(inputs.years, inputs.discountRatePct, inputs.energyInflationPct);
  const maintenance = inputs.maintenancePerYear * presentValueFactor(inputs.years, inputs.discountRatePct);
  const total = (args.purchasePrice ?? 0) + inputs.installCost + energy + maintenance;
  const eta = args.pumpEfficiencyPct;
  return {
    inputPowerKw,
    energyKwhPerYear,
    energyCostPerYear,
    energy,
    maintenance,
    install: inputs.installCost,
    purchase: args.purchasePrice,
    total,
    energySharePct: total > 0 ? (energy / total) * 100 : 0,
    // Shaft power is proportional to 1 / efficiency at a fixed duty
    savingPerEfficiencyPoint: eta && eta > 0 && eta < 99 ? energy * (1 - eta / (eta + 1)) : null,
  };
}
