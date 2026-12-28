import { currentCompanyId, prisma } from '../lib/prisma.js';

// Two people edit the same record. A save may carry `based_on`: the value each field had on
// the screen it was typed on. A field someone else changed since then is not overwritten:
// the save is refused. Changes to different fields of one record do not get in each other's way.

type Fields = Record<string, unknown>;

const camel = (key: string) => key.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

/** One spelling for values that mean the same: 7850, "7850.00"; null, ""; the order of a list of codes; object key order. */
function canonical(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) {
    const items = value.map(canonical);
    return items.every(i => typeof i === 'string' || typeof i === 'number') ? [...items].map(String).sort() : items;
  }
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value as Fields).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, canonical(v)]));
  }
  // Strings, numbers and database decimals
  const text = String(value).trim();
  if (text === '') return null;
  return Number.isFinite(Number(text)) ? Number(text) : text;
}
export const sameValue = (a: unknown, b: unknown) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

/** Lists saved entry by entry: the field that names an entry, and the one that is compared. */
const ENTRY_LISTS: Record<string, { id: string; value: string }> = {
  material_selections: { id: 'component_key', value: 'material_id' },
};
const read = (record: Fields, key: string) => (camel(key) in record ? record[camel(key)] : record[key]);

/**
 * Check a save against the record as it is now. `conflicts` names the fields someone else
 * changed to something other than what is being saved. A field that was sent along unchanged
 * keeps the other person's value: `body` is what may be saved.
 */
export function reconcile(body: Fields, basedOn: Fields, current: Fields): { body: Fields; conflicts: string[] } {
  const next: Fields = { ...body };
  const conflicts: string[] = [];
  /** 'save' | 'keep' the other person's value | 'conflict' */
  const judge = (sent: unknown, base: unknown, now: unknown) =>
    sameValue(base, now) || sameValue(sent, now) ? 'save' : sameValue(sent, base) ? 'keep' : 'conflict';

  for (const [key, base] of Object.entries(basedOn)) {
    if (!(key in body) || !(key in current || camel(key) in current)) continue;
    const now = read(current, key);
    const list = ENTRY_LISTS[key];
    if (list) {
      if (![body[key], base, now].every(Array.isArray)) continue;
      const valueIn = (entries: unknown, id: unknown) => {
        const entry = (entries as Fields[]).find(e => read(e, list.id) === id);
        return entry ? read(entry, list.value) : null;
      };
      next[key] = (body[key] as Fields[]).filter(entry => {
        const id = entry[list.id];
        const verdict = judge(entry[list.value], valueIn(base, id), valueIn(now, id));
        if (verdict === 'conflict') conflicts.push(String(id));
        return verdict === 'save';
      });
      continue;
    }
    const verdict = judge(body[key], base, now);
    if (verdict === 'conflict') conflicts.push(key);
    // The stored value in the form it would arrive in as JSON
    if (verdict === 'keep') next[key] = typeof body[key] === 'number' && now !== null ? Number(now) : JSON.parse(JSON.stringify(now ?? null));
  }
  return { body: next, conflicts };
}

const FIELD_NAMES: Record<string, string> = {
  tag_number: 'the tag', duty_flow_m3h: 'the duty flow', duty_head_m: 'the duty head', npsha_m: 'the NPSH available', impeller_trim_mm: 'the impeller trim', speed_rpm: 'the speed', num_stages: 'the number of stages',
  motor_option_id: 'the motor', drive_option_id: 'the drive', baseplate_id: 'the baseplate', hydraulic_id: 'the impeller and volute',
  construction_id: 'the construction', system_curve: 'the system', lcc_inputs: 'the life cycle inputs', data_sheet_format: 'the data sheet format',
  discount_pct: 'the discount', customer_name: 'the customer', customer_ref: 'the customer reference', validity_days: 'the validity',
};
const plain = (key: string) => FIELD_NAMES[key] ?? `the ${key.replace(/_(mm|kw|hp|c|bar|pct|id|m3h|m|cst|kg|usd)$/i, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase()}`;

export function conflictMessage(conflicts: string[]): string {
  const names = [...new Set(conflicts.map(plain))];
  const shown = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more fields`] : names;
  const text = shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : shown[0];
  return `someone else changed ${text} while you had this open. Check the current value, then change it again if you still want to.`;
}

// ---- The records that are checked ----

type Load = (id: string, body: Fields) => Promise<unknown>;
const byId = (id: string) => ({ where: { id } });
/** Saves (PUT) whose `based_on` is checked. Add a record here, and `basedOn` to its save on the web. */
export const EDITED_RECORDS: Array<{ path: RegExp; load: Load }> = [
  { path: /^\/configurations\/([^/]+)$/, load: id => prisma.pumpConfigurationRecord.findUnique({ ...byId(id), include: { materialSelections: true } }) },
  { path: /^\/projects\/([^/]+)$/, load: id => prisma.project.findUnique(byId(id)) },
  { path: /^\/quotes\/([^/]+)$/, load: id => prisma.quote.findUnique(byId(id)) },
  {
    path: /^\/quotes\/([^/]+)\/lines$/,
    load: (id, body) => prisma.quoteLine.findUnique({ where: { quoteId_configurationId: { quoteId: id, configurationId: String(body.configuration_id) } } }),
  },
  { path: /^\/materials\/([^/]+)$/, load: id => prisma.material.findUnique(byId(id)) },
  { path: /^\/motors\/([^/]+)$/, load: id => prisma.motorOption.findUnique(byId(id)) },
  { path: /^\/drives\/([^/]+)$/, load: id => prisma.driveOption.findUnique(byId(id)) },
  { path: /^\/pumps\/families\/([^/]+)$/, load: id => prisma.pumpFamily.findUnique(byId(id)) },
  { path: /^\/pumps\/models\/([^/]+)$/, load: id => prisma.pumpModel.findUnique(byId(id)) },
  { path: /^\/geometry\/impellers\/([^/]+)$/, load: id => prisma.impellerGeometry.findUnique(byId(id)) },
  { path: /^\/geometry\/volutes\/([^/]+)$/, load: id => prisma.voluteGeometry.findUnique(byId(id)) },
  { path: /^\/settings\/(company)$/, load: () => prisma.companySettings.findUnique({ where: { id: currentCompanyId() } }) },
];

/** The record a save is about, or null when it is not one that is checked. */
export async function recordOfSave(path: string, body: Fields): Promise<Fields | null> {
  const clean = path.replace(/\/+$/, '');
  for (const { path: pattern, load } of EDITED_RECORDS) {
    const match = pattern.exec(clean);
    if (match) return (await load(match[1], body)) as Fields | null;
  }
  return null;
}
