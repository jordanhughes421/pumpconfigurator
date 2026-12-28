import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { ratingOf } from './doe.js';
import type {
  DutyPoint, SiteConstraints, PumpCandidate, HITypeCode, FlowRegime,
  CandidateDutyPerformance, Guardrail, ScoreComponent, CurveSet,
} from '@magnum-opus/shared';
import {
  findTrimForViscousDuty, scaleCurveByTrim, scaleCurveBySpeed, evaluateCurve, findBepFlow, evaluatePerformanceAtFlow, classifyOperatingRegion,
  checkGuardrails, correctForViscosity, isDoubleSuctionType, rankCandidates, suctionEnergyOf,
} from '@magnum-opus/shared';
import type { ViscousLiquid } from '@magnum-opus/shared';
import { getReferenceCurveSet } from './curveEngine.js';
import { certificationFits } from './certificationFit.js';
import { effectiveTrimLimits } from './hydraulics.js';

/** A head this close under the duty head is rounding, not a shortfall. */
const HEAD_ROUNDING = 0.999;
/**
 * A pump is listed when its head at the duty flow, trimmed as well as it can be, is in
 * this band around the duty head. Below 100 % it is a near miss (shown as marginal);
 * +6 % is the top of the ANSI/HI 14.6 grade 1U band.
 */
const HEAD_REACH = { low: 0.97, high: 1.06 };
/** Without curves only the catalog rated head can be judged: from the duty head to 30 % over it. */
const RATED_HEAD_REACH = { low: 1, high: 1.3 };

// --- Pure rules (unit tested, no database) ------------------------------------

export interface RatedValues {
  rated_flow_m3h: number;
  rated_head_m: number;
  rated_efficiency_pct: number;
  rated_npshr_m: number;
}

/**
 * Score one candidate for a duty point. Uses performance at the duty flow on the
 * trimmed curve when the size has curves (atDuty), and the catalog rated values
 * when it does not. The breakdown lists every adder so the UI can explain a rank.
 */
export function scoreCandidate(
  duty: Pick<DutyPoint, 'flow_m3h' | 'head_m' | 'npsha_m'>,
  rated: RatedValues,
  atDuty: CandidateDutyPerformance | null,
): { score: number; pct_of_bep: number; operating_region: 'POR' | 'AOR' | 'outside'; breakdown: ScoreComponent[] } {
  const pctOfBep = atDuty ? atDuty.pct_of_bep : (duty.flow_m3h / rated.rated_flow_m3h) * 100;
  const operatingRegion = atDuty ? atDuty.operating_region : classifyOperatingRegion(pctOfBep);
  const efficiency = atDuty ? atDuty.efficiency_pct : rated.rated_efficiency_pct;
  const npshMargin = atDuty ? atDuty.npsh_margin_m : duty.npsha_m - rated.rated_npshr_m;

  const breakdown: ScoreComponent[] = [{ label: 'Base score', points: 100 }];
  const add = (label: string, points: number) => breakdown.push({ label, points: Math.round(points * 100) / 100 });

  if (operatingRegion === 'POR') add('Duty flow in preferred operating region', 20);
  else if (operatingRegion === 'AOR') add('Duty flow in allowable operating region', 5);
  else add('Duty flow outside allowable operating region', -30);

  add(`Efficiency ${efficiency.toFixed(1)}% ${atDuty ? 'at duty' : '(rated)'} \u00D7 0.5`, efficiency * 0.5);

  // Head proximity bonus: prefer pumps requiring minimal trim
  const headRatio = rated.rated_head_m / duty.head_m;
  if (headRatio >= 1.0 && headRatio <= 1.1) add('Rated head within 10% of duty head', 10);
  else if (headRatio > 1.1 && headRatio <= 1.2) add('Rated head within 20% of duty head', 5);

  if (npshMargin < 0) add('Needs more NPSH than there is', -60);
  else if (npshMargin < 1.0) add('NPSH margin under 1 m', -20);
  if (atDuty && !atDuty.meets_head) add('Cannot reach duty head at full impeller diameter', -30);

  const score = breakdown.reduce((sum, b) => sum + b.points, 0);
  return {
    score: Math.round(score * 100) / 100,
    pct_of_bep: Math.round(pctOfBep * 100) / 100,
    operating_region: operatingRegion,
    breakdown,
  };
}

