import { describe, expect, it } from 'vitest';
import {
  NO_CALIBRATION, applyCalibration, designCandidate, headPerStage, isDoubleSuctionType, applyEffectToCurve, applyShopModification, calibrate, designChecks, gulichEfficiency,
  gulichHydraulicEfficiency, impellerDims, meridionalSection, modificationEffect, naturalWrapDeg, npshRequired,
  outletAreaMm2, outletNormalAreaMm2, predictPerformance, rankSimilarDesigns, specificSpeed, stepanoffK3, throatCount,
  typicalHeadCoefficient, typicalOutletWidthRatio, vaneCenterline, voluteDims, voluteOutline, wiesnerSlip, worstStatus,
  type ImpellerDims, type Prediction, type VoluteDims,
} from '@magnum-opus/shared';

// A 6x4-13 end suction pump: 330 mm impeller, 6 vanes at 25°
const imp: ImpellerDims = {
  d2Mm: 330, b2Mm: 20, beta2Deg: 25, z: 6, t2Mm: 5.5, d1Mm: 145, dHubMm: 62, b1Mm: 42,
  beta1HubDeg: 32, beta1ShroudDeg: 22, t1Mm: 4, thetaWrapDeg: 140,
};
const vol: VoluteDims = { a3Mm2: 4200, b3Mm: 45, d3Mm: 352, voluteType: 'single', hasSplitter: false, hasDiffuserVanes: false, zD: null };
const predict = (i = imp, v = vol, n = 1750): Prediction => {
  const r = predictPerformance(i, v, n);
  if (!r.ok) throw new Error(r.missing.join(', '));
  return r.prediction;
};

describe('basic relations', () => {
  it('computes specific speed per impeller eye', () => {
    // 1750 rpm, 360 m³/h = 0.1 m³/s, 16 m: 1750·√0.1 / 8 = 69.2
    expect(specificSpeed(1750, 360, 16)).toBeCloseTo(69.18, 1);
    expect(specificSpeed(1750, 720, 16, true)).toBeCloseTo(69.18, 1);
  });
  it('computes the Wiesner slip factor', () => {
    // 1 − √sin 25° / 6^0.7 = 1 − 0.6501 / 3.5051
    expect(wiesnerSlip(25, 6)).toBeCloseTo(0.8145, 3);
    expect(wiesnerSlip(25, 8)).toBeGreaterThan(wiesnerSlip(25, 5));
  });
  it('computes the outlet areas', () => {
    // (π·330 − 6·5.5/sin 25°)·20 and (π·330·sin 25° − 6·5.5)·20
    expect(outletAreaMm2(imp)).toBeCloseTo(19173, -1);
    expect(outletNormalAreaMm2(imp)).toBeCloseTo(8103, -1);
  });
  it('follows the published correlations', () => {
    expect(typicalHeadCoefficient(20)).toBeCloseTo(1.037, 2);
    expect(typicalOutletWidthRatio(30)).toBeCloseTo(0.0887, 3);
    expect(stepanoffK3(1250)).toBeCloseTo(0.415, 3);
    expect(stepanoffK3(100)).toBe(0.52);
    expect(stepanoffK3(9000)).toBe(0.26);
  });
  it('gives higher efficiency to larger pumps and peaks at medium specific speed', () => {
    expect(gulichEfficiency(0.5, 40)).toBeGreaterThan(gulichEfficiency(0.02, 40));
    expect(gulichEfficiency(0.05, 40)).toBeGreaterThan(gulichEfficiency(0.05, 12));
    expect(gulichHydraulicEfficiency(0.05, 25)).toBeGreaterThan(gulichEfficiency(0.05, 25));
    expect(gulichEfficiency(0.0575, 22)).toBeGreaterThan(0.76);
    expect(gulichEfficiency(0.0575, 22)).toBeLessThan(0.85);
  });
  it('counts volute throats', () => {
    expect(throatCount({ voluteType: 'double', hasSplitter: false })).toBe(2);
    expect(throatCount({ voluteType: 'single', hasSplitter: true })).toBe(2);
    expect(throatCount({ voluteType: null, hasSplitter: false })).toBe(1);
  });
  it('reads dimensions from database records', () => {
    expect(impellerDims({ d2MaxMm: '330.00', z: 6, beta2Deg: '25.00', b2Mm: null }, 310)).toMatchObject({ d2Mm: 310, z: 6, beta2Deg: 25, b2Mm: null });
    expect(voluteDims({ a3Mm2: '4200.00', hasSplitter: true })).toMatchObject({ a3Mm2: 4200, hasSplitter: true, hasDiffuserVanes: false });
  });
});

