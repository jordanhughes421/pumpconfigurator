// A simulation of the water in the pump: incompressible flow in the plane of the
// impeller, on a grid, with the turning vanes and the casing as solid walls. The
// vanes push the water; slip, the pressure difference across a vane, the
// stagnation at the cutwater and the recirculation at low flow come out of it.
//
// Quasi three-dimensional: the passage width b(r) is part of continuity, so the
// water slows down where the impeller opens into the wider casing. Wall friction
// and turbulence are only what the grid itself smears out, so it shows the shape of
// the flow; losses come from the correlations in hydraulicDesign.ts.
//
// Method: staggered grid, MacCormack advection, pressure projection with cut cells
// (Batty et al. 2007) solved by preconditioned conjugate gradients.
// Metres, seconds, radians; x right, y up, shaft at the origin. Pure: no DOM.

import type { FlowGeometry } from './flowField.js';

const TURN = 2 * Math.PI;

const SECTORS = 32; // of the casing
const LEVELS = 6; // of the discharge
const BANDS = 5; // of a vane passage, from inlet to outlet
const OVER = 3; // weight of the pieces; a constant pressure per piece corrects too little by itself
const TOL = 7e-3; // error left in the volume of the cells, as a share of the flow
const CASING_PIECES = 2 * (SECTORS + LEVELS);

export interface FlowSimOptions {
  /** Cells across the casing. More is finer and slower (work grows with the square). */
  cells?: number;
}

export class FlowSim {
  readonly nx: number;
  readonly ny: number;
  /** Cell size and lower left corner */
  readonly h: number;
  readonly x0: number;
  readonly y0: number;
  /** Where the impeller stands */
  angle = 0;
  /** Velocities on the cell faces: u at (i, j + ½), v at (i + ½, j) */
  u: Float32Array;
  v: Float32Array;

  private flow = 0;
  private asked = 0;
  private count = 0; // cells with water
  private gain = 1; // the vanes stand in the way of the source, so what is left open gives more
  private readonly n: number;
  private readonly r1: number;
  private readonly r2: number;
  private readonly s: number; // row length of every array
  private readonly nodeR: Float32Array;
  private readonly nodeT: Float32Array;
  private readonly casing: Float32Array; // distance to the casing at the nodes, positive in the water
  private readonly phi: Float32Array; // the same with the vanes where they stand now
  private readonly fu: Float32Array; // open share of each face
  private readonly fv: Float32Array;
  private readonly bu: Float32Array; // passage width at each face
  private readonly bv: Float32Array;
  private readonly faceRu: Float32Array; // radius of each face
  private readonly faceRv: Float32Array;
  private u1: Float32Array;
  private v1: Float32Array;
  private readonly u2: Float32Array;
  private readonly v2: Float32Array;
  private readonly known: Uint8Array;
  private readonly near: Uint8Array; // faces close enough to the water to matter
  private readonly vaneTable: Float32Array;
  private readonly tableR = 96;
  private readonly tableT = 96;
  private readonly tableMax: number;
  // Pressure system
  private readonly p: Float64Array;
  private readonly rhs: Float64Array;
  private readonly diag: Float64Array;
  private readonly eye: Float64Array; // what the source gives to each cell
  private readonly place: Int32Array;
  private readonly row: ReturnType<typeof solverRows>;
  private readonly cells: Int32Array;
  // The pump cut into some hundred pieces along its passages, for the coarse part of the solution
  private readonly cellR: Float32Array;
  private readonly cellT: Float32Array;
  private readonly casingPiece: Int16Array;
  private readonly piece: Int16Array;
  private readonly pieces: number;
  private readonly coarse: Float64Array;
  private readonly coarseRhs: Float64Array;
  private readonly turned: Float64Array;

  constructor(readonly g: FlowGeometry, readonly omega: number, flowM3s: number, opts: FlowSimOptions = {}) {
    const mm = 1e-3;
    const R = g.rOuter * mm;
    this.h = (2 * R) / ((opts.cells ?? 128) - 4);
    this.nx = opts.cells ?? 128;
    this.x0 = -R - 2 * this.h;
    this.y0 = -R - 2 * this.h;
    this.ny = Math.round((g.nozzle * mm - this.y0) / this.h);
    this.s = this.nx + 1;
    this.n = this.s * (this.ny + 1);
    this.r1 = g.r1 * mm;
    this.r2 = g.r2 * mm;
    const f = () => new Float32Array(this.n);
    [this.u, this.v, this.u1, this.v1, this.u2, this.v2, this.fu, this.fv, this.bu, this.bv, this.nodeR, this.nodeT, this.casing, this.phi] =
      [f(), f(), f(), f(), f(), f(), f(), f(), f(), f(), f(), f(), f(), f()];
    this.known = new Uint8Array(this.n);
    this.near = new Uint8Array(this.n);
    const f64 = () => new Float64Array(this.n);
    [this.p, this.rhs, this.diag, this.eye] = [f64(), f64(), f64(), f64()];
    this.place = new Int32Array(this.n);
    this.row = solverRows(this.n + 1);
    this.cells = new Int32Array(this.n);
    this.turned = f64();
    [this.cellR, this.cellT, this.faceRu, this.faceRv] = [f(), f(), f(), f()];
    this.casingPiece = new Int16Array(this.n);
    this.piece = new Int16Array(this.n);
    this.pieces = CASING_PIECES + g.z * BANDS;
    this.coarse = new Float64Array(this.pieces * this.pieces);
    this.coarseRhs = new Float64Array(this.pieces);
    this.tableMax = this.r2 + 4 * this.h;
    this.vaneTable = this.measureVanes();
    this.measureCasing();
    this.flow = this.asked = flowM3s;
    this.placeWalls();
    this.fillWithEstimate();
    this.project(0);
  }

