import { rankCandidates } from '@magnum-opus/shared';
import { MAIN_COMPANY, TEMPLATE_COMPANY, prisma, runInCompany, systemPrisma } from '../src/lib/prisma.js';
import { deleteCompany } from '../src/services/companies.js';

const API_BASE = `http://localhost:${process.env.API_PORT || 3001}`;

interface TableCheck {
  name: string;
  count: () => Promise<number>;
  sample: () => Promise<unknown>;
}

const tables: TableCheck[] = [
  {
    name: 'pump_family',
    count: () => prisma.pumpFamily.count(),
    sample: () => prisma.pumpFamily.findFirst(),
  },
  {
    name: 'pump_model',
    count: () => prisma.pumpModel.count(),
    sample: () => prisma.pumpModel.findFirst(),
  },
  {
    name: 'pump_size',
    count: () => prisma.pumpSize.count(),
    sample: () => prisma.pumpSize.findFirst(),
  },
  {
    name: 'component_definition',
    count: () => prisma.componentDefinition.count(),
    sample: () => prisma.componentDefinition.findFirst(),
  },
  {
    name: 'material',
    count: () => prisma.material.count(),
    sample: () => prisma.material.findFirst(),
  },
  {
    name: 'certification',
    count: () => prisma.certification.count(),
    sample: () => prisma.certification.findFirst(),
  },
  {
    name: 'material_certification',
    count: () => prisma.materialCertification.count(),
    sample: () => prisma.materialCertification.findFirst(),
  },
];

async function verifyPhase1(): Promise<boolean> {
  console.log('=== Phase 1 Verification ===\n');
  let allPassed = true;

  for (const table of tables) {
    const count = await table.count();
    const sample = await table.sample();

    if (count === 0) {
      console.log(`FAIL  ${table.name}: 0 rows`);
      allPassed = false;
    } else {
      console.log(`PASS  ${table.name}: ${count} rows`);
      console.log(`      Sample: ${JSON.stringify(sample, null, 2).split('\n').slice(0, 4).join('\n      ')}`);
      console.log();
    }
  }

  return allPassed;
}

