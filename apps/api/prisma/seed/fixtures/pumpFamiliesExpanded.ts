// [SAMPLE] pump families, models, sizes and curves for the 15 HI types that
// had no pump data: OH2–OH6, BB2–BB5, VS2–VS7.
// Not production data and not from any manufacturer's catalog.
//
// Each model is described by its best-efficiency point at maximum impeller
// diameter. Everything else is derived so the numbers agree with each other:
//   - rated power      = ρ·g·Q·H / η                (water, SG 1.0)
//   - specific speed   = N·√Q / H^0.75              (US units, per stage, per impeller eye)
//   - NPSHr at BEP     from suction specific speed  (per impeller eye)
//   - trimmed sizes    by the affinity laws         (Q ∝ D, H ∝ D²), efficiency −1.2 points per 10 % trim
//   - stage variants   total head = stages × stage head
//   - curves and flow limits from curveShapes.ts, by specific speed
// Impeller diameters were chosen so the head coefficient ψ = g·H / u₂² falls in
// the normal band for the impeller type (about 0.5 radial, 0.4 mixed, 0.12 axial).

import { buildShapedCurves, npshrFromNss, shaftPowerKw, specificSpeedUs } from './curveShapes.js';
import type { CurveSeedData } from './performanceCurves.js';

interface ModelSpec {
  frame: string;
  suctionMm: number;
  dischargeMm: number;
  speedRpm: number;
  maxTempC: number;
  /** Maximum impeller diameter; the BEP below is at this diameter. */
  impellerMm: number;
  minImpellerMm: number;
  /** BEP at maximum diameter. `head` is per stage. */
  bep: { flow: number; head: number; eff: number };
  /** All stages double-suction (halves the flow used for Ns and NPSHr). */
  doubleSuction?: boolean;
  /** Only the first stage is double-suction (halves the flow used for NPSHr). */
  doubleSuctionFirstStage?: boolean;
  /** Suction specific speed, US units. Default 9,000. */
  nss?: number;
  /** Seed one size per trim diameter (single-stage models). */
  trimsMm?: number[];
  /** Seed one size per stage count (multistage models). */
  stages?: number[];
  minStages?: number;
  maxStages?: number;
}

interface FamilySpec {
  name: string;
  hiTypeCode: string;
  flowRegime: 'radial' | 'mixed' | 'axial';
  orientation: 'horizontal' | 'vertical' | 'inline';
  staging: 'single_stage' | 'multi_stage';
  description: string;
  models: ModelSpec[];
}