describe('predictPerformance', () => {
  const p = predict();
  it('gives a plausible best efficiency point for a 6x4-13 at 1750 rpm', () => {
    expect(p.qBepM3h).toBeGreaterThan(170);
    expect(p.qBepM3h).toBeLessThan(240);
    expect(p.hBepM).toBeGreaterThan(42);
    expect(p.hBepM).toBeLessThan(58);
    expect(p.etaBepPct).toBeGreaterThan(74);
    expect(p.etaBepPct).toBeLessThan(86);
    expect(p.npshrBepM!).toBeGreaterThan(2);
    expect(p.npshrBepM!).toBeLessThan(5);
  });
  it('puts best efficiency where impeller and volute characteristics meet', () => {
    // Volute: Hth = u2·(Q/A3)·(rThroat/r2)/g, and H = ηh·Hth
    const rThroat = 352 / 2 + 4200 / 45 / 2;
    const hth = (p.u2 * (p.qBepM3h / 3600 / 0.0042) * (rThroat / 165)) / 9.80665;
    expect(p.hBepM).toBeCloseTo((p.etaHydraulicPct / 100) * hth, 6);
    // Impeller: Hth = u2·(σ·u2 − Q/(A2·tan β2))/g
    const hImp = (p.u2 * (p.slip * p.u2 - p.qBepM3h / 3600 / (outletAreaMm2(imp) * 1e-6 * Math.tan((25 * Math.PI) / 180)))) / 9.80665;
    expect(hImp).toBeCloseTo(hth, 6);
  });
  it('keeps power consistent with flow, head and efficiency', () => {
    expect(p.pBepKw).toBeCloseTo((998 * 9.80665 * (p.qBepM3h / 3600) * p.hBepM) / (p.etaBepPct / 100) / 1000, 6);
  });
  it('produces a curve that falls continuously from shutoff', () => {
    expect(p.curve[0].q).toBe(0);
    expect(p.curve[0].h).toBeCloseTo(p.hShutoffM, 9);
    for (let k = 1; k < p.curve.length; k++) expect(p.curve[k].h).toBeLessThanOrEqual(p.curve[k - 1].h + 1e-9);
    const bep = p.curve.find(c => Math.abs(c.q - p.qBepM3h) < 1e-6)!;
    expect(bep.h).toBeCloseTo(p.hBepM, 6);
    expect(bep.eta).toBeCloseTo(p.etaBepPct, 6);
    expect(Math.max(...p.curve.map(c => c.eta))).toBeCloseTo(p.etaBepPct, 6);
  });
  it('follows the affinity laws with speed', () => {
    const fast = predict(imp, vol, 3500);
    expect(fast.qBepM3h / p.qBepM3h).toBeCloseTo(2, 1);
    expect(fast.hBepM / p.hBepM).toBeCloseTo(4, 1);
  });
  it('moves best efficiency out when the throat is opened', () => {
    const open = predict(imp, { ...vol, a3Mm2: 4800 });
    expect(open.qBepM3h).toBeGreaterThan(p.qBepM3h);
    expect(open.hBepM).toBeLessThan(p.hBepM);
  });
  it('halves the flow per eye for double suction', () => {
    const r = predictPerformance(imp, vol, 1750, { doubleSuction: true });
    if (!r.ok) throw new Error('unexpected');
    expect(r.prediction.npshrBepM!).toBeLessThan(p.npshrBepM!);
    expect(r.prediction.nq).toBeLessThan(p.nq);
  });
  it('names what is missing and what it assumed', () => {
    expect(predictPerformance({ ...imp, b2Mm: null }, { ...vol, a3Mm2: null }, 1750)).toEqual({ ok: false, missing: ['outlet width b2', 'volute throat area A3'] });
    const bare = predict({ ...imp, t2Mm: null, d1Mm: null }, { ...vol, d3Mm: null, b3Mm: null });
    expect(bare.assumed).toHaveLength(3);
    expect(bare.npshrBepM).toBeNull();
  });
  it('estimates NPSH required from the inlet velocities', () => {
    // eye area π/4·(0.145² − 0.062²) = 0.013494 m²; at 200 m³/h c1m = 4.117 m/s, u1 = 13.286 m/s
    expect(npshRequired(imp, 200, 1750)).toBeCloseTo((1.1 * 4.117 ** 2 + 0.2 * (4.117 ** 2 + 13.286 ** 2)) / (2 * 9.80665), 2);
  });
});

