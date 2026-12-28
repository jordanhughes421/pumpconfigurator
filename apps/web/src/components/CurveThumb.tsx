import { useEffect, useState } from 'react';
import { evaluateCurve, scaleCurveBySpeed, scaleCurveByTrim, findBepFlow } from '@magnum-opus/shared';
import type { CurveSet, PumpCandidate } from '@magnum-opus/shared';
import { apiGet } from '../lib/api';
import { CHART, PALETTE } from '../lib/palette';

// One request per pump size for the life of the page, shared by every thumbnail.
const cache = new Map<string, Promise<CurveSet | null>>();

function loadCurves(sizeId: string): Promise<CurveSet | null> {
  let p = cache.get(sizeId);
  if (!p) {
    p = apiGet<{ curves: { HQ: any; EQ: any; PQ: any; NPSHR: any }; speed_rpm: number; impeller_diameter_mm: number }>(
      `/api/curves/${sizeId}`,
    ).then(d => ({ speed_rpm: d.speed_rpm, impeller_diameter_mm: d.impeller_diameter_mm, ...d.curves }) as CurveSet)
      .catch(() => null);
    cache.set(sizeId, p);
  }
  return p;
}

const W = 132, H = 48, PAD = 4;

/**
 * Small head-flow sketch for a results row: the pump's curve at the trim for
 * this duty, where best efficiency sits, and the duty point. Shows at a glance
 * whether the duty is near the middle of the curve or out at an end.
 */
export function CurveThumb({ candidate, dutyFlow, dutyHead }: { candidate: PumpCandidate; dutyFlow: number; dutyHead: number }) {
  const [set, setSet] = useState<CurveSet | null>(null);

  useEffect(() => {
    let live = true;
    setSet(null);
    loadCurves(candidate.pump_size_id).then(ref => {
      if (!live || !ref) return;
      let s = ref;
      const trim = candidate.at_duty?.trim_mm;
      if (trim && trim !== s.impeller_diameter_mm && s.HQ.representation === 'polynomial') s = scaleCurveByTrim(s, trim);
      if (candidate.speed_rpm && candidate.speed_rpm !== s.speed_rpm) s = scaleCurveBySpeed(s, candidate.speed_rpm);
      setSet(s);
    });
    return () => { live = false; };
  }, [candidate.pump_size_id, candidate.at_duty?.trim_mm, candidate.speed_rpm]);

  if (!set) return <div style={{ width: W, height: H }} aria-hidden="true" />;

  const qMax = Math.max(set.HQ.valid_q_max, dutyFlow * 1.05);
  const pts: [number, number][] = [];
  for (let i = 0; i <= 40; i++) {
    const q = set.HQ.valid_q_min + ((set.HQ.valid_q_max - set.HQ.valid_q_min) * i) / 40;
    const h = evaluateCurve(set.HQ, q);
    if (!isNaN(h)) pts.push([q, h]);
  }
  if (pts.length < 2) return <div style={{ width: W, height: H }} aria-hidden="true" />;
  const hMax = Math.max(...pts.map(p => p[1]), dutyHead) * 1.08;
  // Start the head axis below the lowest point so the curve's shape is visible at this size.
  const hMin = Math.max(Math.min(...pts.map(p => p[1]), dutyHead) * 0.7, 0);
  const x = (q: number) => PAD + (q / qMax) * (W - 2 * PAD);
  const y = (h: number) => H - PAD - ((Math.max(h, hMin) - hMin) / (hMax - hMin)) * (H - 2 * PAD);
  const bep = findBepFlow(set);
  const pct = bep ? Math.round((dutyFlow / bep) * 100) : null;

  return (
    <svg
      width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" className="shrink-0 rounded bg-white"
      aria-label={pct !== null ? `Curve sketch: duty point at ${pct}% of best efficiency flow` : 'Curve sketch with the duty point'}
    >
      <line x1={PAD} x2={W - PAD} y1={H - PAD} y2={H - PAD} stroke={CHART.axis} strokeWidth={0.75} />
      {bep !== null && (
        <>
          {/* Preferred operating region, 80 to 110% of best efficiency flow */}
          <rect x={x(bep * 0.8)} y={PAD} width={Math.max(x(Math.min(bep * 1.1, qMax)) - x(bep * 0.8), 0)} height={H - 2 * PAD} fill={CHART.preferred} />
          <line x1={x(bep)} x2={x(bep)} y1={PAD} y2={H - PAD} stroke={PALETTE.ok.DEFAULT} strokeWidth={0.75} strokeDasharray="2,2" />
        </>
      )}
      <polyline points={pts.map(p => `${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join(' ')} fill="none" stroke={CHART.head} strokeWidth={2} strokeLinecap="round" pathLength={1} className="anim-draw" />
      <circle cx={x(dutyFlow)} cy={y(dutyHead)} r={4} fill={CHART.duty} stroke="#fff" strokeWidth={1.5} className="anim-dot" />
    </svg>
  );
}