// Listed in the order the types were prioritised: the common process and
// building-services types first, then the remaining between-bearings and
// vertical types.
const FAMILY_SPECS: FamilySpec[] = [
  {
    name: '[SAMPLE] OH2 Centerline-Mounted Process',
    hiTypeCode: 'OH2', flowRegime: 'radial', orientation: 'horizontal', staging: 'single_stage',
    description: '[SAMPLE] End suction, centerline-mounted, single-stage process pump per HI OH2 designation',
    models: [
      { frame: '3x2-9', suctionMm: 80, dischargeMm: 50, speedRpm: 3560, maxTempC: 400, impellerMm: 229, minImpellerMm: 180, bep: { flow: 45, head: 95, eff: 62 }, trimsMm: [229, 205] },
      { frame: '4x3-13', suctionMm: 100, dischargeMm: 80, speedRpm: 3560, maxTempC: 400, impellerMm: 330, minImpellerMm: 265, bep: { flow: 120, head: 192, eff: 68 }, trimsMm: [330, 295] },
      { frame: '6x4-13', suctionMm: 150, dischargeMm: 100, speedRpm: 1780, maxTempC: 400, impellerMm: 330, minImpellerMm: 265, bep: { flow: 250, head: 50, eff: 81 }, trimsMm: [330, 300] },
    ],
  },
  {
    name: '[SAMPLE] OH3 Vertical In-Line',
    hiTypeCode: 'OH3', flowRegime: 'radial', orientation: 'inline', staging: 'single_stage',
    description: '[SAMPLE] Vertical in-line with separate bearing bracket, flexibly coupled, per HI OH3 designation',
    models: [
      { frame: '4x4-10', suctionMm: 100, dischargeMm: 100, speedRpm: 1770, maxTempC: 150, impellerMm: 254, minImpellerMm: 205, bep: { flow: 110, head: 29, eff: 78 }, trimsMm: [254, 230] },
      { frame: '8x8-13', suctionMm: 200, dischargeMm: 200, speedRpm: 1770, maxTempC: 150, impellerMm: 330, minImpellerMm: 265, bep: { flow: 420, head: 48, eff: 84 }, trimsMm: [330, 300] },
    ],
  },
  {
    name: '[SAMPLE] OH5 Close-Coupled In-Line',
    hiTypeCode: 'OH5', flowRegime: 'radial', orientation: 'inline', staging: 'single_stage',
    description: '[SAMPLE] Vertical in-line, close-coupled, impeller on the motor shaft, per HI OH5 designation',
    models: [
      { frame: '2x2-6', suctionMm: 50, dischargeMm: 50, speedRpm: 3500, maxTempC: 120, impellerMm: 152, minImpellerMm: 122, bep: { flow: 25, head: 40, eff: 66 }, trimsMm: [152, 135] },
      { frame: '4x4-8', suctionMm: 100, dischargeMm: 100, speedRpm: 1750, maxTempC: 120, impellerMm: 210, minImpellerMm: 170, bep: { flow: 90, head: 19, eff: 77 }, trimsMm: [210, 190] },
    ],
  },
  {
    name: '[SAMPLE] BB2 Radially Split Process',
    hiTypeCode: 'BB2', flowRegime: 'radial', orientation: 'horizontal', staging: 'single_stage',
    description: '[SAMPLE] Radially split, centerline-supported, between-bearings pump per HI BB2 designation',
    models: [
      { frame: '6x4-13', suctionMm: 150, dischargeMm: 100, speedRpm: 3560, maxTempC: 425, impellerMm: 330, minImpellerMm: 265, bep: { flow: 220, head: 190, eff: 75 }, trimsMm: [330, 300] },
      { frame: '10x8-17D', suctionMm: 250, dischargeMm: 200, speedRpm: 1780, maxTempC: 425, impellerMm: 430, minImpellerMm: 345, bep: { flow: 900, head: 84, eff: 85 }, doubleSuction: true, trimsMm: [430, 390] },
    ],
  },
  {
    name: '[SAMPLE] BB3 Axially Split Multistage',
    hiTypeCode: 'BB3', flowRegime: 'radial', orientation: 'horizontal', staging: 'multi_stage',
    description: '[SAMPLE] Axially split, multistage, between-bearings pump per HI BB3 designation',
    models: [
      { frame: '4x3-9', suctionMm: 100, dischargeMm: 80, speedRpm: 3560, maxTempC: 200, impellerMm: 238, minImpellerMm: 190, bep: { flow: 120, head: 100, eff: 71 }, stages: [4, 6, 8], minStages: 3, maxStages: 9 },
      { frame: '6x4-11', suctionMm: 150, dischargeMm: 100, speedRpm: 3560, maxTempC: 200, impellerMm: 280, minImpellerMm: 225, bep: { flow: 280, head: 138, eff: 77 }, doubleSuctionFirstStage: true, stages: [4, 6], minStages: 3, maxStages: 8 },
    ],
  },
  {
    name: '[SAMPLE] VS6 Can Pump',
    hiTypeCode: 'VS6', flowRegime: 'radial', orientation: 'vertical', staging: 'multi_stage',
    description: '[SAMPLE] Vertically suspended, double casing, diffuser (can) pump per HI VS6 designation',
    models: [
      { frame: '6x4-8', suctionMm: 150, dischargeMm: 100, speedRpm: 3560, maxTempC: 200, impellerMm: 200, minImpellerMm: 160, bep: { flow: 80, head: 70, eff: 72 }, nss: 11500, stages: [4, 6], minStages: 1, maxStages: 12 },
      { frame: '10x8-12', suctionMm: 250, dischargeMm: 200, speedRpm: 1780, maxTempC: 200, impellerMm: 300, minImpellerMm: 240, bep: { flow: 300, head: 40, eff: 80 }, nss: 11500, stages: [3, 5, 7], minStages: 1, maxStages: 10 },
    ],
  },
  {
    name: '[SAMPLE] OH4 Rigidly Coupled In-Line',
    hiTypeCode: 'OH4', flowRegime: 'radial', orientation: 'inline', staging: 'single_stage',
    description: '[SAMPLE] Vertical in-line, rigidly coupled, motor bearings carry the pump loads, per HI OH4 designation',
    models: [
      { frame: '3x3-8', suctionMm: 80, dischargeMm: 80, speedRpm: 3550, maxTempC: 200, impellerMm: 203, minImpellerMm: 165, bep: { flow: 60, head: 72, eff: 72 }, trimsMm: [203, 185] },
    ],
  },
  {
    name: '[SAMPLE] BB4 Ring-Section Multistage',
    hiTypeCode: 'BB4', flowRegime: 'radial', orientation: 'horizontal', staging: 'multi_stage',
    description: '[SAMPLE] Radially split, multistage, single casing (ring-section) pump per HI BB4 designation',
    models: [
      { frame: '2.5x2-7', suctionMm: 65, dischargeMm: 50, speedRpm: 3560, maxTempC: 180, impellerMm: 184, minImpellerMm: 150, bep: { flow: 40, head: 60, eff: 64 }, stages: [6, 10, 14], minStages: 2, maxStages: 16 },
      { frame: '4x3-9', suctionMm: 100, dischargeMm: 80, speedRpm: 3560, maxTempC: 180, impellerMm: 226, minImpellerMm: 180, bep: { flow: 110, head: 90, eff: 72 }, stages: [6, 10], minStages: 2, maxStages: 12 },
    ],
  },
  {
    name: '[SAMPLE] BB5 Barrel Multistage',
    hiTypeCode: 'BB5', flowRegime: 'radial', orientation: 'horizontal', staging: 'multi_stage',
    description: '[SAMPLE] Radially split, multistage, double casing (barrel) pump per HI BB5 designation',
    models: [
      { frame: '6x4-11', suctionMm: 150, dischargeMm: 100, speedRpm: 3560, maxTempC: 425, impellerMm: 290, minImpellerMm: 232, bep: { flow: 300, head: 148, eff: 78 }, doubleSuctionFirstStage: true, stages: [8, 10, 12], minStages: 4, maxStages: 14 },
    ],
  },
  {
    name: '[SAMPLE] VS4 Line-Shaft Sump',
    hiTypeCode: 'VS4', flowRegime: 'radial', orientation: 'vertical', staging: 'single_stage',
    description: '[SAMPLE] Vertical sump pump with line shaft and separate discharge pipe per HI VS4 designation',
    models: [
      { frame: '3x2-10', suctionMm: 80, dischargeMm: 50, speedRpm: 1770, maxTempC: 90, impellerMm: 254, minImpellerMm: 205, bep: { flow: 55, head: 29, eff: 66 }, trimsMm: [254, 230] },
      { frame: '6x4-13', suctionMm: 150, dischargeMm: 100, speedRpm: 1770, maxTempC: 90, impellerMm: 330, minImpellerMm: 265, bep: { flow: 220, head: 48, eff: 77 }, trimsMm: [330, 300] },
    ],
  },
  {
    name: '[SAMPLE] VS2 Wet Pit Volute',
    hiTypeCode: 'VS2', flowRegime: 'mixed', orientation: 'vertical', staging: 'single_stage',
    description: '[SAMPLE] Vertically suspended, wet pit, volute pump discharging through the column, per HI VS2 designation',
    models: [
      { frame: '24x20', suctionMm: 600, dischargeMm: 500, speedRpm: 885, maxTempC: 60, impellerMm: 500, minImpellerMm: 430, bep: { flow: 4000, head: 22, eff: 87 }, nss: 10000, trimsMm: [500, 460] },
    ],
  },
  {
    name: '[SAMPLE] VS3 Axial Flow',
    hiTypeCode: 'VS3', flowRegime: 'axial', orientation: 'vertical', staging: 'single_stage',
    description: '[SAMPLE] Vertically suspended, wet pit, axial flow (propeller) pump per HI VS3 designation. Power rises toward shutoff; the unstable zone at part flow is not modelled',
    models: [
      { frame: '24AF', suctionMm: 600, dischargeMm: 600, speedRpm: 885, maxTempC: 60, impellerMm: 435, minImpellerMm: 415, bep: { flow: 3600, head: 5, eff: 82 }, nss: 11000, trimsMm: [435] },
      { frame: '36AF', suctionMm: 900, dischargeMm: 900, speedRpm: 590, maxTempC: 60, impellerMm: 715, minImpellerMm: 680, bep: { flow: 9000, head: 6, eff: 84 }, nss: 11000, trimsMm: [715] },
    ],
  },
  {
    name: '[SAMPLE] VS5 Cantilever Sump',
    hiTypeCode: 'VS5', flowRegime: 'radial', orientation: 'vertical', staging: 'single_stage',
    description: '[SAMPLE] Vertical cantilever sump pump with no submerged bearings, for slurries and abrasive liquids, per HI VS5 designation',
    models: [
      { frame: '4x3-12', suctionMm: 100, dischargeMm: 80, speedRpm: 1180, maxTempC: 150, impellerMm: 305, minImpellerMm: 245, bep: { flow: 90, head: 16, eff: 56 }, trimsMm: [305, 280] },
      { frame: '6x4-15', suctionMm: 150, dischargeMm: 100, speedRpm: 1180, maxTempC: 150, impellerMm: 380, minImpellerMm: 305, bep: { flow: 200, head: 25, eff: 62 }, trimsMm: [380, 345] },
    ],
  },
  {
    name: '[SAMPLE] OH6 High-Speed Integral Gear',
    hiTypeCode: 'OH6', flowRegime: 'radial', orientation: 'inline', staging: 'single_stage',
    description: '[SAMPLE] High-speed, integral-gear, single-stage pump per HI OH6 designation. Speeds are impeller speeds; the driver runs at 2-pole speed into the gearbox. NPSHr assumes an inducer',
    models: [
      { frame: '2x1.5-6HS', suctionMm: 50, dischargeMm: 40, speedRpm: 14500, maxTempC: 260, impellerMm: 140, minImpellerMm: 115, bep: { flow: 12, head: 630, eff: 40 }, nss: 18000, trimsMm: [140, 127] },
    ],
  },
  {
    name: '[SAMPLE] VS7 Can Pump, Volute',
    hiTypeCode: 'VS7', flowRegime: 'radial', orientation: 'vertical', staging: 'single_stage',
    description: '[SAMPLE] Vertically suspended, double casing, volute pump per HI VS7 designation',
    models: [
      { frame: '12x10-18D', suctionMm: 300, dischargeMm: 250, speedRpm: 1780, maxTempC: 200, impellerMm: 457, minImpellerMm: 365, bep: { flow: 1000, head: 95, eff: 85 }, doubleSuction: true, nss: 10000, trimsMm: [457, 415] },
    ],
  },
];

