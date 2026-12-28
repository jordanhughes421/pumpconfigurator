import { Router, type NextFunction, type Response } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { designCandidate } from '@magnum-opus/shared';
import { linearRegression } from '../services/correlationEngine.js';
import { ModelPartError } from '../services/modelParts.js';
import { createScaledModel, getScalingSource, previewScaledModel } from '../services/scaling.js';

const router: Router = Router();

// ─── Impeller Geometries ────────────────────────────────────────────

// GET /api/geometry/impellers?modelId=...
router.get('/impellers', async (req, res, next) => {
  try {
    const where: Prisma.ImpellerGeometryWhereInput = {};
    if (req.query.modelId) where.modelId = req.query.modelId as string;

    const impellers = await prisma.impellerGeometry.findMany({
      where,
      include: { model: true, modifications: true, testResults: true },
      orderBy: { createdAt: 'desc' },
    });
    res.json(impellers);
  } catch (err) { next(err); }
});

// GET /api/geometry/impellers/:id
router.get('/impellers/:id', async (req, res, next) => {
  try {
    const impeller = await prisma.impellerGeometry.findUnique({
      where: { id: req.params.id },
      include: { model: true, modifications: true, testResults: { include: { voluteGeometry: true } }, scaledFrom: { select: { id: true, patternNumber: true, model: { select: { modelCode: true } } } }, scaledVersions: { select: { id: true, patternNumber: true, scaleFactor: true, model: { select: { modelCode: true } } } } },
    });
    if (!impeller) { res.status(404).json({ error: 'Impeller geometry not found' }); return; }
    res.json(impeller);
  } catch (err) { next(err); }
});

// POST /api/geometry/impellers
router.post('/impellers', async (req, res, next) => {
  try {
    const { d2MaxMm, z, beta2Deg, modelId, ...rest } = req.body;
    if (d2MaxMm == null) { res.status(400).json({ error: 'D2_max_mm is required' }); return; }
    if (z != null && (z < 1 || z > 20)) { res.status(400).json({ error: 'Z must be between 1 and 20' }); return; }
    if (beta2Deg != null && (beta2Deg < 5 || beta2Deg > 90)) { res.status(400).json({ error: 'beta2_deg must be between 5 and 90' }); return; }

    if (modelId) {
      const model = await prisma.pumpModel.findUnique({ where: { id: modelId } });
      if (!model) { res.status(400).json({ error: `Model not found: ${modelId}` }); return; }
    }

    const impeller = await prisma.impellerGeometry.create({
      data: { d2MaxMm, z, beta2Deg, modelId, ...rest },
    });
    res.status(201).json(impeller);
  } catch (err) { next(err); }
});

// PUT /api/geometry/impellers/:id
router.put('/impellers/:id', async (req, res, next) => {
  try {
    const existing = await prisma.impellerGeometry.findUnique({ where: { id: req.params.id } });
    if (!existing) { res.status(404).json({ error: 'Impeller geometry not found' }); return; }

    const { z, beta2Deg, ...rest } = req.body;
    if (z != null && (z < 1 || z > 20)) { res.status(400).json({ error: 'Z must be between 1 and 20' }); return; }
    if (beta2Deg != null && (beta2Deg < 5 || beta2Deg > 90)) { res.status(400).json({ error: 'beta2_deg must be between 5 and 90' }); return; }

    const impeller = await prisma.impellerGeometry.update({
      where: { id: req.params.id },
      data: { z, beta2Deg, ...rest },
    });
    res.json(impeller);
  } catch (err) { next(err); }
});

