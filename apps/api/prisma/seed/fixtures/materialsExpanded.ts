import { Prisma } from '@prisma/client';
import type { MaterialCertSeedRow } from './materialCertifications.js';

// [SAMPLE] Second tranche of materials, added so that every component of the
// 16 HI types seeded from the v4.1 tables has realistic options (seal faces,
// elastomers, gaskets, bolting, shafting, 12 % Cr trim, duplex, bronzes,
// product-lubricated bearings).
//
// Values are taken from Magnum Opus v4.1 Appendix B.1–B.12. UNS numbers that
// Appendix B tags [VERIFY] are carried over as written. Two entries are NOT in
// Appendix B and are marked `extra` below: rolling-element bearing steel and
// babbitted sleeve bearings. They exist only so bearing rows have a material.
//
// This is still a subset (46 of the 115 Appendix B rows). The full import is
// tracked in ROADMAP.md Milestone 1.

type Nsf61 = 'yes' | 'coat' | 'compound' | 'varies' | 'no';

interface MaterialRow {
  code: string;
  name: string;
  spec: string | null;
  uns: string | null;
  group: string;
  tMaxC: number;
  ferrous: boolean;
  leadPct: number;
  /** Relative cost tier, 1 (lowest) to 5. Used as the default tier in component-material options. */
  tier: number;
  nsf61: Nsf61;
  /** Appendix B "API 610" column: true = a class role or "Yes"; false = "No"; null = no entry. */
  api610: boolean | null;
  wras: boolean;
  bhn?: [number, number];
  hardenable?: boolean;
  hardening?: string;
  pMaxBar?: number;
  notes?: string;
  extra?: boolean;
}

const M = (r: MaterialRow) => r;