/**
 * Trim the impeller for the duty head and evaluate the pump at the duty flow on a
 * reference curve set. On a viscous liquid the trim and the values at duty are on
 * the HI 9.6.7 corrected curves, and power includes the specific gravity.
 * Returns null when the duty flow is off the curve.
 */
export function evaluateDutyOnCurves(
  ref: CurveSet, duty: Pick<DutyPoint, 'flow_m3h' | 'head_m' | 'npsha_m'> & { fluid_sg?: number },
  minImpellerMm: number, maxImpellerMm: number, liquid?: ViscousLiquid | null,
): CandidateDutyPerformance | null {
  return dutyOnCurves(ref, duty, minImpellerMm, maxImpellerMm, liquid)?.atDuty ?? null;
}

/** The same, with the curves the values were read from. */
function dutyOnCurves(
  ref: CurveSet, duty: Pick<DutyPoint, 'flow_m3h' | 'head_m' | 'npsha_m'> & { fluid_sg?: number },
  minImpellerMm: number, maxImpellerMm: number, liquid?: ViscousLiquid | null,
): { atDuty: CandidateDutyPerformance; curves: CurveSet } | null {
  if (ref.HQ.representation !== 'polynomial') return null;
  const trim = findTrimForViscousDuty(ref, duty.flow_m3h, duty.head_m, minImpellerMm, maxImpellerMm, liquid);
  const trimmed = trim === ref.impeller_diameter_mm ? ref : scaleCurveByTrim(ref, trim);
  const corrected = correctForViscosity(trimmed, liquid);
  const curves = corrected ? corrected.curves : trimmed;
  const bepFlow = findBepFlow(curves);
  const perf = evaluatePerformanceAtFlow(curves, duty.flow_m3h, bepFlow);
  if (!perf) return null;
  const sg = duty.fluid_sg && duty.fluid_sg > 0 ? duty.fluid_sg : 1;
  const r2 = (v: number) => Math.round(v * 100) / 100;

  let viscous: CandidateDutyPerformance['viscous'] = null;
  if (corrected) {
    const c = corrected.correction;
    const water = evaluatePerformanceAtFlow(trimmed, duty.flow_m3h / c.cQ);
    viscous = {
      status: c.status === 'outside' ? 'outside' : 'applied',
      b: r2(c.b), c_q: Math.round(c.cQ * 1000) / 1000, c_h: Math.round(c.cH * 1000) / 1000, c_eta: Math.round(c.cEta * 1000) / 1000,
      note: c.note,
      water_head_m: water ? water.head_m : NaN,
      water_efficiency_pct: water ? water.efficiency_pct : NaN,
      water_power_kw: water ? r2(water.power_kw * sg) : NaN,
    };
  }

  const atDuty: CandidateDutyPerformance = {
    trim_mm: trim,
    head_m: perf.head_m,
    efficiency_pct: perf.efficiency_pct,
    power_kw: r2(perf.power_kw * sg),
    npshr_m: perf.npshr_m,
    npsh_margin_m: Math.round((duty.npsha_m - perf.npshr_m) * 100) / 100,
    pct_of_bep: perf.pct_of_bep,
    bep_flow_m3h: bepFlow === null ? null : Math.round(bepFlow * 100) / 100,
    operating_region: perf.operating_region,
    meets_head: perf.head_m >= duty.head_m * HEAD_ROUNDING,
    viscous,
  };
  return { atDuty, curves };
}

/** Can the pump, trimmed for the duty, put the duty flow at about the duty head? */
export function headInReach(atDuty: Pick<CandidateDutyPerformance, 'head_m'>, dutyHeadM: number): boolean {
  return atDuty.head_m >= dutyHeadM * HEAD_REACH.low && atDuty.head_m <= dutyHeadM * HEAD_REACH.high;
}

