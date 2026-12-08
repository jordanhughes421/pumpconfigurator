import { Router } from 'express';
import { Prisma, PrismaClient } from '@prisma/client';
import { validateMaterialSelection } from '../services/validationEngine.js';
import { getMutualRequirements } from '../services/certificationEngine.js';
import { getBom } from '../services/bom.js';
import { priceConfiguration, withoutCost } from '../services/pricing.js';
import { seesCost } from '../services/auth.js';
import { createMiscItem, deleteMiscItem, getPumpMiscItems, setExcludedMiscItems, updateMiscItem } from '../services/miscItems.js';
import { assertConstructionChoice } from '../services/constructions.js';
import { assertHydraulicChoice, defaultHydraulicId, hydraulicMessages } from '../services/hydraulics.js';
import { ModelPartError } from '../services/modelParts.js';
import { assertDriveChoice, driveMessages } from '../services/drives.js';
import { DATA_SHEET_FORMATS, parseLccInputs, parseLiquidDetails, parseSystemInputs } from '@magnum-opus/shared';
import type { CertificationCode } from '@magnum-opus/shared';

const router: Router = Router();
const prisma = new PrismaClient();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The chosen impeller and volute combination, with the numbers a data sheet shows.
const HYDRAULIC_INCLUDE = {
  include: {
    impeller: { select: { id: true, patternNumber: true, partNumber: true, d2MaxMm: true } },
    volute: { select: { id: true, patternNumber: true, partNumber: true, componentKind: true } },
  },
} as const;

// The construction preset last applied, with the material it set per part, so the
// client can tell whether the pump still matches it.
const CONSTRUCTION_INCLUDE = {
  select: {
    id: true, code: true, name: true,
    materials: { select: { materialId: true, modelPart: { select: { componentDef: { select: { componentKey: true } } } } } },
  },
} as const;

// POST /api/configurations — Create a configuration
router.post('/', async (req, res, next) => {
  try {
    const {
      project_id, pump_size_id, tag_number, service,
      duty_flow_m3h, duty_head_m, npsha_m, fluid_sg, fluid_temp_c,
      impeller_trim_mm, speed_rpm, num_stages, hydraulic_id,
    } = req.body;
    // Optional liquid details carried over from the duty point
    const liquid = parseLiquidDetails({ fluid_name: req.body.fluid_name, fluid_viscosity_cst: req.body.fluid_viscosity_cst });
    if ('error' in liquid) { res.status(400).json({ error: liquid.error }); return; }

    if (!project_id || !UUID_RE.test(project_id)) {
      res.status(400).json({ error: 'project_id must be a valid UUID' });
      return;
    }
    if (!pump_size_id || !UUID_RE.test(pump_size_id)) {
      res.status(400).json({ error: 'pump_size_id must be a valid UUID' });
      return;
    }

    // A new pump starts on the model's default impeller and volute combination.
    const size = await prisma.pumpSize.findUnique({ where: { id: pump_size_id }, select: { modelId: true } });
    let hydraulicId: string | null = null;
    if (size) {
      if (hydraulic_id != null) {
        try {
          await assertHydraulicChoice(hydraulic_id, size.modelId);
        } catch (err) {
          if (err instanceof ModelPartError) { res.status(err.status).json({ error: err.message }); return; }
          throw err;
        }
        hydraulicId = hydraulic_id;
      } else if (hydraulic_id === undefined) {
        hydraulicId = await defaultHydraulicId(size.modelId);
      }
    }

    const config = await prisma.pumpConfigurationRecord.create({
      data: {
        projectId: project_id,
        pumpSizeId: pump_size_id,
        hydraulicId,
        tagNumber: tag_number ?? null,
        service: service ?? null,
        dutyFlowM3h: duty_flow_m3h ?? 0,
        dutyHeadM: duty_head_m ?? 0,
        npshaM: npsha_m ?? 0,
        fluidSg: fluid_sg ?? 1.0,
        fluidTempC: fluid_temp_c ?? null,
        ...liquid.data,
        impellerTrimMm: impeller_trim_mm ?? null,
        speedRpm: speed_rpm ?? null,
        numStages: num_stages ?? 1,
      },
    });
    res.status(201).json(config);
  } catch (err) { next(err); }
});

