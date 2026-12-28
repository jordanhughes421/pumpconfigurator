import type { DoeRating } from './doe.js';
import type { Guardrail } from './operatingGuardrails.js';
import type { CertificationCode, CurveType, CurveRepresentation, FlowRegime, MaterialGroup } from './constants.js';

export interface DutyPoint {
  flow_m3h: number;
  head_m: number;
  npsha_m: number;
  fluid_sg: number;
  fluid_viscosity_cst: number;
  fluid_temperature_c: number;
  /** water, ethylene_glycol, propylene_glycol, other (or older free text) */
  fluid_type: string;
  /** Glycol percent by mass, for a glycol fluid_type */
  glycol_pct?: number;
  solids_content_pct?: number;
  solids_particle_size_mm?: number;
}

export interface SiteConstraints {
  installation_type: 'horizontal' | 'vertical' | 'inline' | 'wet_pit' | 'submersible' | 'deep_well';
  /** Only these pump types; empty or absent means every type. */
  hi_type_codes?: string[];
  /** Fixed speed: the nominal driver speed. Pumps rated up to 5% under it (motor slip) are listed. */
  driver_speed_rpm?: number;
  vfd: boolean;
  /** With a variable speed drive: the speed range the pump may run in. */
  speed_min_rpm?: number;
  speed_max_rpm?: number;
  certifications: CertificationCode[];
  /** The project's API 610 material class, when it has chosen one. */
  api610_material_class?: string | null;
  cmtr_level: 'none' | '3.1' | '3.2' | 'PMI';
}

export interface PumpCandidate {
  pump_size_id: string;
  model_code: string;
  hi_type_code: string;
  flow_regime: FlowRegime;
  size_designation: string;
  rated_flow_m3h: number;
  rated_head_m: number;
  rated_efficiency_pct: number;
  rated_power_kw: number;
  npshr_at_bep_m: number;
  specific_speed_us: number;
  impeller_diameter_mm: number;
  min_impeller_mm: number;
  max_impeller_mm: number;
  speed_rpm: number;
  score: number;
  /** Percent of BEP flow at the duty flow. Measured on the trimmed curve when at_duty is present, otherwise against rated flow. */
  pct_of_bep: number;
  operating_region: 'POR' | 'AOR' | 'outside';
  /** The size's catalog speed, when the search proposes a different running speed in speed_rpm (variable speed). */
  rated_speed_rpm?: number;
  /** Performance at the duty flow with the impeller trimmed for the duty head. Null when the size has no usable curves. */
  at_duty?: CandidateDutyPerformance | null;
  /** How the score was built, in the order applied. */
  score_breakdown?: ScoreComponent[];
  /** US DOE class, basic model and PEI as entered for this size or its model, with what is missing */
  doe?: DoeRating;
  /** Operating region, distance from the ends of the curve and NPSH margin at the duty point: one entry per check. */
  guardrails?: Guardrail[];
  /** Whether the pump can be built to the certifications of the search; null when none were asked for. */
  certification_fit?: CertificationFit | null;
}

/**
 * can = the pump type is covered and every required part has a material that qualifies.
 * cannot = the type is not covered, or a part has no material that qualifies.
 * check = the catalog does not hold what is needed to say; the reason tells what is missing.
 */
export type CertificationStatus = 'can' | 'cannot' | 'check';

export interface CertificationCheck {
  code: CertificationCode;
  status: CertificationStatus;
  reason: string | null;
}

export interface CertificationFit {
  /** The worst of the checks. */
  status: CertificationStatus;
  checks: CertificationCheck[];
}

export interface CandidateDutyPerformance {
  trim_mm: number;
  head_m: number;
  efficiency_pct: number;
  power_kw: number;
  npshr_m: number;
  npsh_margin_m: number;
  pct_of_bep: number;
  bep_flow_m3h: number | null;
  operating_region: 'POR' | 'AOR' | 'outside';
  /** False when the pump stays below the duty head even at full diameter. */
  meets_head: boolean;
  /**
   * Present when the liquid's viscosity changes the pump's performance (HI 9.6.7). Head,
   * efficiency, power and pct_of_bep above are then on the viscous liquid, and the water
   * values at the same trim are kept here. power_kw includes the liquid's specific gravity.
   */
  viscous?: {
    status: 'applied' | 'outside';
    b: number;
    c_q: number;
    c_h: number;
    c_eta: number;
    note: string;
    water_head_m: number;
    water_efficiency_pct: number;
    water_power_kw: number;
  } | null;
}

