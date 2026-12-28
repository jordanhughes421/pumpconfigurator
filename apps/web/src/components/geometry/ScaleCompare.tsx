import { useMorph } from '../../lib/motion';
import { useUnits } from '../../lib/units';
import { CHART } from '../../lib/palette';
import { Rotor } from '../Impeller';

const R = 58; // the larger of the two impellers

/** The proven impeller and the scaled one side by side, in proportion and turning at their own speeds. */
export function ScaleCompare({ from, to }: {
  from: { code: string; d2Mm: number; speedRpm: number };
  to: { code: string; d2Mm: number; speedRpm: number };
}) {
  const u = useUnits();
  const d = useMorph({ from: from.d2Mm, to: to.d2Mm });
  if (!(from.d2Mm > 0 && to.d2Mm > 0)) return null;
  const k = R / Math.max(d.from, d.to);
  return (
    <figure className="m-0 mb-4" data-testid="scale-compare">
      <svg viewBox="0 0 280 124" className="mx-auto block w-full max-w-md" role="img"
        aria-label={`Impeller ${u.val(from.d2Mm, 'length')} beside ${u.val(to.d2Mm, 'length')}, to scale`}>
        <g transform="translate(70 62)"><Rotor r={d.from * k} speedRpm={from.speedRpm} /></g>
        <g transform="translate(210 62)">
          <Rotor r={d.to * k} speedRpm={to.speedRpm} />
          <circle r={d.from * k} fill="none" stroke={CHART.label} strokeDasharray="3 3" />
        </g>
      </svg>
      <figcaption className="mx-auto grid max-w-md grid-cols-2 text-center text-xs text-ink-muted">
        {[from, to].map((p, i) => (
          <span key={i}>
            <span className="block font-medium text-ink">{p.code}</span>
            {u.val(p.d2Mm, 'length')}, {p.speedRpm} rpm
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