// GET /api/configurations/lubrication-rules — Get lubrication constraint rules for given certifications
router.get('/lubrication-rules', async (req, res, next) => {
  try {
    const certs = req.query.certs
      ? (req.query.certs as string).split(',').map(s => s.trim()).filter(Boolean)
      : [];

    const rules = await prisma.configurationRule.findMany({
      where: { ruleType: 'lubrication_constraint' },
    });

    // Filter to rules matching the active certifications
    const applicable = rules.filter(rule => {
      const condition = rule.condition as { certification?: string };
      return !condition.certification || certs.includes(condition.certification);
    });

    // Compute intersection of all restrict_to sets
    let allowedTypes: string[] | null = null;
    for (const rule of applicable) {
      const action = rule.action as { restrict_to?: string[] };
      if (action.restrict_to) {
        if (allowedTypes === null) {
          allowedTypes = [...action.restrict_to];
        } else {
          allowedTypes = allowedTypes.filter(t => action.restrict_to!.includes(t));
        }
      }
    }

    res.json({
      rules: applicable,
      allowed_types: allowedTypes, // null means no restrictions
    });
  } catch (err) { next(err); }
});

// GET /api/configurations/:id — Full configuration detail
router.get('/:id', async (req, res, next) => {
  try {
    if (!UUID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid configuration ID' });
      return;
    }
    const config = await prisma.pumpConfigurationRecord.findUnique({
      where: { id: req.params.id },
      include: {
        pumpSize: {
          include: { model: { include: { family: true } } },
        },
        hydraulic: HYDRAULIC_INCLUDE,
        construction: CONSTRUCTION_INCLUDE,
        materialSelections: { include: { material: true, partNumber: { select: { id: true, partNumber: true } } } },
        propertyValues: { include: { propertyDef: true } },
        bearingLubrication: true,
        motor: true,
        drive: true,
        baseplate: true,
        project: true,
      },
    });
    if (!config) {
      res.status(404).json({ error: 'Configuration not found' });
      return;
    }
    res.json(config);
  } catch (err) { next(err); }
});