  /** Ask for another flow; it is reached within a few steps, as if a valve were turned. */
  setFlow(flowM3s: number) { this.asked = flowM3s; }

  /** Move the water and the impeller on by `dt` seconds. */
  step(dt: number, particles?: FlowParticles) {
    // A vane may not jump over the water in front of it
    const parts = Math.ceil((this.omega * this.r2 * dt) / (2 * this.h));
    for (let k = 0; k < parts; k++) {
      this.advance(dt / parts);
      particles?.step(this, dt / parts);
    }
  }

  private advance(dt: number) {
    this.flow += (this.asked - this.flow) * 0.1;
    this.angle = (this.angle + this.omega * dt) % TURN;
    this.advect(dt);
    this.placeWalls();
    this.project(this.omega * dt);
  }

  /** Whether a point is in the water. */
  inWater(x: number, y: number): boolean {
    const gx = (x - this.x0) / this.h, gy = (y - this.y0) / this.h;
    if (!(gx >= 0 && gy >= 0 && gx < this.nx && gy < this.ny)) return false;
    return bilinear(this.phi, this.s, gx, gy, this.nx, this.ny) > 0;
  }

  /** Area of the water in the picture, m² */
  get waterArea() { return this.count * this.h * this.h; }

  /** Area that the water coming from the eye covers in `dt` seconds. */
  sweptAtEye(dt: number) { return (this.flow * dt) / this.width(this.r1); }

  /** Distance to the nearest wall, negative inside it. */
  clearance(x: number, y: number): number {
    return bilinear(this.phi, this.s, (x - this.x0) / this.h, (y - this.y0) / this.h, this.nx, this.ny);
  }

  /** Thickness of a wall as the simulation has it, metres: at least two cells. */
  get vaneThickness() { return Math.max(this.g.vaneThickness / 1000, 2.1 * this.h); }

