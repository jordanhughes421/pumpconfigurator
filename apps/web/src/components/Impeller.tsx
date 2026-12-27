import { useEffect, useRef } from 'react';
import { reducedMotion } from '../lib/motion';

// The app's own moving part: an impeller, seen from the suction side.

const VANES = 6;
const EYE = 0.32; // eye radius over impeller radius
const WRAP = 1.5; // radians the vane sweeps from eye to rim

/** One backward curved vane for an impeller of radius r centred on 0,0. */
function vane(k: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const rad = r * (EYE + (1 - EYE) * t);
    const a = (k * 2 * Math.PI) / VANES - WRAP * t; // the tip trails the turn
    pts.push(`${(rad * Math.cos(a)).toFixed(2)},${(rad * Math.sin(a)).toFixed(2)}`);
  }
  return `M${pts.join('L')}`;
}

/** An impeller of radius r centred on 0,0, turning in proportion to the speed (a real 1750 rpm would be a blur, so it is slowed down). */
export function Rotor({ r, speedRpm }: { r: number; speedRpm: number }) {
  const rotor = useRef<SVGGElement>(null);
  const spin = useRef<Animation | null>(null);
  useEffect(() => {
    if (reducedMotion() || !rotor.current) return;
    const a = rotor.current.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 4000, iterations: Infinity });
    spin.current = a;
    return () => a.cancel();
  }, []);
  useEffect(() => { if (spin.current) spin.current.playbackRate = Math.min(Math.max(speedRpm, 0) / 1750, 3); }, [speedRpm]);
  return (
    <g ref={rotor}>
      <circle r={r} fill="#3b82f6" fillOpacity="0.14" stroke="#60a5fa" strokeWidth="1.5" />
      {Array.from({ length: VANES }, (_, k) => <path key={k} d={vane(k, r)} fill="none" stroke="#93c5fd" strokeWidth="2.2" strokeLinecap="round" />)}
      <circle r={r * EYE} fill="#18181b" stroke="#60a5fa" strokeWidth="1.2" />
      <circle r="4" fill="#60a5fa" />
    </g>
  );
}

/**
 * The impeller as it is set now: it grows and shrinks inside its trim range
 * and turns with the speed. Decoration only; the numbers stand next to it.
 */
export function LiveImpeller({ trimMm, minMm, maxMm, speedRpm, cavitating = false }: {
  trimMm: number; minMm: number; maxMm: number; speedRpm: number;
  /** The pump needs more NPSH than it gets: bubbles form at the eye */
  cavitating?: boolean;
}) {
  if (!(maxMm > 0) || !(trimMm > 0)) return null;
  const R = 46;
  const r = Math.min((R * trimMm) / maxMm, R);
  return (
    <svg viewBox="-50 -50 100 100" className="h-20 w-20 shrink-0" aria-hidden="true">
      <circle r={R} fill="none" stroke="#52525b" strokeWidth="1" strokeDasharray="3 3" />
      <circle r={(R * minMm) / maxMm} fill="none" stroke="#3f3f46" strokeWidth="1" strokeDasharray="2 4" />
      <Rotor r={r} speedRpm={speedRpm} />
      {cavitating && Array.from({ length: 9 }, (_, i) => {
        const a = i * 2.4, d = r * (EYE + 0.06 + (i % 3) * 0.1);
        return (
          <circle key={i} className="anim-bubble" cx={d * Math.cos(a)} cy={d * Math.sin(a)} r={2 + (i % 3)}
            fill="#18181b" stroke="#fca5a5" strokeWidth="1.2" style={{ animationDelay: `${i * -0.17}s` }} />
        );
      })}
    </svg>
  );
}

/** A small turning impeller for "working on it". */
export function ImpellerSpinner({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="-50 -50 100 100" className={`inline-block ${className}`} aria-hidden="true">
      <g className="anim-spin">
        <circle r="46" fill="none" stroke="currentColor" strokeWidth="6" opacity="0.4" />
        {Array.from({ length: VANES }, (_, k) => <path key={k} d={vane(k, 44)} fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round" />)}
      </g>
    </svg>
  );
}

/** While pumps are being ranked: curves draw themselves through the duty point. */
export function SearchingPumps({ duty }: { duty: string }) {
  return (
    <div role="status" className="anim-late rounded-lg border border-zinc-800 bg-zinc-900 p-6 text-center">
      <svg viewBox="0 0 240 90" className="mx-auto h-28 w-full max-w-sm" fill="none" aria-hidden="true">
        <path d="M10 5V80H235" stroke="#3f3f46" />
        {[18, 32, 46].map((y, i) => (
          <path key={y} pathLength={1} d={`M10 ${y}C90 ${y} 150 ${y + 8} 220 ${y + 32}`} className="anim-draw-loop"
            style={{ animationDelay: `${i * 0.18}s` }} stroke={i === 1 ? '#60a5fa' : '#52525b'} strokeWidth={i === 1 ? 2.5 : 1.5} />
        ))}
        <circle cx="135" cy="39.5" r="4" fill="#ef4444" />
      </svg>
      <p className="mt-2 text-sm text-zinc-300">Ranking pumps for {duty}</p>
    </div>
  );
}
