import { familyTypeProblem } from '@magnum-opus/shared';
import { knownTypeCodes } from '../services/pumpTypes.js';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { prisma } from '../lib/prisma.js';
import { validateSearchRequest } from '../middleware/validateRequest.js';
import { findCandidates } from '../services/selectionEngine.js';
import {
  buildPartsList,
  getPartsList,
  ModelPartError,
  resetPartMaterials,
  setPartMaterials,
  updatePart,
} from '../services/modelParts.js';
import { CLASH_CHOICES, NumberClashError, generatePartNumbers, updatePartNumber } from '../services/partNumbering.js';
import { createConstruction, deleteConstruction, getConstructions, updateConstruction } from '../services/constructions.js';
import { getDoeSetup, setModelDoe, setSizeDoe } from '../services/doe.js';
import { addDimension, getDataSheetSetup, removeDimension, setDataSheetFormats, setDimension } from '../services/dimensions.js';
import { seesCost } from '../services/auth.js';
import { copyWettedAreas, getCertificationData, setManufacturedInUs, setPartOrigin, setWettedArea } from '../services/certificationData.js';
import { assignCurveSet } from '../services/curveSets.js';
import { createMiscItem, deleteMiscItem, listMiscItems, updateMiscItem } from '../services/miscItems.js';
import { compareModelRevisions, getModelHistory, recordRevision, restoreRevision } from '../services/modelRevisions.js';
import { searchParts, sharePart, unsharePart, whereUsed } from '../services/sharedParts.js';
import { createHydraulic, deleteHydraulic, getHydraulics, searchHydraulicParts, updateHydraulic } from '../services/hydraulics.js';

const router: Router = Router();

// POST /api/pumps/search — Selection engine
router.post('/search', validateSearchRequest, async (req, res, next) => {
  try {
    const { duty, constraints } = req.body;
    const candidates = await findCandidates(duty, constraints);
    res.json(candidates);
  } catch (err) { next(err); }
});

// GET /api/pumps/families — List all families with nested models
router.get('/families', async (_req, res, next) => {
  try {
    const families = await prisma.pumpFamily.findMany({
      include: {
        models: {
          include: {
            sizes: { orderBy: { impellerDiameterMm: 'desc' } },
          },
        },
        _count: { select: { models: true } },
      },
      orderBy: { hiTypeCode: 'asc' },
    });
    res.json(families);
  } catch (err) { next(err); }
});

// GET /api/pumps/families/:id — Family detail with nested models
router.get('/families/:id', async (req, res, next) => {
  try {
    const family = await prisma.pumpFamily.findUnique({
      where: { id: req.params.id },
      include: { models: true },
    });

    if (!family) {
      res.status(404).json({ error: `Pump family not found: ${req.params.id}` });
      return;
    }

    res.json(family);
  } catch (err) { next(err); }
});

// GET /api/pumps/models/:id — Model detail with sizes and parent family
router.get('/models/:id', async (req, res, next) => {
  try {
    const model = await prisma.pumpModel.findUnique({
      where: { id: req.params.id },
      include: {
        family: true,
        sizes: { orderBy: { impellerDiameterMm: 'desc' } },
      },
    });

    if (!model) {
      res.status(404).json({ error: `Pump model not found: ${req.params.id}` });
      return;
    }

    res.json(model);
  } catch (err) { next(err); }
});

// GET /api/pumps/sizes/:id — Size detail with model, family, and curve sets
router.get('/sizes/:id', async (req, res, next) => {
  try {
    const size = await prisma.pumpSize.findUnique({
      where: { id: req.params.id },
      include: {
        model: {
          include: { family: true },
        },
        curveSets: {
          include: { curves: true },
        },
      },
    });

    if (!size) {
      res.status(404).json({ error: `Pump size not found: ${req.params.id}` });
      return;
    }

    res.json(size);
  } catch (err) { next(err); }
});

// POST /api/pumps/families — Create a pump family
router.post('/families', async (req, res, next) => {
  try {
    const { name, hi_type_code, flow_regime, orientation, staging, description, image_url } = req.body;
    if (!name || !hi_type_code || !flow_regime || !orientation || !staging) {
      res.status(400).json({ error: 'name, hi_type_code, flow_regime, orientation, staging are required' });
      return;
    }
    // A type with no parts would leave the BOM, materials and data sheet of its pumps empty
    const typeProblem = familyTypeProblem(String(hi_type_code), await knownTypeCodes());
    if (typeProblem) { res.status(400).json({ error: typeProblem }); return; }
    const family = await prisma.pumpFamily.create({
      data: {
        name,
        hiTypeCode: String(hi_type_code).trim().toUpperCase(),
        flowRegime: flow_regime,
        orientation,
        staging,
        description: description ?? null,
        imageUrl: image_url ?? null,
      },
      include: { models: true, _count: { select: { models: true } } },
    });
    res.status(201).json(family);
  } catch (err) { next(err); }
});

