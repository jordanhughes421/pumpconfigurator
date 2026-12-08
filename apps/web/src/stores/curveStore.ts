import { create } from 'zustand';
import { apiGet } from '../lib/api';
import type { CurveSet, OperatingPoint } from '@magnum-opus/shared';
import { scaleCurveBySpeed, scaleCurveByTrim, findTrimForDuty } from '@magnum-opus/shared';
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

interface CurveState {
  referenceCurves: CurveSet | null;
  curveSource: CurveSource | null;
  scaledCurves: CurveSet | null;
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
    saved?: { trimMm?: number | null; speedRpm?: number | null; forceAuto?: boolean; hydraulicId?: string | null },
  ) => Promise<{ trimMm: number; speedRpm: number } | null>;
  setTrim: (mm: number) => void;
  setSpeed: (rpm: number) => void;
  setSystemCurve: (hStatic: number | null, kFriction: number | null) => void;
  recalculate: () => void;
}

export const useCurveStore = create<CurveState>((set, get) => ({
  referenceCurves: null,
  curveSource: null,
  scaledCurves: null,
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
    set({ loading: true });
    try {
      const data = await apiGet<{
        curves: { HQ: any; EQ: any; PQ: any; NPSHR: any };
        speed_rpm: number;
        impeller_diameter_mm: number;
        curve_source?: CurveSource | null;
        // A pump with no combination chosen asks for the size's own curves
      }>(`/api/curves/${sizeId}${saved && 'hydraulicId' in saved ? `?hydraulic_id=${saved.hydraulicId ?? 'none'}` : ''}`);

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
        initialTrim = findTrimForDuty(curveSet, dutyFlow, dutyHead, minD, maxD);
      }
      const initialSpeed = !saved?.forceAuto && saved?.speedRpm ? Number(saved.speedRpm) : data.speed_rpm;

      set({
        referenceCurves: curveSet,
        curveSource: data.curve_source ?? null,
        scaledCurves: curveSet,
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
      set({ loading: false });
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

  setSystemCurve: (hStatic, kFriction) => {
    set({ systemHStatic: hStatic, systemKFriction: kFriction });
    get().recalculate();
  },

  recalculate: () => {
    const { referenceCurves, trimMm, speedRpm, systemHStatic, systemKFriction, dutyFlow } = get();
    if (!referenceCurves) return;

    let scaled = referenceCurves;
    if (trimMm !== referenceCurves.impeller_diameter_mm) {
      scaled = scaleCurveByTrim(scaled, trimMm);
    }
    if (speedRpm !== referenceCurves.speed_rpm) {
      scaled = scaleCurveBySpeed(scaled, speedRpm);
    }

    const bepFlow = findBepFlow(scaled);

    let op: OperatingPoint | null = null;
    if (systemHStatic !== null && systemKFriction !== null) {
      op = computeFullOperatingPoint(scaled, systemHStatic, systemKFriction, bepFlow ?? undefined);
    }
    const dutyPerformance = dutyFlow > 0 ? evaluatePerformanceAtFlow(scaled, dutyFlow, bepFlow) : null;

    set({ scaledCurves: scaled, operatingPoint: op, dutyPerformance, bepFlow });
  },
}));
