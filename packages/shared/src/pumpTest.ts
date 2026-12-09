import { GRADES, fitTest, hydraulicKw, judge, measure, type Grade, type Guarantee, type TestCurves, type Verdict } from './testAcceptance.js';

/**
 * A shop performance test of one built pump: the readings as measured, their
 * correction to the rated speed by the affinity laws, and the verdict at the
 * guarantee point with the ANSI/HI 14.6 (ISO 9906) acceptance grades.
 * Pure and metric (m3/h, m, kW, rpm). The test liquid is taken as cold water.
 */

export interface PumpTestPoint {
  flow_m3h: number;
  head_m: number;
  /** Pump input (shaft) power. Worked out from the efficiency when only that was read. */
  power_kw: number | null;
  efficiency_pct: number | null;
  /** Speed during this reading; null = the rated speed. */
  speed_rpm: number | null;
  /** NPSH required (NPSH3) found at this flow, when an NPSH test was run. */
  npshr_m: number | null;
}

/** What the pump was sold to do, frozen with the test. */
export interface PumpTestGuarantee {
  flow_m3h: number;
  head_m: number;
  efficiency_pct: number | null;
  power_kw: number | null;
  npshr_m: number | null;
}

export type GuaranteeAlso = 'efficiency' | 'power' | 'none';
export const GUARANTEE_ALSO: GuaranteeAlso[] = ['efficiency', 'power', 'none'];
export const MAX_TEST_POINTS = 40;

export interface PumpTestData {
  serial_number: string | null;
  /** yyyy-mm-dd */
  test_date: string | null;
  tested_by: string | null;
  notes: string | null;
  grade: string;
  also: GuaranteeAlso;
  rated_speed_rpm: number;
  guarantee: PumpTestGuarantee;
  points: PumpTestPoint[];
}

// --- Speed correction ---------------------------------------------------------

/**
 * One reading at the rated speed: flow with the speed ratio, head and NPSH
 * with its square, power with its cube, efficiency unchanged. Power and
 * efficiency are each worked out from the other when only one was read.
 */
export function correctToSpeed(p: PumpTestPoint, ratedRpm: number): PumpTestPoint & { speed_ratio: number } {
  const r = p.speed_rpm && p.speed_rpm > 0 && ratedRpm > 0 ? ratedRpm / p.speed_rpm : 1;
  const flow = p.flow_m3h * r;
  const head = p.head_m * r * r;
  const water = hydraulicKw(flow, head);
  let power = p.power_kw != null ? p.power_kw * r * r * r : null;
  let efficiency = p.efficiency_pct;
  if (power == null && efficiency != null && efficiency > 0) power = water / (efficiency / 100);
  if (power != null && power > 0 && p.power_kw != null) efficiency = (water / power) * 100;
  return {
    flow_m3h: flow, head_m: head, power_kw: power, efficiency_pct: efficiency,
    speed_rpm: ratedRpm, npshr_m: p.npshr_m != null ? p.npshr_m * r * r : null, speed_ratio: r,
  };
}

// --- Pasted or imported readings -----------------------------------------------

export type TestColumn = 'flow' | 'head' | 'power' | 'efficiency' | 'speed' | 'npshr';
export const TEST_COLUMNS: TestColumn[] = ['flow', 'head', 'power', 'efficiency', 'speed', 'npshr'];

const HEADING: [TestColumn, RegExp][] = [
  // NPSH first: "NPSHr head" style headings must not be taken for head
  ['npshr', /npsh/],
  ['efficiency', /eff|^eta|η|^%$/],
  ['speed', /speed|rpm|^n$|rev/],
  ['power', /power|bhp|^p$|^kw$|^hp$|^p\d?\b/],
  ['flow', /flow|capacity|^q$|^q\b|gpm|m3|m³/],
  ['head', /head|tdh|^h$|^h\b/],
];

export interface ParsedTestTable {
  /** Which reading each column of the text holds; null = a column that is not used. */
  columns: (TestColumn | null)[];
  /** Whether the first row named the columns. Without names the order is flow, head, power, efficiency, speed, NPSH required. */
  headed: boolean;
  /** Numbers as typed, in whatever units the text is in. */
  rows: Record<TestColumn, number | null>[];
  /** Lines that were left out, with the reason. */
  skipped: { line: number; reason: string }[];
  problem: string | null;
}