// PUT /api/pumps/families/:id — Update a pump family
router.put('/families/:id', async (req, res, next) => {
  try {
    const data: any = {};
    const { name, hi_type_code, flow_regime, orientation, staging, description, image_url } = req.body;
    if (name !== undefined) data.name = name;
    if (hi_type_code !== undefined) {
      const typeProblem = familyTypeProblem(String(hi_type_code), await knownTypeCodes());
      if (typeProblem) { res.status(400).json({ error: typeProblem }); return; }
      data.hiTypeCode = String(hi_type_code).trim().toUpperCase();
    }
    if (flow_regime !== undefined) data.flowRegime = flow_regime;
    if (orientation !== undefined) data.orientation = orientation;
    if (staging !== undefined) data.staging = staging;
    if (description !== undefined) data.description = description;
    if (image_url !== undefined) data.imageUrl = image_url;

    const family = await prisma.pumpFamily.update({
      where: { id: req.params.id },
      data,
      include: { models: true, _count: { select: { models: true } } },
    });
    res.json(family);
  } catch (err) { next(err); }
});

// DELETE /api/pumps/families/:id — Delete a pump family (cascade)
router.delete('/families/:id', async (req, res, next) => {
  try {
    // A family with models cannot go: the models, their sizes and configured pumps hang on it
    const models = await prisma.pumpModel.count({ where: { familyId: req.params.id } });
    if (models > 0) {
      res.status(409).json({ error: `This family still has ${models} ${models === 1 ? 'model' : 'models'}. Delete the models first.` });
      return;
    }
    await prisma.pumpFamily.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch (err) { next(err); }
});

// POST /api/pumps/models — Create a pump model
router.post('/models', async (req, res, next) => {
  try {
    const b = req.body;
    if (!b.family_id || !b.model_code || b.max_impeller_mm == null || b.min_impeller_mm == null || b.rated_speed_rpm == null) {
      res.status(400).json({ error: 'family_id, model_code, max_impeller_mm, min_impeller_mm, rated_speed_rpm are required' });
      return;
    }
    const model = await prisma.pumpModel.create({
      data: {
        familyId: b.family_id,
        modelCode: b.model_code,
        frameSize: b.frame_size ?? null,
        suctionSizeMm: b.suction_size_mm ?? null,
        dischargeSizeMm: b.discharge_size_mm ?? null,
        maxImpellerMm: b.max_impeller_mm,
        minImpellerMm: b.min_impeller_mm,
        ratedSpeedRpm: b.rated_speed_rpm,
        maxStages: b.max_stages ?? 1,
        minStages: b.min_stages ?? 1,
        maxPowerKw: b.max_power_kw ?? null,
        maxTemperatureC: b.max_temperature_c ?? null,
        maxPressureBar: b.max_pressure_bar ?? null,
        weightKg: b.weight_kg ?? null,
      },
      include: { family: true, sizes: true },
    });
    res.status(201).json(model);
  } catch (err) { next(err); }
});

// PUT /api/pumps/models/:id — Update a pump model
router.put('/models/:id', async (req, res, next) => {
  try {
    const b = req.body;
    const data: any = {};
    if (b.model_code !== undefined) data.modelCode = b.model_code;
    if (b.frame_size !== undefined) data.frameSize = b.frame_size;
    if (b.suction_size_mm !== undefined) data.suctionSizeMm = b.suction_size_mm;
    if (b.discharge_size_mm !== undefined) data.dischargeSizeMm = b.discharge_size_mm;
    if (b.max_impeller_mm !== undefined) data.maxImpellerMm = b.max_impeller_mm;
    if (b.min_impeller_mm !== undefined) data.minImpellerMm = b.min_impeller_mm;
    if (b.rated_speed_rpm !== undefined) data.ratedSpeedRpm = b.rated_speed_rpm;
    if (b.max_stages !== undefined) data.maxStages = b.max_stages;
    if (b.min_stages !== undefined) data.minStages = b.min_stages;
    if (b.max_power_kw !== undefined) data.maxPowerKw = b.max_power_kw;
    if (b.max_temperature_c !== undefined) data.maxTemperatureC = b.max_temperature_c;
    if (b.max_pressure_bar !== undefined) data.maxPressureBar = b.max_pressure_bar;
    if (b.weight_kg !== undefined) data.weightKg = b.weight_kg;

    const model = await prisma.pumpModel.update({
      where: { id: req.params.id },
      data,
      include: { family: true, sizes: true },
    });
    res.json(model);
  } catch (err) { next(err); }
});

// DELETE /api/pumps/models/:id
router.delete('/models/:id', async (req, res, next) => {
  try {
    await prisma.pumpModel.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch (err) { next(err); }
});

// --- Model parts: the parts list of a model and the allowed materials per part ---

/** Send a ModelPartError as its HTTP status; pass anything else to the error handler. */
function sendPartError(err: unknown, res: Response, next: NextFunction) {
  if (err instanceof ModelPartError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  next(err);
}

// GET /api/pumps/models/:id/parts — Parts list with effective allowed materials
router.get('/models/:id/parts', async (req, res, next) => {
  try {
    res.json(await getPartsList(req.params.id));
  } catch (err) { sendPartError(err, res, next); }
});

// POST /api/pumps/models/:id/parts/build — Create missing parts from the HI type's part types
router.post('/models/:id/parts/build', async (req, res, next) => {
  try {
    const { created } = await buildPartsList(req.params.id);
    res.json({ created, ...(await getPartsList(req.params.id)) });
  } catch (err) { sendPartError(err, res, next); }
});

// PUT /api/pumps/models/:id/parts/:partId — Usage, quantity, spare class, notes, reviewed
router.put('/models/:id/parts/:partId', async (req, res, next) => {
  try {
    await updatePart(req.params.id, req.params.partId, req.body ?? {});
    res.json(await getPartsList(req.params.id));
  } catch (err) { sendPartError(err, res, next); }
});

// PUT /api/pumps/models/:id/parts/:partId/materials — Set the model's own allowed materials
router.put('/models/:id/parts/:partId/materials', async (req, res, next) => {
  try {
    await setPartMaterials(req.params.id, req.params.partId, req.body?.materials);
    res.json(await getPartsList(req.params.id));
  } catch (err) { sendPartError(err, res, next); }
});

// DELETE /api/pumps/models/:id/parts/:partId/materials — Back to the HI type list
router.delete('/models/:id/parts/:partId/materials', async (req, res, next) => {
  try {
    await resetPartMaterials(req.params.id, req.params.partId);
    res.json(await getPartsList(req.params.id));
  } catch (err) { sendPartError(err, res, next); }
});

// POST /api/pumps/models/:id/parts/numbers — Number every used part in every allowed material
router.post('/models/:id/parts/numbers', async (req, res, next) => {
  try {
    const onClash = req.body?.on_clash;
    if (onClash != null && !(CLASH_CHOICES as readonly string[]).includes(onClash)) {
      res.status(400).json({ error: 'on_clash must be "share" or "suffix"' });
      return;
    }
    const result = await generatePartNumbers(req.params.id, onClash ?? undefined);
    res.json({ ...result, ...(await getPartsList(req.params.id)) });
  } catch (err) {
    if (err instanceof NumberClashError) {
      // Not an error: the screen asks whether to share the existing parts or number separately
      res.json({ created: 0, shared: 0, suffixed: 0, needs_choice: { message: err.message, clashes: err.clashes }, ...(await getPartsList(req.params.id)) });
      return;
    }
    sendPartError(err, res, next);
  }
});

// PUT /api/pumps/parts/:partId — External number, revision, notes of one numbered part
router.put('/parts/:partId', async (req, res, next) => {
  try {
    const modelId = await updatePartNumber(req.params.partId, req.body ?? {});
    res.json(await getPartsList(modelId));
  } catch (err) { sendPartError(err, res, next); }
});

// GET /api/pumps/hydraulic-parts/search?kind=impeller|volute&q=&excludeModelId= — Castings of other models
router.get('/hydraulic-parts/search', async (req, res, next) => {
  try {
    res.json(await searchHydraulicParts(req.query.kind, req.query.q, req.query.excludeModelId));
  } catch (err) { sendPartError(err, res, next); }
});

// --- Version control of a model's engineering data ---

// GET /api/pumps/models/:id/revisions — History, and changes not yet recorded
router.get('/models/:id/revisions', async (req, res, next) => {
  try { res.json(await getModelHistory(req.params.id)); } catch (err) { sendPartError(err, res, next); }
});

// POST /api/pumps/models/:id/revisions — { author, reason } record the data as it stands
router.post('/models/:id/revisions', async (req, res, next) => {
  try {
    // A signed-in person is the author; a typed name is used only while sign-in is not set up
    const revision = await recordRevision(req.params.id, req.user?.name ?? req.body?.author, req.body?.reason);
    res.status(201).json({ recorded: revision, ...(await getModelHistory(req.params.id)) });
  } catch (err) { sendPartError(err, res, next); }
});

// GET /api/pumps/models/:id/revisions/compare?from=0&to=live — What changed between two states
router.get('/models/:id/revisions/compare', async (req, res, next) => {
  try { res.json(await compareModelRevisions(req.params.id, req.query.from, req.query.to)); } catch (err) { sendPartError(err, res, next); }
});

// POST /api/pumps/models/:id/revisions/:revision/restore — { author, sections } put sections back
router.post('/models/:id/revisions/:revision/restore', async (req, res, next) => {
  try {
    const result = await restoreRevision(req.params.id, req.params.revision, req.user?.name ?? req.body?.author, req.body?.sections);
    res.json({ ...result, ...(await getModelHistory(req.params.id)) });
  } catch (err) { sendPartError(err, res, next); }
});

// --- Parts shared between models ---

// GET /api/pumps/parts/search?q=&materialId=&excludeModelId= — Find a part by part or pattern number
router.get('/parts/search', async (req, res, next) => {
  try {
    res.json(await searchParts(req.query.q, { materialId: req.query.materialId, excludeModelId: req.query.excludeModelId }));
  } catch (err) { sendPartError(err, res, next); }
});

// GET /api/pumps/parts/:partId/where-used — Every model that uses the part
router.get('/parts/:partId/where-used', async (req, res, next) => {
  try {
    res.json(await whereUsed(req.params.partId));
  } catch (err) { sendPartError(err, res, next); }
});

// PUT /api/pumps/parts/:partId/share — { part_id } use a part another model owns
router.put('/parts/:partId/share', async (req, res, next) => {
  try {
    const modelId = await sharePart(req.params.partId, req.body?.part_id);
    res.json(await getPartsList(modelId));
  } catch (err) { sendPartError(err, res, next); }
});

// DELETE /api/pumps/parts/:partId/share — Stop sharing; the numbers in use are kept
router.delete('/parts/:partId/share', async (req, res, next) => {
  try {
    const modelId = await unsharePart(req.params.partId);
    res.json(await getPartsList(modelId));
  } catch (err) { sendPartError(err, res, next); }
});

// --- Constructions: named material sets of a model ---

// GET /api/pumps/models/:id/constructions
router.get('/models/:id/constructions', async (req, res, next) => {
  try {
    res.json(await getConstructions(req.params.id));
  } catch (err) { sendPartError(err, res, next); }
});

// POST /api/pumps/models/:id/constructions — { code, name, description?, is_default?, materials? }
router.post('/models/:id/constructions', async (req, res, next) => {
  try {
    await createConstruction(req.params.id, req.body ?? {});
    res.status(201).json(await getConstructions(req.params.id));
  } catch (err) { sendPartError(err, res, next); }
});

// PUT /api/pumps/models/:id/constructions/:constructionId
router.put('/models/:id/constructions/:constructionId', async (req, res, next) => {
  try {
    await updateConstruction(req.params.id, req.params.constructionId, req.body ?? {});
    res.json(await getConstructions(req.params.id));
  } catch (err) { sendPartError(err, res, next); }
});

// DELETE /api/pumps/models/:id/constructions/:constructionId
router.delete('/models/:id/constructions/:constructionId', async (req, res, next) => {
  try {
    await deleteConstruction(req.params.id, req.params.constructionId);
    res.json(await getConstructions(req.params.id));
  } catch (err) { sendPartError(err, res, next); }
});

// --- Certification data of a model: wetted areas, part cost and origin (NSF 372, BABA) ---

const sendCertificationData = async (req: Request<{ id: string }>, res: Response) =>
  res.json(await getCertificationData(req.params.id, seesCost(req.user?.role)));

// GET /api/pumps/models/:id/certification-data
router.get('/models/:id/certification-data', async (req, res, next) => {
  try { await sendCertificationData(req, res); } catch (err) { sendPartError(err, res, next); }
});

// PUT /api/pumps/models/:id/certification-data — { manufactured_in_us: true | false | null }
router.put('/models/:id/certification-data', async (req, res, next) => {
  try {
    await setManufacturedInUs(req.params.id, req.body?.manufactured_in_us);
    await sendCertificationData(req, res);
  } catch (err) { sendPartError(err, res, next); }
});

// PUT /api/pumps/models/:id/certification-data/parts/:partId — { is_domestic?, component_cost? }
router.put('/models/:id/certification-data/parts/:partId', async (req, res, next) => {
  try {
    await setPartOrigin(req.params.id, req.params.partId, req.body ?? {}, seesCost(req.user?.role));
    await sendCertificationData(req, res);
  } catch (err) { sendPartError(err, res, next); }
});

// PUT /api/pumps/models/:id/certification-data/sizes/:sizeId/areas/:componentKey — { wetted_area_cm2 } (null clears)
router.put('/models/:id/certification-data/sizes/:sizeId/areas/:componentKey', async (req, res, next) => {
  try {
    await setWettedArea(req.params.id, req.params.sizeId, req.params.componentKey, req.body?.wetted_area_cm2);
    await sendCertificationData(req, res);
  } catch (err) { sendPartError(err, res, next); }
});

// POST /api/pumps/models/:id/certification-data/sizes/:sizeId/copy-areas — Fill the areas the other sizes lack
router.post('/models/:id/certification-data/sizes/:sizeId/copy-areas', async (req, res, next) => {
  try {
    await copyWettedAreas(req.params.id, req.params.sizeId);
    await sendCertificationData(req, res);
  } catch (err) { sendPartError(err, res, next); }
});

// --- Dimensions and data sheet formats of a model ---

// GET /api/pumps/models/:id/data-sheet-setup — Dimensions by pump type with the model's values, and the formats it offers
router.get('/models/:id/data-sheet-setup', async (req, res, next) => {
  try { res.json(await getDataSheetSetup(req.params.id)); } catch (err) { sendPartError(err, res, next); }
});

// PUT /api/pumps/models/:id/data-sheet-formats — { formats: ["hi", "nfpa20"] } or { formats: null } for the defaults
router.put('/models/:id/data-sheet-formats', async (req, res, next) => {
  try {
    await setDataSheetFormats(req.params.id, req.body?.formats);
    res.json(await getDataSheetSetup(req.params.id));
  } catch (err) { sendPartError(err, res, next); }
});

// POST /api/pumps/models/:id/dimensions — { label, kind?: "length" | "text", value? } a row of the model's own
router.post('/models/:id/dimensions', async (req, res, next) => {
  try {
    await addDimension(req.params.id, req.body);
    res.status(201).json(await getDataSheetSetup(req.params.id));
  } catch (err) { sendPartError(err, res, next); }
});

// PUT /api/pumps/models/:id/dimensions/:key — { value?, label? } value in mm or text; null clears
router.put('/models/:id/dimensions/:key', async (req, res, next) => {
  try {
    await setDimension(req.params.id, req.params.key, req.body ?? {});
    res.json(await getDataSheetSetup(req.params.id));
  } catch (err) { sendPartError(err, res, next); }
});

// DELETE /api/pumps/models/:id/dimensions/:key
router.delete('/models/:id/dimensions/:key', async (req, res, next) => {
  try {
    await removeDimension(req.params.id, req.params.key);
    res.json(await getDataSheetSetup(req.params.id));
  } catch (err) { sendPartError(err, res, next); }
});

// --- US DOE pump ratings: class, basic model and PEI, entered by the manufacturer ---

// GET /api/pumps/models/:id/doe — The model's DOE values, each size's own values and the rating that applies
router.get('/models/:id/doe', async (req, res, next) => {
  try { res.json(await getDoeSetup(req.params.id)); } catch (err) { sendPartError(err, res, next); }
});

// PUT /api/pumps/models/:id/doe — { doe_class?, basic_model?, pei_cl?, pei_vl? } null clears
router.put('/models/:id/doe', async (req, res, next) => {
  try {
    await setModelDoe(req.params.id, req.body ?? {});
    res.json(await getDoeSetup(req.params.id));
  } catch (err) { sendPartError(err, res, next); }
});

// PUT /api/pumps/models/:id/doe/sizes/:sizeId — { basic_model?, pei_cl?, pei_vl? } a size's own values; null falls back to the model
router.put('/models/:id/doe/sizes/:sizeId', async (req, res, next) => {
  try {
    await setSizeDoe(req.params.id, req.params.sizeId, req.body ?? {});
    res.json(await getDoeSetup(req.params.id));
  } catch (err) { sendPartError(err, res, next); }
});

// --- Miscellaneous BOM items of a model (hardware, gaskets, plugs ...) ---

// GET /api/pumps/models/:id/misc-items
router.get('/models/:id/misc-items', async (req, res, next) => {
  try {
    res.json({ items: await listMiscItems({ modelId: req.params.id }, seesCost(req.user?.role)) });
  } catch (err) { sendPartError(err, res, next); }
});

// POST /api/pumps/models/:id/misc-items — { description, part_number?, material?, quantity?, unit?, unit_price?, notes? }
router.post('/models/:id/misc-items', async (req, res, next) => {
  try {
    await createMiscItem({ modelId: req.params.id }, req.body, seesCost(req.user?.role));
    res.status(201).json({ items: await listMiscItems({ modelId: req.params.id }, seesCost(req.user?.role)) });
  } catch (err) { sendPartError(err, res, next); }
});

// PUT /api/pumps/models/:id/misc-items/:itemId
router.put('/models/:id/misc-items/:itemId', async (req, res, next) => {
  try {
    await updateMiscItem({ modelId: req.params.id }, req.params.itemId, req.body, seesCost(req.user?.role));
    res.json({ items: await listMiscItems({ modelId: req.params.id }, seesCost(req.user?.role)) });
  } catch (err) { sendPartError(err, res, next); }
});

// DELETE /api/pumps/models/:id/misc-items/:itemId
router.delete('/models/:id/misc-items/:itemId', async (req, res, next) => {
  try {
    await deleteMiscItem({ modelId: req.params.id }, req.params.itemId);
    res.json({ items: await listMiscItems({ modelId: req.params.id }, seesCost(req.user?.role)) });
  } catch (err) { sendPartError(err, res, next); }
});

// --- Hydraulics: the valid impeller and volute pairings of a model ---

// GET /api/pumps/models/:id/hydraulics — Impellers, volutes and their pairings
router.get('/models/:id/hydraulics', async (req, res, next) => {
  try {
    res.json(await getHydraulics(req.params.id));
  } catch (err) { sendPartError(err, res, next); }
});

// PUT /api/pumps/models/:id/curve-sets/:setId — { hydraulic_id } ties curves to a combination, null frees them
router.put('/models/:id/curve-sets/:setId', async (req, res, next) => {
  try {
    await assignCurveSet(req.params.setId, req.body?.hydraulic_id ?? null, req.params.id);
    res.json(await getHydraulics(req.params.id));
  } catch (err) { sendPartError(err, res, next); }
});

// POST /api/pumps/models/:id/hydraulics — Pair an impeller with a volute
router.post('/models/:id/hydraulics', async (req, res, next) => {
  try {
    await createHydraulic(req.params.id, req.body ?? {});
    res.status(201).json(await getHydraulics(req.params.id));
  } catch (err) { sendPartError(err, res, next); }
});

// PUT /api/pumps/models/:id/hydraulics/:hydraulicId — Code, name, trim range, status, default
router.put('/models/:id/hydraulics/:hydraulicId', async (req, res, next) => {
  try {
    await updateHydraulic(req.params.id, req.params.hydraulicId, req.body ?? {});
    res.json(await getHydraulics(req.params.id));
  } catch (err) { sendPartError(err, res, next); }
});

// PUT /api/pumps/models/:id/curve-sets/:setId — { hydraulic_id } ties curves to a combination, null frees them
router.put('/models/:id/curve-sets/:setId', async (req, res, next) => {
  try {
    await assignCurveSet(req.params.setId, req.body?.hydraulic_id ?? null, req.params.id);
    res.json(await getHydraulics(req.params.id));
  } catch (err) { sendPartError(err, res, next); }
});

// DELETE /api/pumps/models/:id/hydraulics/:hydraulicId
router.delete('/models/:id/hydraulics/:hydraulicId', async (req, res, next) => {
  try {
    await deleteHydraulic(req.params.id, req.params.hydraulicId);
    res.json(await getHydraulics(req.params.id));
  } catch (err) { sendPartError(err, res, next); }
});

// PUT /api/pumps/models/:id/curve-sets/:setId — { hydraulic_id } ties curves to a combination, null frees them
router.put('/models/:id/curve-sets/:setId', async (req, res, next) => {
  try {
    await assignCurveSet(req.params.setId, req.body?.hydraulic_id ?? null, req.params.id);
    res.json(await getHydraulics(req.params.id));
  } catch (err) { sendPartError(err, res, next); }
});

export default router;
