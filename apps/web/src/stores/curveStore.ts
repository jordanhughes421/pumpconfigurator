import { create } from 'zustand';
import { apiGet } from '../lib/api';
import type { CurveSet, OperatingPoint, ViscousCorrection, ViscousLiquid } from '@magnum-opus/shared';
import { scaleCurveBySpeed, scaleCurveByTrim, findTrimForViscousDuty, correctForViscosity, isDoubleSuctionType } from '@magnum-opus/shared';
import { computeFullOperatingPoint, findBepFlow, evaluatePerformanceAtFlow } from '@magnum-opus/shared';

/** Which curve set a pump is drawn from: its combination's own, or the size's catalog curves. */
export interface CurveSource {
  curve_set_id: string;
  match: 'pairing' | 'size' | 'other';
  hydraulic_id: string | null;
  hydraulic_code: string | null;
  origin: string;
  note: string;
}

/** The liquid a pump's curves are corrected for (HI 9.6.7), from its saved details. */
export function liquidFor(config: {
  fluidViscosityCst?: number | string | null; numStages?: number | null;
  pumpSize?: { model?: { family?: { hiTypeCode?: string } } };
}): ViscousLiquid | null {
  const v = Number(config.fluidViscosityCst);
  if (!(v > 0)) return null;
  return {
    viscosityCst: v,
    stages: Number(config.numStages) || 1,
    doubleSuction: isDoubleSuctionType(config.pumpSize?.model?.family?.hiTypeCode ?? ''),
  };
}

interface CurveState {
  referenceCurves: CurveSet | null;
  /** The pump (configuration id) the curves were loaded for; null when not said or not loaded. */
  curvesFor: string | null;
  curveSource: CurveSource | null;
  /** The pump's curves at the current trim and speed, on the pumped liquid (corrected for viscosity when it needs it). */
  scaledCurves: CurveSet | null;
  /** The same curves on water; equal to scaledCurves when no viscosity correction applies. */
  waterCurves: CurveSet | null;
  liquid: ViscousLiquid | null;
  /** The HI 9.6.7 correction in effect, or null when the pump performs as on water. */
  viscous: ViscousCorrection | null;
  /** Water performance at the equivalent water flow of the duty (Q / C_Q), when a correction applies. */
  waterDutyPerformance: OperatingPoint | null;
  /** Intersection with the system curve; null when no system curve is defined. */
  operatingPoint: OperatingPoint | null;
  /** Performance on the pump curve at the duty flow; null when the duty flow is off the curve. */
  dutyPerformance: OperatingPoint | null;
  /** Flow at peak efficiency for the current trim and speed. */
  bepFlow: number | null;
  trimMm: number;
  speedRpm: number;
  systemHStatic: number | null;
  systemKFriction: number | null;
  loading: boolean;
  dutyFlow: number;
  dutyHead: number;
  minDiameter: number;
  maxDiameter: number;

  /**
   * Load curves for a pump size. A saved trim that differs from the size's
   * catalog diameter is treated as a deliberate choice and kept; otherwise the
   * trim is auto-selected for the duty point. Pass forceAuto to always re-run
   * auto-trim. Resolves to the trim and speed now in effect, or null on failure.
   */
  fetchCurves: (
    sizeId: string, dutyFlow?: number, dutyHead?: number, minD?: number, maxD?: number,
    saved?: {
      trimMm?: number | null; speedRpm?: number | null; forceAuto?: boolean; hydraulicId?: string | null; liquid?: ViscousLiquid | null;
      /** The configuration these curves are for, so a page can tell another pump's curves from its own. */
      configId?: string;
    },
  ) => Promise<{ trimMm: number; speedRpm: number } | null>;
  setLiquid: (liquid: ViscousLiquid | null) => void;
  setTrim: (mm: number) => void;
  setSpeed: (rpm: number) => void;
  setSystemCurve: (hStatic: number | null, kFriction: number | null) => void;
  recalculate: () => void;
}

// Only the newest curve load is applied: a slower answer for another pump or combination is dropped.
let curveSeq = 0;
const NO_CURVES = {
  referenceCurves: null, curvesFor: null, curveSource: null, scaledCurves: null, waterCurves: null, viscous: null,
  waterDutyPerformance: null, operatingPoint: null, dutyPerformance: null, bepFlow: null,
} as const;

