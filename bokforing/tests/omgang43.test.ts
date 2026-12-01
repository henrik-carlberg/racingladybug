import { describe, expect, it } from 'vitest';
import { forecast, topUp } from '@/lib/tax-forecast';

describe('Skatteprognos och fyllnadsinbetalning', () => {
  it('helårsresultat med budget, uppräkning och periodiseringsfond', () => {
    expect(forecast({ ytd: 60000000, remainingBudget: 40000000, monthsElapsed: 9, monthsTotal: 12, nonDeductible: 0, pfondPct: 0 })).toMatchObject({ profit: 100000000, tax: 20600000, method: 'budget' });
    expect(forecast({ ytd: 60000000, remainingBudget: null, monthsElapsed: 6, monthsTotal: 12, nonDeductible: 1000000, pfondPct: 25 })).toMatchObject({ rest: 60000000, profit: 120000000, fund: 30250000, taxable: 90750000, tax: 18694500 });
    expect(forecast({ ytd: -1000, remainingBudget: 0, monthsElapsed: 12, monthsTotal: 12, nonDeductible: 0, pfondPct: 0 }).tax).toBe(0);
  });
  it('plan för fyllnadsinbetalning', () => {
    const p = topUp({ tax: 20600000, paid: 12000000, fyEnd: '2026-12-31', lowRatePct: 3.75 });
    expect(p.diff).toBe(8600000);
    expect(p.payments).toEqual([{ date: '2027-02-12', amount: 5600000 }, { date: '2027-05-03', amount: 3000000 }]);
    expect(p.avoided).toBeGreaterThan(0);
    expect(topUp({ tax: 2000000, paid: 0, fyEnd: '2026-06-30', lowRatePct: 3.75 }).payments).toEqual([{ date: '2026-11-03', amount: 2000000 }]);
    expect(topUp({ tax: 100, paid: 200, fyEnd: '2026-12-31', lowRatePct: 3 }).payments).toEqual([]);
  });
});

import { metrics, release } from '@/lib/working-capital';
describe('Rörelsekapital', () => {
  const p = { month: '2026-11', receivables: 12500000, inventory: 2000000, payables: 5000000, revenue12: 10000000, cogs12: 4000000, purchases12: 4000000 };
  it('dagar och kassacykel', () => {
    expect(metrics(p)).toMatchObject({ dso: 365, dio: 182.5, dpo: 365, ccc: 182.5, tied: 9500000 });
    expect(metrics({ ...p, revenue12: 0, cogs12: 0, purchases12: 0 })).toMatchObject({ dso: null, dio: null, dpo: null, ccc: null });
  });
  it('frigjort kapital', () => {
    expect(release(p, { dso: 73, dio: 0, dpo: 0 })).toEqual({ dso: 2500000, dio: 0, dpo: 0, total: 2500000 });
    expect(release(p, { dso: 0, dio: 73, dpo: 73 }).total).toBe(800000 + 1000000);
  });
});

import { due, interestFor, isConsumer } from '@/lib/late-interest';
describe('Dröjsmålsränta', () => {
  it('ränta från förfallodagen eller förra debiteringen', () => {
    expect(interestFor(1250000, 10, '2026-10-01', '2026-11-10')).toBe(13699);
    expect(due({ total: 1250000, dueDate: '2026-10-01', paidDate: '2026-10-21', today: '2026-12-01', chargedTo: null, ratePct: 10 })).toMatchObject({ days: 20, amount: 6849 });
    expect(due({ total: 1250000, dueDate: '2026-10-01', paidDate: null, today: '2026-12-01', chargedTo: '2026-11-01', ratePct: 10 })).toMatchObject({ from: '2026-11-01', days: 30 });
    expect(due({ total: 100, dueDate: '2026-10-01', paidDate: null, today: '2026-11-01', chargedTo: '2026-11-01', ratePct: 10 }).amount).toBe(0);
  });
  it('privatperson eller företag', () => {
    expect(isConsumer('', '')).toBe(true);
    expect(isConsumer('19800101-1231', '')).toBe(true);
    expect(isConsumer('556677-8899', '')).toBe(false);
    expect(isConsumer('', 'DE123456789')).toBe(false);
  });
});

import { agmDates, checklist } from '@/lib/agm';
describe('Årsstämma', () => {
  it('frister', () => {
    expect(agmDates('2026-12-31', null)).toMatchObject({ agmBy: '2027-06-30', fileLatest: '2027-07-31', noticeFrom: null });
    expect(agmDates('2026-12-31', '2027-05-15')).toMatchObject({ noticeFrom: '2027-04-03', noticeTo: '2027-04-17', fileBy: '2027-06-15' });
    expect(agmDates('2026-12-31', '2027-07-20').fileBy).toBe('2027-07-31');
  });
  it('checklista', () => {
    const s = checklist({ fyEnd: '2026-12-31', today: '2027-07-05', meeting: null, noticeSent: null, dividendProposed: false, dividendBooked: false, filed: null });
    expect(s.map((x) => [x.key, x.status])).toEqual([['meeting', 'late'], ['filed', 'todo']]);
    const t = checklist({ fyEnd: '2026-12-31', today: '2027-05-20', meeting: { date: '2027-05-15', status: 'sent' }, noticeSent: '2027-05-10', dividendProposed: false, dividendBooked: true, filed: null });
    expect(t.find((x) => x.key === 'notice')!.status).toBe('warn');
    expect(t.find((x) => x.key === 'held')!.status).toBe('done');
  });
});

import { effective, exceeds } from '@/lib/attest-limits';
describe('Attestordning', () => {
  const limits = [{ user_id: 1, kind: 'supplier_invoice' as const, max_amount: 500000 }, { user_id: 2, kind: 'supplier_invoice' as const, max_amount: null }];
  const base = { limits, delegations: [], kind: 'supplier_invoice' as const, today: '2026-12-01' };
  it('egen gräns, ägare och ingen rätt', () => {
    expect(effective({ ...base, userId: 1, owner: false })).toMatchObject({ configured: true, limit: 500000 });
    expect(effective({ ...base, userId: 3, owner: true })).toMatchObject({ limit: null });
    expect(effective({ ...base, userId: 3, owner: false })).toMatchObject({ limit: 0 });
    expect(effective({ ...base, userId: 3, owner: false, kind: 'payment' })).toMatchObject({ configured: false, limit: null });
    expect(exceeds(500000, 500001)).toBe(true); expect(exceeds(null, 1e12)).toBe(false);
  });
  it('ersättare under frånvaro', () => {
    const delegations = [{ from_user: 2, to_user: 1, from_date: '2026-11-25', to_date: '2026-12-05' }];
    expect(effective({ ...base, delegations, userId: 1, owner: false })).toMatchObject({ limit: null, via: 2 });
    expect(effective({ ...base, delegations, userId: 1, owner: false, today: '2026-12-06' })).toMatchObject({ limit: 500000, via: null });
  });
});