/** The same question for a size without curves, on its catalog rated head. */
export function ratedHeadInReach(ratedHeadM: number, dutyHeadM: number): boolean {
  return ratedHeadM >= dutyHeadM * RATED_HEAD_REACH.low && ratedHeadM <= dutyHeadM * RATED_HEAD_REACH.high;
}

/** Affinity scaling needs polynomials; a size with any other curve is judged on its rated values. */
export function usableCurves(ref: Pick<CurveSet, 'HQ' | 'EQ' | 'PQ' | 'NPSHR'>): boolean {
  return [ref.HQ, ref.EQ, ref.PQ, ref.NPSHR].every(c => c.representation === 'polynomial');
}

/** Motor slip: a pump rated up to this far under the nominal speed runs on that motor. */
const SLIP_ALLOWANCE = 0.05;

/** Does a pump rated at pumpRpm suit a fixed speed driver of nominal wantedRpm (1800 covers 1750 and 1780)? */
export function speedMatches(pumpRpm: number, wantedRpm: number): boolean {
  return pumpRpm <= wantedRpm * 1.005 && pumpRpm >= wantedRpm * (1 - SLIP_ALLOWANCE);
}

/** The speed range of a search with a variable speed drive, or null for a fixed speed search. */
export function speedRange(c: Pick<SiteConstraints, 'vfd' | 'speed_min_rpm' | 'speed_max_rpm'>): { min: number; max: number } | null {
  if (!c.vfd || !(Number(c.speed_min_rpm) > 0) || !(Number(c.speed_max_rpm) > 0)) return null;
  const a = Number(c.speed_min_rpm), b = Number(c.speed_max_rpm);
  return { min: Math.min(a, b), max: Math.max(a, b) };
}

/**
 * The speeds a pump may run at inside a drive's range: never above its catalog
 * speed. Null when the whole range is above what the pump is rated for.
 */
export function usableSpeeds(ratedRpm: number, range: { min: number; max: number }): { low: number; top: number } | null {
  const top = Math.min(range.max, ratedRpm);
  return range.min > top ? null : { low: range.min, top };
}

/**
 * The speed, inside low..top, at which the reference impeller passes through the
 * duty point. A pump that is short of head even at the top speed runs at the top;
 * one with too much head at the lowest speed runs there and is trimmed for the rest.
 */
export function speedForDuty(
  ref: CurveSet, duty: Pick<DutyPoint, 'flow_m3h' | 'head_m'>, low: number, top: number, liquid?: ViscousLiquid | null,
): number {
  if (ref.HQ.representation !== 'polynomial') return top;
  const headAt = (rpm: number) => {
    const water = scaleCurveBySpeed(ref, rpm);
    const hq = (correctForViscosity(water, liquid)?.curves ?? water).HQ;
    // Past the end of the slowed curve the pump cannot pass the flow: no head.
    if (duty.flow_m3h > hq.valid_q_max) return 0;
    return evaluateCurve(hq, duty.flow_m3h);
  };
  if (!(headAt(top) > duty.head_m)) return top;
  if (headAt(low) >= duty.head_m) return low;
  let a = low, b = top;
  for (let i = 0; i < 40 && b - a > 0.5; i++) {
    const mid = (a + b) / 2;
    if (headAt(mid) >= duty.head_m) b = mid; else a = mid;
  }
  return Math.min(Math.ceil(b), top);
}

// --- Data access ---------------------------------------------------------------

interface DutyEvaluation {
  atDuty: CandidateDutyPerformance | null;
  speed: number;
  /** The size has curves the duty was checked on. Then a null atDuty means the duty flow is off them. */
  hasCurves: boolean;
  guardrails: Guardrail[];
}

