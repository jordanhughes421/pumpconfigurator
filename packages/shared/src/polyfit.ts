/**
 * Least-squares polynomial fit for curve entry from test points.
 * Coefficients are returned constant term first (a0, a1, a2, ...), the order
 * the catalog stores and `evaluatePolynomial` expects.
 */

export interface FitResult {
  coefficients: number[];
  /** Coefficient of determination, 1 = the curve passes through every point. */
  rSquared: number;
  /** Largest gap between a point and the curve, and where it is. */
  maxError: number;
  maxErrorAt: number;
}

/** Rows of "flow value" pasted from a spreadsheet: tab, comma, semicolon or space separated; header rows are skipped. */
export function parsePoints(text: string): [number, number][] {
  const out: [number, number][] = [];
  for (const line of text.split(/\r?\n/)) {
    const cells = line.trim().split(/[\t;]+|,\s*|\s+/).filter(Boolean);
    if (cells.length < 2) continue;
    const x = Number(cells[0]), y = Number(cells[1]);
    if (isFinite(x) && isFinite(y)) out.push([x, y]);
  }
  return out;
}

export const evalPoly = (c: number[], x: number) => c.reduceRight((acc, k) => acc * x + k, 0);

/**
 * `weights` (one per point, default 1) pull the curve toward the points that
 * matter more; a very large weight makes the curve pass through the point.
 * The fit statistics are plain (unweighted) gaps to every point.
 */
export function fitPolynomial(points: [number, number][], degree: number, weights?: number[]): FitResult | null {
  const n = points.length;
  const m = degree + 1;
  if (degree < 1 || n < m) return null;
  // Scale flow to 0..1 so high powers of large flows do not swamp the arithmetic.
  const scale = Math.max(...points.map(p => Math.abs(p[0]))) || 1;
  const xs = points.map(p => p[0] / scale), ys = points.map(p => p[1]);

  // Normal equations (XᵀX) a = Xᵀy, solved by Gaussian elimination with partial pivoting.
  const A: number[][] = Array.from({ length: m }, () => new Array(m + 1).fill(0));
  for (let i = 0; i < n; i++) {
    const w = weights?.[i] ?? 1;
    const pow = [1];
    for (let k = 1; k < 2 * m - 1; k++) pow.push(pow[k - 1] * xs[i]);
    for (let r = 0; r < m; r++) {
      for (let c = 0; c < m; c++) A[r][c] += w * pow[r + c];
      A[r][m] += w * pow[r] * ys[i];
    }
  }
  for (let col = 0; col < m; col++) {
    let pivot = col;
    for (let r = col + 1; r < m; r++) if (Math.abs(A[r][col]) > Math.abs(A[pivot][col])) pivot = r;
    if (Math.abs(A[pivot][col]) < 1e-12) return null; // e.g. repeated flows, not enough distinct points
    [A[col], A[pivot]] = [A[pivot], A[col]];
    for (let r = col + 1; r < m; r++) {
      const f = A[r][col] / A[col][col];
      for (let c = col; c <= m; c++) A[r][c] -= f * A[col][c];
    }
  }
  const scaled = new Array(m).fill(0);
  for (let r = m - 1; r >= 0; r--) {
    let sum = A[r][m];
    for (let c = r + 1; c < m; c++) sum -= A[r][c] * scaled[c];
    scaled[r] = sum / A[r][r];
  }
  const coefficients = scaled.map((a, k) => a / Math.pow(scale, k));

  return { coefficients, ...fitStats(points, coefficients) };
}

/** How well a polynomial follows a set of points. */
export function fitStats(points: [number, number][], coefficients: number[]): Omit<FitResult, 'coefficients'> {
  const n = points.length;
  if (n === 0) return { rSquared: 1, maxError: 0, maxErrorAt: 0 };
  const mean = points.reduce((a, p) => a + p[1], 0) / n;
  let ssRes = 0, ssTot = 0, maxError = 0, maxErrorAt = points[0][0];
  for (const [x, y] of points) {
    const e = y - evalPoly(coefficients, x);
    ssRes += e * e;
    ssTot += (y - mean) * (y - mean);
    if (Math.abs(e) > maxError) { maxError = Math.abs(e); maxErrorAt = x; }
  }
  return { rSquared: ssTot > 0 ? 1 - ssRes / ssTot : 1, maxError, maxErrorAt };
}