function splitLine(line: string, sep: string | null): string[] {
  const cells = sep ? line.split(sep) : line.trim().split(/\s+/);
  return cells.map(c => c.trim().replace(/^"(.*)"$/, '$1').trim());
}

/** A number as people type it: "1,250.5", "82 %", "1 780 rpm". */
function toNumber(cell: string): number | null {
  const t = cell.replace(/[%\s]|rpm$/gi, '').replace(/(\d),(?=\d{3}(\D|$))/g, '$1');
  if (t === '' || !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return null;
  return Number(t);
}

/**
 * Readings pasted from a spreadsheet or read from a CSV file: tab, semicolon,
 * comma or space separated. A first row of headings names the columns in any
 * order; without one the order is flow, head, power, efficiency, speed, NPSH.
 */
export function parseTestTable(text: string): ParsedTestTable {
  const lines = text.split(/\r?\n/).map((l, i) => ({ text: l, line: i + 1 })).filter(l => l.text.trim() !== '');
  const out: ParsedTestTable = { columns: [], headed: false, rows: [], skipped: [], problem: null };
  if (lines.length === 0) return out;
  const sep = lines.some(l => l.text.includes('\t')) ? '\t' : lines.some(l => l.text.includes(';')) ? ';' : lines.some(l => l.text.includes(',')) ? ',' : null;

  const first = splitLine(lines[0].text, sep);
  const headed = toNumber(first[0]) === null;
  if (headed) {
    const taken = new Set<TestColumn>();
    out.columns = first.map(cell => {
      const key = cell.toLowerCase();
      const hit = HEADING.find(([col, re]) => !taken.has(col) && re.test(key));
      if (hit) taken.add(hit[0]);
      return hit ? hit[0] : null;
    });
    if (!taken.has('flow') || !taken.has('head')) {
      out.problem = 'The first row names the columns, but none is called Flow or none is called Head.';
      return out;
    }
  } else {
    out.columns = TEST_COLUMNS.slice(0, Math.max(first.length, 2));
  }
  out.headed = headed;

  for (const l of lines.slice(headed ? 1 : 0)) {
    const cells = splitLine(l.text, sep);
    const row = { flow: null, head: null, power: null, efficiency: null, speed: null, npshr: null } as Record<TestColumn, number | null>;
    out.columns.forEach((col, i) => { if (col && cells[i] !== undefined) row[col] = toNumber(cells[i]); });
    if (row.flow === null || row.head === null) { out.skipped.push({ line: l.line, reason: 'No number for flow or head' }); continue; }
    if (row.flow < 0 || row.head <= 0) { out.skipped.push({ line: l.line, reason: 'Flow cannot be negative and head must be above zero' }); continue; }
    for (const col of ['power', 'efficiency', 'speed', 'npshr'] as TestColumn[]) if (row[col] !== null && row[col]! <= 0) row[col] = null;
    out.rows.push(row);
  }
  if (out.rows.length > MAX_TEST_POINTS) out.problem = `A test holds up to ${MAX_TEST_POINTS} readings; this has ${out.rows.length}.`;
  return out;
}

// --- Checking what a client sends ---------------------------------------------

const optText = (v: unknown, label: string, max: number): string | null | { error: string } => {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || v.trim().length > max) return { error: `${label} must be text of up to ${max} characters` };
  return v.trim() || null;
};
const optNum = (v: unknown, label: string, min: number, max: number): number | null | { error: string } => {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) return { error: `${label} must be a number from ${min} to ${max}` };
  return v;
};
const isErr = (v: unknown): v is { error: string } => typeof v === 'object' && v !== null && 'error' in v;

