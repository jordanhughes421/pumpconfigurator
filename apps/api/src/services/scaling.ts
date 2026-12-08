// Scaling — generate a new pump model from a proven one by a size factor and a
// speed change. The new model gets scaled sizes and curves, scaled copies of the
// impellers and volutes, and the same impeller and volute combinations, each
// linked back to what it was scaled from.
//
// The pure functions at the top build the plan; the functions below load and save.
// The similarity math itself is in @magnum-opus/shared (scaleDesign.ts).

import { PrismaClient, Prisma } from '@prisma/client';
import {
  IMPELLER_AREA_FIELDS, IMPELLER_LENGTH_FIELDS, VOLUTE_AREA_FIELDS, VOLUTE_LENGTH_FIELDS,
  bestEfficiencyPoint, evaluateCurve, nearestNominalSize, scaleCurves, scaleGeometryFields,
  scaleRatedPoint, scaleRatios, scaleWarnings, tipSpeed,
  type CurveCoefficients, type RatedPoint, type ScalableCurves,
} from '@magnum-opus/shared';
import { ModelPartError } from './modelParts.js';

const prisma = new PrismaClient();

// --- Pure rules --------------------------------------------------------------

export interface ScaleRequest {
  sizeFactor: number;
  speedRpm: number;
  modelCode: string;
  efficiencyCorrection: boolean;
}

/** Read and check the request body. Speed defaults to the source model's rated speed. */
export function parseScaleRequest(body: Record<string, unknown>, sourceSpeedRpm: number, sourceCode: string): { error: string } | ScaleRequest {
  const sizeFactor = Number(body.size_factor);
  if (!isFinite(sizeFactor) || sizeFactor < 0.2 || sizeFactor > 5) {
    return { error: 'The size factor must be between 0.2 and 5' };
  }
  const speedRpm = body.speed_rpm == null || body.speed_rpm === '' ? sourceSpeedRpm : Number(body.speed_rpm);
  if (!isFinite(speedRpm) || speedRpm < 100 || speedRpm > 20000 || !Number.isInteger(speedRpm)) {
    return { error: 'The speed must be a whole number between 100 and 20000 rpm' };
  }
  if (Math.abs(sizeFactor - 1) < 1e-6 && speedRpm === sourceSpeedRpm) {
    return { error: 'Change the size factor or the speed; otherwise the new model is a copy' };
  }
  const modelCode = typeof body.model_code === 'string' && body.model_code.trim() !== ''
    ? body.model_code.trim()
    : defaultScaledCode(sourceCode, sizeFactor, speedRpm, sourceSpeedRpm);
  if (modelCode.length > 50) return { error: 'The model code can be at most 50 characters' };
  return { sizeFactor, speedRpm, modelCode, efficiencyCorrection: body.efficiency_correction !== false };
}

/** Suggested code for a scaled model, e.g. "6x4-13-S125" or "6x4-13-3550". */
export function defaultScaledCode(sourceCode: string, sizeFactor: number, speedRpm: number, sourceSpeedRpm: number): string {
  const parts: string[] = [];
  if (Math.abs(sizeFactor - 1) >= 1e-6) parts.push(`S${Math.round(sizeFactor * 100)}`);
  if (speedRpm !== sourceSpeedRpm) parts.push(String(speedRpm));
  const suffix = `-${parts.join('-')}`;
  return `${sourceCode.slice(0, 50 - suffix.length)}${suffix}`;
}

/** Pattern number for a scaled casting: the parent's with the size factor appended. */
export function scaledPatternNumber(pattern: string | null, sizeFactor: number): string | null {
  if (!pattern) return null;
  const suffix = `-S${Math.round(sizeFactor * 100)}`;
  return `${pattern.slice(0, 50 - suffix.length)}${suffix}`;
}

export interface SourceCurve {
  curveType: string;
  representation: string;
  coefficients: unknown;
  degree: number | null;
  knotsX: unknown;
  knotsY: unknown;
  dataPoints: unknown;
  xUnit: string;
  yUnit: string | null;
  validQMin: unknown;
  validQMax: unknown;
}

export interface SourceCurveSet {
  id: string;
  speedRpm: number;
  impellerDiameterMm: unknown;
  fluidSg: unknown;
  viscosityCst: unknown;
  isReference: boolean;
  hydraulicId: string | null;
  curves: SourceCurve[];
}