// PUT /api/configurations/:id — Partial update
router.put('/:id', async (req, res, next) => {
  try {
    if (!UUID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid configuration ID' });
      return;
    }

    const {
      tag_number, service, impeller_trim_mm, speed_rpm, num_stages,
      motor_option_id, baseplate_id, seal_type, seal_plan, coupling_type, seal_face_material, seal_elastomer,
      baseplate_frame_type, baseplate_material, baseplate_has_drip_rim,
      baseplate_has_drain, baseplate_grout_type, baseplate_domestic,
      lubrication_type, manufactured_in_us, hydraulic_id, construction_id,
      material_selections, lcc_inputs, data_sheet_format, system_curve, drive_option_id,
    } = req.body;

    const liquid = parseLiquidDetails(req.body ?? {});
    if ('error' in liquid) { res.status(400).json({ error: liquid.error }); return; }
    const data: any = { ...liquid.data };
    if (tag_number !== undefined) data.tagNumber = tag_number;
    if (service !== undefined) data.service = service;
    if (impeller_trim_mm !== undefined) data.impellerTrimMm = impeller_trim_mm;
    if (speed_rpm !== undefined) data.speedRpm = speed_rpm;
    if (num_stages !== undefined) data.numStages = num_stages;
    if (motor_option_id !== undefined) data.motorOptionId = motor_option_id;
    if (drive_option_id !== undefined) {
      if (drive_option_id !== null) {
        try {
          await assertDriveChoice(drive_option_id);
        } catch (err) {
          if (err instanceof ModelPartError) { res.status(err.status).json({ error: err.message }); return; }
          throw err;
        }
      }
      data.driveOptionId = drive_option_id;
    }
    if (baseplate_id !== undefined) data.baseplateId = baseplate_id;
    if (seal_type !== undefined) data.sealType = seal_type;
    if (seal_plan !== undefined) data.sealPlan = seal_plan;
    if (coupling_type !== undefined) data.couplingType = coupling_type;
    if (seal_face_material !== undefined) data.sealFaceMaterial = seal_face_material;
    if (seal_elastomer !== undefined) data.sealElastomer = seal_elastomer;
    if (baseplate_frame_type !== undefined) data.baseplateFrameType = baseplate_frame_type;
    if (baseplate_material !== undefined) data.baseplateMaterial = baseplate_material;
    if (baseplate_has_drip_rim !== undefined) data.baseplateHasDripRim = baseplate_has_drip_rim;
    if (baseplate_has_drain !== undefined) data.baseplateHasDrain = baseplate_has_drain;
    if (baseplate_grout_type !== undefined) data.baseplateGroutType = baseplate_grout_type;
    if (baseplate_domestic !== undefined) data.baseplateDomestic = baseplate_domestic;
    if (lubrication_type !== undefined) data.lubricationType = lubrication_type;
    if (manufactured_in_us !== undefined) data.manufacturedInUs = manufactured_in_us;
    if (hydraulic_id !== undefined) {
      if (hydraulic_id !== null) {
        const current = await prisma.pumpConfigurationRecord.findUnique({
          where: { id: req.params.id },
          select: { hydraulicId: true, pumpSize: { select: { modelId: true } } },
        });
        if (!current) {
          res.status(404).json({ error: 'Configuration not found' });
          return;
        }
        try {
          await assertHydraulicChoice(hydraulic_id, current.pumpSize.modelId, current.hydraulicId);
        } catch (err) {
          if (err instanceof ModelPartError) { res.status(err.status).json({ error: err.message }); return; }
          throw err;
        }
      }
      data.hydraulicId = hydraulic_id;
    }
    if (construction_id !== undefined) {
      if (construction_id !== null) {
        const current = await prisma.pumpConfigurationRecord.findUnique({
          where: { id: req.params.id },
          select: { pumpSize: { select: { modelId: true } } },
        });
        if (!current) {
          res.status(404).json({ error: 'Configuration not found' });
          return;
        }
        try {
          await assertConstructionChoice(construction_id, current.pumpSize.modelId);
        } catch (err) {
          if (err instanceof ModelPartError) { res.status(err.status).json({ error: err.message }); return; }
          throw err;
        }
      }
      data.constructionId = construction_id;
    }

    if (data_sheet_format !== undefined) {
      if (data_sheet_format !== null && !DATA_SHEET_FORMATS.some(f => f.code === data_sheet_format)) {
        res.status(400).json({ error: 'Unknown data sheet format' });
        return;
      }
      data.dataSheetFormat = data_sheet_format;
    }

    if (system_curve !== undefined) {
      if (system_curve === null) {
        data.systemCurve = Prisma.DbNull;
      } else {
        const parsed = parseSystemInputs(system_curve);
        if ('error' in parsed) { res.status(400).json({ error: parsed.error }); return; }
        data.systemCurve = parsed.inputs;
      }
    }

    if (lcc_inputs !== undefined) {
      if (lcc_inputs === null) {
        data.lccInputs = Prisma.DbNull;
      } else {
        const parsed = parseLccInputs(lcc_inputs);
        if ('error' in parsed) { res.status(400).json({ error: parsed.error }); return; }
        data.lccInputs = parsed.inputs;
      }
    }

    const config = await prisma.pumpConfigurationRecord.update({
      where: { id: req.params.id },
      data,
      include: {
        pumpSize: { include: { model: { include: { family: true } } } },
        hydraulic: HYDRAULIC_INCLUDE,
        construction: CONSTRUCTION_INCLUDE,
        materialSelections: { include: { material: true, partNumber: { select: { id: true, partNumber: true } } } },
        bearingLubrication: true,
        motor: true,
        drive: true,
        baseplate: true,
      },
    });

    // Handle material selections if provided
    if (Array.isArray(material_selections)) {
      for (const sel of material_selections) {
        await prisma.componentMaterialSelectionRecord.upsert({
          where: {
            configurationId_componentKey: {
              configurationId: config.id,
              componentKey: sel.component_key,
            },
          },
          update: {
            materialId: sel.material_id,
            partNumberId: sel.part_number_id !== undefined ? (sel.part_number_id || null) : undefined,
            coatingRequired: sel.coating_required ?? false,
            coatingSpec: sel.coating_spec ?? null,
            // undefined leaves the stored value untouched
            componentCost: sel.component_cost,
            isDomestic: sel.is_domestic,
          },
          create: {
            configurationId: config.id,
            componentKey: sel.component_key,
            materialId: sel.material_id,
            partNumberId: sel.part_number_id || null,
            coatingRequired: sel.coating_required ?? false,
            coatingSpec: sel.coating_spec ?? null,
            componentCost: sel.component_cost ?? null,
            isDomestic: sel.is_domestic ?? null,
          },
        });
      }

      // Re-fetch to include updated material selections
      const updated = await prisma.pumpConfigurationRecord.findUnique({
        where: { id: req.params.id },
        include: {
          pumpSize: { include: { model: { include: { family: true } } } },
          hydraulic: HYDRAULIC_INCLUDE,
        construction: CONSTRUCTION_INCLUDE,
        materialSelections: { include: { material: true, partNumber: { select: { id: true, partNumber: true } } } },
          bearingLubrication: true,
          motor: true,
          drive: true,
          baseplate: true,
        },
      });
      res.json(updated);
      return;
    }

    res.json(config);
  } catch (err) { next(err); }
});

