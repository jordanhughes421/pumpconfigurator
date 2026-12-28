import { useEffect, useState, useCallback, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { RadioMark } from './RadioMark';
import { constructionState } from '../lib/construction';
import { useSalesView } from '../stores/viewModeStore';
import { apiGet, apiPut } from '../lib/api';
import { safeHref } from '../lib/safeUrl';
import { useUnits, quantityForUnit, type Quantity } from '../lib/units';
import { useUnitText } from './UnitInput';
import { useConfigurationStore, type ConfigurationData } from '../stores/configurationStore';
import type { CertificationCode } from '@magnum-opus/shared';
import { SEAL_TYPES, SEAL_FACE_MATERIALS, SEAL_ELASTOMERS, OH_BB_LUBRICATION_TYPES, VS_LUBRICATION_TYPES, VS_BEARING_GROUPS } from '@magnum-opus/shared';

interface ComponentDrawing {
  id: string;
  drawingNumber: string;
  drawingUrl: string;
  title: string | null;
}

interface ComponentPartNumber {
  id: string;
  partNumber: string;
  lubricationTypes: string[] | null;
  certifications: string[] | null;
  notes: string | null;
  model: { id: string; modelCode: string } | null;
  drawings: ComponentDrawing[];
}

interface PropertyDef {
  id: string;
  propertyKey: string;
  displayName: string;
  unit: string | null;
  dataType: string;
  selectOptions: string[] | null;
  displayOrder: number;
  isRequired: boolean;
}

interface ComponentDef {
  id: string;
  componentKey: string;
  displayName: string;
  displayOrder: number;
  isWetted: boolean;
  isPressureBoundary: boolean;
  isRequired: boolean;
  lubricationTypes: string[] | null;
  lubricationAdded: boolean;
  partNumbers: ComponentPartNumber[];
  propertyDefs: PropertyDef[];
}

interface MaterialOpt {
  id: string;
  material_code: string;
  common_name: string;
  specification: string | null;
  material_group: string;
  is_default: boolean;
  cost_tier: number;
  requires_coating?: boolean;
  baba_status?: string;
  lead_advisory?: boolean;
  galvanic_warning?: string;
}

interface MaterialOptionsResponse {
  materials: MaterialOpt[];
  total_before_filtering: number;
  total_after_filtering: number;
}

// --- Seal & coupling constants ---

const SEAL_TYPE_LABELS: Record<string, string> = {
  single_mechanical: 'Single Mechanical',
  dual_mechanical: 'Dual Mechanical (back-to-back)',
  tandem_mechanical: 'Tandem Mechanical',
  cartridge_single: 'Cartridge, Single',
  cartridge_dual: 'Cartridge, Dual',
  packed: 'Packed (Compression Packing)',
  dynamic_expeller: 'Dynamic / Expeller',
};

const SEAL_PLAN_OPTIONS = [
  { value: '', label: 'None' },
  { value: '01', label: 'Plan 01: Internal recirculation' },
  { value: '02', label: 'Plan 02: Dead-ended' },
  { value: '11', label: 'Plan 11: Recirculation from pump discharge' },
  { value: '13', label: 'Plan 13: Recirculation from seal chamber' },
  { value: '14', label: 'Plan 14: Discharge through cyclone separator' },
  { value: '21', label: 'Plan 21: Jacket cooled seal chamber' },
  { value: '23', label: 'Plan 23: Recirculation from seal through heat exchanger' },
  { value: '32', label: 'Plan 32: External fluid injection (clean)' },
  { value: '52', label: 'Plan 52: Unpressurized external buffer fluid' },
  { value: '53A', label: 'Plan 53A: Pressurized barrier fluid (bladder)' },
  { value: '53B', label: 'Plan 53B: Pressurized barrier fluid (piston)' },
  { value: '53C', label: 'Plan 53C: Pressurized barrier fluid (external)' },
  { value: '54', label: 'Plan 54: Pressurized external barrier fluid' },
  { value: '62', label: 'Plan 62: External quench (steam/N₂)' },
  { value: '72', label: 'Plan 72: External buffer with heat exchanger' },
];

const FACE_MATERIAL_LABELS: Record<string, string> = {
  SiC_sintered: 'Silicon Carbide, Sintered (SSiC)',
  SiC_reaction_bonded: 'Silicon Carbide, Reaction Bonded (RBSiC)',
  carbon_resin: 'Carbon, Resin Impregnated',
  carbon_antimony: 'Carbon, Antimony Impregnated',
  tungsten_carbide_co: 'Tungsten Carbide (Co binder)',
  tungsten_carbide_ni: 'Tungsten Carbide (Ni binder)',
  alumina: 'Alumina (Al₂O₃)',
};

const ELASTOMER_LABELS: Record<string, string> = {
  FKM_A: 'FKM Type A (Viton A)',
  FKM_B: 'FKM Type B (Viton B)',
  EPDM: 'EPDM',
  NBR: 'NBR (Buna-N)',
  FFKM: 'FFKM (Kalrez / Chemraz)',
  PTFE: 'PTFE (Teflon)',
};

const COUPLING_TYPES = [
  { value: 'flexible_jaw', label: 'Flexible Jaw (Lovejoy)' },
  { value: 'flexible_disc', label: 'Flexible Disc' },
  { value: 'flexible_grid', label: 'Flexible Grid (Falk)' },
  { value: 'flexible_gear', label: 'Flexible Gear' },
  { value: 'rigid_flange', label: 'Rigid Flange' },
  { value: 'rigid_sleeve', label: 'Rigid Sleeve' },
  { value: 'magnetic', label: 'Magnetic Drive' },
  { value: 'spacer', label: 'Spacer Coupling' },
];

// --- Lubrication constants ---

const LUBRICATION_LABELS: Record<string, string> = {
  grease: 'Grease Lubricated',
  oil_ring: 'Oil Ring Lubricated',
  oil_mist: 'Oil Mist Lubricated',
  oil_bath: 'Oil Bath',
  forced_oil: 'Forced Oil / Pressurized',
  product_lubricated: 'Product Lubricated',
  self_lubricated: 'Self Lubricated',
  external_flush: 'External Flush',
};

const BEARING_GROUP_LABELS: Record<string, string> = {
  line_shaft: 'Line Shaft Bushings',
  thrust: 'Thrust Bearing',
  bowl: 'Bowl Bearings',
};

interface LubeRulesResponse {
  rules: Array<{ condition: { certification?: string }; action: { restrict_to?: string[] }; description?: string }>;
  allowed_types: string[] | null;
}

// Components whose display/materials adapt based on seal type selection
// (BB1 has one seal per end: mechanical_seal_de, mechanical_seal_nde.)
const isSealKey = (key: string) => key === 'mechanical_seal' || key.startsWith('mechanical_seal_');
const isSealComponent = (key: string) => isSealKey(key) || key === 'shaft_sleeve';

// Packing material codes — when seal type is 'packed', only show these for mechanical_seal;
// when mechanical seal is selected (or no selection), hide these.
const PACKING_MATERIAL_PREFIX = 'PKG_';

interface Props {
  config: ConfigurationData;
  certs: CertificationCode[];
}

export function MaterialsTab({ config, certs }: Props) {
  const u = useUnits();
  const hiType = config.pumpSize.model.family.hiTypeCode;
  const modelId = config.pumpSize.model.id;
  const [components, setComponents] = useState<ComponentDef[]>([]);
  const [optionsMap, setOptionsMap] = useState<Record<string, MaterialOpt[]>>({});
  const [selections, setSelections] = useState<Record<string, string>>({});
  const [pnSelections, setPnSelections] = useState<Record<string, string>>({});
  // Property values keyed by "componentKey:propertyDefId"
  const [propValues, setPropValues] = useState<Record<string, string>>({});
  const [invalidKeys, setInvalidKeys] = useState<Set<string>>(new Set());
  const [expandedProps, setExpandedProps] = useState<Set<string>>(new Set());
  const { updateConfiguration } = useConfigurationStore();
  const selectionsRef = useRef(selections);
  selectionsRef.current = selections;
  const initializedRef = useRef(false);

  // Seal & coupling local state
  const [sealType, setSealType] = useState(config.sealType || '');
  const [sealPlan, setSealPlan] = useState(config.sealPlan || '');
  const [sealFaceMaterial, setSealFaceMaterial] = useState(config.sealFaceMaterial || '');
  const [sealElastomer, setSealElastomer] = useState(config.sealElastomer || '');
  const [couplingType, setCouplingType] = useState(config.couplingType || '');

  // Lubrication state
  const isVS = hiType.startsWith('VS');
  const [lubeType, setLubeType] = useState(config.lubricationType || '');
  const [bearingLube, setBearingLube] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    if (config.bearingLubrication) {
      for (const bl of config.bearingLubrication) {
        init[bl.bearingGroup] = bl.lubricationType;
      }
    }
    return init;
  });
  const [lubeRules, setLubeRules] = useState<LubeRulesResponse | null>(null);

  const isPacked = sealType === 'packed';
  const isDynamic = sealType === 'dynamic_expeller';
  const isMechanical = sealType !== '' && !isPacked && !isDynamic;
  const isDual = ['dual_mechanical', 'cartridge_dual', 'tandem_mechanical'].includes(sealType);
  const requiresAPI610 = certs.includes('API610' as CertificationCode);

  const saveSealCoupling = (updates: Record<string, unknown>) => {
    updateConfiguration(config.id, updates);
  };

  // Fetch lubrication constraint rules based on active certifications
  useEffect(() => {
    const certParam = certs.length > 0 ? `?certs=${certs.join(',')}` : '';
    let live = true;
    apiGet<LubeRulesResponse>(`/api/configurations/lubrication-rules${certParam}`)
      .then(r => { if (live) setLubeRules(r); })
      .catch(() => { if (live) setLubeRules(null); });
    return () => { live = false; };
  }, [certs]);

  // Active lubrication type (for OH/BB, the global; for VS, we use per-group for material filtering)
  const activeLubeType = isVS ? '' : lubeType;

  // Available lube type options (may be restricted by certs)
  const baseLubeOptions = isVS ? [...VS_LUBRICATION_TYPES] : [...OH_BB_LUBRICATION_TYPES];
  const allowedLubeTypes = lubeRules?.allowed_types ?? null;

  // Cert warnings for current lube selection
  const lubeWarnings: string[] = [];
  if (lubeType && allowedLubeTypes && !allowedLubeTypes.includes(lubeType)) {
    for (const rule of lubeRules?.rules || []) {
      const action = rule.action as { restrict_to?: string[] };
      if (action.restrict_to && !action.restrict_to.includes(lubeType)) {
        lubeWarnings.push(rule.description || `${rule.condition.certification} restricts this lubrication type`);
      }
    }
  }

  const handleLubeChange = (value: string) => {
    setLubeType(value);
    updateConfiguration(config.id, { lubrication_type: value || null });
  };

  const handleBearingLubeChange = (group: string, value: string) => {
    setBearingLube(prev => ({ ...prev, [group]: value }));
    apiPut(`/api/configurations/${config.id}/bearing-lubrication`, {
      groups: [{ bearing_group: group, lubrication_type: value }],
    }).then(() => useConfigurationStore.getState().touch());
  };

  // Filter components by lubrication type
  const getVisibleComponents = (comps: ComponentDef[]): ComponentDef[] => {
    if (!activeLubeType) {
      // No lube selected: show all non-lubrication-added components + universal ones
      return comps.filter(c => !c.lubricationAdded);
    }
    return comps.filter(c => {
      if (c.lubricationTypes === null) return true; // universal
      if (c.lubricationTypes.includes(activeLubeType)) return true;
      return false;
    });
  };

  // Determine display name override and visibility for seal-related components
  const getSealComponentDisplay = (comp: ComponentDef): { visible: boolean; displayName: string; requiredOverride?: boolean } => {
    if (isSealKey(comp.componentKey)) {
      if (!sealType || isMechanical) {
        return { visible: true, displayName: comp.displayName };
      }
      if (isPacked) {
        return { visible: true, displayName: comp.displayName.replace(/mechanical seal/i, 'Packing'), requiredOverride: true };
      }
      if (isDynamic) {
        return { visible: true, displayName: comp.displayName.replace(/mechanical seal/i, 'Dynamic Seal / Expeller'), requiredOverride: true };
      }
    }
    if (comp.componentKey === 'shaft_sleeve') {
      if (isPacked) {
        return { visible: true, displayName: comp.displayName, requiredOverride: true };
      }
      // Optional with mechanical seal / hidden if no seal type
      return { visible: true, displayName: comp.displayName };
    }
    return { visible: true, displayName: comp.displayName };
  };

  // Load component definitions
  useEffect(() => {
    let live = true;
    apiGet<ComponentDef[]>(`/api/components/${hiType}`)
      .then(comps => {
        if (!live) return;
        const sorted = comps.sort((a, b) => a.displayOrder - b.displayOrder);
        setComponents(sorted);
      })
      .catch(() => { /* the app-wide notice reports an unreachable server */ });
    return () => { live = false; };
  }, [hiType]);

  // Initialize selections from config (only once on mount)
  useEffect(() => {
    if (initializedRef.current) return;
    if (config.materialSelections.length === 0 && (!config.propertyValues || config.propertyValues.length === 0)) return;
    initializedRef.current = true;
    const sel: Record<string, string> = {};
    const pnSel: Record<string, string> = {};
    for (const ms of config.materialSelections) {
      sel[ms.componentKey] = ms.materialId;
      if (ms.partNumberId) pnSel[ms.componentKey] = ms.partNumberId;
    }
    setSelections(sel);
    setPnSelections(pnSel);
    // Initialize property values
    if (config.propertyValues) {
      const pv: Record<string, string> = {};
      for (const v of config.propertyValues) {
        const key = `${v.componentKey}:${v.propertyDefId}`;
        pv[key] = v.valueNumber != null ? String(v.valueNumber) : (v.valueText ?? '');
      }
      setPropValues(pv);
    }
  }, [config.materialSelections, config.propertyValues]);

  // Fetch material options for all components (re-fetch when components/certs/temp/lube change)
  // Certifications can change while a round of requests is out: only the newest round is applied,
  // so the lists never offer materials the current certifications rule out.
  const optionsSeq = useRef(0);
  const fetchAllOptions = useCallback(async () => {
    if (components.length === 0) return;
    const seq = ++optionsSeq.current;
    const certParam = certs.length > 0 ? `&certs=${certs.join(',')}` : '';
    const tempParam = config.fluidTempC ? `&tempC=${config.fluidTempC}` : '';
    const lubeParam = activeLubeType ? `&lubricationType=${activeLubeType}` : '';
    const map: Record<string, MaterialOpt[]> = {};
    const newInvalid = new Set<string>();

    await Promise.all(components.map(async (comp) => {
      try {
        const data = await apiGet<MaterialOptionsResponse>(
          `/api/materials/options?componentDefId=${comp.id}&modelId=${modelId}${certParam}${tempParam}${lubeParam}`
        );
        map[comp.componentKey] = data.materials;

        // Check if current selection is still valid (use ref to avoid dep cycle)
        const currentSel = selectionsRef.current[comp.componentKey];
        if (currentSel && !data.materials.some(m => m.id === currentSel)) {
          newInvalid.add(comp.componentKey);
        }
      } catch {
        map[comp.componentKey] = [];
      }
    }));

    if (seq !== optionsSeq.current) return;
    setOptionsMap(map);
    setInvalidKeys(newInvalid);
  }, [components, certs, config.fluidTempC, activeLubeType, modelId]);

  useEffect(() => { fetchAllOptions(); }, [fetchAllOptions]);

  // Auto-select defaults for unset components and persist to backend
  useEffect(() => {
    if (Object.keys(optionsMap).length === 0) return;
    const prev = selectionsRef.current;
    const newSel = { ...prev };
    const newEntries: { component_key: string; material_id: string }[] = [];
    for (const comp of components) {
      if (!newSel[comp.componentKey]) {
        const opts = optionsMap[comp.componentKey] || [];
        const def = opts.find(m => m.is_default) || opts[0];
        if (def) {
          newSel[comp.componentKey] = def.id;
          newEntries.push({ component_key: comp.componentKey, material_id: def.id });
        }
      }
    }
    if (newEntries.length > 0) {
      setSelections(newSel);
      updateConfiguration(config.id, { material_selections: newEntries });
    }
  }, [optionsMap, components, config.id, updateConfiguration]);

  // Filter materials for the mechanical_seal component based on seal type
  const getFilteredOpts = (componentKey: string, opts: MaterialOpt[]): MaterialOpt[] => {
    if (!isSealKey(componentKey)) return opts;
    if (isPacked) {
      return opts.filter(m => m.material_code.startsWith(PACKING_MATERIAL_PREFIX));
    }
    // Mechanical seal or no selection: hide packing materials
    return opts.filter(m => !m.material_code.startsWith(PACKING_MATERIAL_PREFIX));
  };

  const handleSelect = (componentKey: string, materialId: string) => {
    setSelections(prev => ({ ...prev, [componentKey]: materialId }));
    setInvalidKeys(prev => { const s = new Set(prev); s.delete(componentKey); return s; });

    // Save to backend (fire-and-forget, don't let response overwrite local state)
    updateConfiguration(config.id, {
      material_selections: [{
        component_key: componentKey,
        material_id: materialId,
        part_number_id: pnSelections[componentKey] || null,
      }],
    });
  };

  const handlePartNumberSelect = (componentKey: string, partNumberId: string) => {
    setPnSelections(prev => ({ ...prev, [componentKey]: partNumberId }));
    const materialId = selections[componentKey];
    if (materialId) {
      updateConfiguration(config.id, {
        material_selections: [{
          component_key: componentKey,
          material_id: materialId,
          part_number_id: partNumberId || null,
        }],
      });
    }
  };

  const handlePropertyChange = (componentKey: string, propDef: PropertyDef, value: string) => {
    const key = `${componentKey}:${propDef.id}`;
    setPropValues(prev => ({ ...prev, [key]: value }));
  };

  const handlePropertyBlur = (componentKey: string, propDef: PropertyDef) => {
    const key = `${componentKey}:${propDef.id}`;
    const value = propValues[key] ?? '';
    const payload: any = { propertyDefId: propDef.id, componentKey };
    if (propDef.dataType === 'number') {
      payload.valueNumber = value ? parseFloat(value) : null;
    } else {
      payload.valueText = value || null;
    }
    apiPut(`/api/configurations/${config.id}/properties`, { values: [payload] })
      .then(() => useConfigurationStore.getState().touch());
  };

  // Constructions: the model's named material sets, applied in one step.
  const [constructions, setConstructions] = useState<Array<{
    id: string; code: string; name: string; is_default: boolean;
    materials: Array<{ component_key: string; display_name: string; material_id: string }>;
  }>>([]);
  const [constructionNote, setConstructionNote] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    apiGet<{ constructions: typeof constructions }>(`/api/pumps/models/${modelId}/constructions`)
      .then(d => { if (live) setConstructions(d.constructions); })
      .catch(() => { if (live) setConstructions([]); });
    return () => { live = false; };
  }, [modelId]);

  const applyConstruction = (id: string) => {
    const c = constructions.find(x => x.id === id);
    if (!c) return;
    // Only materials this pump may use (certifications, temperature, lubrication) are applied.
    const entries: { component_key: string; material_id: string }[] = [];
    const skipped: string[] = [];
    for (const m of c.materials) {
      const opts = getFilteredOpts(m.component_key, optionsMap[m.component_key] || []);
      if (opts.some(o => o.id === m.material_id)) entries.push({ component_key: m.component_key, material_id: m.material_id });
      else skipped.push(m.display_name);
    }
    setSelections(prev => ({ ...prev, ...Object.fromEntries(entries.map(e => [e.component_key, e.material_id])) }));
    setInvalidKeys(prev => { const next = new Set(prev); entries.forEach(e => next.delete(e.component_key)); return next; });
    updateConfiguration(config.id, { construction_id: c.id, material_selections: entries });
    setConstructionNote(skipped.length === 0
      ? `Applied ${c.name} to ${entries.length} part${entries.length === 1 ? '' : 's'}.`
      : `Applied ${c.name} to ${entries.length} part${entries.length === 1 ? '' : 's'}. Left unchanged because the material is not allowed on this pump: ${skipped.join(', ')}.`);
  };
  const applied = constructionState(config);
  // Simple view: one construction choice sets every part; the part-by-part list folds behind "Customize".
  const sales = useSalesView();
  const [customize, setCustomize] = useState(false);
  const showDetail = !sales || customize;

  const setAllCheapest = () => {
    const newSel: Record<string, string> = {};
    const entries: { component_key: string; material_id: string }[] = [];
    for (const comp of components) {
      const opts = getFilteredOpts(comp.componentKey, optionsMap[comp.componentKey] || []);
      if (opts.length === 0) continue;
      const cheapest = opts.reduce((best, m) => m.cost_tier < best.cost_tier ? m : best, opts[0]);
      newSel[comp.componentKey] = cheapest.id;
      entries.push({ component_key: comp.componentKey, material_id: cheapest.id });
    }
    setSelections(newSel);
    setInvalidKeys(new Set());
    if (entries.length > 0) {
      updateConfiguration(config.id, { material_selections: entries });
    }
  };

  const resetToDefaults = () => {
    const newSel: Record<string, string> = {};
    const entries: { component_key: string; material_id: string }[] = [];
    for (const comp of components) {
      const opts = getFilteredOpts(comp.componentKey, optionsMap[comp.componentKey] || []);
      if (opts.length === 0) continue;
      const def = opts.find(m => m.is_default) || opts[0];
      newSel[comp.componentKey] = def.id;
      entries.push({ component_key: comp.componentKey, material_id: def.id });
    }
    setSelections(newSel);
    setInvalidKeys(new Set());
    if (entries.length > 0) {
      updateConfiguration(config.id, { material_selections: entries });
    }
  };

  const visibleParts = getVisibleComponents(components).filter(c => getSealComponentDisplay(c).visible);
  const withMaterial = visibleParts.filter(c => selections[c.componentKey]).length;
  // Two short lists read easier than one long one
  const partGroups = [
    { title: 'In contact with the liquid', parts: visibleParts.filter(c => c.isWetted) },
    { title: 'Other parts', parts: visibleParts.filter(c => !c.isWetted) },
  ].filter(g => g.parts.length > 0);
  const sealDetails = [
    sealPlan ? `plan ${sealPlan}` : null,
    sealFaceMaterial ? FACE_MATERIAL_LABELS[sealFaceMaterial] || sealFaceMaterial : null,
    sealElastomer ? ELASTOMER_LABELS[sealElastomer] || sealElastomer : null,
  ].filter(Boolean);
  const sealFields = (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      <SmallSelect
        label="Seal plan"
        value={sealPlan}
        onChange={v => { setSealPlan(v); saveSealCoupling({ seal_plan: v || null }); }}
        options={SEAL_PLAN_OPTIONS.map(p => ({ value: p.value, label: p.label }))}
      />
      <SmallSelect
        label="Face material"
        value={sealFaceMaterial}
        onChange={v => { setSealFaceMaterial(v); saveSealCoupling({ seal_face_material: v || null }); }}
        options={SEAL_FACE_MATERIALS.map(m => ({ value: m, label: FACE_MATERIAL_LABELS[m] || m }))}
        placeholder="Select face material"
      />
      <SmallSelect
        label="Elastomer"
        value={sealElastomer}
        onChange={v => { setSealElastomer(v); saveSealCoupling({ seal_elastomer: v || null }); }}
        options={SEAL_ELASTOMERS.map(e => ({ value: e, label: ELASTOMER_LABELS[e] || e }))}
        placeholder="Select elastomer"
      />
    </div>
  );

  return (
    <div className="max-w-5xl space-y-6">
      <div className="card divide-y divide-line">
        {/* Construction: a named material set of this model, applied in one step */}
        {sales ? (
          <Section title="Construction">
            {constructions.length > 0 ? (
              <>
                <p className="mb-2 text-sm text-ink-muted">One choice sets the material of every part. Only materials the project certifications allow are used.</p>
                <div className="divide-y divide-line">
                  {constructions.map(c => {
                    const current = config.constructionId === c.id;
                    return (
                      <button key={c.id} type="button" aria-pressed={current} onClick={() => applyConstruction(c.id)}
                        className={`flex w-full items-center gap-3 rounded px-2 py-2.5 text-left ${current ? 'bg-brand-soft' : 'hover:bg-tone'}`}>
                        <RadioMark on={current} />
                        <span className="min-w-0 flex-1 text-sm font-medium text-ink">
                          {c.name}
                          <span className="ml-2 text-xs font-normal text-ink-muted">{c.code}{c.is_default ? ', standard' : ''}</span>
                        </span>
                        {current && <span className="text-xs font-medium text-brand">{applied?.modified ? 'Chosen, some parts changed since' : 'Chosen'}</span>}
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <p className="text-sm text-ink-muted">This model has no named constructions, so each part has its standard material.</p>
            )}
            {constructionNote && <p className="mt-2 text-sm text-ink-soft" role="status">{constructionNote}</p>}
          </Section>
        ) : constructions.length > 0 && (
          <Section title={<label htmlFor="construction-choice">Construction</label>}>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <select id="construction-choice" value="" onChange={e => applyConstruction(e.target.value)} className="field sm:!w-80">
                <option value="">Apply a construction...</option>
                {constructions.map(c => (
                  <option key={c.id} value={c.id}>{c.code}, {c.name}{c.is_default ? ' (default)' : ''}</option>
                ))}
              </select>
              <span className="text-sm text-ink-muted">
                {applied
                  ? <>Current: <span className="font-medium text-ink">{applied.label}</span>{applied.modified && <span className="text-warn"> (changed since)</span>}</>
                  : 'None applied yet.'}
              </span>
              <Link to={`/catalog/models/${modelId}?tab=constructions`} className="link text-sm sm:ml-auto">
                Manage constructions
              </Link>
            </div>
            {constructionNote && <p className="mt-2 text-sm text-ink-soft" role="status">{constructionNote}</p>}
          </Section>
        )}

        <Section title="Seal">
          <div className="sm:max-w-sm">
            <SmallSelect
              label="Type"
              value={sealType}
              onChange={v => { setSealType(v); saveSealCoupling({ seal_type: v || null }); }}
              options={SEAL_TYPES.map(t => ({ value: t, label: SEAL_TYPE_LABELS[t] || t }))}
              placeholder="Select seal type"
            />
          </div>
          {requiresAPI610 && isPacked && (
            <p className="mt-2 text-sm text-warn">API 610 generally requires mechanical seals, not packing.</p>
          )}
          {isMechanical && (sales ? (
            <details className="group mt-3">
              <summary className="flex cursor-pointer select-none list-none flex-wrap items-baseline gap-x-2 py-1.5 text-sm [&::-webkit-details-marker]:hidden">
                <span className="link">Seal details</span>
                <span className="text-xs text-ink-muted">{sealDetails.length > 0 ? sealDetails.join(', ') : 'Plan, face material and elastomer, none chosen'}</span>
              </summary>
              <div className="mt-2">{sealFields}</div>
            </details>
          ) : <div className="mt-4">{sealFields}</div>)}
          {isMechanical && isDual && sealPlan !== '' && !['52', '53A', '53B', '53C', '54', '72'].includes(sealPlan) && (
            <p className="mt-2 text-sm text-warn">Dual/tandem seals typically require Plan 52, 53, or 54.</p>
          )}
        </Section>

        {/* Simple view: the rest stays behind one button */}
        {sales && (
          <div className="px-4 py-3 sm:pl-[13rem]">
            <button type="button" aria-expanded={customize} onClick={() => setCustomize(v => !v)} className="btn max-sm:w-full max-sm:whitespace-normal">
              {customize ? 'Hide part-by-part materials, coupling and lubrication' : 'Customize part by part, coupling and lubrication'}
            </button>
          </div>
        )}

        {showDetail && (
          <Section title="Coupling">
            <div className="sm:max-w-sm">
              <SmallSelect
                label="Type"
                value={couplingType}
                onChange={v => { setCouplingType(v); saveSealCoupling({ coupling_type: v || null }); }}
                options={COUPLING_TYPES}
                placeholder="Select coupling type"
              />
            </div>
          </Section>
        )}

        {showDetail && (
          <Section title="Lubrication">
            {isVS ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {VS_BEARING_GROUPS.map(group => (
                  <SmallSelect
                    key={group}
                    label={BEARING_GROUP_LABELS[group] || group}
                    value={bearingLube[group] || ''}
                    onChange={v => handleBearingLubeChange(group, v)}
                    options={baseLubeOptions.map(t => ({ value: t, label: LUBRICATION_LABELS[t] || t }))}
                    placeholder="Select"
                  />
                ))}
              </div>
            ) : (
              <div className="sm:max-w-sm">
                <SmallSelect
                  label="Type"
                  value={lubeType}
                  onChange={handleLubeChange}
                  options={baseLubeOptions.map(t => ({
                    value: t,
                    label: `${LUBRICATION_LABELS[t] || t}${allowedLubeTypes && !allowedLubeTypes.includes(t) ? ' (restricted)' : ''}`,
                  }))}
                  placeholder="Select lubrication type"
                />
              </div>
            )}
            {lubeWarnings.map((w, i) => (
              <p key={i} className="mt-2 text-sm text-warn">{w}</p>
            ))}
          </Section>
        )}
      </div>

      {showDetail && (
        <section aria-labelledby="part-materials">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div className="min-w-0">
              <h2 id="part-materials" className="text-lg font-semibold text-ink">Material of each part</h2>
              <p className="text-sm text-ink-soft">
                <span className={`font-semibold ${withMaterial === visibleParts.length ? 'text-ok' : 'text-warn'}`}>{withMaterial} of {visibleParts.length}</span>{' '}
                components have a material
              </p>
              <p className="text-xs text-ink-muted">Only materials the project certifications allow are listed. {'\u25CF'} to {'\u25CF\u25CF\u25CF\u25CF'} is the relative cost.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={setAllCheapest} title="Pick the lowest-cost allowed material for every component" className="btn">
                Set cheapest compliant
              </button>
              <button type="button" onClick={resetToDefaults} title="Return every component to its standard material" className="btn">
                Reset to defaults
              </button>
            </div>
          </div>

          <div className="card">
          {partGroups.map(group => (
          <div key={group.title} className="[&+&]:border-t [&+&]:border-line">
          <h3 className="px-4 pb-1 pt-4 text-sm font-semibold text-ink-muted">{group.title}</h3>
          <div className="divide-y divide-line">
        {group.parts.map(comp => {
          const display = getSealComponentDisplay(comp);

          const rawOpts = optionsMap[comp.componentKey] || [];
          const opts = getFilteredOpts(comp.componentKey, rawOpts);
          const selected = selections[comp.componentKey];
          const isInvalid = invalidKeys.has(comp.componentKey)
            || (selected && !opts.some(m => m.id === selected));
          const isRequired = display.requiredOverride ?? comp.isRequired;

          // Part numbers applicable to this model + active lubrication
          const applicablePNs = (comp.partNumbers || []).filter(pn => {
            if (pn.model && pn.model.id !== modelId) return false;
            if (activeLubeType && pn.lubricationTypes && pn.lubricationTypes.length > 0) {
              if (!pn.lubricationTypes.includes(activeLubeType)) return false;
            }
            return true;
          });
          const selectedPN = applicablePNs.find(pn => pn.id === pnSelections[comp.componentKey]) || null;

          const partFacts = [
            comp.isPressureBoundary && 'holds pressure',
            isSealComponent(comp.componentKey) && sealType && (isPacked ? 'for a packed pump' : isMechanical ? 'for a mechanical seal' : 'for a dynamic seal'),
          ].filter(Boolean) as string[];
          const material = opts.find(m => m.id === selected);
          const materialNotes = [
            selectedPN?.certifications?.length && { text: `Part number certified for ${selectedPN.certifications.join(', ')}`, good: true },
            material?.requires_coating && { text: 'Coating required' },
            material?.baba_status === 'no_domestic_source' && { text: 'BABA: no known US source', title: 'No known US source: counts as non-domestic cost in the BABA 55% test' },
            material?.lead_advisory && { text: 'Contains more than 0.25% lead', title: 'Above 0.25% lead: must be offset in the NSF 372 wetted-area-weighted average' },
          ].filter(Boolean) as { text: string; title?: string; good?: boolean }[];

          return (
            <div
              key={comp.componentKey}
              className={`grid grid-cols-1 items-center gap-x-4 gap-y-1.5 px-4 py-2.5 sm:grid-cols-[13rem_minmax(0,1fr)] lg:grid-cols-[15rem_minmax(0,1fr)_7.5rem] ${isInvalid ? 'bg-bad-soft' : ''}`}
            >
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-x-1.5 text-sm font-medium text-ink">
                  {display.displayName}
                  {!isRequired && <span className="text-xs font-normal text-ink-muted">(optional)</span>}
                  {selectedPN?.drawings && selectedPN.drawings.length > 0 && (
                    <DrawingsPopover drawings={selectedPN.drawings} />
                  )}
                </p>
                {partFacts.length > 0 && <p className="text-xs text-ink-muted">{partFacts.join(', ').replace(/^./, c => c.toUpperCase())}</p>}
              </div>

              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {applicablePNs.length > 0 && (
                  <select
                    aria-label={`${display.displayName} part number`}
                    value={pnSelections[comp.componentKey] || ''}
                    onChange={e => handlePartNumberSelect(comp.componentKey, e.target.value)}
                    className="field sm:!w-44"
                  >
                    <option value="">No part number</option>
                    {applicablePNs.map(pn => (
                      <option key={pn.id} value={pn.id}>
                        {pn.partNumber}{pn.model ? ` (${pn.model.modelCode})` : ''}{pn.certifications?.length ? ` [${pn.certifications.join(',')}]` : ''}
                      </option>
                    ))}
                  </select>
                )}
                <select
                  aria-label={`${display.displayName} material`}
                  value={selected && opts.some(m => m.id === selected) ? selected : ''}
                  onChange={e => handleSelect(comp.componentKey, e.target.value)}
                  className="field !w-auto min-w-0 flex-1 max-sm:basis-full"
                >
                  <option value="">Select material</option>
                  {opts.map(m => (
                    <option key={m.id} value={m.id}>
                      {m.common_name}{m.specification ? ` (${m.specification})` : ''}  {'\u25CF'.repeat(m.cost_tier)}{m.is_default ? '  default' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Expandable properties */}
              {comp.propertyDefs && comp.propertyDefs.length > 0 ? (
                <button
                  type="button"
                  aria-expanded={expandedProps.has(comp.componentKey)}
                  onClick={() => setExpandedProps(prev => {
                    const s = new Set(prev);
                    if (!s.delete(comp.componentKey)) s.add(comp.componentKey);
                    return s;
                  })}
                  className="link justify-self-start py-1.5 text-xs max-lg:sm:col-start-2 lg:justify-self-end"
                >
                  Properties ({comp.propertyDefs.length})
                </button>
              ) : <span className="max-lg:hidden" />}

              {(isInvalid || materialNotes.length > 0) && (
                <div className="space-y-0.5 text-xs sm:col-start-2">
                  {isInvalid && <p className="font-medium text-bad">Material no longer compliant</p>}
                  {materialNotes.map(n => <p key={n.text} title={n.title} className={n.good ? 'text-ok' : 'text-warn'}>{n.text}</p>)}
                </div>
              )}

              {expandedProps.has(comp.componentKey) && (
                <div className="grid grid-cols-2 gap-3 rounded bg-ground p-3 sm:col-span-full sm:grid-cols-3 lg:grid-cols-4">
                  {comp.propertyDefs.map(pd => {
                    const pvKey = `${comp.componentKey}:${pd.id}`;
                    const val = propValues[pvKey] ?? '';
                    return (
                      <label key={pd.id} className="flex min-w-0 flex-col justify-end">
                        <span className="field-label">
                          {pd.displayName}{pd.unit ? ` (${propQuantity(pd) ? u.label(propQuantity(pd)!) : pd.unit})` : ''}
                        </span>
                        {pd.dataType === 'select' && pd.selectOptions ? (
                          <select
                            value={val}
                            onChange={e => { handlePropertyChange(comp.componentKey, pd, e.target.value); }}
                            onBlur={() => handlePropertyBlur(comp.componentKey, pd)}
                            className="field"
                          >
                            <option value="">Not set</option>
                            {pd.selectOptions.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                          </select>
                        ) : propQuantity(pd) ? (
                          <PropertyUnitInput
                            q={propQuantity(pd)!}
                            label={pd.displayName}
                            value={val}
                            onChange={v => handlePropertyChange(comp.componentKey, pd, v)}
                            onBlur={() => handlePropertyBlur(comp.componentKey, pd)}
                          />
                        ) : (
                          <input
                            type={pd.dataType === 'number' ? 'number' : 'text'}
                            value={val}
                            onChange={e => handlePropertyChange(comp.componentKey, pd, e.target.value)}
                            onBlur={() => handlePropertyBlur(comp.componentKey, pd)}
                            step={pd.dataType === 'number' ? 'any' : undefined}
                            className="field"
                          />
                        )}
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
          </div>
          </div>
          ))}
          </div>
        </section>
      )}
    </div>
  );
}

// --- Small helper components ---

/** One subject of the step: its name on the left, the choice on the right. */
function Section({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <section className="grid grid-cols-1 gap-x-8 gap-y-2 p-4 sm:grid-cols-[10rem_minmax(0,1fr)] sm:py-5">
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function DrawingsPopover({ drawings }: { drawings: ComponentDrawing[] }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-block">
      <button
        onClick={e => { e.stopPropagation(); setOpen(!open); }}
        className="inline-flex h-8 w-8 items-center justify-center text-brand hover:text-brand-dark"
        aria-label={`${drawings.length} drawing${drawings.length > 1 ? 's' : ''}`}
        title={`${drawings.length} drawing${drawings.length > 1 ? 's' : ''}`}
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
      </button>
      {open && (
        <div className="absolute z-50 left-0 top-8 w-64 bg-white border border-line-strong rounded shadow-lg p-2 space-y-1">
          {drawings.map(d => (
            <a
              key={d.id}
              href={safeHref(d.drawingUrl)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 px-2 py-1 text-xs hover:bg-tone rounded"
            >
              <span className="text-ink-soft tabular-nums">{d.drawingNumber}</span>
              {d.title && <span className="text-ink-muted truncate">{d.title}</span>}
              <span className="text-brand ml-auto">Open</span>
            </a>
          ))}
        </div>
      )}
    </span>
  );
}

function SmallSelect({ label, value, onChange, options, placeholder }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        className="field"
      >
        {placeholder && <option value="">{placeholder}</option>}
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

/** A number property is converted only when its admin-defined unit is a known metric unit. */
function propQuantity(pd: { dataType: string; unit?: string | null }): Quantity | null {
  return pd.dataType === 'number' ? quantityForUnit(pd.unit) : null;
}

/** Property value typed in the selected units, stored in the property's metric unit. */
function PropertyUnitInput({ q, label, value, onChange, onBlur }: {
  q: Quantity; label: string; value: string; onChange: (metric: string) => void; onBlur: () => void;
}) {
  const [text, setText] = useUnitText(value, q, onChange);
  return (
    <input
      type="number"
      step="any"
      aria-label={label}
      value={text}
      onChange={e => setText(e.target.value)}
      onBlur={onBlur}
      className="field"
    />
  );
}