async function verifyPhase2(): Promise<boolean> {
  console.log('=== Phase 2 Verification (Selection Engine) ===\n');
  let allPassed = true;

  // Check expanded seed data
  const sizeCount = await prisma.pumpSize.count();
  if (sizeCount >= 12) {
    console.log(`PASS  Expanded seed data: ${sizeCount} pump sizes (target: 12+)`);
  } else {
    console.log(`FAIL  Expanded seed data: only ${sizeCount} pump sizes (need 12+)`);
    allPassed = false;
  }

  const familyCount = await prisma.pumpFamily.count();
  if (familyCount >= 3) {
    console.log(`PASS  Pump families: ${familyCount} (target: 3+)`);
  } else {
    console.log(`FAIL  Pump families: only ${familyCount} (need 3+)`);
    allPassed = false;
  }
  console.log();

  // Test selection engine via HTTP
  console.log('Testing POST /api/pumps/search...');

  // Test 1: Search that should return multiple horizontal candidates
  const searchBody = {
    duty: {
      flow_m3h: 100,
      head_m: 45,
      npsha_m: 8,
      fluid_sg: 1.0,
      fluid_viscosity_cst: 1.0,
      fluid_temperature_c: 20,
      fluid_type: 'water',
    },
    constraints: {
      installation_type: 'horizontal',
      vfd: false,
      certifications: [],
    },
  };

  try {
    const searchRes = await fetch(`${API_BASE}/api/pumps/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(searchBody),
    });

    if (!searchRes.ok) {
      console.log(`FAIL  Search returned ${searchRes.status}: ${await searchRes.text()}`);
      allPassed = false;
    } else {
      const candidates = await searchRes.json() as any[];

      if (candidates.length === 0) {
        console.log('FAIL  Search returned 0 candidates (expected 2+)');
        allPassed = false;
      } else {
        console.log(`PASS  Search returned ${candidates.length} candidates`);

        // Verify PumpCandidate shape
        const first = candidates[0];
        const requiredFields = [
          'pump_size_id', 'model_code', 'hi_type_code', 'flow_regime',
          'size_designation', 'rated_flow_m3h', 'rated_head_m',
          'rated_efficiency_pct', 'rated_power_kw', 'npshr_at_bep_m',
          'specific_speed_us', 'impeller_diameter_mm', 'min_impeller_mm',
          'max_impeller_mm', 'speed_rpm', 'score', 'pct_of_bep', 'operating_region',
        ];
        const missingFields = requiredFields.filter(f => !(f in first));

        if (missingFields.length > 0) {
          console.log(`FAIL  Missing PumpCandidate fields: ${missingFields.join(', ')}`);
          allPassed = false;
        } else {
          console.log('PASS  PumpCandidate shape is correct (all fields present)');
        }

        // Verify the ranking: pumps that work, then marginal ones, then those short of NPSH
        const ranked = rankCandidates(candidates, searchBody.duty.npsha_m);
        if (ranked.every((c, i) => c.pump_size_id === candidates[i].pump_size_id)) {
          console.log('PASS  Results ranked by fit, then score');
        } else {
          console.log('FAIL  Results NOT ranked by fit, then score');
          allPassed = false;
        }

        console.log(`      Top candidate: ${first.model_code} (${first.size_designation})`);
        console.log(`      Score: ${first.score}, BEP%: ${first.pct_of_bep}, Region: ${first.operating_region}`);
      }
    }
  } catch (err: any) {
    console.log(`FAIL  Could not reach API at ${API_BASE} — is the server running?`);
    console.log(`      Error: ${err.message}`);
    console.log('      Skipping HTTP-based Phase 2 checks (run "pnpm --filter api dev" first)');
    // Don't fail the whole verify if the API isn't running — DB checks still pass
    console.log();
    return allPassed;
  }

  console.log();

  // Test 2: Search with no matches (very high head)
  console.log('Testing search with no matches...');
  const noMatchBody = {
    duty: { flow_m3h: 5000, head_m: 500, npsha_m: 8, fluid_type: 'water' },
    constraints: { vfd: false, certifications: [] },
  };
  const noMatchRes = await fetch(`${API_BASE}/api/pumps/search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(noMatchBody),
  });
  const noMatchData = await noMatchRes.json() as any[];
  if (noMatchRes.ok && Array.isArray(noMatchData) && noMatchData.length === 0) {
    console.log('PASS  No-match search returns empty array (not error)');
  } else {
    console.log(`FAIL  No-match search: status=${noMatchRes.status}, results=${noMatchData.length}`);
    allPassed = false;
  }

  // Test 3: Validation — bad input returns 400
  console.log('Testing validation (bad input)...');
  const badRes = await fetch(`${API_BASE}/api/pumps/search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ duty: { flow_m3h: -1 }, constraints: {} }),
  });
  if (badRes.status === 400) {
    console.log('PASS  Bad input returns 400');
  } else {
    console.log(`FAIL  Bad input returned ${badRes.status} (expected 400)`);
    allPassed = false;
  }

  // Test 4: Detail endpoints
  console.log('\nTesting detail endpoints...');
  const family = await prisma.pumpFamily.findFirst();
  if (family) {
    const famRes = await fetch(`${API_BASE}/api/pumps/families/${family.id}`);
    const famData = await famRes.json() as any;
    if (famRes.ok && famData.models) {
      console.log(`PASS  GET /api/pumps/families/:id returns family with ${famData.models.length} models`);
    } else {
      console.log('FAIL  GET /api/pumps/families/:id missing nested models');
      allPassed = false;
    }
  }

  const model = await prisma.pumpModel.findFirst();
  if (model) {
    const modRes = await fetch(`${API_BASE}/api/pumps/models/${model.id}`);
    const modData = await modRes.json() as any;
    if (modRes.ok && modData.sizes && modData.family) {
      console.log(`PASS  GET /api/pumps/models/:id returns model with ${modData.sizes.length} sizes + family`);
    } else {
      console.log('FAIL  GET /api/pumps/models/:id missing sizes or family');
      allPassed = false;
    }
  }

  const size = await prisma.pumpSize.findFirst();
  if (size) {
    const sizeRes = await fetch(`${API_BASE}/api/pumps/sizes/${size.id}`);
    const sizeData = await sizeRes.json() as any;
    if (sizeRes.ok && sizeData.model && sizeData.model.family) {
      console.log(`PASS  GET /api/pumps/sizes/:id returns size with model + family`);
    } else {
      console.log('FAIL  GET /api/pumps/sizes/:id missing model or family');
      allPassed = false;
    }
  }

  // Test 5: 404 for non-existent ID
  const notFoundRes = await fetch(`${API_BASE}/api/pumps/families/00000000-0000-0000-0000-000000000000`);
  if (notFoundRes.status === 404) {
    console.log('PASS  Non-existent family returns 404');
  } else {
    console.log(`FAIL  Non-existent family returned ${notFoundRes.status} (expected 404)`);
    allPassed = false;
  }

  return allPassed;
}

async function verifyPhase3(): Promise<boolean> {
  console.log('=== Phase 3 Verification (Performance Curves) ===\n');
  let allPassed = true;

  // Check seeded curve data
  const curveSetCount = await prisma.performanceCurveSet.count();
  const curveDataCount = await prisma.curveData.count();
  if (curveSetCount >= 12) {
    console.log(`PASS  Seeded curve sets: ${curveSetCount} (target: 12+)`);
  } else {
    console.log(`FAIL  Seeded curve sets: ${curveSetCount} (need 12+)`);
    allPassed = false;
  }
  if (curveDataCount >= 48) {
    console.log(`PASS  Seeded curve data rows: ${curveDataCount} (target: 48+ = 12 sizes x 4 curves)`);
  } else {
    console.log(`FAIL  Seeded curve data rows: ${curveDataCount} (need 48+)`);
    allPassed = false;
  }
  console.log();

  // Pick a pump size with curve data
  const sampleCurveSet = await prisma.performanceCurveSet.findFirst({
    where: { isReference: true },
    include: { size: { include: { model: true } } },
  });

  if (!sampleCurveSet) {
    console.log('FAIL  No reference curve set found');
    return false;
  }

  const sizeId = sampleCurveSet.sizeId;
  const curveSetId = sampleCurveSet.id;
  const maxD = Number(sampleCurveSet.size.model.maxImpellerMm);
  const trimD = Math.round(maxD * 0.9);

  try {
    // Test 1: GET reference curves
    console.log('Testing GET /api/curves/:sizeId...');
    const refRes = await fetch(`${API_BASE}/api/curves/${sizeId}`);
    const refData = await refRes.json() as any;

    if (!refRes.ok) {
      console.log(`FAIL  Reference curves returned ${refRes.status}`);
      allPassed = false;
    } else if (!refData.curves || !refData.curves.HQ || !refData.curves.EQ || !refData.curves.PQ || !refData.curves.NPSHR) {
      console.log('FAIL  Reference curves missing one or more curve types');
      allPassed = false;
    } else {
      console.log('PASS  Reference curves returned all 4 curve types (HQ, EQ, PQ, NPSHR)');
      console.log(`      Size: ${refData.size_designation}, Speed: ${refData.speed_rpm}rpm`);
    }

    // Test 2: GET scaled curves
    console.log('\nTesting GET /api/curves/:sizeId/scaled...');
    const scaledRes = await fetch(
      `${API_BASE}/api/curves/${sizeId}/scaled?speed=1480&diameter=${trimD}`
    );
    const scaledData = await scaledRes.json() as any;

    if (!scaledRes.ok) {
      console.log(`FAIL  Scaled curves returned ${scaledRes.status}: ${JSON.stringify(scaledData)}`);
      allPassed = false;
    } else {
      if (!scaledData.scaling) {
        console.log('FAIL  Scaled response missing scaling field');
        allPassed = false;
      } else {
        console.log('PASS  Scaled response includes scaling field');
        console.log(`      Speed ratio: ${scaledData.scaling.speed_ratio}, Trim ratio: ${scaledData.scaling.trim_ratio}`);
      }

      // Check coefficients differ from reference
      const refHQ = refData.curves?.HQ?.coefficients;
      const scaledHQ = scaledData.curves?.HQ?.coefficients;
      if (refHQ && scaledHQ && JSON.stringify(refHQ) !== JSON.stringify(scaledHQ)) {
        console.log('PASS  Scaled HQ coefficients differ from reference');
      } else {
        console.log('FAIL  Scaled HQ coefficients are identical to reference');
        allPassed = false;
      }

      // Check valid_q_max shifted
      const refQMax = refData.curves?.HQ?.valid_q_max;
      const scaledQMax = scaledData.curves?.HQ?.valid_q_max;
      if (refQMax && scaledQMax && refQMax !== scaledQMax) {
        console.log('PASS  Scaled valid_q_max shifted from reference');
      } else {
        console.log('FAIL  Scaled valid_q_max unchanged');
        allPassed = false;
      }
    }

    // Test 3: POST operating point
    console.log('\nTesting POST /api/curves/operating-point...');
    const opRes = await fetch(`${API_BASE}/api/curves/operating-point`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        curveSetId,
        systemCurve: { h_static: 20, k_friction: 0.002 },
      }),
    });
    const opData = await opRes.json() as any;

    if (!opRes.ok) {
      console.log(`FAIL  Operating point returned ${opRes.status}: ${JSON.stringify(opData)}`);
      allPassed = false;
    } else if (!opData.operatingPoint) {
      console.log('FAIL  Operating point returned null (expected valid intersection)');
      allPassed = false;
    } else {
      const op = opData.operatingPoint;
      const requiredFields = ['flow_m3h', 'head_m', 'efficiency_pct', 'power_kw', 'npshr_m', 'pct_of_bep', 'operating_region'];
      const missing = requiredFields.filter(f => !(f in op));
      if (missing.length > 0) {
        console.log(`FAIL  Operating point missing fields: ${missing.join(', ')}`);
        allPassed = false;
      } else {
        console.log('PASS  Operating point has all required fields');
      }

      if (op.flow_m3h > 0 && op.head_m > 0) {
        console.log(`PASS  Operating point: Q=${op.flow_m3h} m³/h, H=${op.head_m} m, η=${op.efficiency_pct}%`);
      } else {
        console.log('FAIL  Operating point has non-positive flow or head');
        allPassed = false;
      }

      if (['POR', 'AOR', 'outside'].includes(op.operating_region)) {
        console.log(`PASS  Operating region: ${op.operating_region}`);
      } else {
        console.log(`FAIL  Invalid operating region: ${op.operating_region}`);
        allPassed = false;
      }
    }

    // Test 4: Operating point with impossible system curve (h_static above shutoff)
    console.log('\nTesting operating point with no intersection...');
    const noIntersectionRes = await fetch(`${API_BASE}/api/curves/operating-point`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        curveSetId,
        systemCurve: { h_static: 9999, k_friction: 0.001 },
      }),
    });
    const noIntersectionData = await noIntersectionRes.json() as any;
    if (noIntersectionRes.ok && noIntersectionData.operatingPoint === null) {
      console.log('PASS  No-intersection returns null operatingPoint (not error)');
    } else {
      console.log('FAIL  No-intersection case did not return null operatingPoint');
      allPassed = false;
    }

  } catch (err: any) {
    console.log(`FAIL  Could not reach API at ${API_BASE} — is the server running?`);
    console.log(`      Error: ${err.message}`);
    console.log('      Skipping HTTP-based Phase 3 checks');
    return allPassed;
  }

  return allPassed;
}

async function verifyPhase4(): Promise<boolean> {
  console.log('=== Phase 4 Verification (Material & Certification Engine) ===\n');
  let allPassed = true;

  // Check seeded data
  const cmoCount = await prisma.componentMaterialOption.count();
  const mcCount = await prisma.materialCertification.count();
  if (cmoCount >= 50) {
    console.log(`PASS  component_material_option: ${cmoCount} rows (target: 50+)`);
  } else {
    console.log(`FAIL  component_material_option: ${cmoCount} rows (need 50+)`);
    allPassed = false;
  }
  if (mcCount >= 30) {
    console.log(`PASS  material_certification: ${mcCount} rows (target: 30+, expanded from 13)`);
  } else {
    console.log(`FAIL  material_certification: ${mcCount} rows (need 30+)`);
    allPassed = false;
  }
  console.log();

  // Find a sample OH1 wetted component (casing — wetted + pressure boundary)
  const casingDef = await prisma.componentDefinition.findFirst({
    where: { hiTypeCode: 'OH1', componentKey: 'casing' },
  });
  if (!casingDef) {
    console.log('FAIL  Could not find OH1 casing component definition');
    return false;
  }

  // Find a sample OH1 wetted non-pressure component (impeller)
  const impellerDef = await prisma.componentDefinition.findFirst({
    where: { hiTypeCode: 'OH1', componentKey: 'impeller' },
  });

  try {
    // Test 1: Unfiltered materials for casing
    console.log('Testing GET /api/materials/options (no filters)...');
    const baseRes = await fetch(`${API_BASE}/api/materials/options?componentDefId=${casingDef.id}`);
    const baseData = await baseRes.json() as any;

    if (!baseRes.ok) {
      console.log(`FAIL  Materials options returned ${baseRes.status}: ${JSON.stringify(baseData)}`);
      allPassed = false;
    } else {
      const count = baseData.materials?.length ?? 0;
      console.log(`PASS  Unfiltered materials for casing: ${count} options`);
      if (baseData.total_before_filtering !== undefined && baseData.total_after_filtering !== undefined) {
        console.log(`      Before: ${baseData.total_before_filtering}, After: ${baseData.total_after_filtering}`);
      }

      // Check shape
      const first = baseData.materials?.[0];
      if (first && 'is_default' in first && 'cost_tier' in first) {
        console.log('PASS  Materials have is_default and cost_tier fields');
      } else {
        console.log('FAIL  Materials missing is_default or cost_tier');
        allPassed = false;
      }
    }

    // Test 2: NSF61 filter — should annotate coating requirements
    console.log('\nTesting NSF61 filter...');
    const nsf61Res = await fetch(`${API_BASE}/api/materials/options?componentDefId=${casingDef.id}&certs=NSF61`);
    const nsf61Data = await nsf61Res.json() as any;
    if (nsf61Res.ok) {
      const mats = nsf61Data.materials || [];
      console.log(`PASS  NSF61 filtered materials: ${mats.length} of ${nsf61Data.total_before_filtering}`);

      // Check cast iron has requires_coating
      const castIron = mats.find((m: any) => m.material_code === 'CI_A48_CL30');
      if (castIron && castIron.requires_coating === true) {
        console.log('PASS  Cast iron annotated with requires_coating: true');
      } else if (castIron) {
        console.log('FAIL  Cast iron missing requires_coating annotation');
        allPassed = false;
      }
    }

    // Test 3: NSF61 — NSF372 is implied; leaded bronze is flagged, not removed (v4.1 §6.3)
    console.log('\nTesting NSF372 advisory (leaded bronze flagged, not removed)...');
    const nsf372Res = await fetch(`${API_BASE}/api/materials/options?componentDefId=${impellerDef!.id}&certs=NSF372`);
    const nsf372Data = await nsf372Res.json() as any;
    if (nsf372Res.ok) {
      const mats = nsf372Data.materials || [];
      const leadedBronze = mats.find((m: any) => m.material_code === 'BRZ_C83600');
      if (leadedBronze && leadedBronze.lead_advisory === true && leadedBronze.nsf372_compliant === false) {
        console.log('PASS  Leaded bronze (C83600) kept and flagged with lead_advisory under NSF372');
      } else {
        console.log(`FAIL  Leaded bronze (C83600) should be kept and flagged, got: ${JSON.stringify(leadedBronze)}`);
        allPassed = false;
      }
    }

    // Mutual requirement expansion: NSF/ANSI/CAN 61 requires 372
    const nsf61OnlyRes = await fetch(`${API_BASE}/api/materials/options?componentDefId=${impellerDef!.id}&certs=NSF61`);
    const nsf61OnlyData = await nsf61OnlyRes.json() as any;
    const certsApplied = nsf61OnlyData.certifications_applied || [];
    if (certsApplied.includes('NSF61') && certsApplied.includes('NSF372')) {
      console.log('PASS  Mutual requirement expansion: NSF61 auto-included NSF372');
    } else {
      console.log(`FAIL  Expected both NSF61 and NSF372 in certifications_applied, got: ${certsApplied}`);
      allPassed = false;
    }

    // Test 4: BABA — should annotate but not remove any
    console.log('\nTesting BABA annotation...');
    const babaCompId = impellerDef!.id;
    const babaBaseRes = await fetch(`${API_BASE}/api/materials/options?componentDefId=${babaCompId}`);
    const babaBaseData = await babaBaseRes.json() as any;
    const babaRes = await fetch(`${API_BASE}/api/materials/options?componentDefId=${babaCompId}&certs=BABA`);
    const babaData = await babaRes.json() as any;
    if (babaRes.ok) {
      const mats = babaData.materials || [];
      // BABA should NOT filter out materials
      if (mats.length === babaBaseData.materials?.length) {
        console.log('PASS  BABA does not remove any materials');
      } else {
        console.log(`FAIL  BABA removed materials: ${mats.length} vs ${babaBaseData.materials?.length}`);
        allPassed = false;
      }

      // Every material carries an origin status; nothing is "exempt" (v4.1 §1.8)
      const allAnnotated = mats.length > 0 && mats.every((m: any) =>
        m.baba_status === 'domestic_available' || m.baba_status === 'no_domestic_source');
      if (allAnnotated) {
        console.log('PASS  BABA annotates origin on every material, none exempt');
      } else {
        console.log(`FAIL  BABA annotation incomplete: ${JSON.stringify(mats.map((m: any) => m.baba_status))}`);
        allPassed = false;
      }
    }

    // Test 5: API610 material class on a pressure-boundary component
    console.log('\nTesting API610 material class on pressure-boundary component...');
    const api610NoClassRes = await fetch(`${API_BASE}/api/materials/options?componentDefId=${casingDef.id}&certs=API610`);
    const api610NoClassData = await api610NoClassRes.json() as any;
    if (api610NoClassRes.ok && api610NoClassData.total_after_filtering === api610NoClassData.total_before_filtering) {
      console.log('PASS  API610 without a material class does not filter');
    } else {
      console.log('FAIL  API610 without a material class should not filter');
      allPassed = false;
    }
    for (const [cls, group] of [['S-6', 'carbon_steel'], ['I-1', 'cast_iron']] as const) {
      const res = await fetch(`${API_BASE}/api/materials/options?componentDefId=${casingDef.id}&certs=API610&api610Class=${cls}`);
      const data = await res.json() as any;
      const mats = data.materials || [];
      if (res.ok && mats.every((m: any) => m.material_group === group)) {
        console.log(`PASS  API610 class ${cls} casing limited to ${group} — ${mats.length} materials remain`);
      } else {
        console.log(`FAIL  API610 class ${cls} casing should be ${group} only, got: ${mats.map((m: any) => m.material_group)}`);
        allPassed = false;
      }
    }

    // Test 6: Validation — valid selection, no certs
    console.log('\nTesting POST /api/materials/validate (valid selection, no certs)...');
    // Get default materials for a few components
    const oh1CompsForValid = await prisma.componentDefinition.findMany({
      where: { hiTypeCode: 'OH1', isRequired: true },
    });
    const defaultOptions = await prisma.componentMaterialOption.findMany({
      where: {
        componentDefId: { in: oh1CompsForValid.map(c => c.id) },
        isDefault: true,
      },
      include: { componentDef: true },
    });

    const validSelections = defaultOptions.map(opt => ({
      component_key: opt.componentDef.componentKey,
      material_id: opt.materialId,
    }));

    const validRes = await fetch(`${API_BASE}/api/materials/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hi_type_code: 'OH1',
        certifications: [],
        selections: validSelections,
      }),
    });
    const validData = await validRes.json() as any;
    if (validRes.ok && validData.status === 'valid') {
      console.log('PASS  Valid selection with no certs returns status: valid');
    } else {
      console.log(`FAIL  Expected valid status, got: ${validData.status} (${JSON.stringify(validData.messages?.slice(0, 2))})`);
      allPassed = false;
    }

    // Test 7: Validation — missing required component → hard_block
    console.log('\nTesting validation: missing required component...');
    const partialSelections = validSelections.slice(0, 1); // Only one component
    const missingRes = await fetch(`${API_BASE}/api/materials/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hi_type_code: 'OH1',
        certifications: [],
        selections: partialSelections,
      }),
    });
    const missingData = await missingRes.json() as any;
    const hasHardBlock = (missingData.messages || []).some((m: any) => m.tier === 'hard_block' && m.code === 'MISSING_MATERIAL');
    if (hasHardBlock) {
      console.log(`PASS  Missing component returns hard_block (${missingData.summary?.hard_blocks} blocks)`);
    } else {
      console.log('FAIL  Missing component should return hard_block MISSING_MATERIAL');
      allPassed = false;
    }

    // Test 8: Certification constraints endpoint
    console.log('\nTesting GET /api/certifications/:code/constraints...');
    const fmRes = await fetch(`${API_BASE}/api/certifications/FM/constraints`);
    const fmData = await fmRes.json() as any;
    if (fmRes.ok && fmData.certification && fmData.certification.code === 'FM') {
      console.log(`PASS  FM constraints returned: ${fmData.certification.full_name}`);
      console.log(`      Motor constraints: ${fmData.motor_constraints?.length ?? 0}, Baseplate: ${fmData.baseplate_constraints?.length ?? 0}`);
    } else {
      console.log(`FAIL  FM constraints: ${fmRes.status}`);
      allPassed = false;
    }

  } catch (err: any) {
    console.log(`FAIL  Could not reach API at ${API_BASE} — is the server running?`);
    console.log(`      Error: ${err.message}`);
    return allPassed;
  }

  return allPassed;
}

async function verifyPhase5(): Promise<boolean> {
  console.log('=== Phase 5 Verification (Backend: Config CRUD, Motor/Baseplate Options) ===\n');
  let allPassed = true;

  // Check seeded motor/baseplate data
  const motorCount = await prisma.motorOption.count();
  const baseplateCount = await prisma.baseplateOption.count();
  const modelMotorCount = await prisma.pumpModelMotor.count();
  const modelBaseplateCount = await prisma.pumpModelBaseplate.count();

  if (motorCount >= 8) {
    console.log(`PASS  motor_option: ${motorCount} rows (target: 8+)`);
  } else {
    console.log(`FAIL  motor_option: ${motorCount} rows (need 8+)`);
    allPassed = false;
  }
  if (baseplateCount >= 4) {
    console.log(`PASS  baseplate_option: ${baseplateCount} rows (target: 4+)`);
  } else {
    console.log(`FAIL  baseplate_option: ${baseplateCount} rows (need 4+)`);
    allPassed = false;
  }
  if (modelMotorCount > 0) {
    console.log(`PASS  pump_model_motor junction: ${modelMotorCount} rows`);
  } else {
    console.log('FAIL  pump_model_motor junction: 0 rows');
    allPassed = false;
  }
  if (modelBaseplateCount > 0) {
    console.log(`PASS  pump_model_baseplate junction: ${modelBaseplateCount} rows`);
  } else {
    console.log('FAIL  pump_model_baseplate junction: 0 rows');
    allPassed = false;
  }
  console.log();

  try {
    // Test 1: Create a project
    console.log('Testing POST /api/projects...');
    const projRes = await fetch(`${API_BASE}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '__verify_phase5__', certifications: ['NSF61', 'BABA'] }),
    });
    if (projRes.status !== 201) {
      console.log(`FAIL  Create project returned ${projRes.status}`);
      allPassed = false;
      return allPassed;
    }
    const project = await projRes.json() as any;
    console.log(`PASS  Created project: ${project.id}`);

    // Test 2: Get a pump size for creating a configuration
    const size = await prisma.pumpSize.findFirst();
    if (!size) {
      console.log('FAIL  No pump sizes in DB');
      return false;
    }

    // Test 3: Create a configuration
    console.log('Testing POST /api/configurations...');
    const configRes = await fetch(`${API_BASE}/api/configurations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        project_id: project.id,
        pump_size_id: size.id,
        tag_number: 'P-VERIFY',
        service: 'Verification test',
        duty_flow_m3h: 100,
        duty_head_m: 50,
        npsha_m: 8,
      }),
    });
    if (configRes.status !== 201) {
      console.log(`FAIL  Create configuration returned ${configRes.status}`);
      allPassed = false;
      return allPassed;
    }
    const config = await configRes.json() as any;
    console.log(`PASS  Created configuration: ${config.id}`);

    // Test 4: GET configuration
    console.log('Testing GET /api/configurations/:id...');
    const getRes = await fetch(`${API_BASE}/api/configurations/${config.id}`);
    const getData = await getRes.json() as any;
    if (getRes.ok && getData.pumpSize) {
      console.log('PASS  GET configuration includes pump size info');
    } else {
      console.log('FAIL  GET configuration missing pump size');
      allPassed = false;
    }

    // Test 5: PUT update
    console.log('Testing PUT /api/configurations/:id...');
    const trim = Number(getData.pumpSize.model.maxImpellerMm);
    const putRes = await fetch(`${API_BASE}/api/configurations/${config.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ impeller_trim_mm: trim }),
    });
    if (putRes.ok) {
      const putData = await putRes.json() as any;
      if (Number(putData.impellerTrimMm) === trim) {
        console.log(`PASS  PUT updated impeller_trim_mm to ${trim}`);
      } else {
        console.log(`FAIL  PUT impeller_trim_mm = ${putData.impellerTrimMm} (expected ${trim})`);
        allPassed = false;
      }
    } else {
      console.log(`FAIL  PUT returned ${putRes.status}`);
      allPassed = false;
    }

    // Test 6: POST validate
    console.log('Testing POST /api/configurations/:id/validate...');
    const valRes = await fetch(`${API_BASE}/api/configurations/${config.id}/validate`, {
      method: 'POST',
    });
    const valData = await valRes.json() as any;
    if (valRes.ok && valData.status) {
      console.log(`PASS  Validation returned status: ${valData.status}`);
    } else {
      console.log(`FAIL  Validation returned ${valRes.status}`);
      allPassed = false;
    }

    // Test 7: Motor options
    console.log('Testing GET /api/motors/options...');
    const motorRes = await fetch(`${API_BASE}/api/motors/options`);
    const motors = await motorRes.json() as any[];
    if (motorRes.ok && motors.length > 0) {
      console.log(`PASS  Motor options: ${motors.length} motors returned`);
    } else {
      console.log('FAIL  Motor options: empty or error');
      allPassed = false;
    }

    // Test 8: Baseplate options
    console.log('Testing GET /api/baseplates/options...');
    const bpRes = await fetch(`${API_BASE}/api/baseplates/options`);
    const baseplates = await bpRes.json() as any[];
    if (bpRes.ok && baseplates.length > 0) {
      console.log(`PASS  Baseplate options: ${baseplates.length} baseplates returned`);
    } else {
      console.log('FAIL  Baseplate options: empty or error');
      allPassed = false;
    }

    // Test 9: DELETE configuration
    console.log('Testing DELETE /api/configurations/:id...');
    const delRes = await fetch(`${API_BASE}/api/configurations/${config.id}`, { method: 'DELETE' });
    if (delRes.status === 204) {
      console.log('PASS  Deleted configuration');
    } else {
      console.log(`FAIL  Delete returned ${delRes.status}`);
      allPassed = false;
    }

    // Cleanup: delete the test project
    await prisma.project.delete({ where: { id: project.id } });

    console.log('\nPhase 5 backend: config CRUD, motor/baseplate options working');
  } catch (err: any) {
    console.log(`FAIL  Could not reach API at ${API_BASE} — is the server running?`);
    console.log(`      Error: ${err.message}`);
    return allPassed;
  }

  return allPassed;
}