export interface SourceSize {
  id: string;
  sizeDesignation: string;
  impellerDiameterMm: unknown;
  numStages: number;
  ratedFlowM3h: unknown;
  ratedHeadM: unknown;
  ratedEfficiency: unknown;
  ratedPowerKw: unknown;
  ratedNpshrM: unknown;
  specificSpeedUs: unknown;
  minFlowM3h: unknown;
  maxFlowM3h: unknown;
  speedRpm: number;
  curveSets: SourceCurveSet[];
}

export interface SourceModel {
  id: string;
  modelCode: string;
  frameSize: string | null;
  suctionSizeMm: number | null;
  dischargeSizeMm: number | null;
  maxImpellerMm: unknown;
  minImpellerMm: unknown;
  ratedSpeedRpm: number;
  maxStages: number;
  minStages: number;
  maxPowerKw: unknown;
  maxTemperatureC: unknown;
  maxPressureBar: unknown;
  weightKg: unknown;
  sizes: SourceSize[];
  impellers: Array<Record<string, unknown> & { id: string; patternNumber: string | null }>;
  volutes: Array<Record<string, unknown> & { id: string; patternNumber: string | null }>;
  hydraulics: Array<{
    id: string; code: string; name: string | null; impellerId: string; voluteId: string;
    minTrimMm: unknown; maxTrimMm: unknown; isDefault: boolean; notes: string | null;
  }>;
}

function n(v: unknown): number | null {
  if (v == null || v === '') return null;
  const x = Number(v);
  return isFinite(x) ? x : null;
}
function r2(v: number | null): number | null {
  return v == null ? null : Math.round(v * 100) / 100;
}

function toShared(c: SourceCurve): CurveCoefficients {
  return {
    curve_type: c.curveType as CurveCoefficients['curve_type'],
    representation: c.representation as CurveCoefficients['representation'],
    coefficients: (c.coefficients as number[] | null) ?? undefined,
    degree: c.degree ?? undefined,
    knots_x: (c.knotsX as number[] | null) ?? undefined,
    knots_y: (c.knotsY as number[] | null) ?? undefined,
    data_points: (c.dataPoints as Array<{ Q: number; value: number }> | null) ?? undefined,
    valid_q_min: Number(c.validQMin ?? 0),
    valid_q_max: Number(c.validQMax ?? 0),
  };
}

function fromShared(c: CurveCoefficients, like: SourceCurve): SourceCurve {
  return {
    curveType: like.curveType,
    representation: like.representation,
    coefficients: c.coefficients ?? null,
    degree: like.degree,
    knotsX: c.knots_x ?? null,
    knotsY: c.knots_y ?? null,
    dataPoints: c.data_points ?? null,
    xUnit: like.xUnit,
    yUnit: like.yUnit,
    validQMin: r2(c.valid_q_min),
    validQMax: r2(c.valid_q_max),
  };
}

/** Scale the curves of one stored curve set. */
export function scaleCurveRows(curves: SourceCurve[], req: Pick<ScaleRequest, 'sizeFactor' | 'efficiencyCorrection'>, speedRatio: number): SourceCurve[] {
  const byType: ScalableCurves = {};
  for (const c of curves) {
    if (c.curveType === 'HQ' || c.curveType === 'EQ' || c.curveType === 'PQ' || c.curveType === 'NPSHR') {
      byType[c.curveType] = toShared(c);
    }
  }
  const scaled = scaleCurves(byType, { sizeFactor: req.sizeFactor, speedRatio, efficiencyCorrection: req.efficiencyCorrection }).curves;
  return curves.map(c => {
    const s = scaled[c.curveType as keyof ScalableCurves];
    return s ? fromShared(s, c) : c;
  });
}

/** Best efficiency point read from stored curves, when the size has no rated values. */
export function ratedFromCurves(curves: SourceCurve[]): RatedPoint {
  const get = (t: string) => { const c = curves.find(x => x.curveType === t); return c ? toShared(c) : null; };
  const eq = get('EQ');
  const bep = eq ? bestEfficiencyPoint(eq) : null;
  const at = (t: string) => { const c = get(t); if (!c || !bep) return null; const v = evaluateCurve(c, bep.q); return isFinite(v) ? v : null; };
  return {
    flowM3h: bep?.q ?? null,
    headM: at('HQ'),
    efficiencyPct: bep?.eta ?? null,
    powerKw: at('PQ'),
    npshrM: at('NPSHR'),
  };
}

