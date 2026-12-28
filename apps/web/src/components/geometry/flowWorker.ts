import { FlowParticles, FlowSim, type FlowGeometry } from '@magnum-opus/shared';

// Runs the flow simulation beside the page, so that scrolling and the slider stay smooth.

export type ToFlowWorker =
  | { kind: 'start'; run: number; g: FlowGeometry; omega: number; flow: number }
  | { kind: 'flow'; flow: number }
  /** Run on by `dt` seconds of pump time, `times` over, and send one picture */
  | { kind: 'step'; dt: number; times: number };

export interface FlowFrame {
  run: number;
  angle: number;
  particles: Float32Array;
  /** u and v per cell, NaN in the walls */
  field: Float32Array;
  nx: number; ny: number; h: number; x0: number; y0: number;
}

const PARTICLES = 2000;
const FINE = 128, COARSE = 96;
const TOO_SLOW = 24; // milliseconds a step may take before the grid is made coarser

const post = (frame: FlowFrame) => (self as unknown as Worker).postMessage(frame, [frame.particles.buffer, frame.field.buffer]);

let start: Extract<ToFlowWorker, { kind: 'start' }> | null = null;
let sim: FlowSim | null = null;
let particles: FlowParticles | null = null;
let cells = FINE;
let pace = 0;

function begin() {
  if (!start) return;
  sim = new FlowSim(start.g, start.omega, start.flow, { cells });
  particles = new FlowParticles(PARTICLES, sim);
  pace = 0;
}

self.onmessage = ({ data }: MessageEvent<ToFlowWorker>) => {
  if (data.kind === 'start') { start = data; begin(); return; }
  if (!sim || !particles || !start) return;
  if (data.kind === 'flow') { start.flow = data.flow; sim.setFlow(data.flow); return; }
  const before = performance.now();
  for (let k = 0; k < data.times; k++) sim.step(data.dt, particles);
  const field = new Float32Array(sim.nx * sim.ny * 2);
  sim.field(field);
  post({
    run: start.run, angle: sim.angle, particles: particles.data.slice(), field,
    nx: sim.nx, ny: sim.ny, h: sim.h, x0: sim.x0, y0: sim.y0,
  });
  const took = (performance.now() - before) / data.times;
  pace = pace ? pace * 0.95 + took * 0.05 : took;
  if (cells === FINE && data.times === 1 && pace > TOO_SLOW) {
    // Settle before the next picture, or the change would show as a flash
    const angle = sim.angle;
    cells = COARSE;
    begin();
    sim.angle = angle;
    for (let k = 0; k < 60; k++) sim.step(data.dt, particles);
  }
};