  /** Velocity in the middle of every cell, u and v in turn, row by row from the bottom; NaN in the walls. */
  field(out: Float32Array) {
    const { s, nx, ny, u, v, diag } = this;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = j * s + i, o = 2 * (j * nx + i);
      out[o] = diag[c] ? (u[c] + u[c + 1]) / 2 : NaN;
      out[o + 1] = diag[c] ? (v[c] + v[c + s]) / 2 : NaN;
    }
  }

  velocity(x: number, y: number, out: { u: number; v: number }) {
    const gx = (x - this.x0) / this.h, gy = (y - this.y0) / this.h;
    out.u = bilinear(this.u, this.s, gx, gy - 0.5, this.nx, this.ny - 1);
    out.v = bilinear(this.v, this.s, gx - 0.5, gy, this.nx - 1, this.ny);
  }

  /** Mean tangential velocity of the water on a circle, weighted by nothing but length. */
  meanSwirl(r: number): number {
    const at = { u: 0, v: 0 };
    let sum = 0, count = 0;
    for (let k = 0; k < 360; k++) {
      const t = (k / 360) * TURN, x = r * Math.cos(t), y = r * Math.sin(t);
      if (!this.inWater(x, y)) continue;
      this.velocity(x, y, at);
      sum += at.v * Math.cos(t) - at.u * Math.sin(t);
      count++;
    }
    return count ? sum / count : 0;
  }

  /** Flow leaving through the discharge, m³/s. */
  outflow(): number {
    let q = 0;
    const j = this.ny * this.s;
    for (let i = 0; i < this.nx; i++) q += this.v[j + i] * this.fv[j + i] * this.bv[j + i] * this.h;
    return q;
  }

  // --- Shape ---------------------------------------------------------------------------

  /** Passage width at a radius, metres. */
  private width(r: number): number {
    const { b1, b2, b3, r3 } = this.g, mm = r * 1000;
    if (mm <= this.g.r1) return b1 / 1000;
    if (mm < this.g.r2) return (b1 + ((b2 - b1) * (mm - this.g.r1)) / (this.g.r2 - this.g.r1)) / 1000;
    const t = Math.min(1, (mm - this.g.r2) / Math.max(r3 - this.g.r2, this.h * 2000));
    return (b2 + (b3 - b2) * t) / 1000;
  }

  /** Distance to the nearest vane by radius and place within one vane pitch, in the impeller's frame. */
  private measureVanes(): Float32Array {
    const { vane, z } = this.g;
    const table = new Float32Array((this.tableR + 1) * (this.tableT + 1));
    const pts = vane.map(p => ({ r: p.r / 1000, t: p.theta }));
    // A vane thinner than two cells would let water through
    const half = this.vaneThickness / 2;
    const lines = Array.from({ length: z }, (_, k) => pts.map(p => [p.r * Math.cos(p.t + (k * TURN) / z), p.r * Math.sin(p.t + (k * TURN) / z)] as [number, number]));
    for (let a = 0; a <= this.tableR; a++) {
      const r = this.r1 * 0.9 + ((this.tableMax - this.r1 * 0.9) * a) / this.tableR;
      for (let b = 0; b <= this.tableT; b++) {
        const t = (b / this.tableT) * (TURN / z);
        table[a * (this.tableT + 1) + b] = Math.min(...lines.map(l => distanceTo(l, r * Math.cos(t), r * Math.sin(t)))) - half;
      }
    }
    return table;
  }

  /** Angle of the vane at a radius, relative to its inlet edge. */
  private vaneAngle(r: number): number {
    const { vane, r1, r2 } = this.g;
    const at = Math.max(0, Math.min(1, (r * 1000 - r1) / (r2 - r1))) * (vane.length - 1), k = Math.min(vane.length - 2, Math.floor(at));
    return vane[k].theta + (vane[k + 1].theta - vane[k].theta) * (at - k);
  }

  private vaneDistance(r: number, theta: number): number {
    const pitch = TURN / this.g.z;
    let t = ((theta - this.angle) % pitch) / pitch;
    if (t < 0) t += 1;
    const a = ((r - this.r1 * 0.9) / (this.tableMax - this.r1 * 0.9)) * this.tableR;
    return bilinear(this.vaneTable, this.tableT + 1, t * this.tableT, a, this.tableT, this.tableR);
  }

  private measureCasing() {
    const { g, s, h } = this;
    const mm = 1e-3, r3 = g.r3 * mm, R = g.rOuter * mm;
    const wallAt = (t: number) => {
      const at = (t / TURN) * (g.wall.length - 1), k = Math.min(g.wall.length - 2, Math.floor(at));
      return (g.wall[k].r + (g.wall[k + 1].r - g.wall[k].r) * (at - k)) * mm;
    };
    // The cutwater and the rib of a double volute are plates with some thickness
    const plates: Array<{ line: Array<[number, number]>; half: number }> = [
      { line: [[r3 + 1.2 * h, 0], [r3 + 1.2 * h, g.nozzle * mm * 1.1]], half: 1.2 * h },
    ];
    if (g.splitter) {
      const rib = g.splitter.map(p => [p.r * mm * Math.cos(p.theta), p.r * mm * Math.sin(p.theta)] as [number, number]);
      rib.push([rib[rib.length - 1][0], g.nozzle * mm * 0.6]);
      plates.push({ line: rib, half: 1.1 * h });
    }
    for (let j = 0; j <= this.ny; j++) for (let i = 0; i <= this.nx; i++) {
      const c = j * s + i, x = this.x0 + i * h, y = this.y0 + j * h;
      const r = Math.hypot(x, y), t = (Math.atan2(y, x) + TURN) % TURN;
      this.nodeR[c] = r;
      this.nodeT[c] = t;
      const nozzle = Math.min(x - r3, R - x, y + 0.05 * r3);
      const spiral = x > r3 && y > 0 ? -h : wallAt(t) - r;
      let d = Math.max(nozzle, spiral);
      if (d > -h) for (const p of plates) d = Math.min(d, distanceTo(p.line, x, y) - p.half);
      this.casing[c] = Math.min(d, r - this.r1);
      this.near[c] = this.casing[c] > -5 * h ? 1 : 0;
      const cx = x + h / 2, cy = y + h / 2;
      this.cellR[c] = Math.hypot(cx, cy);
      this.cellT[c] = (Math.atan2(cy, cx) + TURN) % TURN;
      this.casingPiece[c] = this.pieceOfCasing(cx, cy, this.cellR[c], this.cellT[c]);
      this.faceRu[c] = Math.hypot(x, y + h / 2);
      this.faceRv[c] = Math.hypot(x + h / 2, y);
      this.bu[c] = this.width(this.faceRu[c]);
      this.bv[c] = this.width(this.faceRv[c]);
    }
  }

  private pieceOfCasing(x: number, y: number, r: number, t: number): number {
    const { splitter } = this.g;
    if (y > 0 && x * 1000 > this.g.r3) {
      const beyond = splitter && x * 1000 > splitter[splitter.length - 1].r ? 1 : 0;
      return 2 * SECTORS + 2 * Math.min(LEVELS - 1, Math.floor((y * 1000 * LEVELS) / this.g.nozzle)) + beyond;
    }
    let beyond = 0;
    if (splitter && t > Math.PI) {
      const k = Math.min(splitter.length - 1, Math.round(((t - Math.PI) / Math.PI) * (splitter.length - 1)));
      beyond = r * 1000 > splitter[k].r ? 1 : 0;
    }
    return 2 * Math.min(SECTORS - 1, Math.floor((t / TURN) * SECTORS)) + beyond;
  }

  /** Open share of every face with the vanes where they stand now. */
  private placeWalls() {
    const { s, phi, casing, nodeR, nodeT, fu, fv } = this;
    for (let c = 0; c < this.n; c++) {
      const r = nodeR[c];
      phi[c] = casing[c] > -this.h && r < this.tableMax && r > this.r1 * 0.9 ? Math.min(casing[c], this.vaneDistance(r, nodeT[c])) : casing[c];
    }
    for (let j = 0; j <= this.ny; j++) for (let i = 0; i <= this.nx; i++) {
      const c = j * s + i;
      fu[c] = j < this.ny ? openShare(phi[c], phi[c + s]) : 0;
      fv[c] = i < this.nx ? openShare(phi[c], phi[c + 1]) : 0;
    }
    this.closePockets();
  }

  /** Close cells that a vane has cut off from the discharge: water that cannot leave has no pressure to solve for. */
  private closePockets() {
    const { s, nx, ny, fu, fv, cells, known } = this;
    known.fill(0);
    let count = 0;
    const reach = (c: number, share: number) => { if (share > 0 && !known[c]) { known[c] = 1; cells[count++] = c; } };
    for (let i = 0; i < nx; i++) reach((ny - 1) * s + i, fv[ny * s + i]);
    for (let k = 0; k < count; k++) {
      const c = cells[k];
      reach(c - 1, fu[c]);
      reach(c + 1, fu[c + 1]);
      reach(c - s, fv[c]);
      if (c < (ny - 1) * s) reach(c + s, fv[c + s]);
    }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = j * s + i;
      if (!known[c]) fu[c] = fu[c + 1] = fv[c] = fv[c + s] = 0;
    }
  }

  /** Velocity of the wall at a point: the source at the eye, a turning vane, or the casing at rest. */
  private wallVelocity(x: number, y: number, axis: 0 | 1): number {
    const r = Math.hypot(x, y);
    if (r < this.r1 + 0.7 * this.h) {
      const cr = (this.gain * this.flow) / (TURN * Math.max(r, this.h) * this.width(r));
      return (cr * (axis ? y : x)) / Math.max(r, this.h);
    }
    // The cutwater may stand as close to the impeller as that, and does not turn with it
    const casing = r > (this.r1 + this.r2) / 2 && bilinear(this.casing, this.s, (x - this.x0) / this.h, (y - this.y0) / this.h, this.nx, this.ny) < this.h / 2;
    if (r < this.r2 + 2 * this.h && !casing) return axis ? this.omega * x : -this.omega * y;
    return 0;
  }

  /** A first guess from the mean velocities, so the picture starts near its steady state. */
  private fillWithEstimate() {
    const { g } = this;
    const cr2 = this.flow / (TURN * this.r2 * (g.b2 / 1000));
    const throat = this.flow / ((g.throatHeight * g.throats * g.b3) / 1e6);
    const at = (x: number, y: number, axis: 0 | 1) => {
      const r = Math.max(Math.hypot(x, y), this.r1);
      if (y > 0 && x > g.r3 / 1000) return axis ? throat : 0;
      const t = Math.min(1, (r - this.r1) / (this.r2 - this.r1));
      const cr = r > this.r2 ? (cr2 * this.r2) / r / 2 : this.flow / (TURN * r * this.width(r));
      const ct = r > this.r2 ? throat : this.omega * this.r2 * 0.5 * t;
      return axis ? (cr * y + ct * x) / r : (cr * x - ct * y) / r;
    };
    for (let j = 0; j <= this.ny; j++) for (let i = 0; i <= this.nx; i++) {
      const c = j * this.s + i, x = this.x0 + i * this.h, y = this.y0 + j * this.h;
      this.u[c] = at(x, y + this.h / 2, 0);
      this.v[c] = at(x + this.h / 2, y, 1);
    }
  }

  // --- Motion --------------------------------------------------------------------------

  private advect(dt: number) {
    const { u, v, u1, v1, u2, v2 } = this;
    this.trace(u, u1, dt, 0, null);
    this.trace(v, v1, dt, 1, null);
    this.trace(u1, u2, -dt, 0, null);
    this.trace(v1, v2, -dt, 1, null);
    // MacCormack: take back half the error of going there and back, within the values around
    for (let c = 0; c < this.n; c++) { u2[c] = u1[c] + 0.5 * (u[c] - u2[c]); v2[c] = v1[c] + 0.5 * (v[c] - v2[c]); }
    this.trace(u, u1, dt, 0, u2);
    this.trace(v, v1, dt, 1, v2);
    this.u = u1; this.u1 = u;
    this.v = v1; this.v1 = v;
  }

  /** Carry `from` along the current velocity into `to`; with `limit`, write its value held between the ones around. */
  private trace(from: Float32Array, to: Float32Array, dt: number, axis: 0 | 1, limit: Float32Array | null) {
    const { s, nx, ny, u, v } = this, k = dt / this.h;
    const ox = axis ? 0.5 : 0, oy = axis ? 0 : 0.5;
    const mx = axis ? nx - 1 : nx, my = axis ? ny : ny - 1;
    for (let j = 0; j <= my; j++) for (let i = 0; i <= mx; i++) {
      const c = j * s + i;
      if (!this.near[c]) { to[c] = from[c]; continue; }
      const px = i + ox, py = j + oy;
      const ua = axis ? bilinear(u, s, px, py - 0.5, nx, ny - 1) : u[c];
      const va = axis ? v[c] : bilinear(v, s, px - 0.5, py, nx - 1, ny);
      const hx = px - 0.5 * k * ua, hy = py - 0.5 * k * va;
      const gx = px - k * bilinear(u, s, hx, hy - 0.5, nx, ny - 1) - ox;
      const gy = py - k * bilinear(v, s, hx - 0.5, hy, nx - 1, ny) - oy;
      if (!limit) { to[c] = bilinear(from, s, gx, gy, mx, my); continue; }
      const a = Math.min(mx - 1, Math.max(0, Math.floor(gx))) + Math.min(my - 1, Math.max(0, Math.floor(gy))) * s;
      const p = from[a], q = from[a + 1], r = from[a + s], t = from[a + s + 1];
      to[c] = Math.min(Math.max(limit[c], Math.min(p, q, r, t)), Math.max(p, q, r, t));
    }
  }

  /** Make the velocities keep the volume of the water, by the pressure that takes. */
  private project(turn: number) {
    const { s, nx, ny, h, u, v, fu, fv, bu, bv, p, rhs, diag, eye, cells } = this;
    let count = 0, pushed = 0, source = 0, inside = 0;
    this.gain = 1;
    const wall = (i: number, j: number, axis: 0 | 1) =>
      this.wallVelocity(this.x0 + (axis ? i + 0.5 : i) * h, this.y0 + (axis ? j : j + 0.5) * h, axis);
    const atEye = (c: number, axis: 0 | 1) => (axis ? this.faceRv : this.faceRu)[c] < this.r1 + 0.7 * h;
    // Flux through a face: the open part carries water, the rest moves with the wall
    const flux = (c: number, i: number, j: number, axis: 0 | 1) => {
      const f = axis ? fv[c] : fu[c];
      const open = f * (axis ? v[c] : u[c]);
      return (f < 1 && !atEye(c, axis) ? open + (1 - f) * wall(i, j, axis) : open) * (axis ? bv[c] : bu[c]);
    };
    const fromEye = (c: number, i: number, j: number, axis: 0 | 1) => {
      const f = axis ? fv[c] : fu[c];
      return f < 1 && atEye(c, axis) ? (1 - f) * wall(i, j, axis) * (axis ? bv[c] : bu[c]) : 0;
    };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = j * s + i;
      const dg = fu[c] * bu[c] + fu[c + 1] * bu[c + 1] + fv[c] * bv[c] + fv[c + s] * bv[c + s];
      if (!(dg > 0)) { diag[c] = p[c] = 0; continue; }
      diag[c] = dg * 1.00001;
      rhs[c] = flux(c, i, j, 0) - flux(c + 1, i + 1, j, 0) + flux(c, i, j, 1) - flux(c + s, i, j + 1, 1);
      eye[c] = fromEye(c, i, j, 0) - fromEye(c + 1, i + 1, j, 0) + fromEye(c, i, j, 1) - fromEye(c + s, i, j + 1, 1);
      pushed += rhs[c] + (j === ny - 1 ? flux(c + s, i, ny, 1) : 0);
      source += eye[c];
      if (this.cellR[c] < this.r2) inside++;
      cells[count++] = c;
    }
    // The vanes cover part of the eye, never quite the same. What is open gives the whole flow at every
    // instant: any less or more would show at once in the whole casing, as a flicker.
    this.gain = source > 0 ? this.flow / h / source : 1;
    for (let k = 0; k < count; k++) {
      const c = cells[k];
      rhs[c] += this.gain * eye[c];
      // Turning vanes push as much water ahead as they leave room for behind; what the grid adds to that is taken back
      if (this.cellR[c] < this.r2) rhs[c] -= pushed / inside;
    }
    this.count = count;
    this.turnPressure(turn);
    this.assembleCoarse();
    this.solve();
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const c = j * s + i;
      if (fu[c] > 0) u[c] -= (diag[c] ? p[c] : 0) - (i > 0 && diag[c - 1] ? p[c - 1] : 0);
      if (fv[c] > 0) v[c] -= (j < ny && diag[c] ? p[c] : 0) - (j > 0 && diag[c - s] ? p[c - s] : 0);
    }
    this.spread(u, fu, 0);
    this.spread(v, fv, 1);
  }

  /** Continue the velocities a few cells into the walls, for water that is traced back to there. */
  private spread(a: Float32Array, open: Float32Array, axis: 0 | 1) {
    const { s, nx, ny, known, near } = this;
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const c = j * s + i;
      known[c] = open[c] > 0 ? 1 : 0;
      // What comes from the eye comes without swirl
      if (!known[c] && this.nodeR[c] < this.r1 + this.h) {
        const x = this.x0 + (axis ? i + 0.5 : i) * this.h, y = this.y0 + (axis ? j : j + 0.5) * this.h;
        if (Math.hypot(x, y) < this.r1) { a[c] = this.wallVelocity(x, y, axis); known[c] = 1; }
      }
    }
    for (let sweep = 2; sweep < 6; sweep++) {
      for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) {
        const c = j * s + i;
        if (known[c] || !near[c]) continue;
        let sum = 0, count = 0;
        for (const e of [c - 1, c + 1, c - s, c + s]) if (known[e] && known[e] < sweep) { sum += a[e]; count++; }
        if (count) { a[c] = sum / count; known[c] = sweep; }
      }
    }
  }

  /** Start from the last pressure, turned on with the impeller. */
  private turnPressure(turn: number) {
    const { s, h, p, turned, cells, cellR } = this, cos = Math.cos(turn), sin = Math.sin(turn);
    turned.set(p);
    for (let k = 0; k < this.count; k++) {
      const c = cells[k];
      if (cellR[c] > this.r2) continue;
      const x = this.x0 + ((c % s) + 0.5) * h, y = this.y0 + (Math.floor(c / s) + 0.5) * h;
      const gx = (x * cos + y * sin - this.x0) / h - 0.5, gy = (y * cos - x * sin - this.y0) / h - 0.5;
      const i = Math.floor(gx), j = Math.floor(gy), at = j * s + i;
      let sum = 0, weight = 0;
      for (let e = 0; e < 4; e++) {
        const o = at + (e & 1) + (e >> 1) * s;
        const w = ((e & 1) ? gx - i : 1 - gx + i) * ((e >> 1) ? gy - j : 1 - gy + j);
        if (turned[o] !== 0) { sum += w * turned[o]; weight += w; }
      }
      if (weight > 0) p[c] = sum / weight;
    }
  }

  /** The equations summed over each piece and factorized (dense Cholesky; there are few of them). */
  private assembleCoarse() {
    const { s, fu, fv, bu, bv, diag, cells, piece, coarse, pieces: m, cellR, cellT } = this;
    const pitch = TURN / this.g.z;
    for (let k = 0; k < this.count; k++) {
      const c = cells[k], r = cellR[c];
      if (r >= this.r2) { piece[c] = this.casingPiece[c]; continue; }
      const t = (cellT[c] - this.angle - this.vaneAngle(r)) / pitch;
      const passage = ((Math.floor(t) % this.g.z) + this.g.z) % this.g.z;
      const band = Math.max(0, Math.min(BANDS - 1, Math.floor(((r - this.r1) / (this.r2 - this.r1)) * BANDS)));
      piece[c] = CASING_PIECES + passage * BANDS + band;
    }
    coarse.fill(0);
    for (let k = 0; k < this.count; k++) {
      const c = cells[k], a = piece[c];
      coarse[a * m + a] += diag[c];
      if (diag[c + 1]) this.join(a, piece[c + 1], fu[c + 1] * bu[c + 1]);
      if (diag[c + s]) this.join(a, piece[c + s], fv[c + s] * bv[c + s]);
    }
    for (let a = 0; a < m; a++) {
      for (let b = 0; b <= a; b++) {
        let e = coarse[a * m + b];
        for (let k = 0; k < b; k++) e -= coarse[a * m + k] * coarse[b * m + k];
        // A piece without water, or cut off, takes no part
        coarse[a * m + b] = a === b ? (e > 1e-9 ? Math.sqrt(e) : Infinity) : e / coarse[b * m + b];
      }
    }
  }

  private join(a: number, b: number, w: number) {
    const m = this.pieces;
    this.coarse[a * m + b] -= w;
    this.coarse[b * m + a] -= w;
  }

  /**
   * Conjugate gradients, preconditioned by incomplete Cholesky plus the solution over
   * the pieces, which carries the pressure along the whole length of the casing at once.
   * Works on the cells in a row (`count` of them) with the places of their neighbors.
   */
  private solve() {
    const { s, fu, fv, bu, bv, p, rhs, diag, cells, count, piece, coarse, coarseRhs: y, pieces: m, place } = this;
    const { west, east, south, north, aw, ae, as, an, ad, pre, x, res, z, d, q } = this.row;
    for (let k = 0; k < count; k++) place[cells[k]] = k;
    const none = count; // a neighbor in the wall, or outside
    const at = (c: number) => (diag[c] ? place[c] : none);
    for (let k = 0; k < count; k++) {
      const c = cells[k];
      west[k] = at(c - 1); east[k] = at(c + 1); south[k] = at(c - s); north[k] = at(c + s);
      aw[k] = fu[c] * bu[c]; ae[k] = fu[c + 1] * bu[c + 1]; as[k] = fv[c] * bv[c]; an[k] = fv[c + s] * bv[c + s];
      ad[k] = diag[c]; x[k] = p[c]; res[k] = rhs[c];
    }
    x[none] = z[none] = d[none] = pre[none] = ae[none] = an[none] = 0;
    for (let k = 0; k < count; k++) {
      const w = west[k], o = south[k], l = aw[k] * pre[w], b = as[k] * pre[o];
      let e = ad[k] - l * l - b * b - 0.97 * (l * (north[w] === none ? 0 : an[w]) * pre[w] + b * (east[o] === none ? 0 : ae[o]) * pre[o]);
      if (e < 0.25 * ad[k]) e = ad[k];
      pre[k] = 1 / Math.sqrt(e);
    }
    const apply = (from: Float64Array, to: Float64Array) => {
      for (let k = 0; k < count; k++) {
        to[k] = ad[k] * from[k] - aw[k] * from[west[k]] - ae[k] * from[east[k]] - as[k] * from[south[k]] - an[k] * from[north[k]];
      }
    };
    /** Fills z; returns res · z */
    const precondition = () => {
      y.fill(0);
      for (let k = 0; k < count; k++) {
        const w = west[k], o = south[k];
        y[piece[cells[k]]] += res[k];
        z[k] = (res[k] + aw[k] * pre[w] * z[w] + as[k] * pre[o] * z[o]) * pre[k];
      }
      for (let a = 0; a < m; a++) {
        let e = y[a];
        for (let b = 0; b < a; b++) e -= coarse[a * m + b] * y[b];
        y[a] = e / coarse[a * m + a];
      }
      for (let a = m - 1; a >= 0; a--) {
        const e = (y[a] /= coarse[a * m + a]);
        for (let b = 0; b < a; b++) y[b] -= coarse[a * m + b] * e;
      }
      for (let k = count - 1; k >= 0; k--) z[k] = (z[k] + (ae[k] * z[east[k]] + an[k] * z[north[k]]) * pre[k]) * pre[k];
      let sum = 0;
      for (let k = 0; k < count; k++) { z[k] += OVER * y[piece[cells[k]]]; sum += res[k] * z[k]; }
      return sum;
    };
    apply(x, q);
    for (let k = 0; k < count; k++) res[k] -= q[k];
    let rz = precondition();
    d.set(z);
    const limit = ((TOL * Math.max(this.flow, 1e-4)) / this.h) ** 2;
    for (let turn = 1; turn <= 60 && rz > 0; turn++) {
      apply(d, q);
      let dq = 0;
      for (let k = 0; k < count; k++) dq += d[k] * q[k];
      const a = rz / dq;
      if (!isFinite(a)) break;
      let left = 0;
      for (let k = 0; k < count; k++) { x[k] += a * d[k]; res[k] -= a * q[k]; left += res[k] * res[k]; }
      this.lastTurns = turn;
      if (left < limit) break;
      const next = precondition(), b = next / rz;
      rz = next;
      for (let k = 0; k < count; k++) d[k] = z[k] + b * d[k];
      d[none] = 0;
    }
    for (let k = 0; k < count; k++) p[cells[k]] = x[k];
  }

  /** Iterations the last pressure solution took */
  lastTurns = 0;
}

