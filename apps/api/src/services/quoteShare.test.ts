import { describe, expect, it } from 'vitest';
import { isToken, newToken, offerState, parseAcceptance, publicSnapshot, validUntil } from './quoteShare.js';
import { areaOf } from './auth.js';
import type { QuoteSnapshot } from './quotes.js';

const snapshot: QuoteSnapshot = {
  quote: { number: 'Q-0007', customer_name: 'Harbor Water', customer_ref: 'RFQ-12', validity_days: 30, lead_time: null, notes: 'Ex works' },
  project: { id: 'project-id', name: 'Harbor plant' },
  price_book: { name: 'List 2026 internal', currency: 'USD', is_sample: false },
  lines: [{
    configuration_id: 'config-id', model_id: 'model-id', model_revision: 3,
    tag: 'P-101', service: 'Transfer', model_code: 'MO-OH1', size: '3x2-8', hi_type_code: 'OH1',
    duty_flow_m3h: 100, duty_head_m: 50, impeller_trim_mm: 190, speed_rpm: 2950,
    motor: 'WEG, TEFC, frame 160M', motor_power_kw: 22, construction: 'S1 · Standard', hydraulic_code: 'A', seal_type: 'single_mechanical',
    quantity: 2, unit_price: 5000, extended: 10000, complete: true, unpriced: 0,
    price_lines: [{ layer: 'base', description: 'Pump 3x2-8', quantity: 1, unit_price: 4000, extended: 4000 }],
    lead_time_weeks: 8, lead_time_item: 'Casing',
  }],
  totals: { subtotal: 10000, discount_pct: 5, discount: 500, total: 9500, complete: true },
};

describe('publicSnapshot', () => {
  it('shows what the printed quotation says', () => {
    const p = publicSnapshot(snapshot, true);
    expect(p.quote.number).toBe('Q-0007');
    expect(p.project_name).toBe('Harbor plant');
    expect(p.lines[0]).toMatchObject({ tag: 'P-101', quantity: 2, unit_price: 5000, extended: 10000, lead_time_weeks: 8 });
    expect(p.totals?.total).toBe(9500);
    expect(p.currency).toBe('USD');
  });

  it('names the variable speed drive, and leaves it empty on a revision issued before drives', () => {
    expect(publicSnapshot(snapshot, true).lines[0].drive).toBeNull();
    const withDrive = { ...snapshot, lines: [{ ...snapshot.lines[0], drive: 'ABB ACS580, 45 A' }] };
    expect(publicSnapshot(withDrive, false).lines[0].drive).toBe('ABB ACS580, 45 A');
  });

  it('never carries the price build-up, internal ids, the price book name or cost', () => {
    const text = JSON.stringify(publicSnapshot(snapshot, true));
    for (const secret of ['price_lines', 'Pump 3x2-8', 'config-id', 'model-id', 'project-id', 'List 2026 internal', 'lead_time_item', 'Casing', 'cost', 'margin', 'model_revision', 'unpriced']) {
      expect(text).not.toContain(secret);
    }
  });

  it('leaves every amount out of a technical offer', () => {
    const p = publicSnapshot(snapshot, false);
    const text = JSON.stringify(p);
    for (const secret of ['5000', '10000', '9500', 'unit_price', 'extended', 'totals', 'discount', 'currency']) expect(text).not.toContain(secret);
    expect(p.lines[0].model_code).toBe('MO-OH1');
  });

  it('copes with a revision issued before lead times existed', () => {
    const old = { ...snapshot, lines: [{ ...snapshot.lines[0], lead_time_weeks: undefined }] };
    expect(publicSnapshot(old, true).lines[0].lead_time_weeks).toBeNull();
  });
});

describe('offerState', () => {
  const until = new Date('2026-06-30T00:00:00Z');
  const base = { status: 'issued', accepted: false, showPrices: true, complete: true, validUntil: until, now: new Date('2026-06-01T00:00:00Z') };

  it('lets a complete, priced, valid offer be accepted', () => {
    expect(offerState(base)).toEqual({ state: 'open', can_accept: true, reason: null });
  });
  it('accepts once only', () => {
    expect(offerState({ ...base, accepted: true, status: 'won' })).toMatchObject({ state: 'accepted', can_accept: false });
  });
  it('is closed once won or lost by hand', () => {
    expect(offerState({ ...base, status: 'won' }).state).toBe('closed');
    expect(offerState({ ...base, status: 'lost' }).can_accept).toBe(false);
  });
  it('does not take an order on a technical offer or an incomplete total', () => {
    expect(offerState({ ...base, showPrices: false }).state).toBe('technical');
    expect(offerState({ ...base, complete: false }).state).toBe('incomplete');
  });
  it('expires after the validity date', () => {
    expect(offerState({ ...base, now: new Date('2026-07-01T00:00:00Z') })).toMatchObject({ state: 'expired', can_accept: false });
    expect(offerState({ ...base, now: until }).can_accept).toBe(true);
  });
  it('gives a reason whenever it refuses', () => {
    expect(offerState({ ...base, status: 'lost' }).reason).toMatch(/closed/);
  });
});

describe('parseAcceptance', () => {
  it('needs a name and trims what is typed', () => {
    expect(parseAcceptance({ name: '  Ana Ruiz ', email: '', po_number: ' PO-77 ', note: null })).toEqual({ name: 'Ana Ruiz', email: null, po: 'PO-77', note: null });
    expect(() => parseAcceptance({})).toThrow(/name/);
    expect(() => parseAcceptance({ name: '   ' })).toThrow(/name/);
    expect(() => parseAcceptance(null)).toThrow(/name/);
  });
  it('refuses a wrong email, long text and things that are not text', () => {
    expect(() => parseAcceptance({ name: 'Ana', email: 'not-an-email' })).toThrow(/email/);
    expect(() => parseAcceptance({ name: 'Ana', po_number: 'x'.repeat(51) })).toThrow(/50/);
    expect(() => parseAcceptance({ name: { $ne: '' } })).toThrow();
  });
});

describe('customer link address', () => {
  it('makes long random tokens and recognises them', () => {
    const a = newToken();
    expect(isToken(a)).toBe(true);
    expect(newToken()).not.toBe(a);
    expect(isToken('short')).toBe(false);
    expect(isToken(undefined)).toBe(false);
    expect(isToken(`${a}/../x`)).toBe(false);
  });
  it('counts validity from the day of issue', () => {
    expect(validUntil(new Date('2026-06-01T00:00:00Z'), 30).toISOString()).toBe('2026-07-01T00:00:00.000Z');
  });
  it('needs no role to open or accept, and the projects role to manage', () => {
    expect(areaOf('POST', '/api/public/quotes/abc/accept')).toBeNull();
    expect(areaOf('PUT', '/api/quotes/1/share')).toBe('projects');
    expect(areaOf('DELETE', '/api/quotes/1/share')).toBe('projects');
  });
});