export const useCurveStore = create<CurveState>((set, get) => ({
  referenceCurves: null,
  curvesFor: null,
  curveSource: null,
  scaledCurves: null,
  waterCurves: null,
  liquid: null,
  viscous: null,
  waterDutyPerformance: null,
  operatingPoint: null,
  dutyPerformance: null,
  bepFlow: null,
  trimMm: 0,
  speedRpm: 0,
  systemHStatic: null,
  systemKFriction: null,
  loading: false,
  dutyFlow: 0,
  dutyHead: 0,
  minDiameter: 0,
  maxDiameter: 0,

  fetchCurves: async (sizeId, dutyFlow, dutyHead, minD, maxD, saved) => {
    const seq = ++curveSeq;
    const forPump = saved?.configId ?? null;
    // Another pump's curves must not show (or size a motor) while this pump's load
    set(forPump !== get().curvesFor || !forPump ? { ...NO_CURVES, loading: true } : { loading: true });
    try {
      const data = await apiGet<{
        curves: { HQ: any; EQ: any; PQ: any; NPSHR: any };
        speed_rpm: number;
        impeller_diameter_mm: number;
        curve_source?: CurveSource | null;
        // A pump with no combination chosen asks for the size's own curves
      }>(`/api/curves/${sizeId}${saved && 'hydraulicId' in saved ? `?hydraulic_id=${saved.hydraulicId ?? 'none'}` : ''}`);
      if (seq !== curveSeq) return null;

      const curveSet: CurveSet = {
        speed_rpm: data.speed_rpm,
        impeller_diameter_mm: data.impeller_diameter_mm,
        HQ: data.curves.HQ,
        EQ: data.curves.EQ,
        PQ: data.curves.PQ,
        NPSHR: data.curves.NPSHR,
      };

      // Auto-select optimal trim if duty point provided
      let initialTrim = data.impeller_diameter_mm;
      const savedTrim = saved?.trimMm ? Number(saved.trimMm) : null;
      const keepSavedTrim = !saved?.forceAuto && savedTrim !== null
        && savedTrim !== data.impeller_diameter_mm
        && (!minD || savedTrim >= minD) && (!maxD || savedTrim <= maxD);
      if (keepSavedTrim) {
        initialTrim = savedTrim!;
      } else if (dutyFlow && dutyHead && minD && maxD) {
        initialTrim = findTrimForViscousDuty(curveSet, dutyFlow, dutyHead, minD, maxD, saved?.liquid);
      }
      const initialSpeed = !saved?.forceAuto && saved?.speedRpm ? Number(saved.speedRpm) : data.speed_rpm;

      set({
        referenceCurves: curveSet,
        curvesFor: forPump,
        curveSource: data.curve_source ?? null,
        scaledCurves: curveSet,
        ...(saved && 'liquid' in saved ? { liquid: saved.liquid ?? null } : {}),
        trimMm: initialTrim,
        speedRpm: initialSpeed,
        dutyFlow: dutyFlow || 0,
        dutyHead: dutyHead || 0,
        minDiameter: minD || 0,
        maxDiameter: maxD || 0,
        loading: false,
      });
      get().recalculate();
      return { trimMm: initialTrim, speedRpm: initialSpeed };
    } catch {
      // No curves rather than the previous pump's
      if (seq === curveSeq) set({ ...NO_CURVES, loading: false });
      return null;
    }
  },

  setTrim: (mm) => {
    set({ trimMm: mm });
    get().recalculate();
  },

  setSpeed: (rpm) => {
    set({ speedRpm: rpm });
    get().recalculate();
  },

  setLiquid: (liquid) => {
    const cur = get().liquid;
    if (JSON.stringify(cur) === JSON.stringify(liquid)) return;
    set({ liquid });
    get().recalculate();
  },

  setSystemCurve: (hStatic, kFriction) => {
    set({ systemHStatic: hStatic, systemKFriction: kFriction });
    get().recalculate();
  },

  recalculate: () => {
    const { referenceCurves, trimMm, speedRpm, systemHStatic, systemKFriction, dutyFlow, liquid } = get();
    if (!referenceCurves) return;

    let scaled = referenceCurves;
    if (trimMm !== referenceCurves.impeller_diameter_mm) {
      scaled = scaleCurveByTrim(scaled, trimMm);
    }
    if (speedRpm !== referenceCurves.speed_rpm) {
      scaled = scaleCurveBySpeed(scaled, speedRpm);
    }

    const water = scaled;
    const corrected = correctForViscosity(water, liquid);
    if (corrected) scaled = corrected.curves;
    const viscous = corrected ? corrected.correction : null;
    const waterDutyPerformance = viscous && dutyFlow > 0 ? evaluatePerformanceAtFlow(water, dutyFlow / viscous.cQ) : null;

    const bepFlow = findBepFlow(scaled);

    let op: OperatingPoint | null = null;
    if (systemHStatic !== null && systemKFriction !== null) {
      op = computeFullOperatingPoint(scaled, systemHStatic, systemKFriction, bepFlow ?? undefined);
    }
    const dutyPerformance = dutyFlow > 0 ? evaluatePerformanceAtFlow(scaled, dutyFlow, bepFlow) : null;

    set({ scaledCurves: scaled, waterCurves: water, viscous, waterDutyPerformance, operatingPoint: op, dutyPerformance, bepFlow });
  },
}));
