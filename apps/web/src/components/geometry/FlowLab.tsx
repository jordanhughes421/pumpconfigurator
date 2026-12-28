import { useEffect, useMemo, useRef, useState } from 'react';
import {
  flowGeometry, flowState, moveDrop, newDrop, transitTime,
  type Drop, type FlowGeometry, type FlowState, type ImpellerDims, type Prediction, type VoluteDims,
} from '@magnum-opus/shared';
import { reducedMotion } from '../../lib/motion';
import { useUnits } from '../../lib/units';
import { SlidePill } from '../SlidePill';

// The impeller turning in its casing with water running through it, at the velocities
// worked out from the dimensions. The physics is in packages/shared/src/flowField.ts.

/** Real pump time runs this many times slower, so 1750 rpm is one turn in about four seconds. */
const SLOWER = 120;
const DROPS = 460;
// Slow to fast water, up to the tip speed
const SPEED_COLORS = ['#1e40af', '#2563eb', '#3b82f6', '#38bdf8', '#67e8f9', '#d9f99d', '#fde047', '#fb923c'];
const LINE = '#d4d4d8', FAINT = '#52525b', METAL = '#27272a', VANE = '#a1a1aa';
const U_COLOR = '#a1a1aa', C_COLOR = '#fbbf24', W_COLOR = '#38bdf8';

type View = 'casing' | 'impeller';

export function FlowLab({ imp, vol, prediction, geometric, doubleSuction }: {
  imp: ImpellerDims; vol: VoluteDims;
  /** The prediction as shown on the page, corrected with tests */
  prediction: Prediction;
  /** The prediction from the dimensions alone, which the velocities belong to */
  geometric: Prediction;
  doubleSuction: boolean;
}) {
  const u = useUnits();
  const [pct, setPct] = useState(100);
  const [view, setView] = useState<View>('casing');
  const [playing, setPlaying] = useState(() => !reducedMotion());

  const g = useMemo(() => flowGeometry(imp, vol), [imp, vol]);
  const s = useMemo(
    () => flowState(imp, vol, geometric.speedRpm, (geometric.qBepM3h * pct) / 100, doubleSuction),
    [imp, vol, geometric, pct, doubleSuction],
  );
  if (!g || !s) return null;
  const flow = (prediction.qBepM3h * pct) / 100;
  const at = pointAt(prediction.curve, flow);

  return (
    <div className="p-4 border border-line rounded-lg bg-white" data-testid="flow-lab">
      <div className="flex flex-wrap items-start gap-3 mb-3">
        <div className="mr-auto">
          <h3 className="text-sm font-medium text-ink-soft">Watch the flow</h3>
          <p className="text-xs text-ink-muted mt-0.5">Water moving at the velocities worked out from the dimensions, slowed down {SLOWER} times.</p>
        </div>
        <div className="relative flex rounded border border-line-strong p-0.5 text-xs" role="group" aria-label="Point of view">
          <SlidePill id="flow-view" className="rounded bg-tone-strong" />
          {([['casing', 'Stand outside'], ['impeller', 'Ride the impeller']] as const).map(([v, label]) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}
              className={`relative px-2.5 py-1 rounded ${view === v ? 'text-white' : 'text-ink-muted hover:text-ink-soft'}`}>{label}</button>
          ))}
        </div>
        <button type="button" onClick={() => setPlaying(p => !p)}
          className="text-xs px-3 py-1.5 border border-line-strong text-ink-soft rounded hover:bg-tone w-16">
          {playing ? 'Pause' : 'Play'}
        </button>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] items-center">
        <div>
          <FlowCanvas g={g} s={s} speedRpm={geometric.speedRpm} view={view} playing={playing} />
          <div className="mt-2 flex items-center justify-center gap-2 text-xs text-ink-muted">
            <span>0</span>
            <span className="h-1.5 w-32 rounded-full" style={{ background: `linear-gradient(90deg, ${SPEED_COLORS.join(',')})` }} aria-hidden="true" />
            <span>{u.fmt(s.outlet.u, 'velocity')} (tip speed)</span>
          </div>
        </div>

        <div className="space-y-4 min-w-0">
          <label className="block">
            <span className="flex items-baseline justify-between gap-2 text-xs text-ink-muted">
              <span>Flow</span>
              <span><span className="tabular-nums text-sm text-ink">{u.fmt(flow, 'flow')}</span>, {pct}% of best efficiency</span>
            </span>
            <input type="range" min={20} max={130} step={1} value={pct} onChange={e => setPct(Number(e.target.value))}
              aria-label="Flow, percent of best efficiency" className="w-full mt-1 accent-brand" />
          </label>
          {at && <OperatingPoint curve={prediction.curve} q={flow} h={at.h} text={`${u.fmt(at.h, 'head')}, ${at.eta.toFixed(1)}% efficiency`} />}
          <OutletTriangle s={s} />
          {s.inlet && <InletTriangle inlet={s.inlet} />}
          <Match s={s} />
        </div>
      </div>
      <p className="text-xs text-ink-muted mt-3">
        Schematic: the water follows the vanes and fills the casing evenly. Wakes and recirculation at low flow are not shown.
        Velocities come from the dimensions alone, without the test correction.
      </p>
    </div>
  );
}

