import { PrismaClient } from '@prisma/client';

// TODO: Import the full 380+ component definitions from Magnum Opus Section 1.5.1–1.5.18.
//
// Expected row shape:
// {
//   hi_type_code: string;       // e.g. 'OH1', 'BB2', 'VS1'
//   component_key: string;      // e.g. 'casing', 'impeller', 'wear_ring_casing'
//   display_name: string;       // Human-readable name
//   display_order: number;      // Sort order within the type
//   is_wetted: boolean;         // Contacts process fluid
//   is_pressure_boundary: boolean; // Part of pressure containment
//   is_per_stage: boolean;      // Multiplied by stage count (BB2, BB3, BB5, VS types)
//   is_required: boolean;       // Mandatory vs optional
//   notes?: string;             // Conditional requirements
// }
//
// Component counts per HI type (from Spec §9.1):
// OH1:19, OH2:19, OH3:17, OH4:20, OH5:13, OH6:21,
// BB1:26, BB2:22+5/stage, BB3:25+5/stage, BB4:18, BB5:24+7/stage,
// VS1:26+4/stage, VS2:30+4/stage, VS3:22, VS4:20,
// VS5:20+4/stage, VS6:26+4/stage, VS7:20+4/stage
//
// Source: Magnum Opus Sections 1.5.1 through 1.5.18 (one table per HI type).

export async function importComponentDefinitions(_prisma: PrismaClient): Promise<number> {
  // 16 of the 18 types are now seeded from the v4.1 tables by fixtures/componentDefinitionsV41.ts.
  console.warn('⚠️  OH1 and BB1 component definitions are still on the legacy sample keys');
  console.warn('   Remaining: reconcile them with Magnum Opus v4.1 Section 1.5.1 and 1.5.7 (audit record §6 item 14)');
  return 0;
}
