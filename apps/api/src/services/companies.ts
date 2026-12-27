// Company accounts. Each company that signs up gets its own copy of the sample catalog and
// from then on its own pumps, parts, prices, projects and quotes. The separation itself is
// row level security in the database, see lib/prisma.ts.

import { Prisma } from '@prisma/client';
import { MAIN_COMPANY, TEMPLATE_COMPANY, systemPrisma } from '../lib/prisma.js';
import { ModelPartError } from './modelParts.js';

// --- Pure rules --------------------------------------------------------------

/** Put tables so that each comes after the ones it refers to. A table may refer to itself. */
export function copyOrder(tables: string[], refs: { from: string; to: string }[]): string[] {
  const done = new Set<string>();
  const out: string[] = [];
  while (out.length < tables.length) {
    const ready = tables.filter(t => !done.has(t) && refs.every(r => r.from !== t || r.to === t || done.has(r.to) || !tables.includes(r.to)));
    if (ready.length === 0) throw new Error(`These tables refer to each other in a circle: ${tables.filter(t => !done.has(t)).join(', ')}`);
    for (const t of ready) { done.add(t); out.push(t); }
  }
  return out;
}

const quoted = (name: string) => `"${name.replace(/"/g, '""')}"`;

/**
 * The statement that copies one table's rows from company $1 to company $2. Every id becomes
 * a new one worked out from the target company and the old id, so references between the
 * copied rows stay right without a list of old and new ids.
 */
export function copyStatement(table: string, columns: string[], idColumns: ReadonlySet<string>): string {
  const values = columns.map(c => {
    if (c === 'company_id') return '$2';
    return idColumns.has(c) ? `md5($2 || ${quoted(c)})::uuid::text` : quoted(c);
  });
  return `INSERT INTO ${quoted(table)} (${columns.map(quoted).join(', ')}) SELECT ${values.join(', ')} FROM ${quoted(table)} WHERE company_id = $1`;
}

/** Ids that point at another row without a foreign key in the database. */
const LOOSE_IDS: Record<string, string[]> = {
  component_material_option: ['model_id'],
  configuration_rule: ['family_id'],
};

// --- Data access -------------------------------------------------------------

/** The company tables with their columns, and the foreign keys between tables. */
async function companyTables(tx: Prisma.TransactionClient) {
  const columns = await tx.$queryRaw<{ t: string; c: string }[]>`
    SELECT i.table_name::text AS t, i.column_name::text AS c FROM information_schema.columns i
    WHERE i.table_schema = current_schema() AND i.table_name NOT IN ('app_user', 'app_invite') AND EXISTS (
      SELECT 1 FROM information_schema.columns k WHERE k.table_schema = i.table_schema AND k.table_name = i.table_name AND k.column_name = 'company_id')
    ORDER BY i.table_name, i.ordinal_position`;
  const refs = await tx.$queryRaw<{ from: string; to: string; col: string }[]>`
    SELECT f.relname::text AS "from", t.relname::text AS "to", a.attname::text AS col
    FROM pg_constraint k
    JOIN pg_class f ON f.oid = k.conrelid JOIN pg_class t ON t.oid = k.confrelid
    JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = ANY(k.conkey)
    WHERE k.contype = 'f' AND k.connamespace = current_schema()::regnamespace`;

  const byTable = new Map<string, string[]>();
  for (const { t, c } of columns) byTable.set(t, [...(byTable.get(t) ?? []), c]);
  return { byTable, refs };
}

/** Copy the sample catalog into a new company, inside the caller's transaction. */
export async function copySampleCatalog(tx: Prisma.TransactionClient, companyId: string) {
  // This one job reads one company and writes another; the setting ends with the transaction
  await tx.$queryRaw`SELECT set_config('app.all_companies', 'on', true)`;

  const { byTable, refs } = await companyTables(tx);
  let copied = 0;
  for (const table of copyOrder([...byTable.keys()], refs)) {
    const ids = new Set(['id', ...refs.filter(r => r.from === table).map(r => r.col), ...(LOOSE_IDS[table] ?? [])]);
    copied += await tx.$executeRawUnsafe(copyStatement(table, byTable.get(table)!, ids), TEMPLATE_COMPANY, companyId);
  }
  if (copied === 0) throw notReady();
  await tx.$queryRaw`SELECT set_config('app.all_companies', '', true)`;
}
const notReady = () => new ModelPartError(503, 'New accounts are not ready yet: the sample catalog is still being loaded. Try again in a few minutes.');

/** Remove a company with everything it has. No screen does this; the checks clean up with it. */
export async function deleteCompany(tx: Prisma.TransactionClient, companyId: string) {
  if (companyId === MAIN_COMPANY || companyId === TEMPLATE_COMPANY) throw new Error('This company cannot be removed');
  await tx.$queryRaw`SELECT set_config('app.all_companies', 'on', true)`;
  const { byTable, refs } = await companyTables(tx);
  for (const table of copyOrder([...byTable.keys()], refs).reverse()) {
    await tx.$executeRawUnsafe(`DELETE FROM ${quoted(table)} WHERE company_id = $1`, companyId);
  }
  await tx.appUser.deleteMany({ where: { companyId } });
  await tx.company.delete({ where: { id: companyId } });
}

/** Which company a customer link belongs to, or null when the link is unknown. */
export async function companyOfShareToken(token: string): Promise<string | null> {
  const [, rows] = await systemPrisma.$transaction([
    systemPrisma.$queryRaw`SELECT set_config('app.all_companies', 'on', true)`,
    systemPrisma.$queryRaw<{ company_id: string }[]>`SELECT company_id FROM quote_share WHERE token = ${token}`,
  ]);
  return rows[0]?.company_id ?? null;
}