function pointAt(curve: Prediction['curve'], q: number): { h: number; eta: number } | null {
  const k = curve.findIndex(p => p.q >= q);
  if (k < 0) return null;
  if (k === 0) return curve[0];
  const a = curve[k - 1], b = curve[k], t = (q - a.q) / (b.q - a.q);
  return { h: a.h + (b.h - a.h) * t, eta: a.eta + (b.eta - a.eta) * t };
}

/** The head curve in miniature, with the point the picture is running at. */
function OperatingPoint({ curve, q, h, text }: { curve: Prediction['curve']; q: number; h: number; text: string }) {
  const W = 220, H = 56;
  const qMax = curve[curve.length - 1].q, hMax = Math.max(...curve.map(p => p.h)) * 1.1;
  const x = (v: number) => 4 + (v / qMax) * (W - 8), y = (v: number) => H - 3 - (v / hMax) * (H - 8);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-44 shrink-0" aria-hidden="true">
        <path d={`M4 3V${H - 3}H${W - 4}`} fill="none" stroke="#3f3f46" />
        <path d={curve.map((p, k) => `${k ? 'L' : 'M'}${x(p.q).toFixed(1)},${y(p.h).toFixed(1)}`).join('')} fill="none" stroke="#3b82f6" strokeWidth="2" />
        <path d={`M${x(q)},${H - 3}V${y(h)}`} stroke={FAINT} strokeDasharray="2 2" />
        <circle cx={x(q)} cy={y(h)} r="4" fill={C_COLOR} />
      </svg>
      <span className="text-sm tabular-nums text-ink-soft">{text}</span>
    </div>
  );
}

// --- Velocity triangles --------------------------------------------------------------

function Arrow({ from, to, color, dashed }: { from: [number, number]; to: [number, number]; color: string; dashed?: boolean }) {
  const [x1, y1] = from, [x2, y2] = to;
  const len = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / len, uy = (y2 - y1) / len, head = Math.min(8, len / 2);
  return (
    <g stroke={color} fill={color} opacity={dashed ? 0.6 : 1}>
      <line x1={x1} y1={y1} x2={dashed ? x2 : x2 - ux * head} y2={dashed ? y2 : y2 - uy * head} strokeWidth={dashed ? 1.2 : 2} strokeDasharray={dashed ? '3 3' : undefined} />
      {!dashed && <path stroke="none" d={`M${x2},${y2} L${x2 - ux * head - uy * 3.5},${y2 - uy * head + ux * 3.5} L${x2 - ux * head + uy * 3.5},${y2 - uy * head - ux * 3.5} Z`} />}
    </g>
  );
}

function Key({ color, children }: { color: string; children: React.ReactNode }) {
  return <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><span className="h-0.5 w-3.5" style={{ background: color }} aria-hidden="true" />{children}</span>;
}

const TRI_W = 300;

