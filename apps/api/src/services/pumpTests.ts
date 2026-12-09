// Shop performance tests of built pumps, kept with the pump in its project.
// The rules (speed correction, acceptance grades, verdict) are pure and in the
// shared package (pumpTest.ts, tested in pumpTest.test.ts); this is data access.

import { Prisma, PrismaClient, type PumpTest } from '@prisma/client';
import { evaluatePumpTest, parsePumpTest, type GuaranteeAlso, type PumpTestGuarantee, type PumpTestPoint } from '@magnum-opus/shared';
import { ModelPartError } from './modelParts.js';

const prisma = new PrismaClient();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A saved test as the web app reads it, with the verdict worked out from what is stored. */
export function toApi(t: PumpTest) {
  const data = {
    grade: t.grade, also: t.also as GuaranteeAlso, rated_speed_rpm: Number(t.ratedSpeedRpm),
    guarantee: t.guarantee as unknown as PumpTestGuarantee, points: t.points as unknown as PumpTestPoint[],
  };
  const result = evaluatePumpTest(data);
  return {
    id: t.id, configuration_id: t.configurationId,
    serial_number: t.serialNumber, test_date: t.testDate ? t.testDate.toISOString().slice(0, 10) : null,
    tested_by: t.testedBy, notes: t.notes, ...data,
    pass: result.pass, passing_grades: result.passing_grades,
    created_at: t.createdAt, updated_at: t.updatedAt,
  };
}

function fields(body: unknown) {
  const parsed = parsePumpTest(body);
  if ('error' in parsed) throw new ModelPartError(400, parsed.error);
  const t = parsed.test;
  return {
    serialNumber: t.serial_number, testDate: t.test_date ? new Date(`${t.test_date}T00:00:00Z`) : null,
    testedBy: t.tested_by, notes: t.notes, grade: t.grade, also: t.also, ratedSpeedRpm: t.rated_speed_rpm,
    guarantee: t.guarantee as unknown as Prisma.InputJsonValue, points: t.points as unknown as Prisma.InputJsonValue,
  };
}

async function assertPump(configId: string) {
  if (!UUID.test(configId)) throw new ModelPartError(400, 'Invalid configuration ID');
  const found = await prisma.pumpConfigurationRecord.findUnique({ where: { id: configId }, select: { id: true } });
  if (!found) throw new ModelPartError(404, 'Configuration not found');
}

/** The tests of one pump, newest test date first. */
export async function listPumpTests(configId: string) {
  await assertPump(configId);
  const rows = await prisma.pumpTest.findMany({
    where: { configurationId: configId },
    orderBy: [{ testDate: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
  });
  return rows.map(toApi);
}

export async function createPumpTest(configId: string, body: unknown) {
  await assertPump(configId);
  return toApi(await prisma.pumpTest.create({ data: { configurationId: configId, ...fields(body) } }));
}

async function loadTest(configId: string, testId: string) {
  if (!UUID.test(configId) || !UUID.test(testId)) throw new ModelPartError(400, 'Invalid test ID');
  const t = await prisma.pumpTest.findFirst({ where: { id: testId, configurationId: configId } });
  if (!t) throw new ModelPartError(404, 'Test not found');
  return t;
}

export async function updatePumpTest(configId: string, testId: string, body: unknown) {
  await loadTest(configId, testId);
  return toApi(await prisma.pumpTest.update({ where: { id: testId }, data: fields(body) }));
}

export async function deletePumpTest(configId: string, testId: string) {
  await loadTest(configId, testId);
  await prisma.pumpTest.delete({ where: { id: testId } });
}
