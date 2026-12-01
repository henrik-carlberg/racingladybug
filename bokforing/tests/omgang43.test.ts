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