/** u along the bottom, the water's absolute velocity c from its tail, the relative velocity w closing the triangle. */
function Triangle({ uLen, cu, cm, ghost, label, children }: {
  uLen: number; cu: number; cm: number;
  /** A direction or apex to compare with, drawn dashed */
  ghost?: [number, number]; label: string; children: React.ReactNode;
}) {
  const left = Math.min(0, cu), right = Math.max(uLen, cu);
  const k = (TRI_W - 16) / (right - left);
  const h = Math.max(cm * k, (ghost?.[1] ?? 0) * k, 24);
  const pt = (x: number, y: number): [number, number] => [8 + (x - left) * k, h + 8 - y * k];
  return (
    <div>
      <div className="text-xs text-ink-muted mb-1">{label}</div>
      <svg viewBox={`0 0 ${TRI_W} ${h + 16}`} className="w-full max-w-sm" aria-hidden="true">
        {ghost && <Arrow from={pt(uLen, 0)} to={pt(...ghost)} color={W_COLOR} dashed />}
        <Arrow from={pt(0, 0)} to={pt(uLen, 0)} color={U_COLOR} />
        <Arrow from={pt(uLen, 0)} to={pt(cu, cm)} color={W_COLOR} />
        <Arrow from={pt(0, 0)} to={pt(cu, cm)} color={C_COLOR} />
      </svg>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-ink-soft">{children}</div>
    </div>
  );
}

function OutletTriangle({ s }: { s: FlowState }) {
  const u = useUnits();
  const o = s.outlet;
  return (
    <Triangle label="Leaving the impeller" uLen={o.u} cu={o.cu} cm={o.cm} ghost={[o.cuNoSlip, o.cm]}>
      <Key color={U_COLOR}>vane tip {u.fmt(o.u, 'velocity')}</Key>
      <Key color={C_COLOR}>water {u.fmt(o.c, 'velocity')}</Key>
      <Key color={W_COLOR}>seen from the vane {u.fmt(o.w, 'velocity')}</Key>
      <span className="text-ink-muted">Dashed: without slip</span>
    </Triangle>
  );
}

function InletTriangle({ inlet }: { inlet: NonNullable<FlowState['inlet']> }) {
  const u = useUnits();
  // The vane's own direction, cut short so that a steep vane does not fill the page
  const tan = inlet.vaneAngle == null ? null : Math.tan((inlet.vaneAngle * Math.PI) / 180);
  const part = tan == null ? 0 : Math.min(1, Math.max(inlet.cm / inlet.u, 0.22) / tan);
  return (
    <Triangle label="Entering at the eye" uLen={inlet.u} cu={0} cm={inlet.cm} ghost={tan == null ? undefined : [inlet.u * (1 - part), inlet.u * tan * part]}>
      <Key color={C_COLOR}>water {u.fmt(inlet.cm, 'velocity')}</Key>
      <Key color={W_COLOR}>arrives at {inlet.flowAngle.toFixed(1)}°</Key>
      {inlet.vaneAngle != null && inlet.incidence != null && (
        <span className="text-ink-muted">
          Dashed: the vane, {inlet.vaneAngle.toFixed(1)}° ({Math.abs(inlet.incidence).toFixed(1)}° {inlet.incidence >= 0 ? 'steeper' : 'flatter'} than the water)
        </span>
      )}
    </Triangle>
  );
}

/** Whether the casing carries the water as fast as the impeller delivers it. */
function Match({ s }: { s: FlowState }) {
  const u = useUnits();
  const verdict = s.match > 1.08
    ? 'The throat is too small for this flow, so the water has to speed up and head is lost.'
    : s.match < 0.92
      ? 'The throat is too large for this flow, so the water slows down sharply and head is lost.'
      : 'Impeller and casing match. Best efficiency is where these two are equal.';
  const max = Math.max(s.c3, s.cThroat, 0.01) * 1.05;
  return (
    <div className="text-xs">
      <div className="text-ink-muted mb-1">At the casing throat</div>
      {([['The impeller delivers', s.cThroat, C_COLOR], ['The throat carries', s.c3, '#4ade80']] as const).map(([name, v, color]) => (
        <div key={name} className="grid grid-cols-[8.5rem_minmax(0,1fr)_4.5rem] items-center gap-2 py-0.5">
          <span className="text-ink-soft">{name}</span>
          <span className="h-1.5 rounded-full bg-tone overflow-hidden"><span className="block h-full w-full rounded-full origin-left" style={{ background: color, transform: `scaleX(${Math.max(v, 0) / max})` }} /></span>
          <span className="tabular-nums text-ink-soft text-right">{u.fmt(v, 'velocity')}</span>
        </div>
      ))}
      <p className="text-ink-soft mt-1">{verdict}</p>
    </div>
  );
}

// --- The moving picture ---------------------------------------------------------------

interface Scene { g: FlowGeometry; s: FlowState; omega: number; view: View }

