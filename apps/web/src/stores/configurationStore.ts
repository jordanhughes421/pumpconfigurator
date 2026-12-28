import { create } from 'zustand';
import { apiGet, apiPost, apiPutEdit, apiDelete, isEditConflict } from '../lib/api';
import type { MessageValue, ReadinessArea } from '@magnum-opus/shared';

export interface ConfigurationData {
  id: string;
  projectId: string;
  pumpSizeId: string;
  tagNumber: string | null;
  service: string | null;
  dutyFlowM3h: number;
  dutyHeadM: number;
  npshaM: number;
  fluidSg: number;
  fluidTempC: number | null;
  fluidName?: string | null;
  fluidViscosityCst?: number | string | null;
  liquidKind?: string | null;
  glycolPct?: number | string | null;
  /** Absolute */
  vaporPressureBar?: number | string | null;
  /** Gauge */
  suctionPressureBar?: number | string | null;
  impellerTrimMm: number | null;
  speedRpm: number | null;
  numStages: number;
  motorOptionId: string | null;
  /** The variable speed drive; null = fixed speed */
  driveOptionId?: string | null;
  /** Life cycle cost inputs; null = the defaults */
  lccInputs?: Partial<import('@magnum-opus/shared').LccInputs> | null;
  /** The system this pump runs against (SystemInputs); null = none entered */
  systemCurve?: unknown;
  /** The data sheet format last chosen for this pump */
  dataSheetFormat?: string | null;
  baseplateId: string | null;
  baseplateFrameType: string | null;
  baseplateMaterial: string | null;
  baseplateHasDripRim: boolean;
  baseplateHasDrain: boolean;
  baseplateGroutType: string | null;
  baseplateDomestic: boolean;
  sealType: string | null;
  sealPlan: string | null;
  sealFaceMaterial: string | null;
  sealElastomer: string | null;
  couplingType: string | null;
  lubricationType: string | null;
  bearingLubrication: Array<{
    id: string;
    bearingGroup: string;
    lubricationType: string;
  }>;
  hydraulicId: string | null;
  /** The chosen impeller and volute combination, when the model has any. */
  hydraulic: {
    id: string;
    code: string;
    name: string | null;
    minTrimMm: string | null;
    maxTrimMm: string | null;
    status: string;
    impeller: { id: string; patternNumber: string | null; partNumber: string | null; d2MaxMm: string | null } | null;
    volute: { id: string; patternNumber: string | null; partNumber: string | null; componentKind: string } | null;
  } | null;
  constructionId: string | null;
  /** The construction (named material set) last applied, with what it set per part. */
  construction: {
    id: string;
    code: string;
    name: string;
    materials: Array<{ materialId: string; modelPart: { componentDef: { componentKey: string } } }>;
  } | null;
  validationStatus: string;
  validationMessages: any[];
  pumpSize: {
    sizeDesignation: string;
    impellerDiameterMm: string;
    speedRpm: number;
    ratedFlowM3h: string | null;
    minFlowM3h?: string | null;
    /** A size's own DOE basic model and PEI; null uses the model's */
    doeBasicModel?: string | null;
    peiCl?: string | null;
    peiVl?: string | null;
    model: {
      id: string;
      modelCode: string;
      suctionSizeMm?: number | null;
      dischargeSizeMm?: number | null;
      weightKg?: string | null;
      ratedSpeedRpm?: number | null;
      maxPressureBar?: string | null;
      maxTemperatureC?: string | null;
      /** US DOE class family or "not_covered", basic model and PEI as entered in model setup */
      doeClass?: string | null;
      doeBasicModel?: string | null;
      peiCl?: string | null;
      peiVl?: string | null;
      /** Data sheet formats chosen for the model; null = the defaults of the pump type */
      dataSheetFormats?: string[] | null;
      maxImpellerMm: string;
      minImpellerMm: string;
      family: { hiTypeCode: string; name: string };
    };
  };
  materialSelections: Array<{
    id: string;
    componentKey: string;
    materialId: string;
    partNumberId: string | null;
    material: { materialCode: string; commonName: string };
    partNumber: { id: string; partNumber: string } | null;
  }>;
  propertyValues: Array<{
    id: string;
    propertyDefId: string;
    componentKey: string;
    valueNumber: number | null;
    valueText: string | null;
    propertyDef: { propertyKey: string; displayName: string; unit: string | null; dataType: string };
  }>;
  motor: any | null;
  drive?: {
    id: string; manufacturer: string | null; modelNumber: string; powerKw: string; outputCurrentA: string;
    voltage: string; enclosure: string; hasBypass: boolean; harmonicMitigation: string | null;
  } | null;
  baseplate: any | null;
  project: any;
}