// DELETE /api/geometry/impellers/:id
router.delete('/impellers/:id', async (req, res, next) => {
  try {
    // Delete related test results first, then modifications, then the impeller
    // A casting paired on any model cannot be deleted from under it
    const pairings = await prisma.modelHydraulic.findMany({
      where: { impellerId: req.params.id },
      select: { code: true, model: { select: { modelCode: true } } },
    });
    if (pairings.length > 0) {
      const where = [...new Set(pairings.map(h => h.model.modelCode))].join(', ');
      res.status(409).json({ error: `This impeller is used in an impeller and volute combination on ${where}. Remove the combination first.` });
      return;
    }
    await prisma.geometryTestResult.deleteMany({ where: { impellerGeometryId: req.params.id } });
    await prisma.geometryModification.deleteMany({ where: { impellerGeometryId: req.params.id } });
    await prisma.impellerGeometry.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch (err) { next(err); }
});

// ─── Volute Geometries ──────────────────────────────────────────────

// GET /api/geometry/volutes?modelId=...
router.get('/volutes', async (req, res, next) => {
  try {
    const where: Prisma.VoluteGeometryWhereInput = {};
    if (req.query.modelId) where.modelId = req.query.modelId as string;

    const volutes = await prisma.voluteGeometry.findMany({
      where,
      include: { model: true, modifications: true, testResults: true },
      orderBy: { createdAt: 'desc' },
    });
    res.json(volutes);
  } catch (err) { next(err); }
});

// GET /api/geometry/volutes/:id
router.get('/volutes/:id', async (req, res, next) => {
  try {
    const volute = await prisma.voluteGeometry.findUnique({
      where: { id: req.params.id },
      include: { model: true, modifications: true, testResults: { include: { impellerGeometry: true } }, scaledFrom: { select: { id: true, patternNumber: true, model: { select: { modelCode: true } } } }, scaledVersions: { select: { id: true, patternNumber: true, scaleFactor: true, model: { select: { modelCode: true } } } } },
    });
    if (!volute) { res.status(404).json({ error: 'Volute geometry not found' }); return; }
    res.json(volute);
  } catch (err) { next(err); }
});

// POST /api/geometry/volutes
router.post('/volutes', async (req, res, next) => {
  try {
    const { modelId, ...rest } = req.body;
    if (modelId) {
      const model = await prisma.pumpModel.findUnique({ where: { id: modelId } });
      if (!model) { res.status(400).json({ error: `Model not found: ${modelId}` }); return; }
    }
    const volute = await prisma.voluteGeometry.create({ data: { modelId, ...rest } });
    res.status(201).json(volute);
  } catch (err) { next(err); }
});

// PUT /api/geometry/volutes/:id
router.put('/volutes/:id', async (req, res, next) => {
  try {
    const existing = await prisma.voluteGeometry.findUnique({ where: { id: req.params.id } });
    if (!existing) { res.status(404).json({ error: 'Volute geometry not found' }); return; }

    const volute = await prisma.voluteGeometry.update({
      where: { id: req.params.id },
      data: req.body,
    });
    res.json(volute);
  } catch (err) { next(err); }
});

// DELETE /api/geometry/volutes/:id
router.delete('/volutes/:id', async (req, res, next) => {
  try {
    // A casting paired on any model cannot be deleted from under it
    const pairings = await prisma.modelHydraulic.findMany({
      where: { voluteId: req.params.id },
      select: { code: true, model: { select: { modelCode: true } } },
    });
    if (pairings.length > 0) {
      const where = [...new Set(pairings.map(h => h.model.modelCode))].join(', ');
      res.status(409).json({ error: `This volute is used in an impeller and volute combination on ${where}. Remove the combination first.` });
      return;
    }
    await prisma.geometryTestResult.deleteMany({ where: { voluteGeometryId: req.params.id } });
    await prisma.geometryModification.deleteMany({ where: { voluteGeometryId: req.params.id } });
    await prisma.voluteGeometry.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch (err) { next(err); }
});

// ─── Modifications ──────────────────────────────────────────────────

// GET /api/geometry/modifications?impellerGeometryId=...&voluteGeometryId=...
router.get('/modifications', async (req, res, next) => {
  try {
    const where: Prisma.GeometryModificationWhereInput = {};
    if (req.query.impellerGeometryId) where.impellerGeometryId = req.query.impellerGeometryId as string;
    if (req.query.voluteGeometryId) where.voluteGeometryId = req.query.voluteGeometryId as string;

    const mods = await prisma.geometryModification.findMany({
      where,
      include: { impellerGeometry: true, voluteGeometry: true },
      orderBy: { sequenceOrder: 'asc' },
    });
    res.json(mods);
  } catch (err) { next(err); }
});

// POST /api/geometry/modifications
router.post('/modifications', async (req, res, next) => {
  try {
    const { modificationCode, targetType, impellerGeometryId, voluteGeometryId, ...rest } = req.body;
    if (!modificationCode) { res.status(400).json({ error: 'modification_code is required' }); return; }
    if (!targetType || !['impeller', 'volute'].includes(targetType)) {
      res.status(400).json({ error: 'target_type must be "impeller" or "volute"' }); return;
    }

    const mod = await prisma.geometryModification.create({
      data: { modificationCode, targetType, impellerGeometryId, voluteGeometryId, ...rest },
    });
    res.status(201).json(mod);
  } catch (err) { next(err); }
});

// PUT /api/geometry/modifications/:id
router.put('/modifications/:id', async (req, res, next) => {
  try {
    const existing = await prisma.geometryModification.findUnique({ where: { id: req.params.id } });
    if (!existing) { res.status(404).json({ error: 'Modification not found' }); return; }
    const mod = await prisma.geometryModification.update({
      where: { id: req.params.id },
      data: req.body,
    });
    res.json(mod);
  } catch (err) { next(err); }
});

// DELETE /api/geometry/modifications/:id
router.delete('/modifications/:id', async (req, res, next) => {
  try {
    await prisma.geometryModification.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch (err) { next(err); }
});

// ─── Test Results ───────────────────────────────────────────────────

/** Speed and diameter may be left out when the test did not record them, but never zero or below. */
function testConditionProblem(b: { d2ActualMm?: unknown; speedRpm?: unknown }): string | null {
  const bad = (v: unknown) => v != null && !(Number(v) > 0);
  if (bad(b.d2ActualMm)) return 'The tested diameter must be above zero, or left out when it was not recorded';
  if (bad(b.speedRpm)) return 'The test speed must be above zero, or left out when it was not recorded';
  return null;
}

// GET /api/geometry/test-results?impellerGeometryId=...&voluteGeometryId=...&modelId=...
router.get('/test-results', async (req, res, next) => {
  try {
    const where: Prisma.GeometryTestResultWhereInput = {};
    if (req.query.impellerGeometryId) where.impellerGeometryId = req.query.impellerGeometryId as string;
    if (req.query.voluteGeometryId) where.voluteGeometryId = req.query.voluteGeometryId as string;
    // Every test on a model's impellers, for calibrating predictions
    if (req.query.modelId) where.impellerGeometry = { modelId: req.query.modelId as string };

    const results = await prisma.geometryTestResult.findMany({
      where,
      include: { impellerGeometry: true, voluteGeometry: true },
      orderBy: { createdAt: 'desc' },
    });
    res.json(results);
  } catch (err) { next(err); }
});

// POST /api/geometry/test-results
router.post('/test-results', async (req, res, next) => {
  try {
    const { impellerGeometryId, voluteGeometryId, d2ActualMm, speedRpm, dataPointsBefore, dataPointsAfter, ...rest } = req.body;
    if (!impellerGeometryId || !voluteGeometryId) {
      res.status(400).json({ error: 'impeller_geometry_id and volute_geometry_id are required' });
      return;
    }
    const problem = testConditionProblem(req.body);
    if (problem) { res.status(400).json({ error: problem }); return; }

    // Validate data point arrays (up to 20 points each)
    for (const [label, pts] of [['dataPointsBefore', dataPointsBefore], ['dataPointsAfter', dataPointsAfter]] as const) {
      if (pts != null) {
        if (!Array.isArray(pts) || pts.length > 20) {
          res.status(400).json({ error: `${label} must be an array of up to 20 data points` });
          return;
        }
      }
    }

    const result = await prisma.geometryTestResult.create({
      data: {
        impellerGeometryId, voluteGeometryId, d2ActualMm: d2ActualMm ?? null, speedRpm: speedRpm ?? null,
        dataPointsBefore: dataPointsBefore ?? undefined,
        dataPointsAfter: dataPointsAfter ?? undefined,
        ...rest,
      },
    });
    res.status(201).json(result);
  } catch (err) { next(err); }
});

// PUT /api/geometry/test-results/:id
router.put('/test-results/:id', async (req, res, next) => {
  try {
    const existing = await prisma.geometryTestResult.findUnique({ where: { id: req.params.id } });
    if (!existing) { res.status(404).json({ error: 'Test result not found' }); return; }

    const { dataPointsBefore, dataPointsAfter, ...rest } = req.body;
    const problem = testConditionProblem(req.body);
    if (problem) { res.status(400).json({ error: problem }); return; }

    for (const [label, pts] of [['dataPointsBefore', dataPointsBefore], ['dataPointsAfter', dataPointsAfter]] as const) {
      if (pts != null) {
        if (!Array.isArray(pts) || pts.length > 20) {
          res.status(400).json({ error: `${label} must be an array of up to 20 data points` });
          return;
        }
      }
    }

    const result = await prisma.geometryTestResult.update({
      where: { id: req.params.id },
      data: {
        ...rest,
        ...(dataPointsBefore !== undefined ? { dataPointsBefore } : {}),
        ...(dataPointsAfter !== undefined ? { dataPointsAfter } : {}),
      },
    });
    res.json(result);
  } catch (err) { next(err); }
});

// DELETE /api/geometry/test-results/:id
router.delete('/test-results/:id', async (req, res, next) => {
  try {
    await prisma.geometryTestResult.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch (err) { next(err); }
});

// ─── Correlations ───────────────────────────────────────────────────

const VALID_FEATURES = [
  'trimRatio', 'beta2EffectiveDeg', 'deltaCwActualMm',
  'areaRatioActual', 'bGapRatioActual', 'overlapRatio', 'nsActual',
  'd2ActualMm',
] as const;
const VALID_TARGETS = ['etaBepPct', 'qBepM3h', 'hBepM', 'pBepKw', 'npshrAtBepM', 'hShutoffM'] as const;

// GET /api/geometry/correlations?feature=trimRatio&target=etaBepPct&modelId=...
router.get('/correlations', async (req, res, next) => {
  try {
    const { feature, target, modelId } = req.query as Record<string, string>;
    if (!feature || !VALID_FEATURES.includes(feature as any)) {
      res.status(400).json({ error: `feature must be one of: ${VALID_FEATURES.join(', ')}` }); return;
    }
    if (!target || !VALID_TARGETS.includes(target as any)) {
      res.status(400).json({ error: `target must be one of: ${VALID_TARGETS.join(', ')}` }); return;
    }

    const where: Prisma.GeometryTestResultWhereInput = {};
    if (modelId) {
      where.impellerGeometry = { modelId };
    }

    const results = await prisma.geometryTestResult.findMany({ where });

    // Extract points where both feature and target are non-null
    const points: { x: number; y: number; id: string }[] = [];
    for (const r of results) {
      const xVal = r[feature as keyof typeof r];
      const yVal = r[target as keyof typeof r];
      if (xVal != null && yVal != null) {
        points.push({ x: Number(xVal), y: Number(yVal), id: r.id });
      }
    }

    const regression = linearRegression(points);

    res.json({
      feature,
      target,
      n: points.length,
      points: points.map(p => ({ x: p.x, y: p.y, id: p.id })),
      regression,
    });
  } catch (err) { next(err); }
});

// ─── Model Summary ──────────────────────────────────────────────────

// GET /api/geometry/models/summary
router.get('/models/summary', async (_req, res, next) => {
  try {
    const models = await prisma.pumpModel.findMany({
      include: {
        family: true,
        _count: {
          select: {
            impellerGeometries: true,
            voluteGeometries: true,
          },
        },
      },
      orderBy: { modelCode: 'asc' },
    });

    const summary = await Promise.all(
      models.map(async m => {
        const testCount = await prisma.geometryTestResult.count({
          where: { impellerGeometry: { modelId: m.id } },
        });
        const modCount = await prisma.geometryModification.count({
          where: {
            OR: [
              { impellerGeometry: { modelId: m.id } },
              { voluteGeometry: { modelId: m.id } },
            ],
          },
        });
        return {
          id: m.id,
          modelCode: m.modelCode,
          hiTypeCode: m.family.hiTypeCode,
          familyName: m.family.name,
          scaledFromModelId: m.scaledFromModelId,
          scaleFactor: m.scaleFactor === null ? null : Number(m.scaleFactor),
          impellerCount: m._count.impellerGeometries,
          voluteCount: m._count.voluteGeometries,
          testResultCount: testCount,
          modificationCount: modCount,
        };
      })
    );

    res.json(summary);
  } catch (err) { next(err); }
});

// ─── Similar designs ────────────────────────────────────────────────

// GET /api/geometry/designs — Every pump size with a rated point, as a candidate for the similar designs search
router.get('/designs', async (_req, res, next) => {
  try {
    const sizes = await prisma.pumpSize.findMany({
      where: { ratedFlowM3h: { not: null }, ratedHeadM: { not: null } },
      include: {
        model: {
          include: { family: true, _count: { select: { impellerGeometries: true, voluteGeometries: true } } },
        },
      },
    });
    const tested = await prisma.geometryTestResult.findMany({ select: { impellerGeometry: { select: { modelId: true } } } });
    const testsByModel = new Map<string, number>();
    for (const t of tested) {
      const id = t.impellerGeometry.modelId;
      if (id) testsByModel.set(id, (testsByModel.get(id) ?? 0) + 1);
    }
    res.json(sizes.map(s => designCandidate({
      sizeId: s.id,
      modelId: s.modelId,
      modelCode: s.model.modelCode,
      familyName: s.model.family.name,
      hiTypeCode: s.model.family.hiTypeCode,
      sizeDesignation: s.sizeDesignation,
      speedRpm: s.speedRpm,
      stages: s.numStages,
      ratedFlowM3h: Number(s.ratedFlowM3h),
      ratedHeadM: Number(s.ratedHeadM),
      ratedEfficiency: s.ratedEfficiency === null ? null : Number(s.ratedEfficiency),
      impellerDiameterMm: Number(s.impellerDiameterMm),
      scaled: s.model.scaledFromModelId !== null,
      impellers: s.model._count.impellerGeometries,
      volutes: s.model._count.voluteGeometries,
      tests: testsByModel.get(s.modelId) ?? 0,
    })));
  } catch (err) { next(err); }
});

// ─── Scaling ────────────────────────────────────────────────────────

function sendScalingError(err: unknown, res: Response, next: NextFunction) {
  if (err instanceof ModelPartError) { res.status(err.status).json({ error: err.message }); return; }
  next(err);
}

// GET /api/geometry/models/:id/scaling — The model as a scaling source, with its lineage
router.get('/models/:id/scaling', async (req, res, next) => {
  try { res.json(await getScalingSource(req.params.id)); } catch (err) { sendScalingError(err, res, next); }
});

// POST /api/geometry/models/:id/scale/preview — What scaling would create; saves nothing
router.post('/models/:id/scale/preview', async (req, res, next) => {
  try { res.json(await previewScaledModel(req.params.id, req.body ?? {})); } catch (err) { sendScalingError(err, res, next); }
});

// POST /api/geometry/models/:id/scale — Create the scaled model
router.post('/models/:id/scale', async (req, res, next) => {
  try {
    const id = await createScaledModel(req.params.id, req.body ?? {});
    res.status(201).json({ id });
  } catch (err) { sendScalingError(err, res, next); }
});

export default router;
