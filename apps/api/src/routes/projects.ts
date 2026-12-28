import { Router } from 'express';
import { prisma } from '../lib/prisma.js';

import { isApi610MaterialClass } from '../services/complianceRules.js';
import { duplicateProject } from '../services/duplicateJob.js';
import { deleteProject, issuedQuoteNumbers } from '../services/projectLifecycle.js';
import { ModelPartError } from '../services/modelParts.js';

const router: Router = Router();

/** Why the project fields sent cannot be saved, or null. Only fields present are checked. */
export function projectFieldsProblem(b: Record<string, unknown>, creating: boolean): string | null {
  if (creating || b.name !== undefined) {
    if (typeof b.name !== 'string' || !b.name.trim()) return 'Enter a project name';
  }
  if (b.description != null && typeof b.description !== 'string') return 'The description must be text';
  if (b.certifications != null && (!Array.isArray(b.certifications) || !b.certifications.every(c => typeof c === 'string'))) {
    return 'Certifications must be a list of certification codes';
  }
  for (const key of ['cmtr_level', 'default_units'] as const) {
    if (b[key] != null && typeof b[key] !== 'string') return `${key} must be text`;
  }
  if (b.archived !== undefined && typeof b.archived !== 'boolean') return 'archived must be true or false';
  return null;
}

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
    const { name, description, certifications, cmtr_level, default_units, api610_material_class } = req.body ?? {};
    const problem = projectFieldsProblem(req.body ?? {}, true);
    if (problem) { res.status(400).json({ error: problem }); return; }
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
    // Quotes that went out keep the project from being deleted; the page offers to archive it instead
    res.json({ ...project, issuedQuotes: await issuedQuoteNumbers(project.id) });
  } catch (err) { next(err); }
});

// PUT /api/projects/:id — Update project; archived true or false archives or restores it
router.put('/:id', async (req, res, next) => {
  try {
    const { name, description, certifications, cmtr_level, default_units, api610_material_class } = req.body ?? {};
    const problem = projectFieldsProblem(req.body ?? {}, false);
    if (problem) { res.status(400).json({ error: problem }); return; }
    const data: any = {};
    if (name !== undefined) data.name = name;
    if (description !== undefined) data.description = description;
    if (certifications !== undefined) data.certifications = certifications ?? [];
    if (cmtr_level != null) data.cmtrLevel = cmtr_level;
    if (default_units != null) data.defaultUnits = default_units;
    if (api610_material_class !== undefined) {
      if (api610_material_class !== null && !isApi610MaterialClass(api610_material_class)) {
        res.status(400).json({ error: `Invalid API 610 material class: ${api610_material_class}` });
        return;
      }
      data.api610MaterialClass = api610_material_class;
    }
    if (req.body?.archived !== undefined) data.archivedAt = req.body.archived ? new Date() : null;

    const project = await prisma.project.update({
      where: { id: req.params.id },
      data,
    });
    res.json(project);
  } catch (err) { next(err); }
});

// DELETE /api/projects/:id — Delete a project with its pumps and draft quotes; 409 once a quote was issued
router.delete('/:id', async (req, res, next) => {
  try {
    await deleteProject(req.params.id);
    res.status(204).send();
  } catch (err) { next(err); }
});

// POST /api/projects/:id/duplicate — Copy the job: its pumps with everything chosen on them, checked
// afresh. Quotes and approvals stay with the original. Body: { name? }, default "<name> (copy)"
router.post('/:id/duplicate', async (req, res, next) => {
  try {
    res.status(201).json(await duplicateProject(req.params.id, req.body, req.user?.name ?? null));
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