export interface ScalePlan {
  size_factor: number;
  speed_ratio: number;
  efficiency_correction: boolean;
  ratios: { length: number; area: number; flow: number; head: number; power: number };
  source: { id: string; model_code: string; rated_speed_rpm: number; max_impeller_mm: number | null };
  model: {
    model_code: string; rated_speed_rpm: number;
    max_impeller_mm: number; min_impeller_mm: number;
    suction_size_mm: number | null; discharge_size_mm: number | null;
    max_power_kw: number | null; weight_kg: number | null;
  };
  sizes: Array<{
    source_id: string;
    source_designation: string;
    size_designation: string;
    impeller_diameter_mm: number;
    speed_rpm: number;
    source_speed_rpm: number;
    source_impeller_diameter_mm: number;
    source_rated: RatedPoint;
    rated: RatedPoint;
    min_flow_m3h: number | null;
    max_flow_m3h: number | null;
    curve_sets: Array<{
      source_id: string; speed_rpm: number; impeller_diameter_mm: number;
      is_reference: boolean; source_hydraulic_id: string | null;
      source_curves: SourceCurve[]; curves: SourceCurve[];
    }>;
  }>;
  /** True when castings are reused as they are (speed change only). */
  reuses_castings: boolean;
  impellers: Array<{ source_id: string; source_pattern_number: string | null; pattern_number: string | null; data: Record<string, unknown> }>;
  volutes: Array<{ source_id: string; source_pattern_number: string | null; pattern_number: string | null; data: Record<string, unknown> }>;
  hydraulics: Array<{
    code: string; name: string | null; source_id: string; impeller_source_id: string; volute_source_id: string;
    min_trim_mm: number | null; max_trim_mm: number | null; is_default: boolean; notes: string | null;
  }>;
  warnings: string[];
}

const GEOMETRY_SKIP = new Set([
  'id', 'modelId', 'createdAt', 'patternNumber', 'partNumber', 'revision', 'source',
  'scaledFromId', 'scaleFactor', 'areaDistribution',
]);

function geometryCopy(record: Record<string, unknown>, sizeFactor: number, lengths: readonly string[], areas: readonly string[]): Record<string, unknown> {
  const scaled = scaleGeometryFields(record, sizeFactor, lengths, areas);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(scaled)) {
    if (GEOMETRY_SKIP.has(k) || (v !== null && typeof v === 'object' && !(v instanceof Prisma.Decimal))) continue;
    out[k] = v instanceof Prisma.Decimal ? Number(v) : v;
  }
  return out;
}

