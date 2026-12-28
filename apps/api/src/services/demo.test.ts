import { describe, expect, it } from 'vitest';
import { tourSteps } from '@magnum-opus/shared';
import { DEMO_DUTIES, DEMO_QUOTE_NUMBER, chooseCandidate, chooseMotor } from './demo.js';
import { nextQuoteNumber } from './quotes.js';
import { areaOf } from './auth.js';

describe('sample data of the tour', () => {
  it('never uses up a real quote number', () => {
    expect(nextQuoteNumber(['Q-0004', DEMO_QUOTE_NUMBER])).toBe('Q-0005');
    expect(nextQuoteNumber([DEMO_QUOTE_NUMBER])).toBe('Q-0001');
  });
  it('has duty points with a tag, a service and sensible numbers', () => {
    expect(DEMO_DUTIES.length).toBeGreaterThan(1);
    for (const d of DEMO_DUTIES) {
      expect(d.tag).toBeTruthy();
      expect(d.service).toBeTruthy();
      expect(d.flow_m3h).toBeGreaterThan(0);
      expect(d.head_m).toBeGreaterThan(0);
      expect(d.quantity).toBeGreaterThanOrEqual(1);
    }
    expect(new Set(DEMO_DUTIES.map(d => d.tag)).size).toBe(DEMO_DUTIES.length);
  });
  it('takes the best ranked pump that reaches the head', () => {
    const short = { id: 'a', at_duty: { meets_head: false } };
    const good = { id: 'b', at_duty: { meets_head: true, npsh_margin_m: 2 } };
    const cavitates = { id: 'd', at_duty: { meets_head: true, npsh_margin_m: -1 } };
    const noCurves = { id: 'c', at_duty: null };
    expect(chooseCandidate([short, cavitates, good, noCurves] as never[])).toBe(good);
    const red = { id: 'e', at_duty: { meets_head: true, npsh_margin_m: 0.2 }, guardrails: [{ key: 'npsh', level: 'red' }] };
    expect(chooseCandidate([red, good] as never[])).toBe(good);
    expect(chooseCandidate([short, noCurves] as never[])).toBe(noCurves);
    expect(chooseCandidate([short] as never[])).toBeNull();
    expect(chooseCandidate([])).toBeNull();
  });
  it('sizes the motor with margin over the power at duty', () => {
    const motors = [{ id: '30', powerKw: 30, speedRpm: 1765 }, { id: '15', powerKw: 15, speedRpm: 1765 }, { id: '22', powerKw: 22, speedRpm: 1765 }, { id: '22-2P', powerKw: 22, speedRpm: 3530 }];
    expect(chooseMotor(motors, 14, 1750)?.id).toBe('22');
    expect(chooseMotor(motors, 13, 1750)?.id).toBe('15');
    expect(chooseMotor(motors, 14, 3560)?.id).toBe('22-2P');
    expect(chooseMotor([], 10, 1750)).toBeNull();
  });
  it('picks no motor rather than one that is too small or at another speed', () => {
    const motors = [{ id: '30', powerKw: 30, speedRpm: 1765 }];
    expect(chooseMotor(motors, 40, 1750)).toBeNull();
    expect(chooseMotor(motors, 10, 1180)).toBeNull();
  });
  it('is started and removed by people who may change projects', () => {
    expect(areaOf('POST', '/api/demo')).toBe('projects');
    expect(areaOf('DELETE', '/api/demo')).toBe('projects');
    expect(areaOf('GET', '/api/demo')).toBeNull();
  });
});

describe('tourSteps', () => {
  const demo = { project_id: 'P', configuration_id: 'C', quote_id: 'Q', share_token: 'T', duty: { flow_m3h: 120, head_m: 45, npsha_m: 8 } };

  it('walks from the project to the accepted quote and ends on the project list', () => {
    const steps = tourSteps(demo);
    expect(steps.map(s => s.key)).toEqual(['project', 'select', 'curve', 'materials', 'datasheet', 'bom', 'quote', 'customer-link', 'finish']);
    expect(steps.map(s => s.path)).toEqual([
      '/projects/P', '/projects/P/select', '/projects/P/configure/C', '/projects/P/configure/C?tab=materials',
      '/projects/P/configure/C/datasheet', '/projects/P/configure/C/bom', '/quotes/Q?rev=0', '/quotes/Q', '/',
    ]);
    expect(steps[1].search).toEqual(demo.duty);
    expect(steps[7].link?.href).toBe('/q/T?preview=1');
  });
  it('fits in about two minutes: short steps, each with a title and a few sentences', () => {
    const steps = tourSteps(demo);
    expect(steps.length).toBeLessThanOrEqual(10);
    for (const s of steps) {
      expect(s.title.length).toBeGreaterThan(5);
      expect(s.text.length).toBeGreaterThan(40);
      expect(s.text.length).toBeLessThan(320);
    }
  });
  it('leaves out the steps whose sample data is missing', () => {
    expect(tourSteps({ ...demo, quote_id: null, share_token: null }).map(s => s.key)).toEqual(['project', 'select', 'curve', 'materials', 'datasheet', 'bom', 'finish']);
    expect(tourSteps({ ...demo, configuration_id: null, duty: null }).map(s => s.key)).toEqual(['project', 'quote', 'customer-link', 'finish']);
    expect(tourSteps({ project_id: null, configuration_id: null, quote_id: null, share_token: null, duty: null }).map(s => s.key)).toEqual(['finish']);
    expect(tourSteps({ ...demo, share_token: null })[7].link).toBeUndefined();
  });
});