/** Value between four grid points; outside the grid, that of the edge. */
function bilinear(a: Float32Array, s: number, x: number, y: number, mx: number, my: number): number {
  x = x < 0 ? 0 : x > mx ? mx : x;
  y = y < 0 ? 0 : y > my ? my : y;
  const i = x >= mx ? mx - 1 : x | 0, j = y >= my ? my - 1 : y | 0;
  const fx = x - i, fy = y - j, c = j * s + i;
  return (1 - fy) * ((1 - fx) * a[c] + fx * a[c + 1]) + fy * ((1 - fx) * a[c + s] + fx * a[c + s + 1]);
}

/** Share of a face in the water, from the distances at its two ends. */
function openShare(a: number, b: number): number {
  const f = a > 0 && b > 0 ? 1 : a <= 0 && b <= 0 ? 0 : a > 0 ? a / (a - b) : b / (b - a);
  return f < 0.05 ? 0 : f;
}

function distanceTo(line: Array<[number, number]>, x: number, y: number): number {
  let best = Infinity;
  for (let k = 1; k < line.length; k++) {
    const [ax, ay] = line[k - 1], dx = line[k][0] - ax, dy = line[k][1] - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return best;
}

function solverRows(n: number) {
  const f = () => new Float64Array(n), i = () => new Int32Array(n);
  return {
    west: i(), east: i(), south: i(), north: i(),
    aw: f(), ae: f(), as: f(), an: f(), ad: f(),
    pre: f(), x: f(), res: f(), z: f(), d: f(), q: f(),
  };
}

/** Particles that drift with the simulated water. */
export class FlowParticles {
  /** x, y, u, v and brightness (0 to 1) of each particle */
  readonly data: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private due = 0;

  constructor(readonly count: number, sim: FlowSim, private readonly random: () => number = Math.random) {
    this.data = new Float32Array(count * 5);
    this.age = new Float32Array(count);
    this.life = new Float32Array(count);
    for (let k = 0; k < count; k++) { this.place(k, sim); this.age[k] = this.random() * this.life[k]; }
  }

  /** Particles come in through the eye as fast as water does, in the place of the ones nearest their end. */
  private enter(sim: FlowSim, dt: number) {
    this.due += (this.count * sim.sweptAtEye(dt)) / sim.waterArea;
    for (; this.due >= 1; this.due--) {
      let old = 0, most = -1;
      for (let turn = 0; turn < 10; turn++) {
        const k = Math.floor(this.random() * this.count), t = this.age[k] / this.life[k];
        if (t > most) { most = t; old = k; }
      }
      for (let turn = 0; turn < 10; turn++) {
        const r = sim.g.r1 / 1000 + (0.5 + this.random()) * sim.h, t = this.random() * TURN;
        if (sim.clearance(r * Math.cos(t), r * Math.sin(t)) < 0.4 * sim.h) continue;
        this.data[5 * old] = r * Math.cos(t);
        this.data[5 * old + 1] = r * Math.sin(t);
        this.age[old] = 0;
        this.life[old] = this.lifetime(sim);
        break;
      }
    }
  }

  private lifetime(sim: FlowSim) { return ((0.5 + this.random()) * TURN) / sim.omega; }

  /** The rest start anywhere in the water and fade after a turn or so, so that they stay evenly spread. */
  private place(k: number, sim: FlowSim) {
    const w = sim.nx * sim.h, tall = sim.ny * sim.h;
    let x = 0, y = 0;
    for (let turn = 0; turn < 60; turn++) {
      x = sim.x0 + this.random() * w;
      y = sim.y0 + this.random() * tall;
      if (sim.clearance(x, y) > 0.5 * sim.h) break;
    }
    this.data[5 * k] = x;
    this.data[5 * k + 1] = y;
    this.age[k] = 0;
    this.life[k] = this.lifetime(sim);
  }

  step(sim: FlowSim, dt: number) {
    this.enter(sim, dt);
    const at = { u: 0, v: 0 }, { data } = this, keep = 0.4 * sim.h;
    for (let k = 0; k < this.count; k++) {
      const o = 5 * k;
      let x = data[o], y = data[o + 1];
      sim.velocity(x, y, at);
      sim.velocity(x + (at.u * dt) / 2, y + (at.v * dt) / 2, at);
      x += at.u * dt;
      y += at.v * dt;
      for (let turn = 0; turn < 4; turn++) {
        const gap = sim.clearance(x, y);
        if (gap >= keep) break;
        // Beside a wall, or a vane has caught up with it: slide off along the shortest way
        const gx = sim.clearance(x + sim.h / 2, y) - sim.clearance(x - sim.h / 2, y), gy = sim.clearance(x, y + sim.h / 2) - sim.clearance(x, y - sim.h / 2);
        const len = Math.hypot(gx, gy) || 1;
        x += ((keep - gap) * gx) / len;
        y += ((keep - gap) * gy) / len;
      }
      data[o] = x;
      data[o + 1] = y;
      this.age[k] += dt;
      if (this.age[k] > this.life[k] || y > sim.y0 + sim.ny * sim.h || sim.clearance(x, y) <= 0) { this.place(k, sim); x = data[o]; y = data[o + 1]; }
      sim.velocity(x, y, at);
      data[o + 2] = at.u;
      data[o + 3] = at.v;
      const t = this.age[k] / this.life[k];
      data[o + 4] = Math.min(1, t * 25, (1 - t) * 8);
    }
  }
}