// GET /api/configurations/:id/bom — Bill of materials generated from the configuration
router.get('/:id/bom', async (req, res, next) => {
  try {
    res.json(await getBom(req.params.id));
  } catch (err) {
    if (err instanceof ModelPartError) { res.status(err.status).json({ error: err.message }); return; }
    next(err);
  }
});

// GET /api/configurations/:id/price?bookId= — Price build-up from the active price book
router.get('/:id/price', async (req, res, next) => {
  try {
    const bookId = typeof req.query.bookId === 'string' ? req.query.bookId : undefined;
    const price = await priceConfiguration(req.params.id, bookId);
    res.json(seesCost(req.user?.role) ? price : withoutCost(price));
  } catch (err) {
    if (err instanceof ModelPartError) { res.status(err.status).json({ error: err.message }); return; }
    next(err);
  }
});

// --- Miscellaneous BOM items of a configured pump ---
// Every change answers with the fresh BOM, which carries the merged list.

const sendBomError = (err: unknown, res: import('express').Response, next: import('express').NextFunction) => {
  if (err instanceof ModelPartError) { res.status(err.status).json({ error: err.message }); return; }
  next(err);
};

// GET /api/configurations/:id/misc-items — Model defaults in use, pump lines, and defaults left off
router.get('/:id/misc-items', async (req, res, next) => {
  try {
    res.json(await getPumpMiscItems(req.params.id));
  } catch (err) { sendBomError(err, res, next); }
});

// POST /api/configurations/:id/misc-items — Add a line to this pump
router.post('/:id/misc-items', async (req, res, next) => {
  try {
    await createMiscItem({ configurationId: req.params.id }, req.body, seesCost(req.user?.role));
    res.status(201).json(await getBom(req.params.id));
  } catch (err) { sendBomError(err, res, next); }
});

// PUT /api/configurations/:id/misc-items/excluded — { ids } model defaults left off this pump
router.put('/:id/misc-items/excluded', async (req, res, next) => {
  try {
    await setExcludedMiscItems(req.params.id, req.body?.ids);
    res.json(await getBom(req.params.id));
  } catch (err) { sendBomError(err, res, next); }
});

// PUT /api/configurations/:id/misc-items/:itemId
router.put('/:id/misc-items/:itemId', async (req, res, next) => {
  try {
    await updateMiscItem({ configurationId: req.params.id }, req.params.itemId, req.body, seesCost(req.user?.role));
    res.json(await getBom(req.params.id));
  } catch (err) { sendBomError(err, res, next); }
});

// DELETE /api/configurations/:id/misc-items/:itemId
router.delete('/:id/misc-items/:itemId', async (req, res, next) => {
  try {
    await deleteMiscItem({ configurationId: req.params.id }, req.params.itemId);
    res.json(await getBom(req.params.id));
  } catch (err) { sendBomError(err, res, next); }
});