describe('calibration', () => {
  const p = predict();
  it('is the geometric mean of tested over predicted', () => {
    const c = calibrate([
      { predicted: { qBepM3h: 100, hBepM: 50, etaBepPct: 80 }, tested: { qBepM3h: 110, hBepM: 55, etaBepPct: 82 } },
      { predicted: { qBepM3h: 100, hBepM: 50, etaBepPct: 80 }, tested: { qBepM3h: 90, hBepM: 55, etaBepPct: null } },
    ]);
    expect(c.n).toBe(2);
    expect(c.flow).toBeCloseTo(Math.sqrt(1.1 * 0.9), 9);
    expect(c.head).toBeCloseTo(1.1, 9);
    expect(c.efficiency).toBeCloseTo(1.025, 9);
    expect(c.npshr).toBe(1);
    expect(c.spreadPct).toBeCloseTo(10.55, 1);
  });
  it('returns the prediction untouched without tests', () => {
    expect(calibrate([])).toEqual(NO_CALIBRATION);
    expect(applyCalibration(p, NO_CALIBRATION)).toBe(p);
  });
  it('moves the prediction onto the test it was calibrated with', () => {
    const tested = { qBepM3h: 200, hBepM: 60, etaBepPct: 83, npshrBepM: 4 };
    const c = calibrate([{ predicted: p, tested }]);
    const cal = applyCalibration(p, c);
    expect(cal.qBepM3h).toBeCloseTo(200, 6);
    expect(cal.hBepM).toBeCloseTo(60, 6);
    expect(cal.etaBepPct).toBeCloseTo(83, 6);
    expect(cal.npshrBepM!).toBeCloseTo(4, 6);
    expect(cal.pBepKw).toBeCloseTo((998 * 9.80665 * (200 / 3600) * 60) / 0.83 / 1000, 6);
    expect(cal.nq).toBeCloseTo(specificSpeed(1750, 200, 60), 2);
    expect(cal.nss!).toBeCloseTo((1750 * Math.sqrt(200 / 3600)) / 4 ** 0.75, 6);
    expect(cal.curve[0].h).toBeCloseTo(p.hShutoffM * c.head, 6);
  });
});

