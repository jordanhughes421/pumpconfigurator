import { useEffect, useMemo, useRef, useState } from 'react';
import {
  flowGeometry, flowState,
  type FlowGeometry, type FlowState, type ImpellerDims, type Prediction, type VoluteDims,
} from '@magnum-opus/shared';
import { reducedMotion } from '../../lib/motion';
import { CHART, PALETTE } from '../../lib/palette';
import { useUnits } from '../../lib/units';
import { SlidePill } from '../SlidePill';
import type { FlowFrame, ToFlowWorker } from './flowWorker';

// The impeller turning in its casing with simulated water running through it. The
// simulation is packages/shared/src/flowSim.ts, run in flowWorker.ts; the numbers beside
// it are mean velocities from packages/shared/src/flowField.ts.

/** Real pump time runs this many times slower, so 1750 rpm is one turn in about four seconds. */
const SLOWER = 120;
// Slow to fast water, up to the tip speed
const SPEED_COLORS = ['#1e40af', '#2563eb', '#3b82f6', '#38bdf8', '#67e8f9', '#d9f99d', '#fde047', '#fb923c'];
const LINE = PALETTE.ink.soft, FAINT = PALETTE.line.strong, METAL = PALETTE.tone.strong, VANE = PALETTE.brand.dark;
const U_COLOR = PALETTE.ink.muted, C_COLOR = CHART.efficiency, W_COLOR = CHART.water;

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

  const g = useMemo(() => flowGeometry(imp, vol, doubleSuction), [imp, vol, doubleSuction]);
  const s = useMemo(
    () => flowState(imp, vol, geometric.speedRpm, (geometric.qBepM3h * pct) / 100, doubleSuction),
    [imp, vol, geometric, pct, doubleSuction],
  );
  if (!g || !s) return null;
  const flow = (prediction.qBepM3h * pct) / 100;
  const at = pointAt(prediction.curve, flow);

  return (
    <div className="card p-4 sm:p-5" data-testid="flow-lab">
      <div className="flex flex-wrap items-start gap-3 mb-3">
        <div className="mr-auto">
          <h2 className="text-base font-semibold text-ink">Watch the flow</h2>
          <p className="text-xs text-ink-muted mt-0.5">The turning vanes push simulated water through the casing. Particles drift with it, slowed down {SLOWER} times.</p>
        </div>
        <div className="relative flex rounded border border-line-strong p-0.5 text-xs" role="group" aria-label="Point of view">
          <SlidePill id="flow-view" className="rounded bg-tone-strong" />
          {([['casing', 'Stand outside'], ['impeller', 'Ride the impeller']] as const).map(([v, label]) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}
              className={`relative px-2.5 py-1 rounded ${view === v ? 'text-ink' : 'text-ink-muted hover:text-ink-soft'}`}>{label}</button>
          ))}
        </div>
        <button type="button" onClick={() => setPlaying(p => !p)}
          className="btn btn-sm w-16">
          {playing ? 'Pause' : 'Play'}
        </button>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] items-center">
        <div>
          <FlowCanvas g={g} tipSpeed={s.outlet.u} speedRpm={geometric.speedRpm} flow={(geometric.qBepM3h * pct) / 100 / 3600} view={view} playing={playing} />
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
        A quick simulation in the plane of the impeller, not a full CFD study: it shows wakes, slip and recirculation, but simplifies friction
        and leaves out what happens across the passage width. The vanes are drawn from their angles, without the wrap they have along the shaft.
        The numbers are average velocities from the dimensions, without the test correction.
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
        <path d={`M4 3V${H - 3}H${W - 4}`} fill="none" stroke={CHART.axis} />
        <path d={curve.map((p, k) => `${k ? 'L' : 'M'}${x(p.q).toFixed(1)},${y(p.h).toFixed(1)}`).join('')} fill="none" stroke={CHART.head} strokeWidth="2" />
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
  const top = Math.max(cm, ghost?.[1] ?? 0);
  // As wide as there is room for, unless that makes it too tall
  const k = Math.min((TRI_W - 16) / (right - left), 120 / top);
  const h = Math.max(top * k, 24);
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
      {inlet.flowAngle > 45 && <span className="text-warn">The eye is very small for this flow. Check its diameter.</span>}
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
      {([['The impeller delivers', s.cThroat, C_COLOR], ['The throat carries', s.c3, PALETTE.ok.DEFAULT]] as const).map(([name, v, color]) => (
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

interface Scene { g: FlowGeometry; view: View; tipSpeed: number; omega: number }

function FlowCanvas({ g, tipSpeed, speedRpm, flow, view, playing }: {
  g: FlowGeometry; tipSpeed: number; speedRpm: number;
  /** m³/s */
  flow: number; view: View; playing: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const omega = (speedRpm * 2 * Math.PI) / 60;
  const [failed, setFailed] = useState(false);
  const live = useRef<{ worker: Worker; run: number; flow: number; busy: boolean; frame: FlowFrame | null } | null>(null);
  const scene = useRef<Scene>({ g, view, tipSpeed, omega });
  useEffect(() => { scene.current = { g, view, tipSpeed, omega }; });
  const latest = useRef({ flow, playing });
  useEffect(() => { latest.current = { flow, playing }; });

  const redraw = () => { if (canvas.current) paint(canvas.current, scene.current, live.current?.frame ?? null); };
  const send = (m: ToFlowWorker) => live.current?.worker.postMessage(m);

  useEffect(() => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./flowWorker.ts', import.meta.url), { type: 'module' });
    } catch { setFailed(true); return; }
    const state = { worker, run: 0, flow: 0, busy: false, frame: null as FlowFrame | null };
    live.current = state;
    worker.onmessage = ({ data }: MessageEvent<FlowFrame>) => {
      if (data.run !== state.run) return;
      state.busy = false;
      state.frame = data;
      redraw();
    };
    worker.onerror = () => setFailed(true);
    return () => { worker.terminate(); live.current = null; };
  }, []);

  // A new shape or speed starts afresh, with a turn or so run before the first picture
  useEffect(() => {
    const state = live.current;
    if (!state) return;
    state.run++;
    state.frame = null;
    state.busy = true;
    state.flow = latest.current.flow;
    send({ kind: 'start', run: state.run, g, omega, flow: state.flow });
    send({ kind: 'step', dt: 1 / 60 / SLOWER, times: 90 });
    redraw();
  }, [g, omega]);

  // Another flow runs on with the same water; standing still, it settles and shows the result
  useEffect(() => {
    const state = live.current;
    if (!state || state.flow === flow) return;
    state.flow = flow;
    send({ kind: 'flow', flow });
    if (latest.current.playing) return;
    const settle = setTimeout(() => { state.busy = true; send({ kind: 'step', dt: 1 / 60 / SLOWER, times: 90 }); }, 250);
    return () => clearTimeout(settle);
  }, [flow]);

  useEffect(redraw, [view, tipSpeed]);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const resized = new ResizeObserver(redraw);
    resized.observe(el);
    let frame = 0, last = 0, visible = false;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const state = live.current;
      if (!state || state.busy) return;
      if (last) {
        state.busy = true;
        send({ kind: 'step', dt: Math.min(now - last, 34) / 1000 / SLOWER, times: 1 });
      }
      last = now;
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

  if (failed) return <p className="py-10 text-center text-sm text-ink-muted">This browser cannot run the flow simulation. The numbers are still right.</p>;
  const box = extent(g);
  return (
    <canvas ref={canvas} role="img" aria-label="Moving picture of simulated water running through the impeller and round the casing to the discharge"
      className="block w-full max-w-lg mx-auto" style={{ aspectRatio: `${box.w} / ${box.h}` }} />
  );
}

/** What the picture shows, mm */
function extent(g: FlowGeometry) {
  const pad = g.rOuter * 0.03;
  return { x: -g.rOuter - pad, top: g.nozzle, w: 2 * (g.rOuter + pad), h: g.nozzle + g.rOuter + pad };
}

/** Red, green and blue along the speed scale, in 256 steps. */
const SPEED_RGB = (() => {
  const stops = SPEED_COLORS.map(c => [1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16)));
  return Array.from({ length: 256 }, (_, n) => {
    const at = (n / 255) * (stops.length - 1), k = Math.min(stops.length - 2, Math.floor(at));
    return stops[k].map((v, m) => v + (stops[k + 1][m] - v) * (at - k));
  });
})();

let speedMap: HTMLCanvasElement | null = null;

/** The speed in every cell as a small picture, one pixel a cell. */
function drawSpeeds(f: FlowFrame, { g, view, tipSpeed, omega }: Scene): HTMLCanvasElement {
  speedMap ??= document.createElement('canvas');
  if (speedMap.width !== f.nx || speedMap.height !== f.ny) { speedMap.width = f.nx; speedMap.height = f.ny; }
  const ctx = speedMap.getContext('2d')!;
  const image = ctx.createImageData(f.nx, f.ny), px = image.data, r2 = g.r2 / 1000;
  const cell = (i: number, j: number) => 2 * (j * f.nx + i);
  for (let j = 0; j < f.ny; j++) for (let i = 0; i < f.nx; i++) {
    const c = cell(i, j);
    let vx = f.field[c], vy = f.field[c + 1];
    // The rim of a wall takes the mean of the water beside it, so that no dark edge shows
    if (Number.isNaN(vx)) {
      let wet = 0;
      vx = vy = 0;
      for (let b = Math.max(0, j - 1); b <= Math.min(f.ny - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(f.nx - 1, i + 1); a++) {
        const o = cell(a, b);
        if (!Number.isNaN(f.field[o])) { vx += f.field[o]; vy += f.field[o + 1]; wet++; }
      }
      if (!wet) continue;
      vx /= wet; vy /= wet;
    }
    const x = f.x0 + (i + 0.5) * f.h, y = f.y0 + (j + 0.5) * f.h, turning = view === 'impeller' ? omega : 0;
    const speed = Math.hypot(vx + turning * y, vy - turning * x);
    const color = SPEED_RGB[Math.min(255, Math.floor((speed / tipSpeed) * 255))], o = 4 * (j * f.nx + i);
    px[o] = color[0]; px[o + 1] = color[1]; px[o + 2] = color[2];
    // Riding along, the water between the vanes is what to look at
    const outside = view === 'impeller' ? Math.min(1, Math.max(0, (Math.hypot(x, y) - r2) / (4 * f.h))) : 0;
    px[o + 3] = 185 - 125 * outside;
  }
  ctx.putImageData(image, 0, 0);
  return speedMap;
}

function paint(canvas: HTMLCanvasElement, scene: Scene, frame: FlowFrame | null) {
  const { g, view } = scene;
  const ctx = canvas.getContext('2d');
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!ctx || !width) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(width * dpr)) { canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr); }
  const angle = frame?.angle ?? 0;
  const box = extent(g);
  const k = (width / box.w) * dpr;
  const px = dpr / k; // one screen pixel in mm
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  // y up, shaft at the origin; riding the impeller turns everything else backward
  ctx.setTransform(k, 0, 0, -k, -box.x * k, box.top * k);
  if (view === 'impeller') {
    // The casing goes round, so look at it through a round window
    ctx.beginPath();
    ctx.arc(0, 0, g.rOuter * 0.99, 0, 2 * Math.PI);
    ctx.clip();
    ctx.rotate(-angle);
  }
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const polar = (r: number, t: number): [number, number] => [r * Math.cos(t), r * Math.sin(t)];
  const trace = (pts: Array<{ r: number; theta: number }>, turn = 0) => pts.forEach((p, n) => (n ? ctx.lineTo(...polar(p.r, p.theta + turn)) : ctx.moveTo(...polar(p.r, p.theta + turn))));
  const ring = (r: number) => { ctx.beginPath(); ctx.arc(0, 0, r, 0, 2 * Math.PI); };

  // The casing: down the outside of the discharge, back round the wall to the cutwater, and up
  const casing = () => {
    ctx.beginPath();
    ctx.moveTo(g.rOuter, g.nozzle);
    ctx.lineTo(g.rOuter, 0);
    for (let n = g.wall.length - 1; n >= 0; n--) {
      const [x, y] = polar(g.wall[n].r, g.wall[n].theta);
      if (n < g.wall.length / 4 && x >= g.r3) { ctx.lineTo(g.r3, y); break; }
      ctx.lineTo(x, y);
    }
  };
  casing();
  ctx.lineTo(g.r3, g.nozzle);
  ctx.closePath();
  ctx.fillStyle = PALETTE.tone.DEFAULT;
  ctx.fill();

  if (frame) {
    ctx.save();
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(drawSpeeds(frame, scene), frame.x0 * 1000, frame.y0 * 1000, frame.nx * frame.h * 1000, frame.ny * frame.h * 1000);
    drawParticles(ctx, frame, scene, px);
    ctx.restore();
  }

  // Walls, a little thinner than the two cells the simulation needs them to be
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 2 * px;
  casing();
  ctx.stroke();
  const wall = frame ? frame.h * 1000 : g.rOuter / 62;
  ctx.lineWidth = 1.7 * wall;
  ctx.beginPath();
  ctx.moveTo(g.r3 + 0.9 * wall, 0);
  ctx.lineTo(g.r3 + 0.9 * wall, g.nozzle);
  ctx.stroke();
  if (g.splitter) {
    ctx.lineWidth = 1.6 * wall;
    ctx.beginPath();
    trace(g.splitter);
    ctx.lineTo(g.splitter[g.splitter.length - 1].r, g.nozzle * 0.6);
    ctx.stroke();
  }

  // Vanes, the eye and the shaft
  ctx.strokeStyle = VANE;
  ctx.lineWidth = Math.max(g.vaneThickness, 1.5 * wall);
  for (let n = 0; n < g.z; n++) { ctx.beginPath(); trace(g.vane, angle + (n * 2 * Math.PI) / g.z); ctx.stroke(); }
  ring(g.r1);
  ctx.fillStyle = METAL;
  ctx.fill();
  ctx.strokeStyle = FAINT;
  ctx.lineWidth = px;
  ctx.stroke();
  // A keyway, so the turning shows at the center too
  ring(g.r1 * 0.4);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.stroke();
  ctx.rotate(angle);
  ctx.fillStyle = LINE;
  ctx.fillRect(g.r1 * 0.28, -g.r1 * 0.07, g.r1 * 0.14, g.r1 * 0.14);
  ctx.restore();
}

/** Each particle with a short tail against its velocity, as seen by whoever is watching. */
function drawParticles(ctx: CanvasRenderingContext2D, { particles: p }: FlowFrame, { g, view, tipSpeed, omega }: Scene, px: number) {
  const tail = (g.rOuter * 0.075) / tipSpeed; // mm for each m/s
  const turning = view === 'impeller' ? omega : 0;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.3 * px;
  // By brightness, so that a few strokes draw them all
  for (let level = 1; level <= 4; level++) {
    ctx.globalAlpha = level * 0.21;
    ctx.beginPath();
    for (let o = 0; o < p.length; o += 5) {
      if (Math.ceil(p[o + 4] * 4) !== level) continue;
      const x = p[o] * 1000, y = p[o + 1] * 1000;
      if (turning && x * x + y * y > g.r2 * g.r2 * 1.04 && o % 3) continue; // fewer of those rushing past
      ctx.moveTo(x - (p[o + 2] + turning * p[o + 1]) * tail, y - (p[o + 3] - turning * p[o]) * tail);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}