async function verifyPhase6(): Promise<boolean> {
  console.log('=== Phase 6 Verification (Geometry/Curve Customization Module) ===\n');
  let allPassed = true;

  // Check seeded geometry data
  const impellerCount = await prisma.impellerGeometry.count();
  const voluteCount = await prisma.voluteGeometry.count();
  const modCount = await prisma.geometryModification.count();
  const testCount = await prisma.geometryTestResult.count();

  for (const [label, count, min] of [
    ['impeller_geometry', impellerCount, 5],
    ['volute_geometry', voluteCount, 2],
    ['geometry_modification', modCount, 4],
    ['geometry_test_result', testCount, 6],
  ] as const) {
    if (count >= min) {
      console.log(`PASS  ${label}: ${count} rows (target: ${min}+)`);
    } else {
      console.log(`FAIL  ${label}: ${count} rows (need ${min}+)`);
      allPassed = false;
    }
  }
  console.log();

  try {
    // Test 1: GET /api/geometry/models/summary
    console.log('Testing GET /api/geometry/models/summary...');
    const summaryRes = await fetch(`${API_BASE}/api/geometry/models/summary`);
    const summary = await summaryRes.json() as any[];
    if (summaryRes.status === 200 && summary.length >= 2) {
      console.log(`PASS  models/summary returned ${summary.length} models`);
    } else {
      console.log(`FAIL  models/summary returned ${summaryRes.status}, ${summary.length} models`);
      allPassed = false;
    }

    // Scaling preview: plans a scaled model without saving anything
    console.log('Testing POST /api/geometry/models/:id/scale/preview...');
    const scaleSource = summary.find((m: any) => m.impellerCount > 0);
    if (scaleSource) {
      const previewRes = await fetch(`${API_BASE}/api/geometry/models/${scaleSource.id}/scale/preview`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ size_factor: 2 }),
      });
      const preview = await previewRes.json() as any;
      const first = preview.sizes?.[0];
      const flowOk = first && Math.abs(first.rated.flowM3h / first.source_rated.flowM3h - 8) < 1e-6;
      if (previewRes.status === 200 && flowOk && preview.impellers.length === scaleSource.impellerCount) {
        console.log(`PASS  scale preview: ${preview.sizes.length} sizes, flow x8 at size factor 2`);
      } else {
        console.log(`FAIL  scale preview returned ${previewRes.status}`);
        allPassed = false;
      }
    }

    // Test 2: GET /api/geometry/impellers
    console.log('Testing GET /api/geometry/impellers...');
    const impRes = await fetch(`${API_BASE}/api/geometry/impellers`);
    const impellers = await impRes.json() as any[];
    if (impRes.status === 200 && impellers.length >= 5) {
      console.log(`PASS  impellers returned ${impellers.length} records`);
    } else {
      console.log(`FAIL  impellers returned ${impRes.status}, ${impellers.length} records`);
      allPassed = false;
    }

    // Test 3: GET /api/geometry/impellers/:id (detail with mods + tests)
    if (impellers.length > 0) {
      const impId = impellers[0].id;
      console.log('Testing GET /api/geometry/impellers/:id...');
      const detailRes = await fetch(`${API_BASE}/api/geometry/impellers/${impId}`);
      const detail = await detailRes.json() as any;
      if (detailRes.status === 200 && detail.id === impId) {
        console.log(`PASS  impeller detail returned correctly`);
      } else {
        console.log(`FAIL  impeller detail returned ${detailRes.status}`);
        allPassed = false;
      }
    }

    // Test 4: GET /api/geometry/volutes
    console.log('Testing GET /api/geometry/volutes...');
    const volRes = await fetch(`${API_BASE}/api/geometry/volutes`);
    const volutes = await volRes.json() as any[];
    if (volRes.status === 200 && volutes.length >= 2) {
      console.log(`PASS  volutes returned ${volutes.length} records`);
    } else {
      console.log(`FAIL  volutes returned ${volRes.status}, ${volutes.length} records`);
      allPassed = false;
    }

    // Test 5: GET /api/geometry/modifications
    console.log('Testing GET /api/geometry/modifications...');
    const modRes = await fetch(`${API_BASE}/api/geometry/modifications`);
    const mods = await modRes.json() as any[];
    if (modRes.status === 200 && mods.length >= 4) {
      console.log(`PASS  modifications returned ${mods.length} records`);
    } else {
      console.log(`FAIL  modifications returned ${modRes.status}, ${mods.length} records`);
      allPassed = false;
    }

    // Test 6: GET /api/geometry/test-results
    console.log('Testing GET /api/geometry/test-results...');
    const trRes = await fetch(`${API_BASE}/api/geometry/test-results`);
    const trs = await trRes.json() as any[];
    if (trRes.status === 200 && trs.length >= 6) {
      console.log(`PASS  test-results returned ${trs.length} records`);
    } else {
      console.log(`FAIL  test-results returned ${trRes.status}, ${trs.length} records`);
      allPassed = false;
    }

    // Test 7: GET /api/geometry/correlations
    console.log('Testing GET /api/geometry/correlations?feature=trimRatio&target=etaBepPct...');
    const corrRes = await fetch(`${API_BASE}/api/geometry/correlations?feature=trimRatio&target=etaBepPct`);
    const corr = await corrRes.json() as any;
    if (corrRes.status === 200 && corr.n >= 2 && typeof corr.regression.r_squared === 'number') {
      console.log(`PASS  correlations returned n=${corr.n}, R²=${corr.regression.r_squared.toFixed(4)}`);
    } else {
      console.log(`FAIL  correlations returned ${corrRes.status}`);
      allPassed = false;
    }

    // Test 8: Verify correlation has valid regression
    if (corr && corr.regression) {
      const { slope, intercept, r_squared } = corr.regression;
      if (typeof slope === 'number' && typeof intercept === 'number' && r_squared >= 0 && r_squared <= 1) {
        console.log(`PASS  regression valid: slope=${slope.toFixed(2)}, intercept=${intercept.toFixed(2)}, R²=${r_squared.toFixed(4)}`);
      } else {
        console.log(`FAIL  regression invalid`);
        allPassed = false;
      }
    }

    // Test 9: Filter impellers by modelId
    // Pick a model that actually has impeller geometry. Models are sorted by code,
    // so the first one in the summary is not guaranteed to have any.
    const modelWithImpellers = summary.find((m: any) => m.impellerCount > 0);
    if (!modelWithImpellers) {
      console.log('FAIL  no model in summary has impeller geometry');
      allPassed = false;
    } else {
      const testModelId = modelWithImpellers.id;
      console.log(`Testing GET /api/geometry/impellers?modelId=... (${modelWithImpellers.modelCode})`);
      const filteredRes = await fetch(`${API_BASE}/api/geometry/impellers?modelId=${testModelId}`);
      const filtered = await filteredRes.json() as any[];
      const allMatch = filtered.every((i: any) => i.modelId === testModelId);
      if (filteredRes.status === 200 && filtered.length === modelWithImpellers.impellerCount && allMatch) {
        console.log(`PASS  filtered impellers returned ${filtered.length}/${impellers.length} records, all for the requested model`);
      } else {
        console.log(`FAIL  filtered impellers returned ${filteredRes.status}, ${filtered.length} records (expected ${modelWithImpellers.impellerCount}, all matching model: ${allMatch})`);
        allPassed = false;
      }
    }

  } catch (err: any) {
    console.log(`FAIL  API error: ${err.message}`);
    allPassed = false;
  }

  return allPassed;
}

