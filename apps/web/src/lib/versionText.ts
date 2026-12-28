import { COUPLING_LABELS, ELASTOMER_LABELS, FACE_MATERIAL_LABELS, SEAL_TYPE_LABELS } from '../components/ComplianceTab';
import { humanize } from './labels';
import { quantityForUnit, type Quantity, type UnitFormat } from './units';

/** One field of a pump in two versions (services/configurationVersions.ts). */
export interface VersionRow {
  section: string;
  where: string | null;
  what: string;
  before: string | number | null;
  after: string | number | null;
  changed: boolean;
  quantity?: Quantity;
  coded?: boolean;
  unit?: string;
}

const EMPTY = 'Not set';

function cell(v: VersionRow['before'], row: VersionRow, u: UnitFormat, exact: boolean): string {
  if (v === null || v === '') return row.section === 'materials' && row.what === 'Material' ? 'No part' : EMPTY;
  if (row.coded) return SEAL_TYPE_LABELS[v] ?? FACE_MATERIAL_LABELS[v] ?? ELASTOMER_LABELS[v] ?? COUPLING_LABELS[v] ?? humanize(String(v));
  const q = row.quantity ?? (row.unit ? quantityForUnit(row.unit) : null);
  if (q && typeof v === 'number') return exact ? `${Number(u.to(v, q).toFixed(4))} ${u.label(q)}` : u.val(v, q);
  return row.unit ? `${v} ${row.unit}` : String(v);
}

/** Both sides as text in the units on screen. A change too small for the usual rounding is shown with more decimals, never as two equal numbers. */
export function versionCells(row: VersionRow, u: UnitFormat): [string, string] {
  const texts = (exact: boolean): [string, string] => [cell(row.before, row, u, exact), cell(row.after, row, u, exact)];
  const usual = texts(false);
  return row.changed && usual[0] === usual[1] ? texts(true) : usual;
}

/** Which two versions to open on: the last one against the pump as it is, or the last two when nothing changed since. */
export function defaultPair(versions: number[], unsaved: number | null): { from: string; to: string } | null {
  const last = versions[versions.length - 1];
  if (last === undefined) return null;
  if (unsaved) return { from: String(last), to: 'live' };
  return versions.length > 1 ? { from: String(versions[versions.length - 2]), to: String(last) } : null;
}
