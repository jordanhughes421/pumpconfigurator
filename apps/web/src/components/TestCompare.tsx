import { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { evaluatePolynomial } from '@magnum-opus/shared';
import type { CurveSetWithData } from '../stores/catalogStore';
import { useUnits } from '../lib/units';
import { UnitInput } from './UnitInput';
import { fitPolynomial, evalPoly } from '../lib/polyfit';
import { GRADES, fitTest, hydraulicKw, judge, measure, parseTestRows, type TestPoint } from '../lib/testAcceptance';

const pctText = (f: number, digits = 1) => `${f >= 0 ? '+' : '−'}${Math.abs(f * 100).toFixed(digits)}%`;
const band = ([lo, hi]: [number, number]) => (lo === -hi ? `±${(hi * 100).toFixed(0)}%` : `${(lo * 100).toFixed(0)}% to +${(hi * 100).toFixed(0)}%`);

/**
 * Compare a factory test with the published curves of a curve set at a
 * guarantee point, with the ANSI/HI 14.6 acceptance grades. The test can be
 * saved as its own curve set so it stays with the pump size.
 */
export function TestCompare({ source, onSaveSet, onCancel }: {
  source: CurveSetWithData;
  onSaveSet: (data: any) => Promise<void>;
  onCancel: () => void;
}) {
  const u = useUnits();
  const poly = (type: string) => {
    const c = source.curves.find(x => x.curveType === type && x.representation === 'polynomial' && x.coefficients?.length);
    return c && c.validQMin != null && c.validQMax != null ? { c: c.coefficients!, lo: Number(c.validQMin), hi: Number(c.validQMax) } : null;
  };
  const pub = { hq: poly('HQ'), eq: poly('EQ'), pq: poly('PQ') };

  // Guarantee point: starts at the published best efficiency point.
  const bep = useMemo(() => {
    const src = pub.eq ?? pub.hq;
    if (!src) return null;
    if (!pub.eq) return (src.lo + src.hi) / 2;
    let best = src.lo, top = -Infinity;
    for (let i = 0; i <= 200; i++) {
      const q = src.lo + ((src.hi - src.lo) * i) / 200, e = evaluatePolynomial(src.c, q);
      if (e > top) { top = e; best = q; }
    }
    // A curve that peaks at the very start has no real best efficiency point; start mid-range.
    return best > src.lo + (src.hi - src.lo) * 0.05 ? best : (src.lo + src.hi) / 2;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);
  const [gq, setGq] = useState(bep != null ? String(Number(bep.toFixed(1))) : '');
  const [ghTyped, setGhTyped] = useState<string | null>(null);
  const [grade, setGrade] = useState('2B');
  const [also, setAlso] = useState<'efficiency' | 'power' | 'none'>('efficiency');
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const Q = Number(gq);
  const pubHead = pub.hq && Q > 0 ? evaluatePolynomial(pub.hq.c, Q) : null;
  const gh = ghTyped ?? (pubHead != null ? String(Number(pubHead.toFixed(2))) : '');
  const Hg = Number(gh);
  const pubEff = pub.eq && Q > 0 ? evaluatePolynomial(pub.eq.c, Q) : null;
  const pubPower = pub.pq && Q > 0 ? evaluatePolynomial(pub.pq.c, Q) : null;
  const guaranteeOk = Q > 0 && Hg > 0;

  // Test rows are typed in the units on screen.
  const points = useMemo<TestPoint[]>(() => parseTestRows(text).map(r => ({
    q: u.from(r.q, 'flow'), h: u.from(r.h, 'head'), p: r.p != null ? u.from(r.p, 'power') : null,
  })), [text, u]);
  const curves = useMemo(() => fitTest(points), [points]);
  const hasPower = !!curves?.power;

  const g = { q: Q, h: Hg, efficiency: also === 'efficiency' ? pubEff : null, power: also === 'power' ? pubPower : null };
  const m = curves && guaranteeOk ? measure(curves, g) : null;
  const chosen = GRADES.find(x => x.code === grade)!;
  const verdict = m ? judge(m, g, chosen) : null;
  const passing = m ? GRADES.filter(x => judge(m, g, x).pass).map(x => x.code) : [];

  const saveSet = async () => {
    if (!curves) return;
    setSaving(true);
    try {
      const round = (c: number[]) => c.map(v => Number(v.toPrecision(9)));
      const made: any[] = [{
        curve_type: 'HQ', representation: 'polynomial', coefficients: round(curves.head), y_unit: 'm',
        valid_q_min: Number(curves.qMin.toFixed(3)), valid_q_max: Number(curves.qMax.toFixed(3)),
        data_points: points.map(p => ({ Q: p.q, value: p.h })),
      }];
      const withP = points.filter(p => p.p != null);
      if (curves.power && withP.length >= 3) {
        const lo = Math.min(...withP.map(p => p.q)), hi = Math.max(...withP.map(p => p.q));
        made.push({
          curve_type: 'PQ', representation: 'polynomial', coefficients: round(curves.power), y_unit: 'kW',
          valid_q_min: Number(lo.toFixed(3)), valid_q_max: Number(hi.toFixed(3)),
          data_points: withP.map(p => ({ Q: p.q, value: p.p })),
        });
        const effPts = withP.filter(p => p.q > 0).map(p => [p.q, (hydraulicKw(p.q, p.h) / (p.p as number)) * 100] as [number, number]);
        const eff = effPts.length >= 3 ? fitPolynomial(effPts, Math.min(3, effPts.length - 1)) : null;
        if (eff) {
          made.push({
            curve_type: 'EQ', representation: 'polynomial', coefficients: round(eff.coefficients), y_unit: '%',
            valid_q_min: Number(Math.min(...effPts.map(p => p[0])).toFixed(3)), valid_q_max: Number(hi.toFixed(3)),
            data_points: effPts.map(p => ({ Q: p[0], value: Number(p[1].toFixed(3)) })),
          });
        }
      }
      await onSaveSet({
        speed_rpm: source.speedRpm, impeller_diameter_mm: Number(source.impellerDiameterMm),
        source: 'test', is_reference: false, curves: made,
      });
      setSaved(true);
    } finally { setSaving(false); }
  };

  if (!pub.hq) {
    return (
      <div className="p-3 border border-zinc-700 rounded-lg bg-zinc-900/60 text-xs text-zinc-400">
        This curve set needs a head curve before a test can be compared with it.{' '}
        <button onClick={onCancel} className="text-blue-400 hover:text-blue-300">Close</button>
      </div>
    );
  }

  const rows: { label: string; guaranteed: string; measured: string; dev: number | null; allowed: string; ok: boolean | null }[] = [
    {
      label: 'Head at the guaranteed flow', guaranteed: guaranteeOk ? u.fmt(Hg, 'head') : '--',
      measured: m?.headAtQ != null ? u.fmt(m.headAtQ, 'head') : '--',
      dev: verdict?.head?.dev ?? null, allowed: band(chosen.head), ok: verdict?.head?.ok ?? null,
    },
    {
      label: 'Flow at the guaranteed head', guaranteed: guaranteeOk ? u.fmt(Q, 'flow', 0) : '--',
      measured: m?.flowAtH != null ? u.fmt(m.flowAtH, 'flow', 0) : '--',
      dev: verdict?.flow?.dev ?? null, allowed: band(chosen.flow), ok: verdict?.flow?.ok ?? null,
    },
  ];
  if (also === 'efficiency') {
    rows.push({
      label: 'Efficiency', guaranteed: pubEff != null ? `${pubEff.toFixed(1)} %` : '--',
      measured: m?.efficiency != null ? `${m.efficiency.toFixed(1)} %` : '--',
      dev: verdict?.efficiency?.dev ?? null,
      allowed: chosen.efficiency === 0 ? 'no shortfall' : `${(chosen.efficiency * 100).toFixed(0)}% or better`, ok: verdict?.efficiency?.ok ?? null,
    });
  }
  if (also === 'power') {
    rows.push({
      label: 'Power', guaranteed: pubPower != null ? u.fmt(pubPower, 'power') : '--',
      measured: m?.power != null ? u.fmt(m.power, 'power') : '--',
      dev: verdict?.power?.dev ?? null, allowed: `up to +${(chosen.power * 100).toFixed(0)}%`, ok: verdict?.power?.ok ?? null,
    });
  }

  const inputCls = 'w-full px-3 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500';
  return (
    <div className="p-3 sm:p-4 border border-zinc-700 rounded-lg bg-zinc-900/60 space-y-3">
      <div>
        <h5 className="text-sm font-medium text-zinc-100">Check a factory test</h5>
        <p className="text-xs text-zinc-500 mt-0.5">
          Compares test readings with these published curves at the guarantee point, using the ANSI/HI 14.6 acceptance grades.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] gap-4">
        <div className="space-y-3 min-w-0">
          <div className="grid grid-cols-2 gap-2">
            <UnitInput label="Guaranteed flow" q="flow" value={gq} onChange={setGq} />
            <UnitInput label="Guaranteed head" q="head" value={gh} onChange={setGhTyped} />
            <label className="block">
              <span className="text-xs text-zinc-400 mb-1 block">Acceptance grade</span>
              <select value={grade} onChange={e => setGrade(e.target.value)} className={inputCls}>
                {GRADES.map(x => <option key={x.code} value={x.code}>{x.code}: {x.note}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="text-xs text-zinc-400 mb-1 block">Also guaranteed</span>
              <select value={also} onChange={e => setAlso(e.target.value as typeof also)} className={inputCls}>
                <option value="efficiency">Efficiency</option>
                <option value="power">Power</option>
                <option value="none">Flow and head only</option>
              </select>
            </label>
          </div>
          {ghTyped != null && pubHead != null && Math.abs(Number(ghTyped) - pubHead) > 0.005 && (
            <p className="text-xs text-zinc-500">
              The published curve gives {u.fmt(pubHead, 'head')} at this flow.{' '}
              <button type="button" onClick={() => setGhTyped(null)} className="text-blue-400 hover:text-blue-300">Use it</button>
            </p>
          )}
          <label className="block">
            <span className="text-xs text-zinc-400 mb-1 block">
              Test readings: flow ({u.label('flow')}), head ({u.label('head')}), then power ({u.label('power')}) if measured. Paste from a spreadsheet; header rows are ignored.
            </span>
            <textarea
              value={text} onChange={e => { setText(e.target.value); setSaved(false); }} rows={7} spellCheck={false}
              placeholder={'0\t72.4\t58\n150\t70.1\t78\n300\t66.0\t97\n450\t59.8\t112\n600\t51.2\t124'}
              className={`${inputCls} font-mono`}
            />
          </label>
          <p className="text-xs text-zinc-500">
            {points.length === 0 ? 'At least three readings at different flows are needed.'
              : !curves ? `${points.length} reading${points.length === 1 ? '' : 's'} found. At least three at different flows are needed.`
              : `${points.length} readings${hasPower ? ' with power' : ', no power column'}.`}
            {curves && also !== 'none' && !hasPower ? ' Efficiency and power cannot be checked without measured power.' : ''}
          </p>
        </div>

        <div className="space-y-3 min-w-0">
          <TestChart pub={pub.hq} points={points} test={curves ? { c: curves.head, lo: curves.qMin, hi: curves.qMax } : null}
            g={guaranteeOk ? { q: Q, h: Hg } : null} gradeBands={chosen} />

          {verdict && verdict.pass != null && (
            <div className={`rounded border px-3 py-2 text-sm ${verdict.pass ? 'border-green-800 bg-green-900/25 text-green-300' : 'border-red-800 bg-red-900/25 text-red-300'}`}>
              {verdict.pass ? `Passes grade ${grade}.` : `Does not pass grade ${grade}.`}
              <span className="block text-xs opacity-80 mt-0.5">
                {passing.length > 0 ? `Grades met: ${passing.join(', ')}.` : 'No acceptance grade is met.'}
                {' '}Flow and head pass when either one is inside its band.
              </span>
            </div>
          )}
          {curves && guaranteeOk && verdict?.hydraulicOk == null && (
            <p className="text-xs text-amber-400">The guarantee point is outside the tested flow range, so the test cannot be judged against it.</p>
          )}

          {m && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-zinc-500">
                    <th className="py-1 pr-2 font-normal" />
                    <th className="hidden sm:table-cell py-1 px-2 font-normal text-right">Guaranteed</th>
                    <th className="py-1 px-2 font-normal text-right">Test</th>
                    <th className="py-1 px-2 font-normal text-right">Difference</th>
                    <th className="py-1 pl-2 font-normal text-right">Allowed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800">
                  {rows.map(r => (
                    <tr key={r.label}>
                      <td className="py-1.5 pr-1 text-zinc-300">{r.label}</td>
                      <td className="hidden sm:table-cell py-1.5 px-2 text-right font-mono text-zinc-400 whitespace-nowrap">{r.guaranteed}</td>
                      <td className="py-1.5 px-2 text-right font-mono text-zinc-100 whitespace-nowrap">{r.measured}</td>
                      <td className={`py-1.5 px-2 text-right font-mono whitespace-nowrap ${r.ok == null ? 'text-zinc-500' : r.ok ? 'text-green-400' : 'text-amber-400'}`}>
                        {r.dev != null ? pctText(r.dev) : '--'}
                      </td>
                      <td className="py-1.5 pl-2 text-right text-zinc-500 sm:whitespace-nowrap">{r.allowed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button onClick={saveSet} disabled={!curves || saving || saved} className="px-4 py-1.5 bg-blue-600 text-white text-xs font-medium rounded hover:bg-blue-500 disabled:opacity-50">
          {saved ? 'Saved as a test curve set' : saving ? 'Saving...' : 'Save test as a curve set'}
        </button>
        <button onClick={onCancel} className="px-3 py-1.5 bg-zinc-800 text-zinc-300 text-xs rounded hover:bg-zinc-700">Close</button>
        <span className="text-xs text-zinc-500">Saving keeps the readings with this pump size, marked "test". The published curves are not changed.</span>
      </div>
    </div>
  );
}

/** Head against flow: published curve, test readings with their fitted curve, and the tolerance cross at the guarantee point. */
function TestChart({ pub, points, test, g, gradeBands }: {
  pub: { c: number[]; lo: number; hi: number };
  points: TestPoint[];
  test: { c: number[]; lo: number; hi: number } | null;
  g: { q: number; h: number } | null;
  gradeBands: { flow: [number, number]; head: [number, number] };
}) {
  const u = useUnits();
  // Drawn at the container's real width so the labels stay readable on a phone.
  const boxRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(560);
  useEffect(() => {
    if (!boxRef.current) return;
    const obs = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    obs.observe(boxRef.current);
    return () => obs.disconnect();
  }, []);
  const narrow = W < 420;
  const H = narrow ? 250 : 310, M = { top: 26, right: 14, bottom: 36, left: narrow ? 34 : 46 };
  const kq = u.factor('flow'), kh = u.factor('head');
  const sample = (s: { c: number[]; lo: number; hi: number }, f: (c: number[], q: number) => number) =>
    Array.from({ length: 81 }, (_, i) => { const q = s.lo + ((s.hi - s.lo) * i) / 80; return [q, f(s.c, q)] as [number, number]; });
  const pubPts = sample(pub, evaluatePolynomial);
  const testPts = test ? sample(test, evalPoly) : [];
  const qMax = Math.max(pub.hi, ...points.map(p => p.q), g ? g.q * 1.1 : 0);
  const hMax = Math.max(...pubPts.map(p => p[1]), ...points.map(p => p.h), g ? g.h * 1.1 : 0);
  const x = d3.scaleLinear().domain([0, qMax * kq * 1.04]).range([M.left, W - M.right]);
  const y = d3.scaleLinear().domain([0, hMax * kh * 1.1]).nice().range([H - M.bottom, M.top]);
  const line = d3.line<[number, number]>().x(p => x(p[0] * kq)).y(p => y(p[1] * kh));
  const red = '#f87171';
  return (
    <div className="border border-zinc-700/30 rounded bg-zinc-800/20 p-2">
      <div ref={boxRef}><svg width={W} height={H} className="block" role="img"
        aria-label="Head against flow: the published curve, the test readings and the tolerance band at the guarantee point.">
        {y.ticks(5).map(t => (
          <g key={`y${t}`}>
            <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} stroke="#27272a" />
            <text x={M.left - 6} y={y(t) + 3} textAnchor="end" fontSize="10" fill="#a1a1aa">{t}</text>
          </g>
        ))}
        {x.ticks(narrow ? 4 : 7).map(t => (
          <g key={`x${t}`}>
            <line x1={x(t)} x2={x(t)} y1={M.top} y2={H - M.bottom} stroke="#27272a" />
            <text x={x(t)} y={H - M.bottom + 14} textAnchor="middle" fontSize="10" fill="#a1a1aa">{t}</text>
          </g>
        ))}
        <line x1={M.left} x2={W - M.right} y1={H - M.bottom} y2={H - M.bottom} stroke="#3f3f46" />
        <line x1={M.left} x2={M.left} y1={M.top} y2={H - M.bottom} stroke="#3f3f46" />
        <text x={(M.left + W - M.right) / 2} y={H - 6} textAnchor="middle" fontSize="10" fill="#71717a">Flow ({u.label('flow')})</text>
        <text x={12} y={12} fontSize="10" fill="#60a5fa">Head ({u.label('head')})</text>

        <path d={line(pubPts) ?? ''} fill="none" stroke="#3b82f6" strokeWidth="2" />
        {testPts.length > 0 && <path d={line(testPts) ?? ''} fill="none" stroke="#f4f4f5" strokeWidth="1.5" strokeDasharray="5,3" />}
        {g && (
          <g>
            <line x1={M.left} y1={H - M.bottom} x2={x(g.q * kq * 1.08)} y2={y(g.h * kh * 1.08)} stroke="#52525b" strokeDasharray="2,3" />
            <line x1={x(g.q * kq)} x2={x(g.q * kq)} y1={y(g.h * kh * (1 + gradeBands.head[0]))} y2={y(g.h * kh * (1 + gradeBands.head[1]))} stroke={red} strokeWidth="3" />
            <line x1={x(g.q * kq * (1 + gradeBands.flow[0]))} x2={x(g.q * kq * (1 + gradeBands.flow[1]))} y1={y(g.h * kh)} y2={y(g.h * kh)} stroke={red} strokeWidth="3" />
            <circle cx={x(g.q * kq)} cy={y(g.h * kh)} r="2.5" fill="#09090b" stroke={red} strokeWidth="1.5" />
          </g>
        )}
        {points.map((p, i) => (
          <circle key={i} cx={x(p.q * kq)} cy={y(p.h * kh)} r="3.5" fill="#09090b" stroke="#f4f4f5" strokeWidth="1.5" />
        ))}
      </svg></div>
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 px-2 pt-1 text-[11px] text-zinc-400">
        <span className="flex items-center gap-1.5"><svg width="18" height="6" aria-hidden="true"><line x1="0" x2="18" y1="3" y2="3" stroke="#3b82f6" strokeWidth="2" /></svg>Published</span>
        <span className="flex items-center gap-1.5"><svg width="18" height="6" aria-hidden="true"><line x1="0" x2="18" y1="3" y2="3" stroke="#f4f4f5" strokeWidth="1.5" strokeDasharray="5,3" /></svg>Test</span>
        <span className="flex items-center gap-1.5"><svg width="12" height="12" aria-hidden="true"><line x1="6" x2="6" y1="0" y2="12" stroke={red} strokeWidth="3" /><line x1="0" x2="12" y1="6" y2="6" stroke={red} strokeWidth="3" /></svg>Allowed at the guarantee point</span>
      </div>
    </div>
  );
}