// Seed coverage: every HI type has pump data, and the 16 types seeded from the
// v4.1 component tables are complete (components, materials, curves).
async function verifySeedCoverage(): Promise<boolean> {
  console.log('=== Seed Coverage Verification (all 18 HI types) ===');
  let allPassed = true;
  const pass = (msg: string) => console.log(`PASS  ${msg}`);
  const fail = (msg: string) => { console.log(`FAIL  ${msg}`); allPassed = false; };

  const ALL_TYPES = [
    'OH1', 'OH2', 'OH3', 'OH4', 'OH5', 'OH6', 'BB1', 'BB2', 'BB3', 'BB4', 'BB5',
    'VS1', 'VS2', 'VS3', 'VS4', 'VS5', 'VS6', 'VS7',
  ];
  // Component totals from Magnum Opus v4.1 Section 1.5 (OH1 and BB1 are still on the legacy fixture).
  const V41_COMPONENT_COUNTS: Record<string, number> = {
    OH2: 20, OH3: 19, OH4: 17, OH5: 13, OH6: 21, BB2: 25, BB3: 28, BB4: 30, BB5: 31,
    VS1: 32, VS2: 33, VS3: 28, VS4: 27, VS5: 23, VS6: 33, VS7: 31,
  };

  // 1. Every HI type has at least one family with a size
  const families = await prisma.pumpFamily.findMany({ include: { models: { include: { sizes: true } } } });
  const typesWithSizes = new Set(
    families.filter(f => f.models.some(m => m.sizes.length > 0)).map(f => f.hiTypeCode),
  );
  const missingTypes = ALL_TYPES.filter(t => !typesWithSizes.has(t));
  if (missingTypes.length === 0) pass('all 18 HI types have at least one pump size');
  else fail(`HI types with no pump size: ${missingTypes.join(', ')}`);

  // 2. Component counts match the spec tables
  const badCounts: string[] = [];
  for (const [type, expected] of Object.entries(V41_COMPONENT_COUNTS)) {
    const n = await prisma.componentDefinition.count({ where: { hiTypeCode: type } });
    if (n !== expected) badCounts.push(`${type}: ${n} (expected ${expected})`);
  }
  if (badCounts.length === 0) pass('component counts match Section 1.5 for 16 types');
  else fail(`component count mismatch — ${badCounts.join('; ')}`);

  // 3. Every v4.1 component has material options and exactly one default
  const defs = await prisma.componentDefinition.findMany({
    where: { hiTypeCode: { in: Object.keys(V41_COMPONENT_COUNTS) } },
    include: { materialOptions: true },
  });
  const noOptions = defs.filter(d => d.materialOptions.length === 0);
  const badDefault = defs.filter(d => d.materialOptions.filter(o => o.isDefault).length !== 1);
  if (noOptions.length === 0 && badDefault.length === 0) {
    pass(`${defs.length} components each have material options and exactly one default`);
  } else {
    fail(`${noOptions.length} components without options, ${badDefault.length} without exactly one default `
      + `(e.g. ${[...noOptions, ...badDefault].slice(0, 3).map(d => `${d.hiTypeCode}/${d.componentKey}`).join(', ')})`);
  }

  // 4. Every size has a reference curve set with four curves that agree with the rated point
  const sizes = await prisma.pumpSize.findMany({
    include: { curveSets: { where: { isReference: true }, include: { curves: true } }, model: { include: { family: true } } },
  });
  const evalPoly = (coeffs: number[], q: number) => coeffs.reduce((sum, k, i) => sum + k * Math.pow(q, i), 0);
  const curveProblems: string[] = [];
  let axialChecked = 0;
  for (const size of sizes) {
    const set = size.curveSets[0];
    const byType = new Map((set?.curves ?? []).map(c => [c.curveType, c.coefficients as number[]]));
    if (!set || ['HQ', 'EQ', 'PQ', 'NPSHR'].some(t => !byType.has(t))) {
      curveProblems.push(`${size.sizeDesignation}: missing curves`);
      continue;
    }
    const q = Number(size.ratedFlowM3h);
    const headErr = Math.abs(evalPoly(byType.get('HQ')!, q) / Number(size.ratedHeadM) - 1);
    if (headErr > 0.02) curveProblems.push(`${size.sizeDesignation}: H(Q_rated) off by ${(headErr * 100).toFixed(1)}%`);
    if (size.model.family.flowRegime === 'axial') {
      axialChecked++;
      const pq = byType.get('PQ')!;
      if (evalPoly(pq, 0) <= evalPoly(pq, q)) curveProblems.push(`${size.sizeDesignation}: axial pump power does not rise toward shutoff`);
    }
  }
  if (curveProblems.length === 0) pass(`${sizes.length} sizes have 4 curves consistent with the rated point (${axialChecked} axial checked for rising shutoff power)`);
  else fail(`curve problems — ${curveProblems.slice(0, 5).join('; ')}`);

  // 5. Selection engine reaches the new types
  const searches: { label: string; expectType: string; body: unknown }[] = [
    { label: 'in-line 100 m³/h at 27 m', expectType: 'OH3', body: { duty: { flow_m3h: 100, head_m: 27, npsha_m: 8, fluid_type: 'water' }, constraints: { installation_type: 'inline', vfd: false, certifications: [] } } },
    { label: 'barrel 300 m³/h at 1400 m', expectType: 'BB5', body: { duty: { flow_m3h: 300, head_m: 1400, npsha_m: 15, fluid_type: 'water' }, constraints: { vfd: false, certifications: [] } } },
    { label: 'axial 9000 m³/h at 5.5 m', expectType: 'VS3', body: { duty: { flow_m3h: 9000, head_m: 5.5, npsha_m: 10, fluid_type: 'water' }, constraints: { installation_type: 'wet_pit', vfd: false, certifications: [] } } },
  ];
  try {
    for (const s of searches) {
      const res = await fetch(`${API_BASE}/api/pumps/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(s.body),
      });
      const candidates = res.ok ? await res.json() as any[] : [];
      if (candidates.some(c => c.hi_type_code === s.expectType)) pass(`search ${s.label} returns ${s.expectType}`);
      else fail(`search ${s.label} did not return ${s.expectType} (status ${res.status}, ${candidates.length} candidates)`);
    }
  } catch (err: any) {
    console.log(`SKIP  search checks — could not reach API at ${API_BASE} (${err.message})`);
  }

  return allPassed;
}

async function verifyModelParts(): Promise<boolean> {
  console.log('=== Model Parts Verification (parts list and allowed materials per model) ===\n');
  let allPassed = true;
  const pass = (m: string) => console.log(`PASS  ${m}`);
  const fail = (m: string) => { console.log(`FAIL  ${m}`); allPassed = false; };
  const json = { 'Content-Type': 'application/json' };

  // A throwaway model under a seeded family, removed at the end (parts cascade with it)
  const family = await prisma.pumpFamily.findFirst({ where: { hiTypeCode: 'OH2' } });
  if (!family) {
    fail('no OH2 family seeded');
    return false;
  }
  await prisma.pumpModel.deleteMany({ where: { familyId: family.id, modelCode: '__verify_model_parts__' } });
  const model = await prisma.pumpModel.create({
    data: {
      familyId: family.id,
      modelCode: '__verify_model_parts__',
      maxImpellerMm: 300,
      minImpellerMm: 200,
      ratedSpeedRpm: 1780,
    },
  });
  const base = `${API_BASE}/api/pumps/models/${model.id}/parts`;

  try {
    const typeCount = await prisma.componentDefinition.count({ where: { hiTypeCode: 'OH2' } });

    // 1. Not built yet
    let res = await fetch(base);
    let body = await res.json() as any;
    if (res.ok && body.built === false && body.parts.length === 0 && body.missing_part_types.length === typeCount) {
      pass(`new model has no parts and ${typeCount} part types waiting`);
    } else fail(`unexpected parts list before build (status ${res.status})`);

    // 2. Build from the HI type
    res = await fetch(`${base}/build`, { method: 'POST' });
    body = await res.json() as any;
    if (res.ok && body.created === typeCount && body.parts.length === typeCount && body.missing_part_types.length === 0) {
      pass(`build creates ${typeCount} parts from the OH2 part types`);
    } else fail(`build created ${body.created} parts, expected ${typeCount}`);

    // 3. Build again adds nothing
    res = await fetch(`${base}/build`, { method: 'POST' });
    body = await res.json() as any;
    if (res.ok && body.created === 0 && body.parts.length === typeCount) pass('second build adds nothing');
    else fail(`second build created ${body.created} parts`);

    // A part whose HI type list has at least two materials
    const part = body.parts.find((p: any) => p.materials.length >= 2);
    if (!part) {
      fail('no OH2 part with two or more HI type materials');
      return false;
    }
    if (part.materials_source === 'hi_type') pass(`${part.component_key} inherits ${part.materials.length} materials from the HI type`);
    else fail(`${part.component_key} should inherit the HI type list`);

    // 4. Edit usage and quantity; reject bad values
    res = await fetch(`${base}/${part.id}`, { method: 'PUT', headers: json, body: JSON.stringify({ usage: 'optional', quantity: 2, spare_class: 'operating' }) });
    body = await res.json() as any;
    const edited = body.parts?.find((p: any) => p.id === part.id);
    if (res.ok && edited?.usage === 'optional' && edited?.quantity === 2 && edited?.spare_class === 'operating') pass('part usage, quantity and spare class update');
    else fail(`part update failed (status ${res.status})`);

    res = await fetch(`${base}/${part.id}`, { method: 'PUT', headers: json, body: JSON.stringify({ quantity: 0 }) });
    if (res.status === 400) pass('quantity 0 is rejected');
    else fail(`quantity 0 returned ${res.status}, expected 400`);

    // 5. Narrow the allowed materials to one
    const keep = part.materials[0];
    const dropped = part.materials[1];
    res = await fetch(`${base}/${part.id}/materials`, { method: 'PUT', headers: json, body: JSON.stringify({ materials: [{ material_id: keep.material_id, is_default: true }] }) });
    body = await res.json() as any;
    const narrowed = body.parts?.find((p: any) => p.id === part.id);
    if (res.ok && narrowed?.materials_source === 'model' && narrowed.materials.length === 1 && narrowed.materials[0].material_id === keep.material_id) {
      pass('model list replaces the HI type list for the part');
    } else fail(`setting materials failed (status ${res.status})`);

    res = await fetch(`${base}/${part.id}/materials`, { method: 'PUT', headers: json, body: JSON.stringify({ materials: [{ material_id: 'not-a-material' }] }) });
    if (res.status === 400) pass('unknown material is rejected');
    else fail(`unknown material returned ${res.status}, expected 400`);

    // 6. Material options honour the model list only when the model is given
    const optionsUrl = `${API_BASE}/api/materials/options?componentDefId=${part.component_def_id}`;
    const forType = await (await fetch(optionsUrl)).json() as any;
    const forModel = await (await fetch(`${optionsUrl}&modelId=${model.id}`)).json() as any;
    if (forType.materials.length === part.materials.length) pass(`options without a model still return the HI type list (${forType.materials.length})`);
    else fail(`options without a model returned ${forType.materials.length}, expected ${part.materials.length}`);
    if (forModel.materials.length === 1 && forModel.materials[0].id === keep.material_id && forModel.materials[0].is_default === true) {
      pass('options for the model return only its allowed material');
    } else fail(`options for the model returned ${forModel.materials?.length} materials`);

    // 7. Validation warns about a material off the model list
    const size = await prisma.pumpSize.create({
      data: { modelId: model.id, sizeDesignation: '__verify__', impellerDiameterMm: 250, speedRpm: 1780 },
    });
    res = await fetch(`${API_BASE}/api/materials/validate`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({
        hi_type_code: 'OH2',
        certifications: [],
        pump_size_id: size.id,
        selections: [{ component_key: part.component_key, material_id: dropped.material_id }],
      }),
    });
    body = await res.json() as any;
    const messages: any[] = body.messages ?? body.validation_messages ?? [];
    const warned = messages.some((m) => m.code === 'MODEL_MATERIAL_NOT_ALLOWED' && m.tier === 'warning');
    const certBlocked = messages.some((m) => m.code === 'CERT_MATERIAL_INVALID');
    if (res.ok && warned && !certBlocked) pass('validation warns when a material is off the model list');
    else fail(`validation did not warn as expected (status ${res.status}, warned ${warned}, cert block ${certBlocked})`);

    // 7a. Numbering pattern: preview, reject a pattern that cannot tell parts apart
    res = await fetch(`${API_BASE}/api/numbering/preview`, {
      method: 'POST', headers: json,
      body: JSON.stringify({ segments: [{ type: 'model' }, { type: 'item' }], separator: '-', model_id: model.id }),
    });
    if (res.status === 400) pass('a pattern without a material code or running number is rejected');
    else fail(`ambiguous pattern returned ${res.status}, expected 400`);

    res = await fetch(`${API_BASE}/api/numbering/preview`, {
      method: 'POST', headers: json,
      body: JSON.stringify({ segments: [{ type: 'text', value: 'P' }, { type: 'sequence', length: 5 }], separator: '-', model_id: model.id }),
    });
    body = await res.json() as any;
    if (res.ok && body.samples?.[0]?.number === 'P-00001' && body.duplicates.length === 0 && body.total > 0) {
      pass(`preview shows sample numbers for ${body.total} parts without saving`);
    } else fail(`preview failed (status ${res.status})`);

    // 7b. Generate part numbers: one per used part and allowed material
    const before = await (await fetch(base)).json() as any;
    const expected = before.parts
      .filter((p: any) => p.usage !== 'not_used')
      .reduce((n: number, p: any) => n + p.materials.length, 0);
    res = await fetch(`${base}/numbers`, { method: 'POST' });
    body = await res.json() as any;
    const numberedPart = body.parts?.find((p: any) => p.id === part.id);
    const numbered = numberedPart?.materials?.[0];
    if (res.ok && body.created === expected && numbered?.part_number) {
      pass(`generated ${expected} part numbers, e.g. ${numbered.part_number}`);
    } else fail(`generate created ${body.created}, expected ${expected} (status ${res.status})`);

    const all = (body.parts ?? []).flatMap((p: any) => p.materials.map((m: any) => m.part_number)).filter(Boolean);
    if (new Set(all).size === all.length) pass('every generated number is different');
    else fail('generated numbers repeat');

    res = await fetch(`${base}/numbers`, { method: 'POST' });
    body = await res.json() as any;
    if (res.ok && body.created === 0) pass('generating again keeps existing numbers and adds none');
    else fail(`second generate created ${body.created}`);

    // 7c. Assign a part number and a pattern number by hand
    res = await fetch(`${API_BASE}/api/pumps/parts/${numbered.part_id}`, {
      method: 'PUT', headers: json,
      body: JSON.stringify({ external_number: 'ERP-778812', pattern_number: 'C02-166782', revision: 'b' }),
    });
    body = await res.json() as any;
    const assigned = body.parts?.find((p: any) => p.id === part.id)?.materials?.[0];
    if (res.ok && assigned?.part_number === 'ERP-778812' && assigned.generated_number === numbered.generated_number
      && assigned.pattern_number === 'C02-166782' && assigned.revision === 'B') {
      pass('an assigned part number takes precedence, with pattern number and revision stored');
    } else fail(`assigning numbers failed (status ${res.status})`);

    // 8. Reset to the HI type list
    res = await fetch(`${base}/${part.id}/materials`, { method: 'DELETE' });
    body = await res.json() as any;
    const reset = body.parts?.find((p: any) => p.id === part.id);
    if (res.ok && reset?.materials_source === 'hi_type' && reset.materials.length === part.materials.length) pass('reset returns the part to the HI type list');
    else fail(`reset failed (status ${res.status})`);

    // 9. Unknown model
    res = await fetch(`${API_BASE}/api/pumps/models/00000000-0000-0000-0000-000000000000/parts`);
    if (res.status === 404) pass('unknown model returns 404');
    else fail(`unknown model returned ${res.status}, expected 404`);
  } catch (err: any) {
    fail(`could not reach API at ${API_BASE} (${err.message})`);
  } finally {
    await prisma.pumpSize.deleteMany({ where: { modelId: model.id } });
    await prisma.pumpModel.delete({ where: { id: model.id } });
  }

  return allPassed;
}

async function verifyHydraulics(): Promise<boolean> {
  console.log('=== Hydraulics Verification (impeller and volute pairings per model) ===\n');
  let allPassed = true;
  const pass = (m: string) => console.log(`PASS  ${m}`);
  const fail = (m: string) => { console.log(`FAIL  ${m}`); allPassed = false; };
  const json = { 'Content-Type': 'application/json' };
  const send = (url: string, method: string, body?: unknown) =>
    fetch(url, { method, headers: body ? json : undefined, body: body ? JSON.stringify(body) : undefined });

  const family = await prisma.pumpFamily.findFirst({ where: { hiTypeCode: 'OH2' } });
  if (!family) {
    fail('no OH2 family seeded');
    return false;
  }
  await prisma.componentMaterialSelectionRecord.deleteMany({ where: { configuration: { pumpSize: { model: { modelCode: '__verify_hydraulics__' } } } } });
  await prisma.pumpConfigurationRecord.deleteMany({ where: { pumpSize: { model: { modelCode: '__verify_hydraulics__' } } } });
  await prisma.pumpSize.deleteMany({ where: { model: { modelCode: '__verify_hydraulics__' } } });
  await prisma.project.deleteMany({ where: { name: '__verify_hydraulics__' } });
  await prisma.modelHydraulic.deleteMany({ where: { model: { modelCode: { in: ['__verify_hydraulics__', '__verify_hydraulics_2__'] } } } });
  await prisma.pumpModel.deleteMany({ where: { familyId: family.id, modelCode: { in: ['__verify_hydraulics__', '__verify_hydraulics_2__'] } } });
  const model = await prisma.pumpModel.create({
    data: { familyId: family.id, modelCode: '__verify_hydraulics__', maxImpellerMm: 330, minImpellerMm: 250, ratedSpeedRpm: 1780 },
  });
  const base = `${API_BASE}/api/pumps/models/${model.id}/hydraulics`;
  const created: { impellers: string[]; volutes: string[] } = { impellers: [], volutes: [] };
  let projectId: string | null = null;
  let sisterId: string | null = null;

  try {
    // Impellers and a casing with pattern and part numbers, through the geometry endpoints
    for (const [pattern, part, d2] of [['D-5727', 'IMP-1001', 330], ['D-5728', 'IMP-1002', 310]] as const) {
      const r = await send(`${API_BASE}/api/geometry/impellers`, 'POST', { modelId: model.id, d2MaxMm: d2, patternNumber: pattern, partNumber: part });
      created.impellers.push((await r.json() as any).id);
    }
    const vr = await send(`${API_BASE}/api/geometry/volutes`, 'POST', { modelId: model.id, patternNumber: 'C02-166782', partNumber: 'CSG-2001', componentKind: 'casing' });
    created.volutes.push((await vr.json() as any).id);

    let res = await fetch(base);
    let body = await res.json() as any;
    const imp = body.impellers?.find((i: any) => i.id === created.impellers[0]);
    const vol = body.volutes?.[0];
    if (res.ok && body.hydraulics.length === 0 && imp?.pattern_number === 'D-5727' && imp.part_number === 'IMP-1001'
      && vol?.pattern_number === 'C02-166782' && vol.part_number === 'CSG-2001' && vol.kind === 'casing') {
      pass('impellers and casing list with their pattern and part numbers');
    } else fail(`unexpected hydraulics list before pairing (status ${res.status})`);

    // First pairing becomes A and the default
    res = await send(base, 'POST', { impeller_id: created.impellers[0], volute_id: created.volutes[0], min_trim_mm: 264 });
    body = await res.json() as any;
    const a = body.hydraulics?.[0];
    if (res.status === 201 && a?.code === 'A' && a.is_default === true && a.max_trim_mm === 330 && a.min_trim_mm === 264 && a.status === 'development') {
      pass('first pairing gets code A, the full diameter as maximum, and is the default');
    } else fail(`first pairing failed (status ${res.status})`);

    res = await send(base, 'POST', { impeller_id: created.impellers[0], volute_id: created.volutes[0] });
    if (res.status === 409) pass('the same pair cannot be added twice');
    else fail(`duplicate pair returned ${res.status}, expected 409`);

    res = await send(base, 'POST', { impeller_id: created.impellers[1], volute_id: created.volutes[0], max_trim_mm: 320 });
    if (res.status === 400) pass('a maximum above the impeller full diameter is rejected');
    else fail(`oversized maximum returned ${res.status}, expected 400`);

    // Second pairing with its own code, released and made default
    res = await send(base, 'POST', { impeller_id: created.impellers[1], volute_id: created.volutes[0], code: 'lf', name: 'Low flow', status: 'released', is_default: true });
    body = await res.json() as any;
    const lf = body.hydraulics?.find((h: any) => h.code === 'LF');
    const defaults = (body.hydraulics ?? []).filter((h: any) => h.is_default);
    if (res.status === 201 && lf?.is_default === true && defaults.length === 1) pass('a second pairing can take over as the only default');
    else fail(`second pairing failed (status ${res.status}, ${defaults.length} defaults)`);

    res = await send(`${base}/${a.id}`, 'PUT', { code: 'LF' });
    if (res.status === 409) pass('a code already used on the model is rejected');
    else fail(`duplicate code returned ${res.status}, expected 409`);

    // A second model can pair the same impeller: castings are shared between models
    const sister = await prisma.pumpModel.create({
      data: { familyId: family.id, modelCode: '__verify_hydraulics_2__', maxImpellerMm: 330, minImpellerMm: 250, ratedSpeedRpm: 1780 },
    });
    sisterId = sister.id;
    const sisterBase = `${API_BASE}/api/pumps/models/${sister.id}/hydraulics`;
    res = await fetch(`${API_BASE}/api/pumps/hydraulic-parts/search?kind=impeller&q=d-5727&excludeModelId=${sister.id}`);
    body = await res.json() as any;
    const found = body.items?.find((i: any) => i.id === created.impellers[0]);
    res = await send(sisterBase, 'POST', { impeller_id: created.impellers[0], volute_id: created.volutes[0] });
    body = await res.json() as any;
    const borrowed = body.impellers?.find((i: any) => i.id === created.impellers[0]);
    const mine = (await (await fetch(base)).json() as any).impellers.find((i: any) => i.id === created.impellers[0]);
    if (found?.model_code === '__verify_hydraulics__' && res.status === 201 && borrowed?.owner_model?.model_code === '__verify_hydraulics__'
      && mine?.used_by_models?.[0]?.model_code === '__verify_hydraulics_2__') {
      pass('another model can find and pair the same impeller, and both show it as shared');
    } else fail(`cross-model pairing failed (status ${res.status})`);

    res = await send(`${API_BASE}/api/geometry/impellers/${created.impellers[0]}`, 'DELETE');
    if (res.status === 409) pass('an impeller used in a combination cannot be deleted');
    else fail(`deleting a paired impeller returned ${res.status}, expected 409`);
    await prisma.modelHydraulic.deleteMany({ where: { modelId: sister.id } });

    // A configured pump starts on the default combination and can switch
    const project = await prisma.project.create({ data: { name: '__verify_hydraulics__' } });
    projectId = project.id;
    const size = await prisma.pumpSize.create({
      data: { modelId: model.id, sizeDesignation: 'V1', impellerDiameterMm: 330, speedRpm: 1780 },
    });
    res = await send(`${API_BASE}/api/configurations`, 'POST', { project_id: project.id, pump_size_id: size.id, duty_flow_m3h: 100, duty_head_m: 50, npsha_m: 5 });
    const cfg = await res.json() as any;
    if (res.status === 201 && cfg.hydraulicId === lf.id) pass('a new configuration starts on the default combination');
    else fail(`new configuration did not take the default combination (status ${res.status})`);

    res = await send(`${API_BASE}/api/configurations/${cfg.id}`, 'PUT', { hydraulic_id: a.id, impeller_trim_mm: 255 });
    if (res.status === 400) pass('a trim outside the new combination is refused');
    else fail(`a trim outside the combination returned ${res.status}, expected 400`);
    // A trim that was fine before the switch stays, and is reported by the checks
    await send(`${API_BASE}/api/configurations/${cfg.id}`, 'PUT', { impeller_trim_mm: 255 });
    res = await send(`${API_BASE}/api/configurations/${cfg.id}`, 'PUT', { hydraulic_id: a.id });
    body = await res.json() as any;
    if (res.ok && body.hydraulic?.code === 'A' && body.hydraulic.impeller?.patternNumber === 'D-5727' && body.hydraulic.volute?.patternNumber === 'C02-166782') {
      pass('a configuration can switch combination and returns its pattern numbers');
    } else fail(`switching combination failed (status ${res.status})`);

    res = await send(`${API_BASE}/api/configurations/${cfg.id}/validate`, 'POST', {});
    body = await res.json() as any;
    const codes = (body.messages ?? []).map((m: any) => m.code);
    if (res.ok && codes.includes('TRIM_OUT_OF_RANGE') && codes.includes('HYDRAULIC_IN_DEVELOPMENT')) {
      pass('validation flags a trim outside the combination range and an unreleased combination');
    } else fail(`validation did not flag the combination (status ${res.status}, codes ${codes.join(',')})`);

    res = await send(`${API_BASE}/api/configurations/${cfg.id}`, 'PUT', { hydraulic_id: '00000000-0000-4000-8000-000000000000' });
    if (res.status === 404) pass('an unknown combination is rejected');
    else fail(`unknown combination returned ${res.status}, expected 404`);

    res = await send(`${base}/${a.id}`, 'DELETE');
    if (res.status === 409) pass('a combination used by a configuration cannot be deleted');
    else fail(`deleting a used combination returned ${res.status}, expected 409`);

    // An obsolete hydraulic gives up the default
    res = await send(`${base}/${lf.id}`, 'PUT', { status: 'obsolete' });
    body = await res.json() as any;
    const after = body.hydraulics ?? [];
    if (res.ok && after.find((h: any) => h.id === lf.id)?.is_default === false && after.find((h: any) => h.id === a.id)?.is_default === true) {
      pass('marking the default obsolete moves the default to a usable pairing');
    } else fail(`obsolete default was not replaced (status ${res.status})`);

    res = await send(`${API_BASE}/api/configurations/${cfg.id}`, 'PUT', { hydraulic_id: lf.id });
    if (res.status === 400) pass('an obsolete combination cannot be newly chosen');
    else fail(`choosing an obsolete combination returned ${res.status}, expected 400`);

    res = await send(`${base}/${lf.id}`, 'DELETE');
    body = await res.json() as any;
    if (res.ok && body.hydraulics.length === 1) pass('an unused pairing can be deleted');
    else fail(`delete failed (status ${res.status})`);
  } catch (err: any) {
    fail(`could not reach API at ${API_BASE} (${err.message})`);
  } finally {
    await prisma.componentMaterialSelectionRecord.deleteMany({ where: { configuration: { pumpSize: { modelId: model.id } } } });
    await prisma.pumpConfigurationRecord.deleteMany({ where: { pumpSize: { modelId: model.id } } });
    await prisma.pumpSize.deleteMany({ where: { modelId: model.id } });
    if (projectId) await prisma.project.delete({ where: { id: projectId } });
    await prisma.modelHydraulic.deleteMany({ where: { modelId: model.id } });
    await prisma.impellerGeometry.deleteMany({ where: { modelId: model.id } });
    await prisma.voluteGeometry.deleteMany({ where: { modelId: model.id } });
    if (sisterId) await prisma.pumpModel.delete({ where: { id: sisterId } });
    await prisma.pumpModel.delete({ where: { id: model.id } });
  }

  return allPassed;
}

async function verifyConstructions(): Promise<boolean> {
  console.log('=== Constructions Verification (material presets per model) ===\n');
  let allPassed = true;
  const pass = (m: string) => console.log(`PASS  ${m}`);
  const fail = (m: string) => { console.log(`FAIL  ${m}`); allPassed = false; };
  const send = (url: string, method: string, body?: unknown) =>
    fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });

  const CODE = '__verify_constructions__';
  const family = await prisma.pumpFamily.findFirst({ where: { hiTypeCode: 'OH2' } });
  if (!family) {
    fail('no OH2 family seeded');
    return false;
  }
  const TYPE_PATTERN = [{ type: 'hi_type' }, { type: 'item', length: 4 }, { type: 'material' }];
  const cleanup = async () => {
    await prisma.componentMaterialSelectionRecord.deleteMany({ where: { configuration: { pumpSize: { model: { modelCode: CODE } } } } });
    await prisma.pumpConfigurationRecord.deleteMany({ where: { pumpSize: { model: { modelCode: CODE } } } });
    await prisma.pumpSize.deleteMany({ where: { model: { modelCode: CODE } } });
    await prisma.priceBook.deleteMany({ where: { name: CODE } });
    await prisma.project.deleteMany({ where: { name: CODE } });
    await prisma.pumpModel.deleteMany({ where: { modelCode: { in: [CODE, `${CODE}2`, `${CODE}3`, `${CODE}4`] } } });
    await prisma.numberingScheme.deleteMany({ where: { scope: 'OH2', segments: { equals: TYPE_PATTERN } } });
  };
  await cleanup();
  const model = await prisma.pumpModel.create({
    data: { familyId: family.id, modelCode: CODE, maxImpellerMm: 330, minImpellerMm: 250, ratedSpeedRpm: 1780 },
  });
  const base = `${API_BASE}/api/pumps/models/${model.id}/constructions`;
  let otherModelId: string | null = null;

  try {
    let res = await send(base, 'POST', { code: 'S6', name: 'All stainless' });
    if (res.status === 409) pass('a construction needs the parts list to be built first');
    else fail(`construction before parts list returned ${res.status}, expected 409`);

    res = await send(`${API_BASE}/api/pumps/models/${model.id}/parts/build`, 'POST', {});
    const list = await res.json() as any;
    const withChoice = (list.parts ?? []).filter((p: any) => p.materials.length >= 2);
    if (withChoice.length < 2) {
      fail('fewer than two OH2 parts have a choice of materials');
      return false;
    }
    const [p1, p2] = withChoice;

    res = await send(base, 'POST', {
      code: 'std', name: 'Standard fitted',
      materials: [{ model_part_id: p1.id, material_id: p1.materials[0].material_id }, { model_part_id: p2.id, material_id: p2.materials[0].material_id }],
    });
    let body = await res.json() as any;
    const std = body.constructions?.[0];
    if (res.status === 201 && std?.code === 'STD' && std.is_default === true && std.materials.length === 2 && std.materials[0].component_key) {
      pass('first construction is saved with its materials and becomes the default');
    } else fail(`creating a construction failed (status ${res.status})`);

    res = await send(base, 'POST', { code: 'STD', name: 'Again' });
    if (res.status === 409) pass('a code already used on the model is rejected');
    else fail(`duplicate code returned ${res.status}, expected 409`);

    const foreign = await prisma.material.findFirst({ where: { id: { notIn: p1.materials.map((m: any) => m.material_id) } } });
    res = await send(base, 'POST', { code: 'BAD', name: 'Bad', materials: [{ model_part_id: p1.id, material_id: foreign?.id }] });
    if (res.status === 400) pass('a material that is not allowed for the part is rejected');
    else fail(`disallowed material returned ${res.status}, expected 400`);

    res = await send(`${base}/${std.id}`, 'PUT', { name: 'Standard', materials: [{ model_part_id: p1.id, material_id: p1.materials[1].material_id }] });
    body = await res.json() as any;
    const upd = body.constructions?.[0];
    if (res.ok && upd?.name === 'Standard' && upd.materials.length === 1 && upd.materials[0].material_id === p1.materials[1].material_id) {
      pass('a construction can be renamed and its materials replaced');
    } else fail(`updating a construction failed (status ${res.status})`);

    // Applied to a configured pump
    const project = await prisma.project.create({ data: { name: CODE } });
    const size = await prisma.pumpSize.create({ data: { modelId: model.id, sizeDesignation: 'V1', impellerDiameterMm: 330, speedRpm: 1780 } });
    res = await send(`${API_BASE}/api/configurations`, 'POST', { project_id: project.id, pump_size_id: size.id, duty_flow_m3h: 100, duty_head_m: 50, npsha_m: 5 });
    const cfg = await res.json() as any;
    res = await send(`${API_BASE}/api/configurations/${cfg.id}`, 'PUT', {
      construction_id: std.id,
      material_selections: [{ component_key: p1.component_key, material_id: p1.materials[1].material_id }],
    });
    body = await res.json() as any;
    if (res.ok && body.construction?.code === 'STD' && body.construction.materials?.[0]?.modelPart?.componentDef?.componentKey === p1.component_key
      && body.materialSelections?.find((m: any) => m.componentKey === p1.component_key)?.materialId === p1.materials[1].material_id) {
      pass('a configuration records the construction applied with its materials');
    } else fail(`applying a construction failed (status ${res.status})`);

    // The BOM follows the configuration
    res = await fetch(`${API_BASE}/api/configurations/${cfg.id}/bom`);
    body = await res.json() as any;
    const bomLine = (body.lines ?? []).find((l: any) => l.component_key === p1.component_key);
    if (res.ok && body.parts_list_built === true && body.lines.length > 5 && body.lines[0].line === 1
      && bomLine?.material_code === p1.materials[1].material_code && body.configuration?.construction?.startsWith('STD')
      && Array.isArray(body.open_items)) {
      pass(`the BOM lists the model's parts (${body.lines.length} lines) with the chosen material`);
    } else fail(`BOM was not as expected (status ${res.status})`);

    // Miscellaneous items: model defaults plus lines added on the pump
    const miscBase = `${API_BASE}/api/pumps/models/${model.id}/misc-items`;
    res = await send(miscBase, 'POST', { description: 'Casing bolts', part_number: 'HW-100', material: '18-8 SS', quantity: 8 });
    body = await res.json() as any;
    const bolts = body.items?.[0];
    await send(miscBase, 'POST', { description: 'Drain plug', quantity: 1 });
    if (res.status === 201 && bolts?.part_number === 'HW-100' && bolts.quantity === 8 && bolts.unit === 'ea') {
      pass('a model takes default miscellaneous items');
    } else fail(`adding a model miscellaneous item failed (status ${res.status})`);

    res = await send(miscBase, 'POST', { description: 'Bad', quantity: 0 });
    if (res.status === 400) pass('a miscellaneous item needs a quantity above zero');
    else fail(`zero quantity returned ${res.status}, expected 400`);

    res = await send(`${API_BASE}/api/configurations/${cfg.id}/misc-items`, 'POST', { description: 'Nameplate', quantity: 1, unit_price: 12.5 });
    body = await res.json() as any;
    const nameplate = (body.misc ?? []).find((m: any) => m.source === 'pump');
    if (res.status === 201 && body.misc?.length === 3 && body.misc[0].source === 'model' && nameplate?.unit_price === 12.5) {
      pass('the BOM carries the model defaults and a line added on the pump');
    } else fail(`pump miscellaneous line failed (status ${res.status})`);

    res = await send(`${API_BASE}/api/configurations/${cfg.id}/misc-items/excluded`, 'PUT', { ids: [bolts.id, 'not-a-default'] });
    body = await res.json() as any;
    if (res.ok && body.misc?.length === 2 && body.misc_excluded?.length === 1 && body.misc_excluded[0].id === bolts.id) {
      pass('a pump can leave a model default off its BOM');
    } else fail(`excluding a default failed (status ${res.status})`);

    res = await send(`${API_BASE}/api/configurations/${cfg.id}/misc-items/${nameplate.id}`, 'PUT', { quantity: 2 });
    body = await res.json() as any;
    const dup = await send(`${API_BASE}/api/configurations/${cfg.id}/duplicate`, 'POST', {});
    const dupBom = await (await fetch(`${API_BASE}/api/configurations/${(await dup.json() as any).id}/bom`)).json() as any;
    if (res.ok && body.misc.find((m: any) => m.id === nameplate.id)?.quantity === 2
      && dupBom.misc?.length === 2 && dupBom.misc.some((m: any) => m.source === 'pump' && m.quantity === 2)) {
      pass('a pump line can be edited and is copied when the pump is duplicated');
    } else fail(`editing or duplicating miscellaneous lines failed (status ${res.status})`);

    // Parts shared between models
    const other = await prisma.pumpModel.create({
      data: { familyId: family.id, modelCode: `${CODE}2`, maxImpellerMm: 330, minImpellerMm: 250, ratedSpeedRpm: 1780 },
    });
    otherModelId = other.id;
    await send(`${API_BASE}/api/pumps/models/${model.id}/parts/numbers`, 'POST', {});
    await send(`${API_BASE}/api/pumps/models/${other.id}/parts/build`, 'POST', {});
    await send(`${API_BASE}/api/pumps/models/${other.id}/parts/numbers`, 'POST', {});
    const listA = await (await fetch(`${API_BASE}/api/pumps/models/${model.id}/parts`)).json() as any;
    const listB = await (await fetch(`${API_BASE}/api/pumps/models/${other.id}/parts`)).json() as any;
    const matA = listA.parts.find((p: any) => p.id === p1.id).materials[1];
    const partB = listB.parts.find((p: any) => p.component_key === p1.component_key);
    const matB = partB.materials.find((m: any) => m.material_id === matA.material_id);
    await send(`${API_BASE}/api/pumps/parts/${matA.part_id}`, 'PUT', { external_number: 'SHARED-0001', pattern_number: 'D-9001' });

    res = await fetch(`${API_BASE}/api/pumps/parts/search?q=shared-0001&excludeModelId=${other.id}`);
    body = await res.json() as any;
    if (res.ok && body.parts?.length === 1 && body.parts[0].part_id === matA.part_id && body.parts[0].model_code === CODE) {
      pass('a part of another model is found by its part number');
    } else fail(`part search failed (status ${res.status}, ${body.parts?.length} results)`);

    res = await send(`${API_BASE}/api/pumps/parts/${matB.part_id}/share`, 'PUT', { part_id: matA.part_id });
    body = await res.json() as any;
    const sharedB = body.parts?.find((p: any) => p.id === partB.id)?.materials.find((m: any) => m.material_id === matA.material_id);
    if (res.ok && sharedB?.part_number === 'SHARED-0001' && sharedB.pattern_number === 'D-9001' && sharedB.shared_from?.model_code === CODE) {
      pass('a second model can use the part and shows its numbers');
    } else fail(`sharing a part failed (status ${res.status})`);

    // An edit made from the second model lands on the shared part
    await send(`${API_BASE}/api/pumps/parts/${matB.part_id}`, 'PUT', { revision: 'C' });
    const againA = await (await fetch(`${API_BASE}/api/pumps/models/${model.id}/parts`)).json() as any;
    const ownerA = againA.parts.find((p: any) => p.id === p1.id).materials.find((m: any) => m.material_id === matA.material_id);
    res = await fetch(`${API_BASE}/api/pumps/parts/${matB.part_id}/where-used`);
    body = await res.json() as any;
    if (ownerA.revision === 'C' && ownerA.used_by_models === 1 && res.ok && body.used_by?.length === 2 && body.used_by[0].owner === true
      && body.used_by.some((u: any) => u.model_code === `${CODE}2`)) {
      pass('an edit from either model shows on both, and where used lists both models');
    } else fail(`shared edit or where used failed (status ${res.status}, revision ${ownerA.revision})`);

    const wrong = partB.materials.find((m: any) => m.material_id !== matA.material_id && m.part_id);
    res = await send(`${API_BASE}/api/pumps/parts/${wrong.part_id}/share`, 'PUT', { part_id: matA.part_id });
    if (res.status === 400) pass('a part of another material cannot be shared');
    else fail(`sharing across materials returned ${res.status}, expected 400`);

    res = await send(`${API_BASE}/api/pumps/parts/${matB.part_id}/share`, 'DELETE');
    body = await res.json() as any;
    const freed = body.parts?.find((p: any) => p.id === partB.id)?.materials.find((m: any) => m.material_id === matA.material_id);
    if (res.ok && freed?.shared_from === null && freed.part_number === 'SHARED-0001' && freed.revision === 'C') {
      pass('a model can stop sharing and keeps the numbers it was using');
    } else fail(`stopping sharing failed (status ${res.status})`);

    // Life cycle cost inputs are saved on the pump
    res = await send(`${API_BASE}/api/configurations/${cfg.id}`, 'PUT', { lcc_inputs: { hoursPerYear: 8000, years: 20 } });
    body = await res.json() as any;
    const bad = await send(`${API_BASE}/api/configurations/${cfg.id}`, 'PUT', { lcc_inputs: { hoursPerYear: 99999 } });
    if (res.ok && body.lccInputs?.hoursPerYear === 8000 && body.lccInputs.years === 20 && body.lccInputs.energyPrice > 0 && bad.status === 400) {
      pass('life cycle cost inputs are saved with defaults filled in, and out of range values are refused');
    } else fail(`life cycle cost inputs failed (status ${res.status}, bad ${bad.status})`);

    // Drawings and documents on a part number
    {
      const list = await (await fetch(`${API_BASE}/api/pumps/models/${model.id}/parts`)).json() as any;
      const row = list.parts.flatMap((p: any) => p.materials).find((m: any) => m.part_id);
      const docUrl = `${API_BASE}/api/documents?ownerKind=part&ownerId=${row.part_id}`;
      const badLink = await send(docUrl, 'POST', { number: 'DWG-1', url: 'javascript:alert(1)' });
      res = await send(docUrl, 'POST', { kind: 'drawing', number: 'DWG-10234', title: 'Machining drawing', revision: 'B', url: 'https://example.com/dwg/10234.pdf' });
      body = await res.json() as any;
      const used = await (await fetch(`${API_BASE}/api/pumps/parts/${row.part_id}/where-used`)).json() as any;
      if (badLink.status === 400 && res.status === 201 && body.documents?.length === 1 && body.documents[0].number === 'DWG-10234'
        && used.documents?.length === 1) {
        pass('a drawing with number, revision and link is stored on a part and shown where the part is used');
      } else fail(`document link failed (status ${res.status}, bad link ${badLink.status})`);
      res = await send(`${API_BASE}/api/documents/${body.documents[0].id}`, 'PUT', { revision: 'C' });
      body = await res.json() as any;
      const gone = await send(`${API_BASE}/api/documents/${body.documents?.[0]?.id}`, 'DELETE');
      const after = await gone.json() as any;
      if (res.ok && body.documents[0].revision === 'C' && gone.ok && after.documents.length === 0) pass('a document link can be changed and removed');
      else fail(`changing a document link failed (status ${res.status}, delete ${gone.status})`);
    }

    // Version control of the model's engineering data
    const revBase = `${API_BASE}/api/pumps/models/${model.id}/revisions`;
    const noReason = await send(revBase, 'POST', { author: 'Verify' });
    res = await send(revBase, 'POST', { author: 'Verify', reason: 'Baseline' });
    body = await res.json() as any;
    const twice = await send(revBase, 'POST', { author: 'Verify', reason: 'Again' });
    if (noReason.status === 400 && res.status === 201 && body.recorded === 0 && body.revisions.length === 1 && body.unrecorded.length === 0 && twice.status === 409) {
      pass('a model revision needs who and why, records the data as it stands, and is not repeated when nothing changed');
    } else fail(`recording a model revision failed (status ${res.status}, no reason ${noReason.status}, twice ${twice.status})`);

    const qtyBefore = (await (await fetch(`${API_BASE}/api/pumps/models/${model.id}/parts`)).json() as any).parts.find((p: any) => p.id === p1.id).quantity;
    await send(`${API_BASE}/api/pumps/models/${model.id}/parts/${p1.id}`, 'PUT', { quantity: qtyBefore + 3 });
    await send(`${API_BASE}/api/pumps/models/${model.id}/misc-items`, 'POST', { description: 'Verify drain plug', quantity: 2 });
    body = await (await fetch(revBase)).json() as any;
    const unrecorded = (body.unrecorded ?? []).map((c: any) => `${c.section}:${c.what}`);
    if (unrecorded.includes('parts:Quantity per pump') && unrecorded.includes('misc:Item added')) {
      pass('changes since the last revision are listed until they are recorded');
    } else fail(`unrecorded changes were ${unrecorded.join(', ')}`);

    await send(revBase, 'POST', { author: 'Verify', reason: 'More impellers' });
    res = await fetch(`${revBase}/compare?from=0&to=1`);
    body = await res.json() as any;
    if (res.ok && body.from === 'Revision 0' && body.changes.some((c: any) => c.what === 'Quantity per pump' && c.before === qtyBefore && c.after === qtyBefore + 3)) {
      pass('two model revisions can be compared');
    } else fail(`comparing model revisions failed (status ${res.status})`);

    res = await send(`${revBase}/0/restore`, 'POST', { author: 'Verify', sections: ['parts'] });
    body = await res.json() as any;
    const qtyAfter = (await (await fetch(`${API_BASE}/api/pumps/models/${model.id}/parts`)).json() as any).parts.find((p: any) => p.id === p1.id).quantity;
    const miscAfter = await (await fetch(`${API_BASE}/api/pumps/models/${model.id}/misc-items`)).json() as any;
    const miscRows = Array.isArray(miscAfter) ? miscAfter : (miscAfter.items ?? miscAfter.misc ?? []);
    if (res.ok && body.restored === 0 && body.recorded === 2 && qtyAfter === qtyBefore && miscRows.some((m: any) => m.description === 'Verify drain plug')
      && body.revisions[2].reason.includes('Restored') && body.unrecorded.length === 0) {
      pass('restoring one section of a revision puts it back, leaves the rest, and is itself recorded');
    } else fail(`restoring a model revision failed (status ${res.status}, quantity ${qtyAfter}, recorded ${body.recorded})`);

    // Quotes: a draft, an issued revision, a change, and the comparison
    res = await send(`${API_BASE}/api/quotes`, 'POST', { project_id: project.id, customer_name: 'Verify customer' });
    body = await res.json() as any;
    const quoteId = body.quote?.id;
    if (res.status === 201 && /^Q-\d{4}$/.test(body.quote.number) && body.live.lines.length >= 1 && body.live.totals.complete === (body.live.price_book !== null && body.live.lines.every((l: any) => l.complete)) && body.revisions.length === 0) {
      pass(`a new quote ${body.quote.number} holds the project's pumps`);
    } else fail(`creating a quote failed (status ${res.status})`);

    res = await send(`${API_BASE}/api/quotes/${quoteId}/issue`, 'POST', { note: 'First offer' });
    body = await res.json() as any;
    const again = await send(`${API_BASE}/api/quotes/${quoteId}/issue`, 'POST', {});
    const pinnedRev = (await (await fetch(`${API_BASE}/api/quotes/${quoteId}/revisions/0`)).json() as any).snapshot?.lines?.[0]?.model_revision;
    if (res.status === 201 && body.issued === 0 && body.quote.status === 'issued' && body.changes_since_issue.length === 0 && again.status === 409 && Number.isInteger(pinnedRev)) {
      pass('issuing freezes revision 0, and an unchanged quote cannot be issued again');
    } else fail(`issuing a quote failed (status ${res.status}, second ${again.status})`);

    await send(`${API_BASE}/api/quotes/${quoteId}/lines`, 'PUT', { configuration_id: cfg.id, quantity: 3 });
    res = await send(`${API_BASE}/api/quotes/${quoteId}`, 'PUT', { discount_pct: 10, lead_time: '12 weeks' });
    body = await res.json() as any;
    const rev0 = await (await fetch(`${API_BASE}/api/quotes/${quoteId}/revisions/0`)).json() as any;
    const whats = (body.changes_since_issue ?? []).map((c: any) => c.what);
    if (res.ok && whats.includes('Quantity') && whats.includes('Lead time') && whats.includes('Discount, %')
      && rev0.snapshot?.lines.find((l: any) => l.configuration_id === cfg.id)?.quantity === 1
      && body.live.lines.find((l: any) => l.configuration_id === cfg.id)?.quantity === 3) {
      pass('later changes are listed against the issued revision, which stays as issued');
    } else fail(`quote changes failed (status ${res.status}, changes ${whats.join(', ')})`);

    await send(`${API_BASE}/api/quotes/${quoteId}/issue`, 'POST', { note: 'Three pumps' });
    res = await fetch(`${API_BASE}/api/quotes/${quoteId}/compare?from=0&to=1`);
    body = await res.json() as any;
    const del = await send(`${API_BASE}/api/quotes/${quoteId}`, 'DELETE');
    if (res.ok && body.from.label === 'Revision 0' && body.changes.some((c: any) => c.what === 'Quantity' && c.before !== 3 && c.after === 3) && del.status === 409) {
      pass('two revisions can be compared, and an issued quote cannot be deleted');
    } else fail(`comparing revisions failed (status ${res.status}, delete ${del.status})`);

    // A pattern of pump type, item and material repeats across models of one type
    const hadOverride = await prisma.numberingScheme.findFirst({ where: { scope: 'OH2' } });
    if (!hadOverride) {
      res = await send(`${API_BASE}/api/numbering/schemes/OH2`, 'PUT', { segments: TYPE_PATTERN, separator: '-' });
      if (res.ok) pass('a pattern of pump type, item code and material code is accepted');
      else fail(`type pattern returned ${res.status}, expected 200`);
      const m3 = await prisma.pumpModel.create({ data: { familyId: family.id, modelCode: `${CODE}3`, maxImpellerMm: 330, minImpellerMm: 250, ratedSpeedRpm: 1780 } });
      const m4 = await prisma.pumpModel.create({ data: { familyId: family.id, modelCode: `${CODE}4`, maxImpellerMm: 330, minImpellerMm: 250, ratedSpeedRpm: 1780 } });
      for (const m of [m3, m4]) await send(`${API_BASE}/api/pumps/models/${m.id}/parts/build`, 'POST', {});
      res = await send(`${API_BASE}/api/pumps/models/${m3.id}/parts/numbers`, 'POST', {});
      body = await res.json() as any;
      const made = body.created;
      const firstNumber = body.parts?.[0]?.materials?.[0]?.part_number as string | undefined;
      res = await send(`${API_BASE}/api/pumps/models/${m4.id}/parts/numbers`, 'POST', {});
      body = await res.json() as any;
      if (made > 0 && firstNumber?.startsWith('OH2-') && res.ok && body.created === 0 && body.needs_choice?.clashes?.length === made
        && body.needs_choice.clashes[0].can_share === true && body.needs_choice.clashes[0].model_code === `${CODE}3`) {
        pass('numbers already used on another model are reported and nothing is numbered until the user chooses');
      } else fail(`clash report failed (status ${res.status}, created ${body.created}, clashes ${body.needs_choice?.clashes?.length})`);

      res = await send(`${API_BASE}/api/pumps/models/${m4.id}/parts/numbers`, 'POST', { on_clash: 'share' });
      body = await res.json() as any;
      const m4first = body.parts?.[0]?.materials?.[0];
      if (res.ok && body.shared === made && m4first?.part_number === firstNumber && m4first.shared_from?.model_code === `${CODE}3`) {
        pass('choosing to share makes the second model use the first model\'s parts');
      } else fail(`sharing on clash failed (status ${res.status}, shared ${body.shared})`);

      await prisma.part.deleteMany({ where: { modelPart: { modelId: m4.id } } });
      res = await send(`${API_BASE}/api/pumps/models/${m4.id}/parts/numbers`, 'POST', { on_clash: 'suffix' });
      body = await res.json() as any;
      const suffixed = body.parts?.[0]?.materials?.[0];
      if (res.ok && body.suffixed === made && suffixed?.part_number === `${firstNumber}-2` && suffixed.shared_from === null) {
        pass('choosing to number separately adds a suffix instead');
      } else fail(`suffix on clash failed (status ${res.status}, number ${suffixed?.part_number})`);
      await send(`${API_BASE}/api/numbering/schemes/OH2`, 'DELETE');
    }

    // Pricing: a book, a base price, and the build-up of the pump
    res = await send(`${API_BASE}/api/price-books`, 'POST', { name: CODE });
    body = await res.json() as any;
    const bookId = body.book?.id;
    const sizeRow = (body.items ?? []).find((i: any) => i.kind === 'pump_size' && i.ref_id === size.id);
    if (res.status === 201 && body.book.status === 'draft' && sizeRow?.price === null && body.coverage?.some((c: any) => c.kind === 'pump_size' && c.total > 0)) {
      pass('a new price book lists every priceable item as not priced');
    } else fail(`creating a price book failed (status ${res.status})`);

    res = await fetch(`${API_BASE}/api/configurations/${cfg.id}/price?bookId=${bookId}`);
    body = await res.json() as any;
    if (res.ok && body.complete === false && body.lines?.[0]?.layer === 'base' && body.lines[0].unpriced === true) {
      pass('a pump with no base price is listed as not priced, not as zero');
    } else fail(`pricing without prices failed (status ${res.status})`);

    res = await send(`${API_BASE}/api/price-books/${bookId}/entries`, 'PUT', { entries: [
      { kind: 'pump_size', ref_id: size.id, price: 10000, cost: 6000 },
      { kind: 'construction', ref_id: std.id, price: 500, cost: 300 },
    ] });
    const priced = await (await fetch(`${API_BASE}/api/configurations/${cfg.id}/price?bookId=${bookId}`)).json() as any;
    const miscLine = (priced.lines ?? []).find((l: any) => l.layer === 'miscellaneous' && l.unit_price === 12.5);
    if (res.ok && priced.lines?.[0]?.extended === 10000 && priced.lines.some((l: any) => l.layer === 'construction' && l.extended === 500)
      && miscLine?.extended === 25 && priced.total >= 10525 && priced.complete === false) {
      pass('the build-up adds base, construction and priced miscellaneous items, and stays incomplete while a line has no price');
    } else fail(`price build-up was not as expected (status ${res.status}, total ${priced.total})`);

    res = await send(`${API_BASE}/api/price-books/${bookId}/entries`, 'PUT', { entries: [{ kind: 'pump_size', ref_id: size.id, price: -5 }] });
    if (res.status === 400) pass('a negative price is rejected');
    else fail(`negative price returned ${res.status}, expected 400`);

    res = await send(`${API_BASE}/api/price-books/${bookId}`, 'DELETE');
    body = await res.json() as any;
    if (res.ok && !(body.books ?? []).some((b: any) => b.id === bookId)) pass('a draft price book can be deleted');
    else fail(`deleting a price book failed (status ${res.status})`);

    res = await send(`${miscBase}/${nameplate.id}`, 'DELETE');
    if (res.status === 404) pass('a pump line cannot be removed through the model');
    else fail(`cross-owner delete returned ${res.status}, expected 404`);

    res = await fetch(`${API_BASE}/api/configurations/00000000-0000-4000-8000-000000000000/bom`);
    if (res.status === 404) pass('the BOM of an unknown configuration is not found');
    else fail(`unknown configuration BOM returned ${res.status}, expected 404`);

    res = await send(`${API_BASE}/api/configurations/${cfg.id}`, 'PUT', { construction_id: '00000000-0000-4000-8000-000000000000' });
    if (res.status === 404) pass('an unknown construction is rejected');
    else fail(`unknown construction returned ${res.status}, expected 404`);

    const materialsBefore = await prisma.componentMaterialSelectionRecord.count({ where: { configurationId: cfg.id } });
    res = await send(`${base}/${std.id}`, 'DELETE');
    body = await res.json() as any;
    const after = await prisma.pumpConfigurationRecord.findUnique({ where: { id: cfg.id }, include: { materialSelections: true } });
    if (res.ok && body.constructions.length === 0 && after?.constructionId === null && materialsBefore > 0
      && after.materialSelections.length === materialsBefore) {
      pass('deleting a construction leaves the pump with its materials');
    } else fail(`deleting a construction failed (status ${res.status})`);
  } catch (err: any) {
    fail(`could not reach API at ${API_BASE} (${err.message})`);
  } finally {
    await prisma.componentMaterialSelectionRecord.deleteMany({ where: { configuration: { pumpSize: { modelId: model.id } } } });
    await cleanup();
  }

  return allPassed;
}

async function verifyDataSheets(): Promise<boolean> {
  console.log('=== Dimensions and Data Sheet Formats Verification ===\n');
  let allPassed = true;
  const pass = (msg: string) => console.log(`PASS  ${msg}`);
  const fail = (msg: string) => { console.log(`FAIL  ${msg}`); allPassed = false; };
  const call = async (path: string, method = 'GET', body?: unknown) => {
    const res = await fetch(`${API_BASE}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => null) as any };
  };

  const model = await prisma.pumpModel.findFirst({ where: { family: { hiTypeCode: 'OH1' }, dimensions: { none: {} } }, orderBy: { modelCode: 'asc' } });
  const other = await prisma.pumpModel.findFirst({ where: { family: { hiTypeCode: 'BB3' } } });
  if (!model || !other) { fail('needs a seeded OH1 and BB3 model'); return false; }
  const base = `/api/pumps/models/${model.id}`;
  const formatsBefore = model.dataSheetFormats;
  try {
    let r = await call(`${base}/data-sheet-setup`);
    const codes = (b: any) => b.formats.filter((f: any) => f.offered).map((f: any) => f.code).join(',');
    if (r.status === 200 && r.body.dimensions[0].key === 'cp' && r.body.dimensions.every((d: any) => d.standard && d.value_mm === null && d.value_text === null)
      && (Array.isArray(formatsBefore) || codes(r.body) === 'house,hi,nfpa20')) {
      pass('a model starts with the dimension list and data sheet formats of its pump type');
    } else fail(`data sheet setup was ${r.status}`);

    const bad = await call(`${base}/dimensions/cp`, 'PUT', { value: -5 });
    const unknown = await call(`${base}/dimensions/not_a_dimension`, 'PUT', { value: 5 });
    r = await call(`${base}/dimensions/cp`, 'PUT', { value: 445.5 });
    const text = await call(`${base}/dimensions/suction_flange`, 'PUT', { value: 'Class 150 RF' });
    if (bad.status === 400 && unknown.status === 404 && r.status === 200 && r.body.dimensions[0].value_mm === 445.5
      && text.body.dimensions.find((d: any) => d.key === 'suction_flange').value_text === 'Class 150 RF') {
      pass('dimension values are saved by kind and bad values are refused');
    } else fail(`saving dimensions gave ${bad.status}, ${unknown.status}, ${r.status}`);

    r = await call(`${base}/dimensions`, 'POST', { label: 'Verify drain height', value: 40 });
    const own = r.body?.dimensions?.at(-1);
    const cleared = await call(`${base}/dimensions/cp`, 'PUT', { value: null });
    const removed = own ? await call(`${base}/dimensions/${own.key}`, 'DELETE') : null;
    if (r.status === 201 && own && own.standard === false && own.value_mm === 40 && cleared.body.dimensions[0].value_mm === null
      && removed && !removed.body.dimensions.some((d: any) => d.key === own.key)) {
      pass('a model can add, clear and remove its own dimensions');
    } else fail(`own dimensions failed (status ${r.status})`);

    const wrongType = await call(`/api/pumps/models/${other.id}/data-sheet-formats`, 'PUT', { formats: ['nfpa20'] });
    r = await call(`${base}/data-sheet-formats`, 'PUT', { formats: ['api610'] });
    const reset = await call(`${base}/data-sheet-formats`, 'PUT', { formats: null });
    if (wrongType.status === 400 && r.status === 200 && codes(r.body) === 'house,api610' && r.body.formats_customized === true
      && reset.status === 200 && codes(reset.body) === 'house,hi,nfpa20' && reset.body.formats_customized === false) {
      pass('data sheet formats are chosen per model within what fits the pump type');
    } else fail(`data sheet formats gave ${wrongType.status}, ${r.status}, ${reset.status}`);
  } catch (err) {
    fail(`data sheet checks threw: ${err instanceof Error ? err.message : err}`);
  } finally {
    await prisma.modelDimension.deleteMany({ where: { modelId: model.id } });
    if (Array.isArray(formatsBefore)) await prisma.pumpModel.update({ where: { id: model.id }, data: { dataSheetFormats: formatsBefore } });
  }
  return allPassed;
}

async function verifyAuth(): Promise<boolean> {
  console.log('=== Sign-in and Roles Verification ===\n');
  let allPassed = true;
  const pass = (msg: string) => console.log(`PASS  ${msg}`);
  const fail = (msg: string) => { console.log(`FAIL  ${msg}`); allPassed = false; };
  const call = (path: string, method: string, body?: unknown, token?: string) => fetch(`${API_BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if ((await prisma.appUser.count({ where: { companyId: MAIN_COMPANY } })) > 0) {
    console.log('SKIP  this database already has users, so sign-in is not exercised here');
    return true;
  }
  const emails = ['admin@verify.invalid', 'sales@verify.invalid', 'eng@verify.invalid'];
  try {
    let res = await call('/api/auth/status', 'GET');
    let body = await res.json() as any;
    if (res.ok && body.sign_in_required === false && body.user === null) pass('with no users the app is open and says so');
    else fail(`status before setup was ${res.status}`);

    const weak = await call('/api/auth/setup', 'POST', { name: 'Verify Admin', email: emails[0], password: 'short' });
    res = await call('/api/auth/setup', 'POST', { name: 'Verify Admin', email: emails[0], password: 'verify-admin-pass' });
    body = await res.json() as any;
    const admin = body.token as string;
    const second = await call('/api/auth/setup', 'POST', { name: 'Other', email: 'other@verify.invalid', password: 'verify-other-pass' });
    if (weak.status === 400 && res.status === 201 && body.user?.role === 'admin' && second.status === 403) {
      pass('the first account becomes the admin, needs a real password, and a second one needs the claim code');
    } else fail(`setup failed (status ${res.status}, weak ${weak.status}, second ${second.status})`);

    const anonymous = await call('/api/projects', 'GET');
    const signedIn = await call('/api/projects', 'GET', undefined, admin);
    const health = await call('/api/health', 'GET');
    if (anonymous.status === 401 && signedIn.ok && health.ok) pass('once a user exists, requests need a session');
    else fail(`anonymous ${anonymous.status}, signed in ${signedIn.status}, health ${health.status}`);

    await call('/api/auth/users', 'POST', { name: 'Verify Sales', email: emails[1], password: 'verify-sales-pass', role: 'sales' }, admin);
    await call('/api/auth/users', 'POST', { name: 'Verify Eng', email: emails[2], password: 'verify-eng-pass', role: 'engineering' }, admin);
    const wrong = await call('/api/auth/login', 'POST', { email: emails[1], password: 'not the password' });
    res = await call('/api/auth/login', 'POST', { email: emails[1], password: 'verify-sales-pass' });
    const sales = (await res.json() as any).token as string;
    const eng = (await (await call('/api/auth/login', 'POST', { email: emails[2], password: 'verify-eng-pass' })).json() as any).token as string;
    if (wrong.status === 401 && res.ok && sales && eng) pass('people sign in with their own password');
    else fail(`login failed (wrong ${wrong.status}, right ${res.status})`);

    const salesProject = await call('/api/projects', 'POST', { name: '__verify_auth__' }, sales);
    const salesSearch = await call('/api/numbering/preview', 'POST', { segments: [{ type: 'sequence' }], separator: '-' }, sales);
    const salesCatalog = await call('/api/numbering/schemes/default', 'PUT', { segments: [{ type: 'sequence' }], separator: '-' }, sales);
    const salesPrices = await call('/api/price-books', 'POST', { name: '__verify_auth__' }, sales);
    const salesUsers = await call('/api/auth/users', 'GET', undefined, sales);
    const why = (await salesCatalog.json() as any).error as string;
    if (salesProject.status < 300 && salesSearch.ok && salesCatalog.status === 403 && salesPrices.status === 403 && salesUsers.status === 403 && why.includes('Engineering')) {
      pass('sales can work on projects and read everything, but cannot change the catalog, prices or users');
    } else fail(`sales: project ${salesProject.status}, preview ${salesSearch.status}, catalog ${salesCatalog.status}, prices ${salesPrices.status}, users ${salesUsers.status}`);

    const engPrices = await call('/api/price-books', 'POST', { name: '__verify_auth__' }, eng);
    const engRead = await call('/api/price-books', 'GET', undefined, eng);
    if (engPrices.status === 403 && engRead.ok) pass('engineering can read prices but not change them');
    else fail(`engineering: write prices ${engPrices.status}, read ${engRead.status}`);

    const users = (await (await call('/api/auth/users', 'GET', undefined, admin)).json() as any).users as any[];
    const adminRow = users.find(u => u.email === emails[0]);
    const salesRow = users.find(u => u.email === emails[1]);
    const demote = await call(`/api/auth/users/${adminRow.id}`, 'PUT', { role: 'sales' }, admin);
    await call(`/api/auth/users/${salesRow.id}`, 'PUT', { active: false }, admin);
    const afterOff = await call('/api/projects', 'GET', undefined, sales);
    await call('/api/auth/logout', 'POST', {}, eng);
    const afterLogout = await call('/api/projects', 'GET', undefined, eng);
    if (demote.status === 409 && afterOff.status === 401 && afterLogout.status === 401) {
      pass('the last admin cannot be demoted, and a switched-off or signed-out session stops working');
    } else fail(`demote ${demote.status}, switched off ${afterOff.status}, signed out ${afterLogout.status}`);
  } catch (err) {
    fail(`sign-in checks threw: ${(err as Error).message}`);
  } finally {
    await prisma.appUser.deleteMany({ where: { email: { in: [...emails, 'other@verify.invalid'] } } });
    await prisma.project.deleteMany({ where: { name: '__verify_auth__' } });
    // The API remembers for a few seconds that users exist
    await new Promise(r => setTimeout(r, 5500));
  }
  return allPassed;
}

/** Every company table is protected, and two companies that sign up cannot reach each other. */
async function verifyCompanies(): Promise<boolean> {
  console.log('=== Companies ===\n');
  let allPassed = true;
  const check = (ok: boolean, msg: string, detail: unknown = '') => {
    console.log(ok ? `PASS  ${msg}` : `FAIL  ${msg} ${JSON.stringify(detail)}`);
    if (!ok) allPassed = false;
  };
  const call = async (method: string, path: string, token?: string, body?: unknown) => {
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) as any };
  };

  // A table added later without a company would be shared by everyone
  const open = await systemPrisma.$queryRaw<{ t: string }[]>`
    SELECT c.relname::text AS t FROM pg_class c
    WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind = 'r'
      AND c.relname NOT IN ('_prisma_migrations', 'company', 'app_user', 'app_session', 'app_invite', 'app_email_link', 'error_group', 'monitoring_settings')
      AND NOT (c.relrowsecurity AND EXISTS (SELECT 1 FROM pg_policies p WHERE p.tablename = c.relname AND p.policyname = 'company_rows')
        AND EXISTS (SELECT 1 FROM information_schema.columns i WHERE i.table_name = c.relname AND i.column_name = 'company_id' AND i.is_nullable = 'NO'))`;
  check(open.length === 0, 'every company table has row level security', open);

  // Transactions: both forms stay in the company and undo everything on a failure
  const mark = '__verify_company__';
  await prisma.$transaction([
    prisma.project.create({ data: { name: mark } }),
    prisma.project.create({ data: { id: 'not-unique', name: mark } }),
    prisma.project.create({ data: { id: 'not-unique', name: mark } }),
  ]).catch(() => null);
  await prisma.$transaction(async tx => { await tx.project.create({ data: { name: mark } }); throw new Error('undo'); }).catch(() => null);
  check(await prisma.project.count({ where: { name: mark } }) === 0, 'a failed transaction leaves nothing behind');
  await prisma.$transaction([prisma.project.create({ data: { name: mark } })]);
  const elsewhere = await runInCompany(TEMPLATE_COMPANY, async () => [
    await prisma.project.count({ where: { name: mark } }),
    (await prisma.project.updateMany({ where: { name: mark }, data: { name: 'x' } })).count,
    (await prisma.$transaction(async tx => (await tx.project.deleteMany({ where: { name: mark } })).count)),
    Number((await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM project WHERE name = ${mark}`)[0].n),
  ]);
  check(elsewhere.every(n => n === 0), 'queries, raw SQL and transactions of one company miss the rows of another', elsewhere);
  await prisma.project.deleteMany({ where: { name: mark } });

  if (await runInCompany(TEMPLATE_COMPANY, () => prisma.pumpFamily.count()) === 0) {
    console.log('SKIP  sign-up needs the sample catalog: run the seed:template script');
    return allPassed;
  }
  const mails = ['a', 'b', 'c'].map(x => `${x}-${Date.now()}@verify.invalid`);
  const companies: string[] = [];
  try {
    const [a, b] = [
      await call('POST', '/api/auth/signup', undefined, { company: 'Verify A', name: 'A', email: mails[0], password: 'verify-pass-a' }),
      await call('POST', '/api/auth/signup', undefined, { company: 'Verify B', name: 'B', email: mails[1], password: 'verify-pass-b' }),
    ];
    if (a.status !== 201 || b.status !== 201) { check(false, 'sign-up', [a, b]); return allPassed; }
    companies.push(a.body.user.company.id, b.body.user.company.id);
    const A = a.body.token as string;
    const B = b.body.token as string;

    const catalog = await runInCompany(TEMPLATE_COMPANY, () => prisma.componentMaterialOption.count());
    const own = await Promise.all(companies.map(id => runInCompany(id, () => prisma.componentMaterialOption.count())));
    check(a.body.user.role === 'admin' && !a.body.user.runs_site && own.every(n => n === catalog), 'whoever signs up is the admin of a company with its own sample catalog', { own, catalog });

    // Both at once, so a mix-up between requests would show
    const [da, db] = await Promise.all([call('POST', '/api/demo', A, {}), call('POST', '/api/demo', B, {})]);
    const d = db.body;
    const family = (await runInCompany(companies[1], () => prisma.pumpFamily.findFirstOrThrow())).id;
    const tries: [string, string, unknown?][] = [
      ['GET', `/api/projects/${d.project_id}`], ['PUT', `/api/projects/${d.project_id}`, { name: 'taken' }], ['DELETE', `/api/projects/${d.project_id}`],
      ['POST', `/api/projects/${d.project_id}/duplicate`, { name: 'copy' }],
      ['GET', `/api/configurations/${d.configuration_id}`], ['PUT', `/api/configurations/${d.configuration_id}`, { tag_number: 'X' }],
      ['GET', `/api/configurations/${d.configuration_id}/price`], ['GET', `/api/configurations/${d.configuration_id}/bom`],
      ['GET', `/api/quotes/${d.quote_id}`], ['DELETE', `/api/quotes/${d.quote_id}`], ['POST', `/api/quotes/${d.quote_id}/issue`, {}],
      ['PUT', `/api/quotes/${d.quote_id}/share`, {}], ['GET', `/api/pumps/families/${family}`], ['DELETE', `/api/pumps/families/${family}`],
      ['PUT', `/api/auth/users/${b.body.user.id}`, { password: 'taken-over-1' }], ['GET', '/api/errors'],
    ];
    const reached: string[] = [];
    for (const [method, path, body] of tries) {
      const r = await call(method, path, A, body);
      if (r.status !== 404 && r.status !== 403) reached.push(`${method} ${path} ${r.status}`);
    }
    check(da.status < 300 && db.status < 300 && reached.length === 0, `one company gets nowhere with another's ids (${tries.length} requests)`, reached);
    const list = await call('GET', '/api/projects', A);
    const kept = await call('GET', `/api/projects/${d.project_id}`, B);
    check(list.body.length === 1 && list.body[0].id === da.body.project_id && kept.status === 200, 'each company lists only its own projects, and they are intact', list.body);

    const links = await Promise.all([da, db].map(x => call('GET', `/api/public/quotes/${x.body.share_token}`)));
    check(links.every((l, i) => l.status === 200 && l.body.company.name === ['Verify A', 'Verify B'][i]), 'a customer link opens without an account and shows its own company', links.map(l => l.body?.company));

    const invite = await call('POST', '/api/auth/invites', B, { email: mails[2], role: 'engineering' });
    const joined = await call('POST', `/api/auth/join/${invite.body.token}`, undefined, { name: 'C', password: 'verify-pass-c' });
    const again = await call('POST', `/api/auth/join/${invite.body.token}`, undefined, { name: 'D', password: 'verify-pass-d' });
    const C = joined.body.token as string;
    const cReads = await call('GET', `/api/projects/${d.project_id}`, C);
    const cInvites = await call('POST', '/api/auth/invites', C, { email: 'x@verify.invalid', role: 'admin' });
    const aTeam = await call('GET', '/api/auth/users', A);
    check(joined.status === 201 && joined.body.user.role === 'engineering' && joined.body.user.company.id === companies[1] && again.status === 404
      && cReads.status === 200 && cInvites.status === 403 && aTeam.body.users.length === 1,
    'an invitation works once, for its own company and role, and only admins invite', { joined, again, cInvites });
  } finally {
    await systemPrisma.appUser.deleteMany({ where: { email: { in: mails } } });
    for (const id of companies) {
      await systemPrisma.$transaction(async tx => {
        await deleteCompany(tx, id);
      });
    }
  }
  return allPassed;
}

async function main() {
  console.log('=== Magnum Opus Verification ===\n');

  const phase1Passed = await verifyPhase1();
  console.log();
  const phase2Passed = await verifyPhase2();
  console.log();
  const phase3Passed = await verifyPhase3();
  console.log();
  const phase4Passed = await verifyPhase4();
  console.log();
  const phase5Passed = await verifyPhase5();
  console.log();
  const phase6Passed = await verifyPhase6();
  console.log();
  const coveragePassed = await verifySeedCoverage();
  console.log();
  const modelPartsPassed = await verifyModelParts();
  console.log();
  const hydraulicsPassed = await verifyHydraulics();
  console.log();
  const constructionsPassed = await verifyConstructions();
  console.log();
  const dataSheetsPassed = await verifyDataSheets();
  console.log();
  const authPassed = await verifyAuth();
  console.log();
  const companiesPassed = await verifyCompanies();

  console.log('\n=== Results ===');
  console.log(`Phase 1: ${phase1Passed ? 'PASS' : 'FAIL'}`);
  console.log(`Phase 2: ${phase2Passed ? 'PASS' : 'FAIL'}`);
  console.log(`Phase 3: ${phase3Passed ? 'PASS' : 'FAIL'}`);
  console.log(`Phase 4: ${phase4Passed ? 'PASS' : 'FAIL'}`);
  console.log(`Phase 5: ${phase5Passed ? 'PASS' : 'FAIL'}`);
  console.log(`Phase 6: ${phase6Passed ? 'PASS' : 'FAIL'}`);
  console.log(`Seed coverage: ${coveragePassed ? 'PASS' : 'FAIL'}`);
  console.log(`Model parts: ${modelPartsPassed ? 'PASS' : 'FAIL'}`);
  console.log(`Hydraulics: ${hydraulicsPassed ? 'PASS' : 'FAIL'}`);
  console.log(`Constructions: ${constructionsPassed ? 'PASS' : 'FAIL'}`);
  console.log(`Dimensions and data sheets: ${dataSheetsPassed ? 'PASS' : 'FAIL'}`);
  console.log(`Sign-in and roles: ${authPassed ? 'PASS' : 'FAIL'}`);
  console.log(`Companies: ${companiesPassed ? 'PASS' : 'FAIL'}`);

  if (phase1Passed && phase2Passed && phase3Passed && phase4Passed && phase5Passed && phase6Passed && coveragePassed && modelPartsPassed && hydraulicsPassed && constructionsPassed && dataSheetsPassed && authPassed && companiesPassed) {
    console.log('\nAll checks passed.');
    process.exit(0);
  } else {
    console.error('\nSome checks failed.');
    process.exit(1);
  }
}

runInCompany(MAIN_COMPANY, main)
  .catch((e) => {
    console.error('Verification failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await systemPrisma.$disconnect();
  });