// IEC preferred motor ratings, kW. A model's maxPowerKw is the next rating
// above 110 % of the highest power on any of its seeded curves.
const STANDARD_KW = [
  0.75, 1.1, 1.5, 2.2, 3, 4, 5.5, 7.5, 11, 15, 18.5, 22, 30, 37, 45, 55, 75, 90, 110, 132, 160, 200, 250,
  315, 355, 400, 450, 500, 560, 630, 710, 800, 900, 1000, 1250, 1400, 1600, 1800, 2000, 2250, 2500, 2800, 3150,
];
const round = (v: number, dp: number) => Math.round(v * 10 ** dp) / 10 ** dp;

interface BuiltSize {
  sizeDesignation: string;
  impellerDiameterMm: number;
  numStages: number;
  ratedFlowM3h: number;
  ratedHeadM: number;
  ratedEfficiency: number;
  ratedPowerKw: number;
  ratedNpshrM: number;
  specificSpeedUs: number;
  minFlowM3h: number;
  maxFlowM3h: number;
  speedRpm: number;
}

function buildModel(hiTypeCode: string, m: ModelSpec) {
  const sizes: BuiltSize[] = [];
  const curves: CurveSeedData[] = [];
  let peakPowerKw = 0;

  const variants: { tag: string; diameter: number; stages: number }[] = m.stages
    ? m.stages.map(n => ({ tag: `${n}STG`, diameter: m.impellerMm, stages: n }))
    : (m.trimsMm ?? [m.impellerMm]).map(d => ({ tag: String(d), diameter: d, stages: 1 }));

  for (const v of variants) {
    const r = v.diameter / m.impellerMm;
    const flow = m.bep.flow * r;
    const stageHead = m.bep.head * r * r;
    const head = stageHead * v.stages;
    const eff = m.bep.eff - 12 * (1 - r);
    const eyeFlow = m.doubleSuction ? flow / 2 : flow;
    const ns = specificSpeedUs(m.speedRpm, eyeFlow, stageHead);
    const npshr = npshrFromNss(m.speedRpm, m.doubleSuction || m.doubleSuctionFirstStage ? flow / 2 : flow, m.nss ?? 9000);
    const built = buildShapedCurves({ flowM3h: flow, headM: head, efficiencyPct: eff, npshrM: npshr, nsUs: ns });
    peakPowerKw = Math.max(peakPowerKw, built.maxPowerKw);

    const sizeDesignation = `[SAMPLE]-${hiTypeCode}-${m.frame}/${v.tag}`;
    sizes.push({
      sizeDesignation,
      impellerDiameterMm: v.diameter,
      numStages: v.stages,
      ratedFlowM3h: round(flow, 1),
      ratedHeadM: round(head, 1),
      ratedEfficiency: round(eff, 1),
      ratedPowerKw: round(shaftPowerKw(flow, head, eff), 1),
      ratedNpshrM: round(npshr, 1),
      specificSpeedUs: Math.round(ns),
      minFlowM3h: round(built.qMinM3h, 1),
      maxFlowM3h: round(built.qMaxM3h, 1),
      speedRpm: m.speedRpm,
    });
    const valid = { validQMin: 0, validQMax: round(built.qMaxM3h, 1) };
    curves.push({
      sizeDesignation,
      speedRpm: m.speedRpm,
      impellerDiameterMm: v.diameter,
      curves: {
        HQ: { coefficients: built.HQ, ...valid, yUnit: 'm' },
        EQ: { coefficients: built.EQ, ...valid, yUnit: '%' },
        PQ: { coefficients: built.PQ, ...valid, yUnit: 'kW' },
        NPSHR: { coefficients: built.NPSHR, ...valid, yUnit: 'm' },
      },
    });
  }

  const maxPowerKw = STANDARD_KW.find(kw => kw >= peakPowerKw * 1.1) ?? Math.ceil(peakPowerKw * 1.1);
  return {
    model: {
      modelCode: `[SAMPLE]-${hiTypeCode}-${m.frame}`,
      frameSize: m.frame,
      suctionSizeMm: m.suctionMm,
      dischargeSizeMm: m.dischargeMm,
      maxImpellerMm: m.impellerMm,
      minImpellerMm: m.minImpellerMm,
      ratedSpeedRpm: m.speedRpm,
      minStages: m.minStages ?? 1,
      maxStages: m.maxStages ?? 1,
      maxPowerKw,
      maxTemperatureC: m.maxTempC,
      sizes,
    },
    curves,
  };
}

const built = FAMILY_SPECS.map(f => {
  const models = f.models.map(m => buildModel(f.hiTypeCode, m));
  return {
    family: {
      name: f.name,
      hiTypeCode: f.hiTypeCode,
      flowRegime: f.flowRegime,
      orientation: f.orientation,
      staging: f.staging,
      description: f.description,
      models: models.map(m => m.model),
    },
    curves: models.flatMap(m => m.curves),
  };
});

export const expandedPumpFamilies = built.map(b => b.family);
export const expandedPerformanceCurves: CurveSeedData[] = built.flatMap(b => b.curves);