export const expandedMaterialRows: MaterialRow[] = [
  // --- B.1 Cast irons ---
  M({ code: 'NIRESIST_D2', name: 'Ni-Resist Ductile Iron D-2', spec: 'ASTM A439 Type D-2', uns: 'F43000', group: 'ductile_iron', tMaxC: 400, ferrous: true, leadPct: 0, tier: 3, nsf61: 'coat', api610: true, wras: false, bhn: [130, 170], notes: 'Austenitic ductile iron for seawater and mildly corrosive service; API 610 S-3 internals' }),
  M({ code: 'HCI_A532_IIIA', name: 'High-Chrome White Iron 28% Cr', spec: 'ASTM A532 Class III Type A', uns: null, group: 'high_chrome_iron', tMaxC: 80, ferrous: true, leadPct: 0, tier: 3, nsf61: 'no', api610: false, wras: false, bhn: [450, 650], notes: 'Abrasion-resistant iron for slurry impellers and liners; too brittle for highly stressed pressure parts' }),

  // --- B.2 Carbon and low-alloy steels ---
  M({ code: 'CS_A36', name: 'Carbon Steel Plate (fabricated)', spec: 'ASTM A36', uns: 'K02600', group: 'carbon_steel', tMaxC: 350, ferrous: true, leadPct: 0, tier: 1, nsf61: 'coat', api610: null, wras: false, notes: 'Fabricated heads, columns, cans, baseplates and guards' }),
  M({ code: 'CS_A105', name: 'Carbon Steel Forging', spec: 'ASTM A105', uns: 'K03504', group: 'carbon_steel', tMaxC: 425, ferrous: true, leadPct: 0, tier: 2, nsf61: 'coat', api610: true, wras: false, notes: 'Flanges, nozzles and forged pressure parts' }),
  M({ code: 'CS_1045', name: 'Carbon Steel Bar AISI 1045', spec: 'ASTM A29 Grade 1045', uns: 'G10450', group: 'carbon_steel', tMaxC: 350, ferrous: true, leadPct: 0, tier: 1, nsf61: 'coat', api610: false, wras: false, bhn: [170, 210], hardenable: true, hardening: 'Through-hardening (Q&T), induction, flame', notes: 'General-service shafting and coupling hubs' }),
  M({ code: 'AS_4140', name: 'Alloy Steel Bar AISI 4140', spec: 'ASTM A29 Grade 4140', uns: 'G41400', group: 'alloy_steel', tMaxC: 425, ferrous: true, leadPct: 0, tier: 2, nsf61: 'coat', api610: true, wras: false, bhn: [200, 240], hardenable: true, hardening: 'Through-hardening (Q&T), induction, flame, nitriding', notes: 'Standard process-pump shaft material where the shaft is sleeved or the liquid is not corrosive' }),
  M({ code: 'AS_4340', name: 'Alloy Steel Bar AISI 4340', spec: 'ASTM A29 Grade 4340', uns: 'G43400', group: 'alloy_steel', tMaxC: 425, ferrous: true, leadPct: 0, tier: 3, nsf61: 'coat', api610: true, wras: false, bhn: [250, 300], hardenable: true, hardening: 'Through-hardening (Q&T), induction, nitriding', notes: 'High-strength shafting for high-power between-bearings pumps; gear sets' }),
  M({ code: 'AS_A193_B7', name: 'Alloy Steel Bolting B7 / 2H', spec: 'ASTM A193 B7 studs, A194 2H nuts', uns: null, group: 'alloy_steel', tMaxC: 450, ferrous: true, leadPct: 0, tier: 1, nsf61: 'coat', api610: true, wras: false, notes: 'Standard pressure-retaining bolting' }),

  // --- B.3 Austenitic stainless ---
  M({ code: 'SS_316', name: '316 Stainless Steel (Wrought)', spec: 'ASTM A276 / A240 Type 316', uns: 'S31600', group: 'ss_austenitic', tMaxC: 425, ferrous: true, leadPct: 0, tier: 3, nsf61: 'yes', api610: true, wras: true, bhn: [150, 185], notes: 'Shafts, sleeves, fasteners, seal hardware, fabricated columns and heads' }),
  M({ code: 'NITRONIC_50', name: 'Nitronic 50 (XM-19)', spec: 'ASTM A276 XM-19', uns: 'S20910', group: 'ss_austenitic', tMaxC: 425, ferrous: true, leadPct: 0, tier: 4, nsf61: 'yes', api610: true, wras: true, bhn: [220, 275], notes: 'High-strength austenitic; upgrade shaft material for seawater and chemical service' }),
  M({ code: 'NITRONIC_60', name: 'Nitronic 60', spec: 'ASTM A276 UNS S21800', uns: 'S21800', group: 'ss_austenitic', tMaxC: 425, ferrous: true, leadPct: 0, tier: 4, nsf61: 'yes', api610: true, wras: true, bhn: [180, 250], notes: 'Galling-resistant; used for stainless wear ring pairs, sleeves and bushings' }),

  // --- B.4 Martensitic and precipitation-hardening stainless ---
  M({ code: 'SS_CA15', name: '12% Chrome Steel (Cast)', spec: 'ASTM A743 CA15', uns: 'J91150', group: 'ss_martensitic', tMaxC: 400, ferrous: true, leadPct: 0, tier: 3, nsf61: 'yes', api610: true, wras: true, bhn: [200, 270], hardenable: true, hardening: 'Through-hardening (Q&T); induction or flame for local hardening', notes: 'API 610 S-5 wear parts, S-6 internals, C-6' }),
  M({ code: 'SS_CA6NM', name: '13Cr-4Ni Stainless Steel (Cast)', spec: 'ASTM A743 CA6NM', uns: 'J91540', group: 'ss_martensitic', tMaxC: 400, ferrous: true, leadPct: 0, tier: 3, nsf61: 'yes', api610: true, wras: true, bhn: [250, 320], hardenable: true, hardening: 'Q&T with double temper', notes: 'Tough, weldable 12 % Cr grade; preferred for high-energy impellers, diffusers and bowls' }),
  M({ code: 'SS_410', name: '410 Stainless Steel (Wrought)', spec: 'ASTM A276 Type 410', uns: 'S41000', group: 'ss_martensitic', tMaxC: 400, ferrous: true, leadPct: 0, tier: 2, nsf61: 'yes', api610: true, wras: true, bhn: [180, 230], hardenable: true, hardening: 'Through-hardening (Q&T); induction or flame for local hardening', notes: 'Shafts, sleeves and hardened wear rings' }),
  M({ code: 'SS_416', name: '416 Stainless Steel (Wrought)', spec: 'ASTM A582 Type 416', uns: 'S41600', group: 'ss_martensitic', tMaxC: 400, ferrous: true, leadPct: 0, tier: 2, nsf61: 'yes', api610: false, wras: true, bhn: [180, 230], hardenable: true, hardening: 'Through-hardening (Q&T)', notes: 'Free-machining; the usual vertical turbine bowl shaft and lineshaft material' }),
  M({ code: 'SS_17_4PH', name: '17-4 PH Stainless Steel', spec: 'ASTM A564 Type 630', uns: 'S17400', group: 'ss_martensitic', tMaxC: 315, ferrous: true, leadPct: 0, tier: 3, nsf61: 'yes', api610: true, wras: true, bhn: [280, 360], hardenable: true, hardening: 'Age hardening H900 to H1150', notes: 'High-strength stainless shafting; limited above 315 °C' }),

  // --- B.5 Duplex and super duplex ---
  M({ code: 'DSS_2205', name: 'Duplex 2205 (Wrought)', spec: 'ASTM A276 UNS S32205', uns: 'S32205', group: 'ss_duplex', tMaxC: 300, ferrous: true, leadPct: 0, tier: 4, nsf61: 'yes', api610: true, wras: true, bhn: [260, 310], notes: 'Shafts, sleeves, fasteners and fabricated parts in chloride service' }),
  M({ code: 'SDSS_5A', name: 'Super Duplex 2507 (Cast)', spec: 'ASTM A890 Grade 5A (CE3MN)', uns: 'J93404', group: 'ss_super_duplex', tMaxC: 300, ferrous: true, leadPct: 0, tier: 5, nsf61: 'yes', api610: true, wras: true, bhn: [270, 320], notes: 'PREN above 40; seawater and high-chloride service; API 610 D-2' }),
  M({ code: 'SDSS_2507', name: 'Super Duplex 2507 (Wrought)', spec: 'ASTM A276 UNS S32750', uns: 'S32750', group: 'ss_super_duplex', tMaxC: 300, ferrous: true, leadPct: 0, tier: 5, nsf61: 'yes', api610: true, wras: true, bhn: [280, 340], notes: 'Shafts and fasteners for seawater' }),

  // --- B.6 Nickel alloys ---
  M({ code: 'NI_C276', name: 'Hastelloy C-276 (Wrought)', spec: 'ASTM B574 UNS N10276', uns: 'N10276', group: 'nickel_alloy', tMaxC: 425, ferrous: false, leadPct: 0, tier: 5, nsf61: 'yes', api610: false, wras: true, bhn: [160, 185], notes: 'Seal metal parts and sleeves in severe chemical service' }),

  // --- B.7 Bronzes ---
  M({ code: 'BRZ_C93200', name: 'Bearing Bronze (SAE 660)', spec: 'ASTM B584 C93200', uns: 'C93200', group: 'bronze_tin', tMaxC: 260, ferrous: false, leadPct: 8.0, tier: 2, nsf61: 'yes', api610: null, wras: false, bhn: [60, 75], notes: 'Standard sleeve and lineshaft bearing bronze; 6–8 % lead, the usual reason a vertical turbine pump fails NSF 372' }),
  M({ code: 'BRZ_C87600', name: 'Low-Lead Silicon Bronze', spec: 'ASTM B584 C87600', uns: 'C87600', group: 'bronze_tin', tMaxC: 260, ferrous: false, leadPct: 0.09, tier: 2, nsf61: 'yes', api610: null, wras: true, bhn: [65, 85], notes: 'Primary replacement for C83600 in potable water' }),
  M({ code: 'BRZ_C95400', name: 'Aluminum Bronze 9B', spec: 'ASTM B148 C95400', uns: 'C95400', group: 'bronze_aluminum', tMaxC: 260, ferrous: false, leadPct: 0.02, tier: 3, nsf61: 'yes', api610: null, wras: true, bhn: [160, 195], hardenable: true, hardening: 'Quench and temper', notes: 'Impellers, propellers and wear rings; good cavitation and erosion resistance' }),
  M({ code: 'BRZ_C95800', name: 'Nickel-Aluminum Bronze', spec: 'ASTM B148 C95800', uns: 'C95800', group: 'bronze_aluminum', tMaxC: 260, ferrous: false, leadPct: 0.02, tier: 3, nsf61: 'yes', api610: null, wras: true, bhn: [160, 210], hardenable: true, hardening: 'Temper anneal per MIL-B-24480', notes: 'Premier seawater alloy for impellers, propellers and bowls' }),
  M({ code: 'CUNI_C70600', name: '90-10 Copper-Nickel', spec: 'UNS C70600', uns: 'C70600', group: 'bronze_copper_nickel', tMaxC: 315, ferrous: false, leadPct: 0.02, tier: 4, nsf61: 'yes', api610: null, wras: true, notes: 'Seawater column pipe and suction bells' }),

  // --- B.9 Seal faces ---
  M({ code: 'SIC_SINTERED', name: 'Silicon Carbide (Sintered)', spec: null, uns: null, group: 'ceramic', tMaxC: 1400, ferrous: false, leadPct: 0, tier: 3, nsf61: 'yes', api610: null, wras: true, notes: 'Premium seal face; self-mated for severe duty' }),
  M({ code: 'SIC_REACTION_BONDED', name: 'Silicon Carbide (Reaction-Bonded)', spec: null, uns: null, group: 'ceramic', tMaxC: 1100, ferrous: false, leadPct: 0, tier: 2, nsf61: 'yes', api610: null, wras: true, notes: 'Contains free silicon; not for strong caustic' }),
  M({ code: 'CARBON_RESIN', name: 'Carbon Graphite (Resin-Impregnated)', spec: null, uns: null, group: 'carbon', tMaxC: 250, ferrous: false, leadPct: 0, tier: 1, nsf61: 'yes', api610: null, wras: true, notes: 'Standard mating face against SiC; also used for product-lubricated bushings' }),
  M({ code: 'CARBON_ANTIMONY', name: 'Carbon Graphite (Antimony-Impregnated)', spec: null, uns: null, group: 'carbon', tMaxC: 350, ferrous: false, leadPct: 0, tier: 2, nsf61: 'yes', api610: null, wras: false, notes: 'Standard for hot water and light hydrocarbon seals and bushings' }),
  M({ code: 'TC_CO', name: 'Tungsten Carbide (6% Co)', spec: null, uns: null, group: 'tungsten_carbide', tMaxC: 500, ferrous: false, leadPct: 0, tier: 4, nsf61: 'yes', api610: null, wras: true, notes: 'Abrasive service; self-mated for severe abrasion' }),
  M({ code: 'TC_NI', name: 'Tungsten Carbide (6% Ni)', spec: null, uns: null, group: 'tungsten_carbide', tMaxC: 500, ferrous: false, leadPct: 0, tier: 4, nsf61: 'yes', api610: null, wras: true, notes: 'Nickel binder resists corrosion better than cobalt binder' }),

  // --- B.10 Elastomers and polymers ---
  M({ code: 'FKM_A', name: 'FKM Type A (Viton A)', spec: null, uns: null, group: 'elastomer', tMaxC: 200, ferrous: false, leadPct: 0, tier: 2, nsf61: 'compound', api610: null, wras: false, notes: 'Hydrocarbons, acids, solvents; poor for amines, ketones, steam' }),
  M({ code: 'EPDM', name: 'EPDM', spec: null, uns: null, group: 'elastomer', tMaxC: 150, ferrous: false, leadPct: 0, tier: 1, nsf61: 'compound', api610: null, wras: true, notes: 'Water, steam, dilute acids and bases; swells in hydrocarbons' }),
  M({ code: 'NBR', name: 'NBR (Buna-N)', spec: null, uns: null, group: 'elastomer', tMaxC: 100, ferrous: false, leadPct: 0, tier: 1, nsf61: 'varies', api610: null, wras: false, notes: 'Petroleum oils and fuels; lowest cost; temperature limited' }),
  M({ code: 'FFKM', name: 'FFKM (Perfluoroelastomer)', spec: null, uns: null, group: 'elastomer', tMaxC: 300, ferrous: false, leadPct: 0, tier: 5, nsf61: 'yes', api610: null, wras: false, notes: 'Broadest chemical resistance; 10–50× the cost of FKM' }),
  M({ code: 'PTFE', name: 'PTFE', spec: null, uns: null, group: 'polymer', tMaxC: 260, ferrous: false, leadPct: 0, tier: 2, nsf61: 'yes', api610: null, wras: true, notes: 'Chemically inert; no elastic recovery, so used as a formed and spring-loaded seal element' }),
  M({ code: 'PTFE_CARBON_FILLED', name: 'PTFE (25% Carbon-Filled)', spec: null, uns: null, group: 'polymer', tMaxC: 260, ferrous: false, leadPct: 0, tier: 2, nsf61: 'yes', api610: null, wras: true, notes: 'Bushings and guide rings; improved wear over virgin PTFE' }),
  M({ code: 'UHMWPE', name: 'UHMWPE', spec: null, uns: null, group: 'polymer', tMaxC: 80, ferrous: false, leadPct: 0, tier: 2, nsf61: 'yes', api610: null, wras: true, notes: 'Lineshaft bearings in potable water; poor for hydrocarbons' }),
  M({ code: 'RUBBER_CUTLASS', name: 'Fluted Rubber Bearing', spec: null, uns: null, group: 'elastomer', tMaxC: 65, ferrous: false, leadPct: 0, tier: 1, nsf61: 'yes', api610: null, wras: true, notes: 'Water-lubricated; standard for open-lineshaft vertical pumps; water only' }),

  // --- B.11 Gaskets ---
  M({ code: 'GSK_COMPRESSED_FIBER', name: 'Compressed Fiber Gasket (Non-Asbestos)', spec: null, uns: null, group: 'gasket', tMaxC: 200, ferrous: false, leadPct: 0, tier: 1, nsf61: 'varies', api610: null, wras: false, pMaxBar: 25, notes: 'General industrial casing gasket; verify NSF 61 listing per product' }),
  M({ code: 'GSK_PTFE_ENVELOPE', name: 'PTFE Envelope Gasket', spec: null, uns: null, group: 'gasket', tMaxC: 260, ferrous: false, leadPct: 0, tier: 2, nsf61: 'yes', api610: null, wras: true, pMaxBar: 40, notes: 'Chemical, pharma and potable casing gaskets' }),
  M({ code: 'GSK_SPIRAL_316_GRAPH', name: 'Spiral Wound Gasket (316 / Graphite)', spec: 'ASME B16.20', uns: null, group: 'gasket', tMaxC: 540, ferrous: false, leadPct: 0, tier: 3, nsf61: 'yes', api610: null, wras: false, pMaxBar: 250, notes: 'Standard for API 610 and high-pressure service' }),
  M({ code: 'GSK_SPIRAL_316_PTFE', name: 'Spiral Wound Gasket (316 / PTFE)', spec: 'ASME B16.20', uns: null, group: 'gasket', tMaxC: 260, ferrous: false, leadPct: 0, tier: 3, nsf61: 'yes', api610: null, wras: true, pMaxBar: 200, notes: 'Clean chemical service where graphite contamination is unacceptable' }),
  M({ code: 'GSK_GRAPHITE_SHEET', name: 'Flexible Graphite Sheet Gasket', spec: null, uns: null, group: 'gasket', tMaxC: 540, ferrous: false, leadPct: 0, tier: 2, nsf61: 'yes', api610: null, wras: false, pMaxBar: 200, notes: 'High-temperature casing and split-line gaskets; oxidizes above 450 °C in air' }),

  // --- Not in Appendix B: bearing materials for non-wetted bearing rows ---
  M({ code: 'BRG_STEEL_52100', name: 'Bearing Steel (Rolling Element)', spec: 'ASTM A295 Grade 52100', uns: 'G52986', group: 'alloy_steel', tMaxC: 120, ferrous: true, leadPct: 0, tier: 1, nsf61: 'no', api610: null, wras: false, extra: true, notes: 'Ball and roller bearings. Not in Appendix B; for non-wetted bearing rows only' }),
  M({ code: 'BRG_BABBITT_STEEL', name: 'Babbitted Steel (Sleeve / Tilting-Pad)', spec: 'ASTM B23 Grade 2 on steel backing', uns: null, group: 'alloy_steel', tMaxC: 120, ferrous: true, leadPct: 0, tier: 3, nsf61: 'no', api610: null, wras: false, extra: true, notes: 'Hydrodynamic journal and tilting-pad thrust bearings. Not in Appendix B; for non-wetted bearing rows only' }),
];