// POST /api/configurations/:id/validate — Run full validation
router.post('/:id/validate', async (req, res, next) => {
  try {
    if (!UUID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid configuration ID' });
      return;
    }

    const config = await prisma.pumpConfigurationRecord.findUnique({
      where: { id: req.params.id },
      include: {
        pumpSize: { include: { model: { include: { family: true } } } },
        hydraulic: true,
        motor: true,
        drive: true,
        materialSelections: true,
        project: true,
      },
    });

    if (!config) {
      res.status(404).json({ error: 'Configuration not found' });
      return;
    }

    const hiTypeCode = config.pumpSize.model.family.hiTypeCode;
    const projectCerts = (config.project.certifications as string[]) || [];
    const expandedCerts = await getMutualRequirements(projectCerts as CertificationCode[]);

    const selections = config.materialSelections.map(ms => ({
      component_key: ms.componentKey,
      material_id: ms.materialId,
      component_cost: ms.componentCost !== null ? Number(ms.componentCost) : null,
      is_domestic: ms.isDomestic,
    }));

    const messages = await validateMaterialSelection(selections, hiTypeCode, expandedCerts, {
      pump_size_id: config.pumpSizeId,
      num_stages: config.numStages,
      manufactured_in_us: config.manufacturedInUs,
      api610_material_class: config.project.api610MaterialClass,
    });

    const model = config.pumpSize.model;
    messages.push(...hydraulicMessages(
      config.hydraulic && {
        code: config.hydraulic.code,
        status: config.hydraulic.status,
        minTrimMm: config.hydraulic.minTrimMm === null ? null : Number(config.hydraulic.minTrimMm),
        maxTrimMm: config.hydraulic.maxTrimMm === null ? null : Number(config.hydraulic.maxTrimMm),
      },
      { minImpellerMm: Number(model.minImpellerMm), maxImpellerMm: Number(model.maxImpellerMm) },
      config.impellerTrimMm === null ? null : Number(config.impellerTrimMm),
    ));

    messages.push(...driveMessages(config.motor, config.drive));

    const summary = {
      hard_blocks: messages.filter(m => m.tier === 'hard_block').length,
      cert_blocks: messages.filter(m => m.tier === 'cert_block').length,
      warnings: messages.filter(m => m.tier === 'warning').length,
      advisories: messages.filter(m => m.tier === 'advisory').length,
    };

    let status: string;
    if (summary.hard_blocks > 0) status = 'invalid';
    else if (summary.cert_blocks > 0 || summary.warnings > 0) status = 'warning';
    else status = 'valid';

    // Persist validation result
    await prisma.pumpConfigurationRecord.update({
      where: { id: req.params.id },
      data: {
        validationStatus: status,
        validationMessages: messages as any,
      },
    });

    res.json({ status, messages, summary });
  } catch (err) { next(err); }
});