describe('designChecks', () => {
  const p = predict();
  const duty = { speedRpm: 1750, qBepM3h: p.qBepM3h, hBepM: p.hBepM };
  const byKey = (list: ReturnType<typeof designChecks>) => Object.fromEntries(list.map(c => [c.key, c]));

  it('passes a conventional design at its own predicted duty', () => {
    const checks = designChecks(imp, vol, duty);
    expect(checks.filter(c => c.status === 'warning').map(c => c.key)).toEqual([]);
    expect(byKey(checks).psi.status).toBe('ok');
    expect(byKey(checks).gap_b.value).toBeCloseTo((100 * 22) / 330, 6);
    expect(byKey(checks).area_ratio.value).toBeCloseTo(outletNormalAreaMm2(imp) / 4200, 9);
  });
  it('flags a head that the diameter cannot plausibly produce', () => {
    const checks = byKey(designChecks(imp, vol, { ...duty, hBepM: p.hBepM * 1.4 }));
    expect(checks.psi.status).toBe('warning');
  });
  it('flags a tight cutwater, a mistyped angle and swapped inlet angles', () => {
    const checks = byKey(designChecks({ ...imp, beta2Deg: 52, beta1HubDeg: 18, beta1ShroudDeg: 28 }, { ...vol, d3Mm: 340 }, duty));
    expect(checks.gap_b.status).toBe('warning');
    expect(checks.beta2.status).toBe('warning');
    expect(checks.beta1_twist.status).toBe('advisory');
  });
  it('allows 3% clearance for a diffuser and checks its vane count', () => {
    const diffuser = { ...vol, d3Mm: 342, hasDiffuserVanes: true, zD: 9 };
    const checks = byKey(designChecks(imp, diffuser, duty));
    expect(checks.gap_b.status).toBe('ok');
    expect(checks.vane_pass.status).toBe('warning'); // 6 and 9 share a factor of 3
  });
  it('warns when an even vane count meets a double volute', () => {
    const double = { ...vol, voluteType: 'double' };
    expect(byKey(designChecks(imp, double, duty)).vane_pass.status).toBe('warning');
    expect(byKey(designChecks({ ...imp, z: 7 }, double, duty)).vane_pass.status).toBe('ok');
    expect(byKey(designChecks(imp, vol, duty)).vane_pass).toBeUndefined();
  });
  it('leaves out checks whose inputs are missing', () => {
    const checks = designChecks({ ...imp, d1Mm: null, b2Mm: null }, null, duty).map(c => c.key);
    expect(checks).toEqual(['nq', 'psi', 'u2', 'beta2', 'z']);
    expect(designChecks(imp, vol, { ...duty, qBepM3h: 0 })).toEqual([]);
  });
  it('reports the worst status', () => {
    expect(worstStatus(designChecks(imp, vol, duty))).not.toBe('warning');
    expect(worstStatus(designChecks(imp, { ...vol, d3Mm: 340 }, duty))).toBe('warning');
  });
});

describe('shop modifications', () => {
  const effect = (kind: Parameters<typeof modificationEffect>[3], amount: number) => {
    const r = modificationEffect(imp, vol, 1750, kind, amount);
    if (!r.ok) throw new Error(r.error);
    return r.effect;
  };
  it('underfiling raises head and flow by a few percent and leaves shutoff alone', () => {
    const e = effect('underfile', 2.5);
    expect(e.ratios.head).toBeGreaterThan(1.005);
    expect(e.ratios.head).toBeLessThan(1.06);
    expect(e.ratios.flow).toBeGreaterThan(1.005);
    expect(e.ratios.shutoff).toBeCloseTo(1, 2);
    expect(e.changes.map(c => c.field)).toEqual(['t2Mm', 'beta2Deg']);
    expect(e.changes[0]).toMatchObject({ before: 5.5, after: 3 });
  });
  it('enlarging the eye lowers NPSHr at the same flow and leaves the curve alone', () => {
    const e = effect('eye_enlarge', 10);
    expect(e.ratios.npshr!).toBeLessThan(1);
    expect(e.ratios.head).toBeCloseTo(1, 9);
    expect(e.ratios.flow).toBeCloseTo(1, 9);
  });
  it('chipping the cutwater moves best efficiency to a higher flow', () => {
    const e = effect('cutwater_chip', 8);
    expect(e.ratios.flow).toBeGreaterThan(1.01);
    expect(e.ratios.head).toBeLessThan(1);
    expect(e.changes.find(c => c.field === 'a3Mm2')!.after).toBeCloseTo(4200 + 8 * 45, 9);
    expect(e.changes.find(c => c.field === 'd3Mm')!.after).toBe(368);
  });
  it('opening the throat by a percentage does the same', () => {
    const e = effect('throat_open', 10);
    expect(e.changes[0].after).toBeCloseTo(4620, 9);
    expect(e.ratios.flow).toBeGreaterThan(1.03);
  });
  it('a trim lowers head about with the square of the diameter', () => {
    const e = effect('trim', 20);
    expect(e.ratios.head).toBeCloseTo((310 / 330) ** 2, 1);
    expect(e.ratios.flow).toBeLessThan(1);
    expect(e.ratios.power).toBeLessThan(e.ratios.head);
  });
  it('refuses what cannot be done', () => {
    expect(applyShopModification(imp, vol, 'underfile', 5)).toMatchObject({ ok: false });
    expect(applyShopModification(imp, vol, 'underfile', 0)).toMatchObject({ ok: false });
    expect(applyShopModification(imp, vol, 'trim', 150)).toMatchObject({ ok: false });
    expect(applyShopModification(imp, vol, 'eye_enlarge', 150)).toMatchObject({ ok: false });
    expect(applyShopModification({ ...imp, t2Mm: null }, vol, 'underfile', 1)).toMatchObject({ ok: false });
    expect(applyShopModification(imp, vol, 'throat_open', 60)).toMatchObject({ ok: false });
  });
  it('applies the effect to a measured curve', () => {
    const pts = [{ q: 0, h: 80, p: 18, eta: 0, npshr: 2 }, { q: 200, h: 65, p: 42, eta: 84, npshr: 4.5 }];
    const out = applyEffectToCurve(pts, 200, { flow: 1.05, head: 0.98, efficiency: 1, power: 1.03, shutoff: 1, npshr: 0.9 });
    expect(out[0]).toMatchObject({ q: 0, h: 80, p: 18, eta: 0 });
    expect(out[1].q).toBeCloseTo(210, 9);
    expect(out[1].h).toBeCloseTo(63.7, 9);
    expect(out[1].p).toBeCloseTo(42 * 1.05 * 0.98, 9);
    expect(out[1].npshr).toBeCloseTo(4.05, 9);
  });
});

