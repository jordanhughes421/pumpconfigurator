import type { OperatingPoint, ViscousCorrection } from '@magnum-opus/shared';
import { useUnits } from '../lib/units';

// What the liquid's viscosity does to the pump at the duty flow (ANSI/HI 9.6.7):
// the factors, and water against the liquid. Shown on the Hydraulic step.

export function ViscosityCard({ viscous, water, liquid, sg, viscosityCst }: {
  viscous: ViscousCorrection;
  /** Water performance at the equivalent water flow */
  water: OperatingPoint | null;
  /** Performance on the liquid at the duty flow */
  liquid: OperatingPoint | null;
  sg: number;
  viscosityCst: number;
}) {
  const u = useUnits();
  const outside = viscous.status === 'outside';
  const row = (label: string, w: string, l: string) => (
    <tr className="border-t border-line">
      <td className="py-1 text-ink-muted">{label}</td>
      <td className="py-1 text-right tabular-nums text-ink-muted">{w}</td>
      <td className="py-1 text-right tabular-nums text-ink">{l}</td>
    </tr>
  );
  return (
    <div className="p-4 border border-line rounded-lg bg-white" data-testid="viscosity-card">
      <h4 className="text-xs text-ink-muted font-medium mb-1">
        Viscosity correction <span className="text-ink-muted font-normal">(ANSI/HI 9.6.7)</span>
      </h4>
      <p className="text-xs text-ink-muted mb-2">
        {u.fmt(viscosityCst, 'viscosity')}, SG {sg}. B = {viscous.b.toFixed(2)}: flow {'×'} {viscous.cQ.toFixed(3)},
        head at BEP {'×'} {viscous.cH.toFixed(3)}, efficiency {'×'} {viscous.cEta.toFixed(3)}.
      </p>
      {(water || liquid) && (
        <table className="w-full text-xs">
          <thead>
            <tr className="text-ink-muted">
              <th className="text-left font-normal pb-1">At duty</th>
              <th className="text-right font-normal pb-1">Water</th>
              <th className="text-right font-normal pb-1">Liquid</th>
            </tr>
          </thead>
          <tbody>
            {row('Flow', water ? u.fmt(water.flow_m3h, 'flow') : '--', liquid ? u.fmt(liquid.flow_m3h, 'flow') : '--')}
            {row('Head', water ? u.fmt(water.head_m, 'head') : '--', liquid ? u.fmt(liquid.head_m, 'head') : '--')}
            {row('Efficiency', water ? `${water.efficiency_pct.toFixed(1)}%` : '--', liquid ? `${liquid.efficiency_pct.toFixed(1)}%` : '--')}
            {row('Power', water ? u.fmt(water.power_kw, 'power') : '--', liquid ? u.fmt(liquid.power_kw * sg, 'power') : '--')}
          </tbody>
        </table>
      )}
      <p className="mt-2 text-xs text-ink-muted">
        Water power is at SG 1; the liquid's includes its specific gravity. NPSH required is the water value.
      </p>
      {outside && <p className="mt-1 text-xs text-warn" role="alert">{viscous.note}</p>}
    </div>
  );
}
