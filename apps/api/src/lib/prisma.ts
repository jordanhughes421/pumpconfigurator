import { AsyncLocalStorage } from 'node:async_hooks';
import { Prisma, PrismaClient } from '@prisma/client';

// The database client of the API, and the wall between companies.
//
// Every company table has a company_id and row level security: the database shows and
// changes only rows of the company named by the setting app.company_id, whatever the query
// asks for. `prisma` sends that setting with every statement, taken from `runInCompany`,
// which requireAuth wraps around each request. Code therefore never filters by company, and
// a query outside a company fails instead of reading everybody's rows.

/** The company the data belonged to before accounts existed. Its admins also run the site. */
export const MAIN_COMPANY = 'main';
/** The sample catalog a new company starts with a copy of. */
export const TEMPLATE_COMPANY = 'template';

/** Tables that are about accounts or the site itself and carry no row level security. */
const SHARED_MODELS = new Set<string>(['Company', 'AppUser', 'AppSession', 'AppInvite', 'AppEmailLink', 'ErrorGroup', 'MonitoringSettings']);

const context = new AsyncLocalStorage<string>();

/** Run `fn`, and everything it starts, on the data of one company. */
export function runInCompany<T>(companyId: string, fn: () => T): T {
  if (!companyId) throw new Error('runInCompany needs a company');
  return context.run(companyId, fn);
}

/** The company of the current request. Throws outside one. */
export function currentCompanyId(): string {
  const id = context.getStore();
  if (!id) throw new Error('This query needs a company, and none is set. Wrap it in runInCompany.');
  return id;
}

/**
 * Every PrismaClient opens its own connection pool, so there is one for the whole API.
 * Used directly only for work that is not one company's: sign-up, a customer link's lookup.
 */
export const systemPrisma = new PrismaClient();

/**
 * Row level security does not apply to superusers and table owners, and the API connects as
 * one of them, so each company statement takes on the role <database>_app. Where that role
 * could not be created, the migration forced the rules on the owner and no role is needed.
 * When neither holds the companies would not be separated, and every query is refused.
 */
let roleLookup: Promise<string> | null = null;
function companyRole(): Promise<string> {
  roleLookup ??= findCompanyRole().catch(err => { roleLookup = null; throw err; });
  return roleLookup;
}
async function findCompanyRole(): Promise<string> {
  const [r] = await systemPrisma.$queryRaw<{ app_role: string; usable: boolean; bypasses: boolean; forced: boolean }[]>`
    SELECT a.name AS app_role,
      COALESCE((SELECT pg_has_role(current_user, oid, 'SET') AND NOT rolsuper AND NOT rolbypassrls FROM pg_roles WHERE rolname = a.name), false) AS usable,
      (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) AS bypasses,
      (SELECT COALESCE(bool_and(c.relrowsecurity AND c.relforcerowsecurity), false) FROM pg_class c
        JOIN information_schema.columns i ON i.table_schema = current_schema() AND i.table_name = c.relname AND i.column_name = 'company_id'
        WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind = 'r' AND c.relname NOT IN ('app_user', 'app_invite')) AS forced
    FROM (SELECT left(current_database(), 59) || '_app' AS name) a`;
  if (r.usable) return r.app_role;
  if (r.forced && !r.bypasses) return 'none';
  throw new Error('The database does not keep companies apart for this database user. Run the migrations, or see "Company data" in docs/DEPLOYMENT.md.');
}

/** Sets the company and role until the end of the transaction. */
const enter = (db: Pick<PrismaClient, '$queryRaw'>, companyId: string, role: string) =>
  db.$queryRaw`SELECT set_config('app.company_id', ${companyId}, true), set_config('role', ${role}, true)`;

const scoped = systemPrisma.$extends({
  query: {
    async $allOperations({ model, args, query, ...rest }) {
      if (model && SHARED_MODELS.has(model)) return query(args);
      // Already inside a transaction that entered the company (see $transaction below)
      if ((rest as { __internalParams?: { transaction?: unknown } }).__internalParams?.transaction) return query(args);
      const company = currentCompanyId();
      const role = await companyRole();
      const [, result] = await systemPrisma.$transaction([enter(systemPrisma, company, role), query(args) as Prisma.PrismaPromise<unknown>]);
      return result;
    },
  },
}) as unknown as PrismaClient;

/** Both forms of $transaction, with the company entered first. */
async function companyTransaction(work: Prisma.PrismaPromise<unknown>[] | ((tx: Prisma.TransactionClient) => Promise<unknown>), options?: object): Promise<unknown> {
  const company = currentCompanyId();
  const role = await companyRole();
  if (typeof work === 'function') {
    return systemPrisma.$transaction(async tx => {
      await enter(tx as PrismaClient, company, role);
      return work(tx);
    }, options);
  }
  const results = await scoped.$transaction([enter(scoped, company, role) as Prisma.PrismaPromise<unknown>, ...work], options);
  return results.slice(1);
}

/** The client for all company data. Works only inside `runInCompany`. */
export const prisma = new Proxy(scoped, {
  get: (target, key) => (key === '$transaction' ? companyTransaction : Reflect.get(target, key)),
});