export const expandedMaterials: Prisma.MaterialCreateInput[] = expandedMaterialRows.map(r => ({
  materialCode: r.code,
  commonName: r.name,
  specification: r.spec,
  unsNumber: r.uns,
  materialGroup: r.group,
  maxTemperatureC: r.tMaxC,
  maxPressureBar: r.pMaxBar ?? null,
  isFerrous: r.ferrous,
  leadContentPct: r.leadPct,
  domesticSourceAvailable: true,
  hardnessMinBhn: r.bhn?.[0] ?? null,
  hardnessMaxBhn: r.bhn?.[1] ?? null,
  isHardenable: r.hardenable ?? false,
  hardeningMethods: r.hardening ?? null,
  notes: r.notes ?? null,
}));

/** Cost tier per material code, for component-material options. */
export const expandedMaterialTier: Record<string, number> = Object.fromEntries(
  expandedMaterialRows.map(r => [r.code, r.tier]),
);

const NSF61_NOTE: Record<Nsf61, string | null> = {
  yes: null,
  coat: 'Normally needs a certified coating or lining for potable-water contact',
  compound: 'Only as an NSF 61 listed compound',
  varies: 'Listing varies by product; not treated as certified here',
  no: 'Not used in potable-water contact',
};

function certRow(materialCode: string, certCode: string, isCertified: boolean, notes: string | null, coating: string | null = null): MaterialCertSeedRow {
  return { materialCode, certCode, componentKey: null, isCertified, requiresCoating: coating !== null, coatingSpecification: coating, notes };
}