/** Everything the scaled model will contain, without touching the database. */
export function planScaledModel(source: SourceModel, req: ScaleRequest): ScalePlan {
  const k = req.sizeFactor;
  const speedRatio = req.speedRpm / source.ratedSpeedRpm;
  const ratios = scaleRatios(k, speedRatio);
  const opts = { sizeFactor: k, speedRatio, efficiencyCorrection: req.efficiencyCorrection };
  const maxImp = n(source.maxImpellerMm);
  const minImp = n(source.minImpellerMm);

  const usedDesignations = new Set<string>();
  const sizes: ScalePlan['sizes'] = source.sizes.map(s => {
    const dia = r2(Number(s.impellerDiameterMm) * k)!;
    const suffix = `/${Math.round(dia)}`;
    let designation = `${req.modelCode.slice(0, 50 - suffix.length)}${suffix}`;
    for (let i = 2; usedDesignations.has(designation); i++) {
      const sfx = `${suffix}-${i}`;
      designation = `${req.modelCode.slice(0, 50 - sfx.length)}${sfx}`;
    }
    usedDesignations.add(designation);

    const reference = s.curveSets.find(c => c.isReference) ?? s.curveSets[0];
    const fromCurves = reference ? ratedFromCurves(reference.curves) : null;
    const sourceRated: RatedPoint = {
      flowM3h: n(s.ratedFlowM3h) ?? fromCurves?.flowM3h ?? null,
      headM: n(s.ratedHeadM) ?? fromCurves?.headM ?? null,
      efficiencyPct: n(s.ratedEfficiency) ?? fromCurves?.efficiencyPct ?? null,
      powerKw: n(s.ratedPowerKw) ?? fromCurves?.powerKw ?? null,
      npshrM: n(s.ratedNpshrM) ?? fromCurves?.npshrM ?? null,
    };
    const mul = (v: unknown, f: number) => { const x = n(v); return x == null ? null : r2(x * f); };
    return {
      source_id: s.id,
      source_designation: s.sizeDesignation,
      size_designation: designation,
      impeller_diameter_mm: dia,
      speed_rpm: Math.round(s.speedRpm * speedRatio),
      source_speed_rpm: s.speedRpm,
      source_impeller_diameter_mm: Number(s.impellerDiameterMm),
      source_rated: sourceRated,
      rated: scaleRatedPoint(sourceRated, opts),
      min_flow_m3h: mul(s.minFlowM3h, ratios.flow),
      max_flow_m3h: mul(s.maxFlowM3h, ratios.flow),
      curve_sets: s.curveSets.map(c => ({
        source_id: c.id,
        speed_rpm: Math.round(c.speedRpm * speedRatio),
        impeller_diameter_mm: r2(Number(c.impellerDiameterMm) * k)!,
        is_reference: c.isReference,
        source_hydraulic_id: c.hydraulicId,
        source_curves: c.curves,
        curves: scaleCurveRows(c.curves, req, speedRatio),
      })),
    };
  });

  const reusesCastings = Math.abs(k - 1) < 1e-6;
  const impellers = reusesCastings ? [] : source.impellers.map(i => ({
    source_id: i.id,
    source_pattern_number: i.patternNumber,
    pattern_number: scaledPatternNumber(i.patternNumber, k),
    data: geometryCopy(i, k, IMPELLER_LENGTH_FIELDS, IMPELLER_AREA_FIELDS),
  }));
  const volutes = reusesCastings ? [] : source.volutes.map(v => ({
    source_id: v.id,
    source_pattern_number: v.patternNumber,
    pattern_number: scaledPatternNumber(v.patternNumber, k),
    data: geometryCopy(v, k, VOLUTE_LENGTH_FIELDS, VOLUTE_AREA_FIELDS),
  }));

  const sourceMaxPower = n(source.maxPowerKw);
  const largestDia = Math.max(maxImp ?? 0, ...source.sizes.map(s => Number(s.impellerDiameterMm))) * k;
  const warnings = scaleWarnings(k, speedRatio, largestDia > 0 ? tipSpeed(largestDia, req.speedRpm) : null);
  if (source.sizes.length === 0) warnings.push('The source model has no sizes or curves, so only geometry is scaled.');
  if (source.sizes.some(s => s.curveSets.length === 0)) warnings.push('Some sizes have no curves; they are created without curves.');
  const suction = source.suctionSizeMm == null ? null : nearestNominalSize(source.suctionSizeMm * k);
  const discharge = source.dischargeSizeMm == null ? null : nearestNominalSize(source.dischargeSizeMm * k);

  return {
    size_factor: k,
    speed_ratio: speedRatio,
    efficiency_correction: req.efficiencyCorrection,
    ratios: { length: ratios.length, area: ratios.area, flow: ratios.flow, head: ratios.head, power: ratios.power },
    source: { id: source.id, model_code: source.modelCode, rated_speed_rpm: source.ratedSpeedRpm, max_impeller_mm: maxImp },
    model: {
      model_code: req.modelCode,
      rated_speed_rpm: req.speedRpm,
      max_impeller_mm: r2((maxImp ?? 0) * k)!,
      min_impeller_mm: r2((minImp ?? 0) * k)!,
      suction_size_mm: suction,
      discharge_size_mm: discharge,
      max_power_kw: sourceMaxPower == null ? null : r2(sourceMaxPower * ratios.power),
      weight_kg: n(source.weightKg) == null ? null : r2(n(source.weightKg)! * k * k * k),
    },
    sizes,
    reuses_castings: reusesCastings,
    impellers,
    volutes,
    hydraulics: source.hydraulics.map(h => ({
      code: h.code,
      name: h.name,
      source_id: h.id,
      impeller_source_id: h.impellerId,
      volute_source_id: h.voluteId,
      min_trim_mm: n(h.minTrimMm) == null ? null : r2(n(h.minTrimMm)! * k),
      max_trim_mm: n(h.maxTrimMm) == null ? null : r2(n(h.maxTrimMm)! * k),
      is_default: h.isDefault,
      notes: h.notes,
    })),
    warnings,
  };
}

// --- Data access -------------------------------------------------------------

