import { Router } from 'express';
import { PrismaClient } from '@prisma/client';

const router: Router = Router();
const prisma = new PrismaClient();

/** One search hit. `path` is the page in the web app; `state` is router state for pages that open on a tab. */
interface Hit {
  kind: 'project' | 'pump' | 'model' | 'size' | 'part' | 'material' | 'impeller' | 'casing' | 'quote' | 'test';
  id: string;
  title: string;
  detail: string;
  path: string;
  state?: Record<string, string>;
}

const PER_GROUP = 6;
const has = (q: string) => ({ contains: q, mode: 'insensitive' as const });
const join = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(' · ');

// GET /api/search?q= — one box for projects, configured pumps, models, sizes,
// part and pattern numbers, materials and hydraulic geometry.
router.get('/', async (req, res, next) => {
  try {
    const q = String(req.query.q ?? '').trim().slice(0, 80);
    if (q.length < 2) { res.json({ query: q, hits: [] }); return; }

    const [projects, configs, models, sizes, parts, catalogNumbers, materials, impellers, volutes, quotes, tests] = await Promise.all([
      prisma.project.findMany({
        where: { OR: [{ name: has(q) }, { description: has(q) }] },
        orderBy: { createdAt: 'desc' }, take: PER_GROUP,
      }),
      prisma.pumpConfigurationRecord.findMany({
        where: { OR: [{ tagNumber: has(q) }, { service: has(q) }] },
        include: { project: true, pumpSize: { include: { model: true } } },
        orderBy: { updatedAt: 'desc' }, take: PER_GROUP,
      }),
      prisma.pumpModel.findMany({
        where: { OR: [{ modelCode: has(q) }, { frameSize: has(q) }, { family: { name: has(q) } }] },
        include: { family: true }, orderBy: { modelCode: 'asc' }, take: PER_GROUP,
      }),
      prisma.pumpSize.findMany({
        where: { sizeDesignation: has(q) },
        include: { model: { include: { family: true } } }, orderBy: { sizeDesignation: 'asc' }, take: PER_GROUP,
      }),
      prisma.part.findMany({
        where: { OR: [{ generatedNumber: has(q) }, { externalNumber: has(q) }, { patternNumber: has(q) }] },
        include: { material: true, modelPart: { include: { model: true, componentDef: true } } },
        orderBy: { generatedNumber: 'asc' }, take: PER_GROUP,
      }),
      prisma.componentPartNumber.findMany({
        where: { partNumber: has(q) },
        include: { componentDef: true, model: true }, orderBy: { partNumber: 'asc' }, take: PER_GROUP,
      }),
      prisma.material.findMany({
        where: { OR: [{ materialCode: has(q) }, { commonName: has(q) }, { specification: has(q) }, { unsNumber: has(q) }] },
        orderBy: { materialCode: 'asc' }, take: PER_GROUP,
      }),
      prisma.impellerGeometry.findMany({
        where: { OR: [{ patternNumber: has(q) }, { partNumber: has(q) }] },
        orderBy: { createdAt: 'desc' }, take: PER_GROUP,
      }),
      prisma.voluteGeometry.findMany({
        where: { OR: [{ patternNumber: has(q) }, { partNumber: has(q) }] },
        orderBy: { createdAt: 'desc' }, take: PER_GROUP,
      }),
      prisma.quote.findMany({
        where: { OR: [{ number: has(q) }, { customerName: has(q) }, { customerRef: has(q) }] },
        include: { project: true }, orderBy: { number: 'desc' }, take: PER_GROUP,
      }),
      prisma.pumpTest.findMany({
        where: { serialNumber: has(q) },
        include: { configuration: { include: { project: true, pumpSize: { include: { model: true } } } } },
        orderBy: { createdAt: 'desc' }, take: PER_GROUP,
      }),
    ]);

    const hits: Hit[] = [
      ...quotes.map((x): Hit => ({
        kind: 'quote', id: x.id, title: x.number,
        detail: join(x.customerName, x.project.name, x.status),
        path: `/quotes/${x.id}`,
      })),
      ...projects.map((p): Hit => ({
        kind: 'project', id: p.id, title: p.name, detail: p.description ?? 'Project', path: `/projects/${p.id}`,
      })),
      ...configs.map((c): Hit => ({
        kind: 'pump', id: c.id,
        title: c.tagNumber || c.service || c.pumpSize.sizeDesignation,
        detail: join(c.tagNumber && c.service, c.pumpSize.model.modelCode, c.pumpSize.sizeDesignation, c.project.name),
        path: `/projects/${c.projectId}/configure/${c.id}`,
      })),
      ...tests.map((t): Hit => ({
        kind: 'test', id: t.id, title: t.serialNumber ?? 'Pump test',
        detail: join('Test results', t.configuration.tagNumber, t.configuration.pumpSize.model.modelCode, t.configuration.project.name),
        path: `/projects/${t.configuration.projectId}/configure/${t.configurationId}/test?test=${t.id}`,
      })),
      ...models.map((m): Hit => ({
        kind: 'model', id: m.id, title: m.modelCode,
        detail: join(m.family.name, m.family.hiTypeCode, m.frameSize && `frame ${m.frameSize}`),
        path: `/catalog/models/${m.id}`,
      })),
      ...sizes.map((s): Hit => ({
        kind: 'size', id: s.id, title: s.sizeDesignation,
        detail: join(s.model.modelCode, s.model.family.hiTypeCode, `${s.speedRpm} rpm`),
        path: '/catalog', state: { tab: 'Pumps', size: s.id },
      })),
      ...parts.map((p): Hit => ({
        kind: 'part', id: p.id, title: p.externalNumber || p.generatedNumber,
        detail: join(
          p.modelPart.componentDef.displayName, p.material.materialCode, p.modelPart.model.modelCode,
          p.patternNumber && `pattern ${p.patternNumber}`, p.externalNumber && p.generatedNumber,
        ),
        path: `/catalog/models/${p.modelPart.modelId}`,
      })),
      ...catalogNumbers.map((p): Hit => ({
        kind: 'part', id: p.id, title: p.partNumber,
        detail: join(p.componentDef.displayName, p.componentDef.hiTypeCode, p.model?.modelCode),
        path: '/catalog', state: { tab: 'Components', open: p.componentDefId },
      })),
      ...materials.map((m): Hit => ({
        kind: 'material', id: m.id, title: m.materialCode,
        detail: join(m.commonName, m.specification, m.unsNumber),
        path: '/catalog', state: { tab: 'Materials', search: m.materialCode },
      })),
      ...impellers.map((g): Hit => ({
        kind: 'impeller', id: g.id, title: g.patternNumber || g.partNumber || 'Impeller',
        detail: join('Impeller', g.patternNumber && g.partNumber, g.revision && `rev ${g.revision}`),
        path: `/geometry/impellers/${g.id}`,
      })),
      ...volutes.map((g): Hit => ({
        kind: 'casing', id: g.id, title: g.patternNumber || g.partNumber || 'Casing',
        detail: join(g.componentKind === 'diffuser' ? 'Diffuser' : 'Volute casing', g.patternNumber && g.partNumber, g.voluteType),
        path: `/geometry/volutes/${g.id}`,
      })),
    ];
    res.json({ query: q, hits });
  } catch (err) { next(err); }
});

export default router;