describe('rankSimilarDesigns', () => {
  const designs = [
    { id: 'same-shape', speedRpm: 1750, qBepM3h: 200, hBepM: 60, d2Mm: 330 },
    { id: 'low-nq', speedRpm: 1750, qBepM3h: 60, hBepM: 90, d2Mm: 400 },
    { id: 'near', speedRpm: 1750, qBepM3h: 230, hBepM: 62, d2Mm: 335 },
    { id: 'no-data', speedRpm: 1750, qBepM3h: 0, hBepM: 0, d2Mm: 300 },
  ];
  it('ranks the design with the same specific speed first and sizes it', () => {
    // Target is the first design scaled by 1.25: flow ×1.953, head ×1.5625
    const out = rankSimilarDesigns(designs, { flowM3h: 200 * 1.25 ** 3, headM: 60 * 1.25 ** 2, speedRpm: 1750 });
    expect(out.map(m => m.candidate.id)).toEqual(['same-shape', 'near', 'low-nq']);
    expect(out[0].sizeFactor).toBeCloseTo(1.25, 6);
    expect(out[0].d2Mm).toBeCloseTo(412.5, 6);
    expect(out[0].flowPctOfTarget).toBeCloseTo(100, 6);
    expect(out[0].nqDeviationPct).toBeCloseTo(0, 6);
    expect(out[0].fit).toBe('scale');
    expect(out[2].fit).toBe('poor');
  });
  it('says when an existing casting covers the duty by trim', () => {
    const out = rankSimilarDesigns(designs, { flowM3h: 160, headM: 52, speedRpm: 1750 });
    expect(out[0].candidate.id).toBe('same-shape');
    expect(out[0].fit).toBe('as_is');
    expect(out[0].sizeFactor).toBeLessThan(1);
  });
  it('accounts for a different speed', () => {
    const out = rankSimilarDesigns([designs[0]], { flowM3h: 400, headM: 240, speedRpm: 3500 });
    expect(out[0].sizeFactor).toBeCloseTo(1, 6);
    expect(out[0].flowPctOfTarget).toBeCloseTo(100, 6);
  });
  it('needs a complete target', () => {
    expect(rankSimilarDesigns(designs, { flowM3h: 0, headM: 60, speedRpm: 1750 })).toEqual([]);
  });
});