function FlowCanvas({ g, s, speedRpm, view, playing }: { g: FlowGeometry; s: FlowState; speedRpm: number; view: View; playing: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene>({ g, s, omega: 0, view });
  scene.current = { g, s, omega: (speedRpm * 2 * Math.PI) / 60, view };
  const sim = useRef<Simulation | null>(null);

  // A new shape starts with a full pump; a new flow runs on with the same water
  useEffect(() => {
    sim.current = new Simulation(scene.current);
    if (canvas.current) paint(canvas.current, scene.current, sim.current);
  }, [g]);
  useEffect(() => { if (canvas.current && sim.current) paint(canvas.current, scene.current, sim.current); }, [s, view]);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const redraw = () => { if (sim.current) paint(el, scene.current, sim.current); };
    const resized = new ResizeObserver(redraw);
    resized.observe(el);
    let frame = 0, last = 0, visible = false;
    const tick = (now: number) => {
      if (last && sim.current) {
        sim.current.step(scene.current, Math.min(now - last, 50) / 1000 / SLOWER);
        redraw();
      }
      last = now;
      frame = requestAnimationFrame(tick);
    };
    // Runs only while it can be seen
    const seen = new IntersectionObserver(([e]) => {
      if (e.isIntersecting === visible) return;
      visible = e.isIntersecting;
      cancelAnimationFrame(frame);
      last = 0;
      if (visible && playing) frame = requestAnimationFrame(tick);
    });
    seen.observe(el);
    return () => { cancelAnimationFrame(frame); seen.disconnect(); resized.disconnect(); };
  }, [playing]);

  const box = extent(g);
  return (
    <canvas ref={canvas} role="img" aria-label="Moving picture of water running through the impeller and round the casing to the discharge"
      className="block w-full max-w-lg mx-auto" style={{ aspectRatio: `${box.w} / ${box.h}` }} />
  );
}

function extent(g: FlowGeometry) {
  const pad = g.rOuter * 0.05;
  return { x: -g.rOuter - pad, top: g.rOuter + pad, w: 2 * (g.rOuter + pad), h: 2 * (g.rOuter + pad) };
}

/** Where a drop has been, and where the impeller stood then. */
interface Past { x: number; y: number; angle: number }

/** The drops now in the pump, each with where it was a moment ago so it leaves a streak. */
class Simulation {
  angle = 0;
  /** Length of the last step, seconds of real pump time */
  dt = 1;
  drops: Array<{ d: Drop; trail: Past[] }> = [];
  private due = 0;
  private entry = 0;

  constructor(scene: Scene) {
    // Run it full before it is first shown
    const time = transitTime(scene.g, scene.s) * 1.8, dt = 1 / 60 / SLOWER;
    for (let t = 0; t < time; t += dt) this.step(scene, dt);
  }

  step({ g, s, omega }: Scene, dt: number) {
    const before = this.angle;
    this.angle += omega * dt;
    this.dt = dt;
    this.drops = this.drops.filter(p => {
      p.trail.push({ x: p.d.x, y: p.d.y, angle: before });
      if (p.trail.length > 5) p.trail.shift();
      return moveDrop(p.d, dt, this.angle, g, s);
    });
    // As many drops enter as leave, so the picture stays equally full at any flow
    this.due += (DROPS * dt) / transitTime(g, s);
    for (; this.due >= 1; this.due--) {
      // Golden angle: evenly spread round the eye without a visible pattern
      this.entry += 2.399963;
      this.drops.push({ d: newDrop(g, this.entry, this.angle), trail: [] });
    }
  }
}