/** Validate a test sent by a client. */
export function parsePumpTest(raw: unknown): { error: string } | { test: PumpTestData } {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'The test must be an object' };
  const r = raw as Record<string, unknown>;

  const serial = optText(r.serial_number, 'The serial number', 60);
  if (isErr(serial)) return serial;
  const testedBy = optText(r.tested_by, 'Tested by', 100);
  if (isErr(testedBy)) return testedBy;
  const notes = optText(r.notes, 'Notes', 2000);
  if (isErr(notes)) return notes;
  let date: string | null = null;
  if (r.test_date !== undefined && r.test_date !== null && r.test_date !== '') {
    if (typeof r.test_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.test_date) || Number.isNaN(Date.parse(r.test_date))) {
      return { error: 'The test date must be a date (year-month-day)' };
    }
    date = r.test_date;
  }
  const grade = r.grade ?? '2B';
  if (!GRADES.some(g => g.code === grade)) return { error: `The acceptance grade must be one of: ${GRADES.map(g => g.code).join(', ')}` };
  const also = r.also ?? 'efficiency';
  if (!GUARANTEE_ALSO.includes(also as GuaranteeAlso)) return { error: `The guarantee must also cover one of: ${GUARANTEE_ALSO.join(', ')}` };
  const rated = optNum(r.rated_speed_rpm, 'The rated speed', 100, 20000);
  if (isErr(rated)) return rated;
  if (rated === null) return { error: 'The rated speed is required' };

  const gr = r.guarantee;
  if (gr === null || typeof gr !== 'object' || Array.isArray(gr)) return { error: 'The guarantee point is required' };
  const g = gr as Record<string, unknown>;
  const gq = optNum(g.flow_m3h, 'The guaranteed flow', 0.001, 1e6);
  if (isErr(gq)) return gq;
  const gh = optNum(g.head_m, 'The guaranteed head', 0.001, 1e5);
  if (isErr(gh)) return gh;
  if (gq === null || gh === null) return { error: 'The guarantee point needs a flow and a head' };
  const ge = optNum(g.efficiency_pct, 'The guaranteed efficiency', 0.1, 100);
  if (isErr(ge)) return ge;
  const gp = optNum(g.power_kw, 'The guaranteed power', 0.0001, 1e6);
  if (isErr(gp)) return gp;
  const gn = optNum(g.npshr_m, 'The guaranteed NPSH required', 0.001, 1000);
  if (isErr(gn)) return gn;

  if (!Array.isArray(r.points) || r.points.length === 0) return { error: 'Enter at least one test reading' };
  if (r.points.length > MAX_TEST_POINTS) return { error: `A test holds up to ${MAX_TEST_POINTS} readings` };
  const points: PumpTestPoint[] = [];
  for (let i = 0; i < r.points.length; i++) {
    const p = r.points[i];
    const n = `Reading ${i + 1}`;
    if (p === null || typeof p !== 'object') return { error: `${n} is not a reading` };
    const q = p as Record<string, unknown>;
    const flow = optNum(q.flow_m3h, `${n}: flow`, 0, 1e6);
    if (isErr(flow)) return flow;
    const head = optNum(q.head_m, `${n}: head`, 0.001, 1e5);
    if (isErr(head)) return head;
    if (flow === null || head === null) return { error: `${n} needs a flow and a head` };
    const power = optNum(q.power_kw, `${n}: power`, 0.0001, 1e6);
    if (isErr(power)) return power;
    const eff = optNum(q.efficiency_pct, `${n}: efficiency`, 0.1, 100);
    if (isErr(eff)) return eff;
    const speed = optNum(q.speed_rpm, `${n}: speed`, 50, 30000);
    if (isErr(speed)) return speed;
    const npshr = optNum(q.npshr_m, `${n}: NPSH required`, 0.001, 1000);
    if (isErr(npshr)) return npshr;
    points.push({ flow_m3h: flow, head_m: head, power_kw: power, efficiency_pct: eff, speed_rpm: speed, npshr_m: npshr });
  }

  return {
    test: {
      serial_number: serial, test_date: date, tested_by: testedBy, notes, grade: grade as string, also: also as GuaranteeAlso,
      rated_speed_rpm: rated, guarantee: { flow_m3h: gq, head_m: gh, efficiency_pct: ge, power_kw: gp, npshr_m: gn }, points,
    },
  };
}

// --- The verdict -----------------------------------------------------------------

export interface NpshCheck { tested_m: number; guaranteed_m: number; ok: boolean }

export interface PumpTestResult {
  grade: Grade;
  /** The readings at the rated speed, by flow. */
  corrected: (PumpTestPoint & { speed_ratio: number })[];
  /** Smooth curves through the corrected readings; null with fewer than three different flows. */
  curves: TestCurves | null;
  /** The guarantee as judged: efficiency or power as `also` says. */
  judged: Guarantee;
  verdict: Verdict | null;
  npsh: NpshCheck | null;
  /** True, false, or null when there is too little to judge. NPSH counts when it was tested and guaranteed. */
  pass: boolean | null;
  /** Every grade this test would pass. */
  passing_grades: string[];
  /** Why there is no verdict, in plain words. */
  reason: string | null;
}