/** Load the size's reference curves and evaluate the duty on them. */
async function evaluateAtDuty(
  sizeId: string, duty: DutyPoint, minImpellerMm: number, maxImpellerMm: number,
  speeds: { low: number; top: number } | null, ratedRpm: number, liquid: ViscousLiquid,
  catalog: { hiTypeCode: string; suctionSizeMm: number | null; ratedFlowM3h: number; ratedNpshrM: number | null },
): Promise<DutyEvaluation> {
  const at = { dutyFlowM3h: duty.flow_m3h, npshaM: duty.npsha_m ?? null };
  const ref = await getReferenceCurveSet(sizeId);
  // Without curves a pump is judged on its rated values, at the nearest speed it may run at.
  if (!ref || !usableCurves(ref)) {
    const speed = speeds ? speeds.top : ratedRpm;
    const r = speed / ratedRpm;
    const rated = { flowM3h: catalog.ratedFlowM3h * r, npshrM: catalog.ratedNpshrM === null ? null : catalog.ratedNpshrM * r * r };
    return { atDuty: null, speed, hasCurves: false, guardrails: checkGuardrails({ ...at, curves: null, rated }) };
  }
  const speed = speeds ? speedForDuty(ref, duty, speeds.low, speeds.top, liquid) : ratedRpm;
  const atSpeed = !speeds || speed === ref.speed_rpm ? ref : scaleCurveBySpeed(ref, speed);
  const found = dutyOnCurves(atSpeed, duty, minImpellerMm, maxImpellerMm, liquid);
  if (!found) return { atDuty: null, speed, hasCurves: true, guardrails: [] };
  const energy = suctionEnergyOf({
    curves: found.curves, hiTypeCode: catalog.hiTypeCode, suctionSizeMm: catalog.suctionSizeMm,
    bepFlowM3h: found.atDuty.bep_flow_m3h, fluidSg: duty.fluid_sg || 1,
  });
  return { atDuty: found.atDuty, speed, hasCurves: true, guardrails: checkGuardrails({ ...at, curves: found.curves, suggestedNpshRatio: energy?.suggestedRatio }) };
}

const INSTALLATION_TO_ORIENTATION: Record<string, string> = {
  horizontal: 'horizontal',
  vertical: 'vertical',
  inline: 'inline',
  wet_pit: 'vertical',
  submersible: 'vertical',
  deep_well: 'vertical',
};

