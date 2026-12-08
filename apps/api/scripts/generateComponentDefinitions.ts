/**
 * Generates prisma/seed/fixtures/componentDefinitionsV41.ts from the component
 * tables in Section 1.5 of the Magnum Opus engineering reference (v4.1).
 *
 * The reference document is the source of truth. Re-run this after editing a
 * Section 1.5 table instead of editing the fixture by hand:
 *
 *   pnpm --filter @magnum-opus/api exec tsx scripts/generateComponentDefinitions.ts
 *
 * OH1 and BB1 are skipped: they are still seeded from the hand-written legacy
 * fixture (componentDefinitions.ts), whose keys the UI and validation engine
 * reference. See audit record §6 item 14.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');
const specPath = resolve(repoRoot, 'Magnum Opus - Comprehensive Pump Design and Configuration Application.md');
const outPath = resolve(here, '../prisma/seed/fixtures/componentDefinitionsV41.ts');

const SKIP = new Set(['OH1', 'BB1']);
const WETTED_CLASS: Record<string, string> = { Yes: 'full', Partial: 'partial', 'Cond.': 'conditional', No: 'dry' };

interface Row {
  hiTypeCode: string;
  componentKey: string;
  displayName: string;
  displayOrder: number;
  isWetted: boolean;
  isPressureBoundary: boolean;
  isPerStage: boolean;
  isRequired: boolean;
  notes?: string;
}

const lines = readFileSync(specPath, 'utf8').split('\n');
const rows: Row[] = [];
const expected = new Map<string, number>();
let current: string | null = null;

for (const line of lines) {
  const heading = line.match(/^#### 1\.5\.(\d+) (\S+) — /);
  if (heading) {
    const n = Number(heading[1]);
    current = n >= 1 && n <= 18 ? heading[2] : null;
    continue;
  }
  if (line.startsWith('#')) { current = null; continue; }
  if (!current) continue;

  const total = line.match(/^\*\*Total configurable components: (\d+)\*\*/);
  if (total) { expected.set(current, Number(total[1])); continue; }

  if (!/^\|\s*\d+\s*\|/.test(line)) continue;
  const cells = line.replace(/^\|/, '').replace(/\|\s*$/, '').split('|').map(c => c.trim());
  const [order, name, keyCell, wetted, pb, perStage, notesCell] = cells;
  const key = keyCell.replace(/`/g, '');
  if (!(wetted in WETTED_CLASS)) throw new Error(`${current}/${key}: unknown Wetted value "${wetted}"`);

  const optional = notesCell.startsWith('*Optional.*');
  const noteText = notesCell.replace(/^\*Optional\.\*\s*/, '').replace(/\s*\[VERIFY:[^\]]*\]/g, '').trim();
  const wettedClass = WETTED_CLASS[wetted];
  // The schema has no wetted_class column yet (audit §6 item 11), so the class
  // is carried in the notes for partial and conditional parts.
  const classNote = wettedClass === 'partial' ? 'Partially wetted.'
    : wettedClass === 'conditional' ? 'Wetted only with an open lineshaft.'
    : '';
  const notes = [classNote, noteText].filter(Boolean).join(' ');

  rows.push({
    hiTypeCode: current,
    componentKey: key,
    displayName: name.replace(/\s+/g, ' '),
    displayOrder: Number(order),
    isWetted: wettedClass !== 'dry',
    isPressureBoundary: pb === 'Yes',
    isPerStage: perStage === '✓',
    isRequired: !optional,
    ...(notes ? { notes } : {}),
  });
}

// Check every table against its own "Total configurable components" line.
const counts = new Map<string, number>();
for (const r of rows) counts.set(r.hiTypeCode, (counts.get(r.hiTypeCode) ?? 0) + 1);
if (counts.size !== 18) throw new Error(`Expected 18 HI types, parsed ${counts.size}`);
for (const [type, n] of counts) {
  if (expected.get(type) !== n) throw new Error(`${type}: parsed ${n} rows, table total says ${expected.get(type)}`);
}

const out = rows.filter(r => !SKIP.has(r.hiTypeCode));
const types = [...new Set(out.map(r => r.hiTypeCode))];
const q = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

let body = `import { Prisma } from '@prisma/client';

// GENERATED FILE — do not edit by hand.
// Source: Magnum Opus v4.1, Section 1.5 component tables.
// Regenerate: pnpm --filter @magnum-opus/api exec tsx scripts/generateComponentDefinitions.ts
//
// ${out.length} component definitions for ${types.length} HI types (${types.join(', ')}).
// OH1 and BB1 stay on the legacy fixture in componentDefinitions.ts.
export const v41ComponentDefinitions: Prisma.ComponentDefinitionCreateInput[] = [
`;
for (const type of types) {
  const typeRows = out.filter(r => r.hiTypeCode === type);
  body += `  // --- ${type} (${typeRows.length} components) ---\n`;
  for (const r of typeRows) {
    body += `  { hiTypeCode: ${q(r.hiTypeCode)}, componentKey: ${q(r.componentKey)}, displayName: ${q(r.displayName)}, displayOrder: ${r.displayOrder}, `
      + `isWetted: ${r.isWetted}, isPressureBoundary: ${r.isPressureBoundary}, isPerStage: ${r.isPerStage}, isRequired: ${r.isRequired}`
      + (r.notes ? `, notes: ${q(r.notes)}` : '') + ' },\n';
  }
}
body += '];\n';
writeFileSync(outPath, body);
console.log(`Wrote ${out.length} component definitions for ${types.length} types to ${outPath}`);
for (const type of types) console.log(`  ${type}: ${counts.get(type)}`);