function paint(canvas: HTMLCanvasElement, { g, s, view }: Scene, sim: Simulation) {
  const ctx = canvas.getContext('2d');
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!ctx || !width) return;
  ctx.restore();
  ctx.save();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(width * dpr)) { canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr); }
  const box = extent(g);
  const k = (width / box.w) * dpr;
  const px = dpr / k; // one screen pixel in mm
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  // y up, shaft at the origin; riding the impeller turns everything else backward
  ctx.setTransform(k, 0, 0, -k, -box.x * k, box.top * k);
  if (view === 'impeller') {
    // The casing goes round, so look at it through a round window
    ctx.beginPath();
    ctx.arc(0, 0, g.rOuter * 1.03, 0, 2 * Math.PI);
    ctx.clip();
    ctx.rotate(-sim.angle);
  }

  const polar = (r: number, t: number): [number, number] => [r * Math.cos(t), r * Math.sin(t)];
  const trace = (pts: Array<{ r: number; theta: number }>, turn = 0) => pts.forEach((p, n) => (n ? ctx.lineTo(...polar(p.r, p.theta + turn)) : ctx.moveTo(...polar(p.r, p.theta + turn))));
  const ring = (r: number) => { ctx.beginPath(); ctx.arc(0, 0, r, 0, 2 * Math.PI); };

  // Casing: cutwater, up the nozzle, across, down to the throat and back round the wall
  ctx.beginPath();
  ctx.moveTo(g.r3, 0);
  ctx.lineTo(g.r3, g.nozzle);
  ctx.lineTo(g.rOuter, g.nozzle);
  ctx.lineTo(g.rOuter, 0);
  for (let n = g.wall.length - 1; n >= 0; n--) ctx.lineTo(...polar(g.wall[n].r, g.wall[n].theta));
  ctx.closePath();
  ctx.fillStyle = '#101013';
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 2 * px;
  ctx.stroke();
  if (g.splitter) {
    ctx.beginPath();
    trace(g.splitter);
    ctx.lineTo(g.splitter[g.splitter.length - 1].r, g.nozzle * 0.6);
    ctx.lineWidth = 3 * px;
    ctx.stroke();
  }

  // Impeller
  ring(g.r2);
  ctx.fillStyle = '#1b1b20';
  ctx.fill();
  ctx.strokeStyle = FAINT;
  ctx.lineWidth = px;
  ctx.stroke();

  // Water, drawn a color at a time
  ctx.lineWidth = 2.2 * px;
  // A streak is where the drop has been as seen by whoever is watching: riding along,
  // an earlier place turns on with the impeller
  const seen = ({ x, y, angle }: Past): [number, number] => {
    if (view === 'casing') return [x, y];
    const turn = sim.angle - angle, cos = Math.cos(turn), sin = Math.sin(turn);
    return [x * cos - y * sin, x * sin + y * cos];
  };
  // Riding along, the water between the vanes is what to look at; the casing rushing past is faint
  const layers = view === 'casing' ? [{ drops: sim.drops, alpha: 1 }] : [
    { drops: sim.drops.filter(p => p.d.zone !== 'impeller'), alpha: 0.3 },
    { drops: sim.drops.filter(p => p.d.zone === 'impeller'), alpha: 1 },
  ];
  for (const { drops, alpha } of layers) {
    ctx.globalAlpha = alpha;
    const buckets = SPEED_COLORS.map(() => [] as typeof drops);
    for (const p of drops) {
      let speed = p.d.speed;
      if (view === 'impeller' && p.trail.length) {
        const [x, y] = seen(p.trail[p.trail.length - 1]);
        speed = Math.hypot(p.d.x - x, p.d.y - y) / 1000 / sim.dt;
      }
      buckets[Math.min(SPEED_COLORS.length - 1, Math.floor((speed / s.outlet.u) * SPEED_COLORS.length))].push(p);
    }
    buckets.forEach((list, c) => {
      ctx.beginPath();
      for (const { d, trail } of list) {
        if (!trail.length) continue;
        trail.forEach((past, n) => (n ? ctx.lineTo(...seen(past)) : ctx.moveTo(...seen(past))));
        ctx.lineTo(d.x, d.y);
      }
      ctx.strokeStyle = SPEED_COLORS[c];
      ctx.stroke();
    });
  }
  ctx.globalAlpha = 1;

  // Vanes over the water, then the eye and the shaft
  ctx.strokeStyle = VANE;
  ctx.lineWidth = Math.max(3 * px, g.r2 * 0.022);
  for (let n = 0; n < g.z; n++) { ctx.beginPath(); trace(g.vane, sim.angle + (n * 2 * Math.PI) / g.z); ctx.stroke(); }
  ring(g.r1 * 0.97);
  ctx.fillStyle = METAL;
  ctx.fill();
  ctx.strokeStyle = LINE;
  ctx.lineWidth = px;
  ctx.stroke();
  // A keyway, so the turning shows at the center too
  ring(g.r1 * 0.4);
  ctx.fillStyle = '#18181b';
  ctx.fill();
  ctx.stroke();
  ctx.save();
  ctx.rotate(sim.angle);
  ctx.fillStyle = LINE;
  ctx.fillRect(g.r1 * 0.28, -g.r1 * 0.07, g.r1 * 0.14, g.r1 * 0.14);
  ctx.restore();
}