export async function findCandidates(
  duty: DutyPoint,
  constraints: SiteConstraints
): Promise<PumpCandidate[]> {
  // Step 1 — Query pump sizes whose flow range covers the duty. Head is not checked here:
  // the catalog rated head holds only at the best efficiency flow and catalog trim, so
  // each pump is judged below on its head at the duty flow between its trim limits.
  const range = speedRange(constraints);
  const dutyFlow = new Prisma.Decimal(duty.flow_m3h);
  // With a drive a pump may be slowed down, so a larger size can still fit: its
  // smallest flow is checked at its running speed below.
  const anyEnvelope = range !== null;

  interface RawCandidate {
    size_id: string;
    model_id: string;
    hydraulic_min_mm: Prisma.Decimal | null;
    hydraulic_max_mm: Prisma.Decimal | null;
    model_code: string;
    hi_type_code: string;
    flow_regime: string;
    orientation: string;
    size_designation: string;
    rated_flow_m3h: Prisma.Decimal;
    rated_head_m: Prisma.Decimal;
    rated_efficiency: Prisma.Decimal | null;
    rated_power_kw: Prisma.Decimal | null;
    rated_npshr_m: Prisma.Decimal | null;
    specific_speed_us: Prisma.Decimal | null;
    suction_size_mm: Prisma.Decimal | number | null;
    impeller_diameter_mm: Prisma.Decimal;
    min_impeller_mm: Prisma.Decimal;
    max_impeller_mm: Prisma.Decimal;
    speed_rpm: number;
    num_stages: number;
    min_flow_m3h: Prisma.Decimal;
    max_flow_m3h: Prisma.Decimal;
    doe_class: string | null;
    model_basic_model: string | null;
    model_pei_cl: Prisma.Decimal | null;
    model_pei_vl: Prisma.Decimal | null;
    size_basic_model: string | null;
    size_pei_cl: Prisma.Decimal | null;
    size_pei_vl: Prisma.Decimal | null;
  }

  const raw = await prisma.$queryRaw<RawCandidate[]>`
    SELECT
      ps.id AS size_id,
      pm.id AS model_id,
      mh.min_trim_mm AS hydraulic_min_mm,
      mh.max_trim_mm AS hydraulic_max_mm,
      pm.model_code,
      pf.hi_type_code,
      pf.flow_regime,
      pf.orientation,
      ps.size_designation,
      ps.rated_flow_m3h,
      ps.rated_head_m,
      ps.rated_efficiency,
      ps.rated_power_kw,
      ps.rated_npshr_m,
      ps.specific_speed_us,
      ps.impeller_diameter_mm,
      pm.suction_size_mm,
      pm.min_impeller_mm,
      pm.max_impeller_mm,
      ps.speed_rpm,
      ps.num_stages,
      ps.min_flow_m3h,
      ps.max_flow_m3h,
      pm.doe_class,
      pm.doe_basic_model AS model_basic_model,
      pm.pei_cl AS model_pei_cl,
      pm.pei_vl AS model_pei_vl,
      ps.doe_basic_model AS size_basic_model,
      ps.pei_cl AS size_pei_cl,
      ps.pei_vl AS size_pei_vl
    FROM pump_size ps
    JOIN pump_model pm ON ps.model_id = pm.id
    JOIN pump_family pf ON pm.family_id = pf.id
    LEFT JOIN LATERAL (
      SELECT min_trim_mm, max_trim_mm FROM model_hydraulic
      WHERE model_id = pm.id AND is_default AND status <> 'obsolete' LIMIT 1
    ) mh ON true
    WHERE ps.max_flow_m3h >= ${dutyFlow}
      AND (${anyEnvelope} OR ps.min_flow_m3h <= ${dutyFlow})
  `;

  // Step 2 — Filter by constraints
  let candidates = raw;

  if (constraints.installation_type) {
    const requiredOrientation = INSTALLATION_TO_ORIENTATION[constraints.installation_type];
    if (requiredOrientation) {
      candidates = candidates.filter(c => c.orientation === requiredOrientation);
    }
  }

  if (constraints.hi_type_codes && constraints.hi_type_codes.length > 0) {
    const wanted = new Set<string>(constraints.hi_type_codes);
    candidates = candidates.filter(c => wanted.has(c.hi_type_code));
  }

  const speedsOf = new Map<string, { low: number; top: number }>();
  if (range) {
    candidates = candidates.filter(c => {
      const speeds = usableSpeeds(c.speed_rpm, range);
      if (!speeds) return false;
      speedsOf.set(c.size_id, speeds);
      return true;
    });
  } else if (constraints.driver_speed_rpm) {
    const wanted = constraints.driver_speed_rpm;
    candidates = candidates.filter(c => speedMatches(c.speed_rpm, wanted));
  }

  // Step 3 — Evaluate each candidate at the duty point, then score and rank.
  // Scoring uses performance at the duty flow on the trimmed curve when the size
  // has curves, and falls back to catalog rated values when it does not.
  // The trim limits are those a new pump gets: its default combination's, else the model's
  const num = (v: Prisma.Decimal | null) => (v === null ? null : Number(v));
  const limits = candidates.map(c => effectiveTrimLimits(
    { minImpellerMm: Number(c.min_impeller_mm), maxImpellerMm: Number(c.max_impeller_mm) },
    { minTrimMm: num(c.hydraulic_min_mm), maxTrimMm: num(c.hydraulic_max_mm) },
  ));
  const evaluated = await Promise.all(
    candidates.map((c, i) => evaluateAtDuty(
      c.size_id, duty, limits[i].min_mm, limits[i].max_mm, speedsOf.get(c.size_id) ?? null, c.speed_rpm,
      { viscosityCst: duty.fluid_viscosity_cst ?? 1, stages: Number(c.num_stages) || 1, doubleSuction: isDoubleSuctionType(c.hi_type_code) },
      {
        hiTypeCode: c.hi_type_code, suctionSizeMm: c.suction_size_mm === null ? null : Number(c.suction_size_mm),
        ratedFlowM3h: Number(c.rated_flow_m3h), ratedNpshrM: num(c.rated_npshr_m),
      },
    )),
  );

  const scored: (PumpCandidate | null)[] = candidates.map((c, i) => {
    const { atDuty, speed, hasCurves, guardrails } = evaluated[i];
    // Rated values follow the running speed by the affinity laws.
    const r = speed / c.speed_rpm;
    const ratedFlow = Number(c.rated_flow_m3h) * r;
    const ratedHead = Number(c.rated_head_m) * r * r;
    if (range) {
      // The flow range at the running speed, as the fixed speed search checks it in SQL.
      const inFlow = Number(c.min_flow_m3h) * r <= duty.flow_m3h && Number(c.max_flow_m3h) * r >= duty.flow_m3h;
      if (!inFlow) return null;
    }
    // With curves the head at the duty flow decides, and a duty flow off the curve rules the pump out
    if (hasCurves ? !atDuty || !headInReach(atDuty, duty.head_m) : !ratedHeadInReach(ratedHead, duty.head_m)) return null;
    const ratedEfficiency = Number(c.rated_efficiency ?? 0);
    const ratedPower = Number(c.rated_power_kw ?? 0) * r * r * r;
    const ratedNpshr = Number(c.rated_npshr_m ?? 0) * r * r;

    const { score, pct_of_bep, operating_region, breakdown } = scoreCandidate(
      duty,
      { rated_flow_m3h: ratedFlow, rated_head_m: ratedHead, rated_efficiency_pct: ratedEfficiency, rated_npshr_m: ratedNpshr },
      atDuty,
    );

    return {
      pump_size_id: c.size_id,
      model_code: c.model_code,
      hi_type_code: c.hi_type_code as HITypeCode,
      flow_regime: c.flow_regime as FlowRegime,
      size_designation: c.size_designation,
      rated_flow_m3h: ratedFlow,
      rated_head_m: ratedHead,
      rated_efficiency_pct: ratedEfficiency,
      rated_power_kw: ratedPower,
      npshr_at_bep_m: ratedNpshr,
      specific_speed_us: Number(c.specific_speed_us ?? 0),
      impeller_diameter_mm: Number(c.impeller_diameter_mm),
      min_impeller_mm: limits[i].min_mm,
      max_impeller_mm: limits[i].max_mm,
      speed_rpm: speed,
      ...(speed !== c.speed_rpm ? { rated_speed_rpm: c.speed_rpm } : {}),
      score,
      pct_of_bep,
      operating_region,
      at_duty: atDuty,
      guardrails,
      score_breakdown: breakdown,
      doe: ratingOf(c.hi_type_code,
        { doeClass: c.doe_class, doeBasicModel: c.model_basic_model, peiCl: c.model_pei_cl, peiVl: c.model_pei_vl },
        { speedRpm: c.speed_rpm, doeBasicModel: c.size_basic_model, peiCl: c.size_pei_cl, peiVl: c.size_pei_vl }),
    };
  });

  // Step 4 — Say whether each pump can meet the certifications, then rank: pumps that
  // work first, then those with an issue, and those short of NPSH last, by score in each.
  const found = scored.filter((c): c is PumpCandidate => c !== null);
  const modelOf = new Map(candidates.map(c => [c.size_id, c.model_id]));
  const fits = await certificationFits(
    found.map(c => ({ modelId: modelOf.get(c.pump_size_id)!, hiTypeCode: c.hi_type_code })),
    constraints.certifications ?? [],
    { temperatureC: duty.fluid_temperature_c, api610Class: constraints.api610_material_class ?? null },
  );
  for (const c of found) c.certification_fit = fits.get(modelOf.get(c.pump_size_id)!) ?? null;
  return rankCandidates(found, duty.npsha_m);
}