/** NPSH required at a flow, read between the readings that have it; a single reading counts within 5 % of the flow. */
export function npshAtFlow(points: PumpTestPoint[], flow: number): number | null {
  const pts = points.filter(p => p.npshr_m != null).sort((a, b) => a.flow_m3h - b.flow_m3h);
  if (pts.length === 0) return null;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (flow >= a.flow_m3h && flow <= b.flow_m3h && b.flow_m3h > a.flow_m3h) {
      return a.npshr_m! + ((b.npshr_m! - a.npshr_m!) * (flow - a.flow_m3h)) / (b.flow_m3h - a.flow_m3h);
    }
  }
  const near = pts.reduce((best, p) => (Math.abs(p.flow_m3h - flow) < Math.abs(best.flow_m3h - flow) ? p : best));
  return Math.abs(near.flow_m3h - flow) <= flow * 0.05 ? near.npshr_m : null;
}

export function evaluatePumpTest(test: Pick<PumpTestData, 'grade' | 'also' | 'rated_speed_rpm' | 'guarantee' | 'points'>): PumpTestResult {
  const grade = GRADES.find(g => g.code === test.grade) ?? GRADES[3];
  const corrected = test.points.map(p => correctToSpeed(p, test.rated_speed_rpm)).sort((a, b) => a.flow_m3h - b.flow_m3h);
  const g = test.guarantee;
  const judged: Guarantee = {
    q: g.flow_m3h, h: g.head_m,
    efficiency: test.also === 'efficiency' ? g.efficiency_pct : null,
    power: test.also === 'power' ? g.power_kw : null,
  };
  const curves = fitTest(corrected.map(p => ({ q: p.flow_m3h, h: p.head_m, p: p.power_kw })));
  const base = { grade, corrected, curves, judged };
  if (!curves) {
    return { ...base, verdict: null, npsh: null, pass: null, passing_grades: [], reason: 'A verdict needs at least three readings at different flows.' };
  }
  const m = measure(curves, judged);
  const verdict = judge(m, judged, grade);
  const tested = npshAtFlow(corrected, g.flow_m3h);
  const npsh = tested != null && g.npshr_m != null ? { tested_m: tested, guaranteed_m: g.npshr_m, ok: tested <= g.npshr_m * (1 + 1e-9) } : null;
  const withNpsh = (pass: boolean | null) => (pass == null ? null : pass && (npsh?.ok ?? true));
  return {
    ...base, verdict, npsh,
    pass: withNpsh(verdict.pass),
    passing_grades: GRADES.filter(x => withNpsh(judge(m, judged, x).pass)).map(x => x.code),
    reason: verdict.pass == null ? 'The readings do not reach the guarantee point, so the test cannot be judged there.' : null,
  };
}

/** The readings of a saved test as a table to edit or download, in the caller's units. */
export function testTableText(points: PumpTestPoint[], conv: { flow: (v: number) => string; head: (v: number) => string; power: (v: number) => string }, labels: { flow: string; head: string; power: string }): string {
  const cols: [string, (p: PumpTestPoint) => string][] = [
    [`Flow (${labels.flow})`, p => conv.flow(p.flow_m3h)],
    [`Head (${labels.head})`, p => conv.head(p.head_m)],
  ];
  if (points.some(p => p.power_kw != null)) cols.push([`Power (${labels.power})`, p => (p.power_kw != null ? conv.power(p.power_kw) : '')]);
  if (points.some(p => p.efficiency_pct != null)) cols.push(['Efficiency (%)', p => (p.efficiency_pct != null ? String(p.efficiency_pct) : '')]);
  if (points.some(p => p.speed_rpm != null)) cols.push(['Speed (rpm)', p => (p.speed_rpm != null ? String(p.speed_rpm) : '')]);
  if (points.some(p => p.npshr_m != null)) cols.push([`NPSH required (${labels.head})`, p => (p.npshr_m != null ? conv.head(p.npshr_m) : '')]);
  return [cols.map(c => c[0]).join('\t'), ...points.map(p => cols.map(c => c[1](p)).join('\t'))].join('\n');
}