export interface ScoreComponent {
  label: string;
  points: number;
}

export interface CurveCoefficients {
  curve_type: CurveType;
  representation: CurveRepresentation;
  coefficients?: number[];
  degree?: number;
  knots_x?: number[];
  knots_y?: number[];
  data_points?: { Q: number; value: number }[];
  valid_q_min: number;
  valid_q_max: number;
}

export interface CurveSet {
  speed_rpm: number;
  impeller_diameter_mm: number;
  HQ: CurveCoefficients;
  EQ: CurveCoefficients;
  PQ: CurveCoefficients;
  NPSHR: CurveCoefficients;
}

export interface OperatingPoint {
  flow_m3h: number;
  head_m: number;
  efficiency_pct: number;
  power_kw: number;
  npshr_m: number;
  pct_of_bep: number;
  operating_region: 'POR' | 'AOR' | 'outside';
}

export interface ComponentDefinition {
  id: string;
  hi_type_code: string;
  component_key: string;
  display_name: string;
  display_order: number;
  is_wetted: boolean;
  is_pressure_boundary: boolean;
  is_per_stage: boolean;
  is_required: boolean;
  notes?: string;
}

export interface MaterialOption {
  id: string;
  material_code: string;
  common_name: string;
  specification?: string;
  uns_number?: string;
  material_group: MaterialGroup;
  max_temperature_c: number;
  lead_content_pct?: number;
  is_ferrous: boolean;
  domestic_source_available: boolean;
  is_default: boolean;
  cost_tier: number;
  nsf61_compliant?: boolean;
  /** Advisory: this material alone is at or below 0.25 % lead. NSF 372 pass/fail is the wetted-area-weighted average. */
  nsf372_compliant?: boolean;
  lead_advisory?: boolean;
  /** Origin annotation for the BABA 55 % domestic component cost test. */
  baba_status?: 'domestic_available' | 'no_domestic_source';
  requires_coating?: boolean;
  coating_spec?: string;
  galvanic_warning?: string;
}

export interface ComponentMaterialSelection {
  component_key: string;
  material_id: string;
  coating_required: boolean;
  coating_spec?: string;
  cmtr_required: boolean;
  cmtr_type?: string;
}

export interface MotorSelection {
  motor_option_id: string;
  power_kw: number;
  speed_rpm: number;
  voltage: string;
  enclosure: string;
  efficiency_class: string;
  service_factor: number;
  frame: string;
  is_inverter_duty: boolean;
}

export interface BaseplateSelection {
  baseplate_id: string;
  type: string;
  material: string;
}

export interface PumpConfiguration {
  id: string;
  project_id: string;
  tag_number?: string;
  service?: string;
  pump_size_id: string;
  hi_type_code: string;
  duty_point: DutyPoint;
  impeller_trim_mm: number;
  speed_rpm: number;
  num_stages: number;
  seal_type: string;
  seal_plan?: string;
  motor: MotorSelection;
  baseplate: BaseplateSelection;
  component_materials: ComponentMaterialSelection[];
  operating_point: OperatingPoint;
  certification_compliance: Record<CertificationCode, {
    status: 'compliant' | 'non_compliant' | 'not_applicable';
    details?: string;
  }>;
  validation: {
    status: 'valid' | 'warning' | 'invalid';
    messages: ValidationMessage[];
  };
}

export interface ValidationMessage {
  tier: 'hard_block' | 'cert_block' | 'warning' | 'advisory';
  code: string;
  message: string;
  component_key?: string;
  suggestion?: string;
}

export interface MaterialContext {
  hi_type_code: string;
  fluid_class: string;
  temperature_c: number;
  certifications: CertificationCode[];
  adjacent_materials?: Map<string, string>;
}

export interface Project {
  id: string;
  name: string;
  certifications: CertificationCode[];
  cmtr_level: 'none' | '3.1' | '3.2' | 'PMI';
  default_units: 'metric' | 'us_customary';
}