// POST /api/configurations/:id/duplicate — Copy a configuration within its project
router.post('/:id/duplicate', async (req, res, next) => {
  try {
    if (!UUID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid configuration ID' });
      return;
    }
    const source = await prisma.pumpConfigurationRecord.findUnique({
      where: { id: req.params.id },
      include: { materialSelections: true, propertyValues: true, bearingLubrication: true, miscItems: true },
    });
    if (!source) {
      res.status(404).json({ error: 'Configuration not found' });
      return;
    }

    const {
      id: _id, createdAt: _createdAt, updatedAt: _updatedAt,
      materialSelections, propertyValues, bearingLubrication, miscItems, ...fields
    } = source;
    // Mark the copy so two pumps do not silently share a tag (column is 50 characters).
    const tagNumber = source.tagNumber ? `${source.tagNumber.slice(0, 43)} (copy)` : null;

    const copy = await prisma.$transaction(async (tx) => {
      const created = await tx.pumpConfigurationRecord.create({
        data: { ...fields, tagNumber, validationMessages: fields.validationMessages ?? [], excludedMiscItemIds: fields.excludedMiscItemIds ?? [], lccInputs: fields.lccInputs ?? Prisma.DbNull, systemCurve: fields.systemCurve ?? Prisma.DbNull },
      });
      if (materialSelections.length > 0) {
        await tx.componentMaterialSelectionRecord.createMany({
          data: materialSelections.map(({ id: _msId, configurationId: _cfg, validationMessages, ...ms }) => ({
            ...ms, validationMessages: validationMessages ?? [], configurationId: created.id,
          })),
        });
      }
      if (propertyValues.length > 0) {
        await tx.componentPropertyValue.createMany({
          data: propertyValues.map(({ id: _pvId, configurationId: _cfg, createdAt: _c, ...pv }) => ({
            ...pv, configurationId: created.id,
          })),
        });
      }
      if (miscItems.length > 0) {
        await tx.miscItem.createMany({
          data: miscItems.map(({ id: _miId, configurationId: _cfg, createdAt: _c, updatedAt: _u, ...mi }) => ({
            ...mi, configurationId: created.id,
          })),
        });
      }
      if (bearingLubrication.length > 0) {
        await tx.configurationBearingLubrication.createMany({
          data: bearingLubrication.map(({ id: _blId, configurationId: _cfg, ...bl }) => ({
            ...bl, configurationId: created.id,
          })),
        });
      }
      return created;
    });
    res.status(201).json({ id: copy.id });
  } catch (err) { next(err); }
});

// DELETE /api/configurations/:id — Delete configuration
router.delete('/:id', async (req, res, next) => {
  try {
    if (!UUID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid configuration ID' });
      return;
    }
    // Cascade: delete material selections first
    await prisma.componentMaterialSelectionRecord.deleteMany({
      where: { configurationId: req.params.id },
    });
    await prisma.pumpConfigurationRecord.delete({
      where: { id: req.params.id },
    });
    res.status(204).send();
  } catch (err) { next(err); }
});

// PUT /api/configurations/:id/properties — Set property values for a configuration
router.put('/:id/properties', async (req, res, next) => {
  try {
    if (!UUID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid configuration ID' });
      return;
    }

    const { values } = req.body;
    if (!Array.isArray(values)) {
      res.status(400).json({ error: 'values array is required' });
      return;
    }

    for (const val of values) {
      if (!val.propertyDefId || !val.componentKey) continue;

      await prisma.componentPropertyValue.upsert({
        where: {
          configurationId_propertyDefId_componentKey: {
            configurationId: req.params.id,
            propertyDefId: val.propertyDefId,
            componentKey: val.componentKey,
          },
        },
        update: {
          valueNumber: val.valueNumber !== undefined ? val.valueNumber : null,
          valueText: val.valueText !== undefined ? val.valueText : null,
        },
        create: {
          configurationId: req.params.id,
          propertyDefId: val.propertyDefId,
          componentKey: val.componentKey,
          valueNumber: val.valueNumber ?? null,
          valueText: val.valueText ?? null,
        },
      });
    }

    const updated = await prisma.componentPropertyValue.findMany({
      where: { configurationId: req.params.id },
      include: { propertyDef: true },
    });
    res.json(updated);
  } catch (err) { next(err); }
});

// PUT /api/configurations/:id/bearing-lubrication — Set per-bearing-group lubrication (VS types)
router.put('/:id/bearing-lubrication', async (req, res, next) => {
  try {
    if (!UUID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid configuration ID' });
      return;
    }

    const { groups } = req.body;
    if (!Array.isArray(groups)) {
      res.status(400).json({ error: 'groups array is required' });
      return;
    }

    for (const g of groups) {
      if (!g.bearing_group || !g.lubrication_type) continue;

      await prisma.configurationBearingLubrication.upsert({
        where: {
          configurationId_bearingGroup: {
            configurationId: req.params.id,
            bearingGroup: g.bearing_group,
          },
        },
        update: { lubricationType: g.lubrication_type },
        create: {
          configurationId: req.params.id,
          bearingGroup: g.bearing_group,
          lubricationType: g.lubrication_type,
        },
      });
    }

    const updated = await prisma.configurationBearingLubrication.findMany({
      where: { configurationId: req.params.id },
    });
    res.json(updated);
  } catch (err) { next(err); }
});

export default router;
