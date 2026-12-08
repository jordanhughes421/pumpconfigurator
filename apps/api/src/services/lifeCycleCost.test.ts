import { describe, expect, it } from 'vitest';
import { DEFAULT_LCC_INPUTS, lifeCycleCost, parseLccInputs, presentValueFactor } from '@magnum-opus/shared';

describe('presentValueFactor', () => {
  it('is the number of years when nothing is discounted', () => {
    expect(presentValueFactor(15, 0)).toBeCloseTo(15, 9);
  });
  it('discounts later years', () => {
    // 1/1.05 + 1/1.05^2
    expect(presentValueFactor(2, 5)).toBeCloseTo(1.85941, 4);
  });
  it('cancels out when the cost grows as fast as the discount rate', () => {
    expect(presentValueFactor(10, 4, 4)).toBeCloseTo(10, 9);
  });
});

describe('lifeCycleCost', () => {
  const inputs = { ...DEFAULT_LCC_INPUTS, hoursPerYear: 8000, energyPrice: 0.1, years: 10, discountRatePct: 0, energyInflationPct: 0, installCost: 2000, maintenancePerYear: 500 };
  it('adds purchase, installation, energy and maintenance', () => {
    const r = lifeCycleCost({ shaftPowerKw: 45, motorEfficiencyPct: 90, purchasePrice: 20000, inputs });
    expect(r.inputPowerKw).toBeCloseTo(50, 9);
    expect(r.energyKwhPerYear).toBeCloseTo(400000, 6);
    expect(r.energyCostPerYear).toBeCloseTo(40000, 6);
    expect(r.energy).toBeCloseTo(400000, 4);
    expect(r.maintenance).toBeCloseTo(5000, 6);
    expect(r.total).toBeCloseTo(427000, 4);
    expect(r.energySharePct).toBeCloseTo(93.68, 1);
  });
  it('leaves an unknown purchase price out of the total and says so', () => {
    const r = lifeCycleCost({ shaftPowerKw: 45, motorEfficiencyPct: 90, purchasePrice: null, inputs });
    expect(r.purchase).toBeNull();
    expect(r.total).toBeCloseTo(407000, 4);
  });
  it('assumes a motor efficiency when none is known', () => {
    const r = lifeCycleCost({ shaftPowerKw: 93, motorEfficiencyPct: null, purchasePrice: null, inputs });
    expect(r.inputPowerKw).toBeCloseTo(100, 9);
  });
  it('values one more point of pump efficiency', () => {
    const r = lifeCycleCost({ shaftPowerKw: 45, motorEfficiencyPct: 90, pumpEfficiencyPct: 79, purchasePrice: null, inputs });
    expect(r.savingPerEfficiencyPoint).toBeCloseTo(400000 / 80, 4);
  });
});

describe('parseLccInputs', () => {
  it('fills in defaults', () => {
    expect(parseLccInputs({ years: 20 })).toEqual({ inputs: { ...DEFAULT_LCC_INPUTS, years: 20 } });
    expect(parseLccInputs(null)).toEqual({ inputs: DEFAULT_LCC_INPUTS });
  });
  it('rejects values out of range', () => {
    expect(parseLccInputs({ hoursPerYear: 9000 })).toHaveProperty('error');
    expect(parseLccInputs({ energyPrice: '0.1' })).toHaveProperty('error');
    expect(parseLccInputs([])).toHaveProperty('error');
  });
});