async function loadSource(modelId: string) {
  const model = await prisma.pumpModel.findUnique({
    where: { id: modelId },
    include: {
      family: true,
      sizes: { include: { curveSets: { include: { curves: true } } }, orderBy: { impellerDiameterMm: 'desc' } },
      hydraulics: { orderBy: { code: 'asc' } },
      scaledFrom: { select: { id: true, modelCode: true } },
      scaledVersions: { select: { id: true, modelCode: true, scaleFactor: true, scaleSpeedRatio: true, ratedSpeedRpm: true }, orderBy: { modelCode: 'asc' } },
    },
  });
  if (!model) throw new ModelPartError(404, `Pump model not found: ${modelId}`);
  // The model's own castings plus any it pairs that another model owns
  const [impellers, volutes] = await Promise.all([
    prisma.impellerGeometry.findMany({
      where: { OR: [{ modelId }, { id: { in: model.hydraulics.map(h => h.impellerId) } }] },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.voluteGeometry.findMany({
      where: { OR: [{ modelId }, { id: { in: model.hydraulics.map(h => h.voluteId) } }] },
      orderBy: { createdAt: 'asc' },
    }),
  ]);
  return { model, source: { ...model, impellers, volutes } as unknown as SourceModel };
}

/** What the scaling page needs to start: the source model, its contents and its lineage. */
export async function getScalingSource(modelId: string) {
  const { model, source } = await loadSource(modelId);
  return {
    id: model.id,
    model_code: model.modelCode,
    family_name: model.family.name,
    hi_type_code: model.family.hiTypeCode,
    rated_speed_rpm: model.ratedSpeedRpm,
    max_impeller_mm: n(model.maxImpellerMm),
    min_impeller_mm: n(model.minImpellerMm),
    sizes: model.sizes.length,
    curve_sets: model.sizes.reduce((sum, s) => sum + s.curveSets.length, 0),
    impellers: source.impellers.length,
    volutes: source.volutes.length,
    hydraulics: model.hydraulics.length,
    scale_factor: n(model.scaleFactor),
    scale_speed_ratio: n(model.scaleSpeedRatio),
    scaled_from: model.scaledFrom ? { id: model.scaledFrom.id, model_code: model.scaledFrom.modelCode } : null,
    scaled_versions: model.scaledVersions.map(v => ({
      id: v.id, model_code: v.modelCode, scale_factor: n(v.scaleFactor), scale_speed_ratio: n(v.scaleSpeedRatio), rated_speed_rpm: v.ratedSpeedRpm,
    })),
  };
}

async function buildPlan(modelId: string, body: Record<string, unknown>) {
  const { model, source } = await loadSource(modelId);
  const req = parseScaleRequest(body ?? {}, model.ratedSpeedRpm, model.modelCode);
  if ('error' in req) throw new ModelPartError(400, req.error);
  const plan = planScaledModel(source, req);
  const taken = await prisma.pumpModel.findFirst({ where: { familyId: model.familyId, modelCode: req.modelCode }, select: { id: true } });
  return { model, plan, codeTaken: !!taken };
}

/** The plan for the screen: what will be created, before and after values, and warnings. */
export async function previewScaledModel(modelId: string, body: Record<string, unknown>) {
  const { plan, codeTaken } = await buildPlan(modelId, body);
  return { ...plan, model_code_taken: codeTaken };
}

function json(v: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return v == null ? Prisma.DbNull : (v as Prisma.InputJsonValue);
}

/** Create the scaled model with its sizes, curves, castings and combinations. Returns the new model id. */
export async function createScaledModel(modelId: string, body: Record<string, unknown>): Promise<string> {
  const { model, plan, codeTaken } = await buildPlan(modelId, body);
  if (codeTaken) throw new ModelPartError(409, `Model code ${plan.model.model_code} is already used in ${model.family.name}`);

  return prisma.$transaction(async tx => {
    const created = await tx.pumpModel.create({
      data: {
        familyId: model.familyId,
        modelCode: plan.model.model_code,
        frameSize: plan.reuses_castings ? model.frameSize : null,
        suctionSizeMm: plan.model.suction_size_mm,
        dischargeSizeMm: plan.model.discharge_size_mm,
        maxImpellerMm: plan.model.max_impeller_mm,
        minImpellerMm: plan.model.min_impeller_mm,
        ratedSpeedRpm: plan.model.rated_speed_rpm,
        maxStages: model.maxStages,
        minStages: model.minStages,
        maxPowerKw: plan.model.max_power_kw,
        maxTemperatureC: model.maxTemperatureC,
        maxPressureBar: model.maxPressureBar,
        weightKg: plan.model.weight_kg,
        dataSheetFormats: json(model.dataSheetFormats),
        scaledFromModelId: model.id,
        scaleFactor: plan.size_factor,
        scaleSpeedRatio: plan.speed_ratio,
      },
    });

    // Castings: scaled copies owned by the new model, or the same ones for a speed change
    const impellerIds = new Map<string, string>();
    const voluteIds = new Map<string, string>();
    for (const i of plan.impellers) {
      const row = await tx.impellerGeometry.create({
        data: {
          ...(i.data as unknown as Prisma.ImpellerGeometryUncheckedCreateInput),
          modelId: created.id, patternNumber: i.pattern_number, revision: 'A', source: 'scaled',
          scaledFromId: i.source_id, scaleFactor: plan.size_factor,
        },
      });
      impellerIds.set(i.source_id, row.id);
    }
    for (const v of plan.volutes) {
      const row = await tx.voluteGeometry.create({
        data: {
          ...(v.data as unknown as Prisma.VoluteGeometryUncheckedCreateInput),
          modelId: created.id, patternNumber: v.pattern_number, source: 'scaled',
          scaledFromId: v.source_id, scaleFactor: plan.size_factor,
        },
      });
      voluteIds.set(v.source_id, row.id);
    }

    const hydraulicIds = new Map<string, string>();
    for (const h of plan.hydraulics) {
      const row = await tx.modelHydraulic.create({
        data: {
          modelId: created.id,
          impellerId: impellerIds.get(h.impeller_source_id) ?? h.impeller_source_id,
          voluteId: voluteIds.get(h.volute_source_id) ?? h.volute_source_id,
          code: h.code,
          name: h.name,
          minTrimMm: h.min_trim_mm,
          maxTrimMm: h.max_trim_mm,
          status: 'development',
          isDefault: h.is_default,
          notes: `Scaled from ${model.modelCode} combination ${h.code}.${h.notes ? ` ${h.notes}` : ''}`.slice(0, 2000),
        },
      });
      hydraulicIds.set(h.source_id, row.id);
    }

    for (const s of plan.sizes) {
      const src = model.sizes.find(x => x.id === s.source_id)!;
      const size = await tx.pumpSize.create({
        data: {
          modelId: created.id,
          sizeDesignation: s.size_designation,
          impellerDiameterMm: s.impeller_diameter_mm,
          numStages: src.numStages,
          ratedFlowM3h: r2(s.rated.flowM3h),
          ratedHeadM: r2(s.rated.headM),
          ratedEfficiency: r2(s.rated.efficiencyPct),
          ratedPowerKw: r2(s.rated.powerKw),
          ratedNpshrM: r2(s.rated.npshrM),
          // Specific speed is unchanged by similarity scaling
          specificSpeedUs: src.specificSpeedUs,
          minFlowM3h: s.min_flow_m3h,
          maxFlowM3h: s.max_flow_m3h,
          speedRpm: s.speed_rpm,
        },
      });
      for (const c of s.curve_sets) {
        const srcSet = src.curveSets.find(x => x.id === c.source_id)!;
        await tx.performanceCurveSet.create({
          data: {
            sizeId: size.id,
            speedRpm: c.speed_rpm,
            impellerDiameterMm: c.impeller_diameter_mm,
            fluidSg: srcSet.fluidSg,
            viscosityCst: srcSet.viscosityCst,
            source: 'scaled',
            isReference: c.is_reference,
            hydraulicId: c.source_hydraulic_id ? hydraulicIds.get(c.source_hydraulic_id) ?? null : null,
            curves: {
              create: c.curves.map(cv => ({
                curveType: cv.curveType,
                representation: cv.representation,
                coefficients: json(cv.coefficients),
                degree: cv.degree,
                knotsX: json(cv.knotsX),
                knotsY: json(cv.knotsY),
                dataPoints: json(cv.dataPoints),
                xUnit: cv.xUnit,
                yUnit: cv.yUnit,
                validQMin: cv.validQMin as number | null,
                validQMax: cv.validQMax as number | null,
              })),
            },
          },
        });
      }
    }
    return created.id;
  }, { timeout: 30000 });
}