export const expandedMaterialCertifications: MaterialCertSeedRow[] = expandedMaterialRows.flatMap(r => {
  const rows: MaterialCertSeedRow[] = [];
  // Bearing materials are never wetted; they only need the pressure-directive row
  // so that a non-wetted bearing row is not emptied by a table-driven filter.
  if (!r.extra) {
    rows.push(certRow(
      r.code, 'NSF61',
      r.nsf61 === 'yes' || r.nsf61 === 'coat' || r.nsf61 === 'compound',
      NSF61_NOTE[r.nsf61],
      r.nsf61 === 'coat' ? 'NSF 61 compliant epoxy lining' : null,
    ));
    rows.push(certRow(
      r.code, 'NSF372', r.leadPct <= 0.25,
      r.leadPct <= 0.25
        ? `Lead content ${r.leadPct}% is within the 0.25% limit`
        : `Lead content ${r.leadPct}% exceeds 0.25%; counts against the wetted-area-weighted average`,
    ));
    if (r.api610 !== null) {
      rows.push(certRow(r.code, 'API610', r.api610, r.api610 ? null : 'Not an API 610 material for this role (Appendix B)'));
    }
    if (r.wras) rows.push(certRow(r.code, 'WRAS', true, r.group === 'elastomer' ? 'Only as a WRAS approved compound' : null));
  }
  rows.push(certRow(r.code, 'CE_PED', true, r.group === 'high_chrome_iron' ? 'Non-pressure parts only' : null));
  return rows;
});
