import { Router } from 'express';
import { PrismaClient } from '@prisma/client';

import { isApi610MaterialClass } from '../services/complianceRules.js';
import { duplicateProject } from '../services/duplicateJob.js';
import { ModelPartError } from '../services/modelParts.js';

const router: Router = Router();
const prisma = new PrismaClient();

// GET /api/projects — List all projects
router.get('/', async (_req, res, next) => {
  try {
    const projects = await prisma.project.findMany({
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { configurations: true } } },
    });
    res.json(projects);
  } catch (err) { next(err); }
});

// POST /api/projects — Create a project
router.post('/', async (req, res, next) => {
  try {
    const { name, description, certifications, cmtr_level, default_units, api610_material_class } = req.body;
    if (!name || typeof name !== 'string') {
      res.status(400).json({ error: 'name is required' });
      return;
    }
    if (api610_material_class != null && !isApi610MaterialClass(api610_material_class)) {
      res.status(400).json({ error: `Invalid API 610 material class: ${api610_material_class}` });
      return;
    }
    const project = await prisma.project.create({
      data: {
        name,
        description: description ?? null,
        certifications: certifications ?? [],
        cmtrLevel: cmtr_level ?? 'none',
        defaultUnits: default_units ?? 'metric',
        api610MaterialClass: api610_material_class ?? null,
      },
    });
    res.status(201).json(project);
  } catch (err) { next(err); }
});

// GET /api/projects/:id — Get project with configuration summaries
router.get('/:id', async (req, res, next) => {
  try {
    const project = await prisma.project.findUnique({
      where: { id: req.params.id },
      include: {
        configurations: {
          select: {
            id: true,
            tagNumber: true,
            service: true,
            validationStatus: true,
            dutyFlowM3h: true,
            dutyHeadM: true,
            impellerTrimMm: true,
            speedRpm: true,
            updatedAt: true,
            motor: { select: { modelNumber: true, powerKw: true } },
            pumpSize: {
              select: { sizeDesignation: true, model: { select: { modelCode: true, family: { select: { hiTypeCode: true } } } } },
            },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    res.json(project);
  } catch (err) { next(err); }
});

// PUT /api/projects/:id — Update project
router.put('/:id', async (req, res, next) => {
  try {
    const { name, description, certifications, cmtr_level, default_units, api610_material_class } = req.body;
    const data: any = {};
    if (name !== undefined) data.name = name;
    if (description !== undefined) data.description = description;
    if (certifications !== undefined) data.certifications = certifications;
    if (cmtr_level !== undefined) data.cmtrLevel = cmtr_level;
    if (default_units !== undefined) data.defaultUnits = default_units;
    if (api610_material_class !== undefined) {
      if (api610_material_class !== null && !isApi610MaterialClass(api610_material_class)) {
        res.status(400).json({ error: `Invalid API 610 material class: ${api610_material_class}` });
        return;
      }
      data.api610MaterialClass = api610_material_class;
    }

    const project = await prisma.project.update({
      where: { id: req.params.id },
      data,
    });
    res.json(project);
  } catch (err) { next(err); }
});

// POST /api/projects/:id/duplicate — Copy the job: pumps with everything chosen on them,
// and quotes as new drafts unless include_quotes is false. Body: { name?, include_quotes? }
router.post('/:id/duplicate', async (req, res, next) => {
  try {
    res.status(201).json(await duplicateProject(req.params.id, req.body));
  } catch (err) {
    if (err instanceof ModelPartError) { res.status(err.status).json({ error: err.message }); return; }
    next(err);
  }
});

// GET /api/projects/:id/configurations — List configurations in a project
router.get('/:id/configurations', async (req, res, next) => {
  try {
    const configs = await prisma.pumpConfigurationRecord.findMany({
      where: { projectId: req.params.id },
      include: {
        pumpSize: {
          include: { model: { include: { family: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json(configs);
  } catch (err) { next(err); }
});

export default router;