describe('sketch outlines', () => {
  it('draws a vane from the eye to the tip with the recorded wrap', () => {
    const pts = vaneCenterline(72.5, 165, 22, 25, 140);
    expect(pts[0]).toEqual({ r: 72.5, theta: 0 });
    expect(pts[pts.length - 1].r).toBeCloseTo(165, 9);
    expect((pts[pts.length - 1].theta * 180) / Math.PI).toBeCloseTo(140, 6);
    for (let k = 1; k < pts.length; k++) expect(pts[k].theta).toBeGreaterThan(pts[k - 1].theta);
  });
  it('gives a logarithmic spiral for a constant angle', () => {
    // θ = ln(r2/r1) / tan β
    expect(naturalWrapDeg(50, 150, 25, 25)).toBeCloseTo((Math.log(3) / Math.tan((25 * Math.PI) / 180)) * (180 / Math.PI), 1);
    expect(vaneCenterline(100, 80, 20, 25)).toEqual([]);
  });
  it('draws the meridional section through the recorded dimensions', () => {
    const m = meridionalSection({ d2: 330, b2: 20, d1: 145, dHub: 62 })!;
    expect(m.hub[0]).toEqual({ x: 0, y: 31 });
    expect(m.shroud[0]).toEqual({ x: 0, y: 72.5 });
    const hubEnd = m.hub[m.hub.length - 1], shroudEnd = m.shroud[m.shroud.length - 1];
    expect(hubEnd.y).toBeCloseTo(165, 9);
    expect(shroudEnd.y).toBeCloseTo(165, 9);
    expect(hubEnd.x - shroudEnd.x).toBeCloseTo(20, 9); // outlet width b2
    expect(meridionalSection({ d2: 330, b2: 20, d1: 50, dHub: 62 })).toBeNull();
  });
  it('grows the volute passage to the throat area', () => {
    const v = voluteOutline({ d3: 352, a3: 4200, b3: 45, throats: 1 })!;
    expect(v.wall[0].r).toBeCloseTo(176, 9);
    expect(v.throatHeight).toBeCloseTo(4200 / 45, 9);
    expect(v.rThroatOuter).toBeCloseTo(176 + 4200 / 45, 9);
    expect(v.splitter).toBeNull();
    const d = voluteOutline({ d3: 375, a3: 8800, b3: 65, throats: 2 })!;
    expect(d.throatHeight).toBeCloseTo(8800 / 2 / 65, 9);
    expect(d.rThroatOuter).toBeCloseTo(187.5 + 8800 / 65, 6);
    expect(d.splitter![0]).toMatchObject({ r: 187.5 });
    expect(voluteOutline({ d3: 0, a3: 1, b3: 1, throats: 1 })).toBeNull();
  });
});

describe('catalog sizes as candidate designs', () => {
  const row = {
    sizeId: 's1', modelId: 'm1', modelCode: 'BB3-4x6-10', familyName: 'BB3', hiTypeCode: 'BB3', sizeDesignation: '4x6-10 5 stage',
    speedRpm: 3560, stages: 5, ratedFlowM3h: 180, ratedHeadM: 600, ratedEfficiency: 74, impellerDiameterMm: 260,
    scaled: false, impellers: 1, volutes: 1, tests: 2,
  };
  it('compares a multistage pump on one stage of head', () => {
    const c = designCandidate(row);
    expect(c).toMatchObject({ id: 's1', qBepM3h: 180, hBepM: 120, d2Mm: 260, stages: 5, doubleSuction: false, modelCode: 'BB3-4x6-10' });
    expect(headPerStage(600, 5)).toBe(120);
    expect(headPerStage(600, 0)).toBe(600);
  });
  it('counts both eyes of a double suction type', () => {
    expect(isDoubleSuctionType('BB1')).toBe(true);
    expect(isDoubleSuctionType('OH1')).toBe(false);
    expect(designCandidate({ ...row, hiTypeCode: 'BB1', stages: 1 }).doubleSuction).toBe(true);
  });
  it('finds the multistage size for a duty with the same stage head', () => {
    const [m] = rankSimilarDesigns([designCandidate(row)], { flowM3h: 180, headM: headPerStage(480, 4), speedRpm: 3560 });
    expect(m.fit).toBe('as_is');
    expect(m.sizeFactor).toBeCloseTo(1, 9);
    expect(m.flowPctOfTarget).toBeCloseTo(100, 9);
  });
});