export interface ValidationResult {
  status: string;
  messages: Array<{
    tier: string;
    code: string;
    message: string;
    component_key?: string;
    suggestion?: string;
    /** The step the message belongs to */
    area?: ReadinessArea;
    /** The message with {name} where a value goes, so numbers show in the chosen units */
    template?: string;
    values?: Record<string, MessageValue>;
  }>;
  summary: { hard_blocks: number; cert_blocks: number; warnings: number; advisories: number };
}

interface ConfigurationState {
  config: ConfigurationData | null;
  validation: ValidationResult | null;
  /** True while a validation request is in flight. */
  validating: boolean;
  /** Set when the last validation request failed; the previous result is kept. */
  validationError: string | null;
  /** Bumped by saves that do not replace `config`, so watchers can re-validate. */
  revision: number;
  loading: boolean;
  saving: boolean;
  error: string | null;

  createConfiguration: (data: {
    project_id: string;
    pump_size_id: string;
    tag_number?: string;
    service?: string;
    duty_flow_m3h: number;
    duty_head_m: number;
    npsha_m?: number;
    fluid_sg?: number;
    fluid_temp_c?: number;
    fluid_viscosity_cst?: number;
    fluid_name?: string;
    liquid_kind?: string;
    glycol_pct?: number;
    impeller_trim_mm?: number;
    speed_rpm?: number;
  }) => Promise<string>;
  fetchConfiguration: (id: string) => Promise<void>;
  updateConfiguration: (id: string, data: Record<string, any>) => Promise<void>;
  deleteConfiguration: (id: string) => Promise<void>;
  /** Copy a configuration within its project; resolves to the new id. */
  duplicateConfiguration: (id: string) => Promise<string>;
  validate: (id: string) => Promise<ValidationResult>;
  touch: () => void;
}

// Only the newest validation response is applied; slower, older ones are dropped.
let validationSeq = 0;
// Likewise for loading a configuration: the last one asked for wins.
let fetchSeq = 0;
// Saves go one at a time, so each is based on the answer to the one before it.
let saving: Promise<unknown> = Promise.resolve();

export const useConfigurationStore = create<ConfigurationState>((set, get) => ({
  config: null,
  validation: null,
  validating: false,
  validationError: null,
  revision: 0,
  loading: false,
  saving: false,
  error: null,

  createConfiguration: async (data) => {
    const config = await apiPost<{ id: string }>('/api/configurations', data);
    return config.id;
  },

  fetchConfiguration: async (id) => {
    // A result for another configuration must not show against this one.
    if (get().config?.id !== id) { validationSeq++; set({ validation: null, validationError: null, validating: false }); }
    const seq = ++fetchSeq;
    set({ loading: true, error: null });
    try {
      const config = await apiGet<ConfigurationData>(`/api/configurations/${id}`);
      if (seq === fetchSeq) set({ config, loading: false });
    } catch (err: any) {
      if (seq === fetchSeq) set({ error: err.message, loading: false });
    }
  },

  updateConfiguration: async (id, data) => {
    const shown = get().config;
    set({ saving: true, error: null });
    const save = saving.then(() => {
      const now = get().config;
      return apiPutEdit<ConfigurationData>(`/api/configurations/${id}`, data, now?.id === id ? now : shown?.id === id ? shown : null);
    });
    saving = save.catch(() => {});
    try {
      const config = await save;
      // A save that lands after the person opened another pump must not replace that pump.
      if (get().config?.id === id) set({ config, saving: false });
      else set({ saving: false });
    } catch (err: any) {
      set({ error: err.message, saving: false });
      // Show what the other person made of it
      if (isEditConflict(err) && get().config?.id === id) await get().fetchConfiguration(id);
    }
  },

  deleteConfiguration: async (id) => {
    await apiDelete(`/api/configurations/${id}`);
    set({ config: null });
  },

  duplicateConfiguration: async (id) => {
    const copy = await apiPost<{ id: string }>(`/api/configurations/${id}/duplicate`, {});
    return copy.id;
  },

  validate: async (id) => {
    const seq = ++validationSeq;
    set({ validating: true });
    try {
      const result = await apiPost<ValidationResult>(`/api/configurations/${id}/validate`, {});
      if (seq === validationSeq) set({ validation: result, validating: false, validationError: null });
      return result;
    } catch (err: any) {
      if (seq === validationSeq) set({ validating: false, validationError: err.message || 'Validation failed' });
      throw err;
    }
  },

  touch: () => set({ revision: get().revision + 1 }),
}));
