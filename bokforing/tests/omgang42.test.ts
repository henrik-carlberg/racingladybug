import { describe, expect, it } from 'vitest';
import { compute, headroom, project, quarterEnds, status } from '@/lib/covenants';

describe('Lånevillkor och kovenanter', () => {
  it('nyckeltal ur saldon', () => {
    const bal = new Map([[1930, 20000000], [1220, 80000000], [2081, -5000000], [2099, -25000000], [2350, -60000000], [2440, -10000000]]);
    const res = new Map([[3001, -100000000], [5010, 70000000], [7832, 5000000], [8410, 2500000]]);
    expect(compute(bal, res)).toEqual({ equity_ratio: 30, net_debt_ebitda: 1.33, interest_cover: 10, min_cash: 20000000 });
    expect(compute(new Map(), new Map())).toEqual({ equity_ratio: null, net_debt_ebitda: null, interest_cover: null, min_cash: 0 });
  });
  it('marginal, status och trend', () => {
    expect(headroom('equity_ratio', 30, 25)).toBe(20);
    expect(headroom('net_debt_ebitda', 3, 2.5)).toBe(-20);
    expect(status('equity_ratio', 26, 25, null)).toBe('warning');
    expect(status('equity_ratio', 40, 25, 20)).toBe('warning');
    expect(status('equity_ratio', 40, 25, 35)).toBe('ok');
    expect(status('net_debt_ebitda', 3, 2.5, null)).toBe('breach');
    expect(status('interest_cover', null, 3, null)).toBe('unknown');
    expect(project([40, 35, 30, 25])).toBe(20);
    expect(project([null, 10])).toBe(10);
    expect(quarterEnds('2026-12-01')).toEqual(['2025-12-31', '2026-03-31', '2026-06-30', '2026-09-30']);
  });
});

import { costOf, monthly, salaries } from '@/lib/headcount';
describe('Personalplanering', () => {
  const r = { pension_pct: 4.5, vacation_pct: 12, fee_pct: 31.42 };
  it('kostnad för en månadslön', () => {
    expect(costOf(7000000, r)).toEqual({ salary: 7000000, vacation: 840000, fees: 2463328, pension: 315000, total: 10618328 });
  });
  it('plan med nyanställning, avgång och lönerevision', () => {
    const staff = [{ id: 1, name: 'A', salary: 4000000, end: null }, { id: 2, name: 'B', salary: 3000000, end: '2027-02-28' }];
    const plan = [{ id: 1, kind: 'raise' as const, employee_id: 1, title: '', amount: 200000, month: '2027-01' }, { id: 2, kind: 'hire' as const, employee_id: null, title: 'Säljare', amount: 3500000, month: '2027-02' }];
    const s = salaries(['2026-12', '2027-01', '2027-02', '2027-03'], staff, plan);
    expect(s.map((m) => m.headcount)).toEqual([2, 2, 3, 2]);
    expect(s.map((m) => m.salary)).toEqual([7000000, 7200000, 10700000, 7700000]);
    const m = monthly(['2026-12', '2027-01'], staff, plan, r);
    expect(m[0].delta).toBe(0); expect(m[1].delta).toBe(costOf(7200000, r).total - costOf(7000000, r).total);
    expect(salaries(['2027-01'], staff, [{ id: 3, kind: 'leave', employee_id: 2, title: '', amount: 0, month: '2027-01' }])[0].headcount).toBe(1);
  });
});

import { linesFor, nextDate, validate } from '@/lib/voucher-templates';
describe('Verifikationsmallar', () => {
  it('validering och rader', () => {
    expect(validate('fixed', [{ account: 5010, amount: 100 }, { account: 1930, amount: -100 }])).toBeNull();
    expect(validate('fixed', [{ account: 5010, amount: 100 }, { account: 1930, amount: -90 }])).toMatch(/lika stora/);
    expect(validate('percent', [{ account: 6212, amount: 80 }, { account: 2641, amount: 20 }, { account: 2440, amount: -100 }])).toBeNull();
    expect(linesFor('percent', [{ account: 6212, amount: 80 }, { account: 2641, amount: 20 }, { account: 2440, amount: -100 }], 100000)).toEqual([{ account: 6212, amount: 80000 }, { account: 2641, amount: 20000 }, { account: 2440, amount: -100000 }]);
    const r = linesFor('percent', [{ account: 1, amount: 33.33 }, { account: 2, amount: 66.67 }, { account: 3, amount: -100 }], 1001);
    expect(r.reduce((s, l) => s + l.amount, 0)).toBe(0);
  });
  it('nästa datum', () => {
    expect(nextDate('2026-01-31', 'monthly')).toBe('2026-02-28');
    expect(nextDate('2026-11-30', 'quarterly')).toBe('2027-02-28');
    expect(nextDate('2026-03-15', 'yearly')).toBe('2027-03-15');
    expect(nextDate('2026-03-15', 'none')).toBeNull();
  });
});

import { flagged, variance } from '@/lib/budget-followup';
describe('Budgetuppföljning', () => {
  it('avvikelse och tröskel', () => {
    expect(variance(3001, 1500000, 1000000)).toEqual({ diff: 500000, pct: 50, favorable: true });
    expect(variance(5010, 1000000, 100000).favorable).toBe(false);
    expect(flagged(5010, 1000000, 100000, 10, 100000)).toBe(true);
    expect(flagged(3001, 1050000, 1000000, 10, 10000)).toBe(false);
    expect(flagged(3001, 1500000, 1000000, 10, 1000000)).toBe(false);
    expect(flagged(6110, 200000, 0, 10, 100000)).toBe(true);
    expect(flagged(6110, 0, 0, 0, 0)).toBe(false);
  });
});

import { hhi, level, lossScenario, shares } from '@/lib/concentration';
describe('Kundkoncentration', () => {
  it('andelar, HHI och nivå', () => {
    const s = shares([{ id: 1, revenue: 3000 }, { id: 2, revenue: 6000 }, { id: 3, revenue: 1000 }, { id: 4, revenue: -500 }]);
    expect(s.total).toBe(10000);
    expect(s.rows.map((r) => [r.id, r.share, r.cumulative])).toEqual([[2, 60, 60], [1, 30, 90], [3, 10, 100]]);
    expect(hhi(s.rows.map((r) => r.share))).toBe(4600);
    expect(level(4600, 60)).toBe('high'); expect(level(1600, 14)).toBe('medium'); expect(level(800, 10)).toBe('low');
  });
  it('bortfallsscenario', () => {
    expect(lossScenario({ revenue: 1200000, marginPct: 40, vatPct: 25, result: 1000000, receivable: 50000 })).toEqual({ contribution: 480000, resultAfter: 520000, monthlyCash: 125000, receivable: 50000 });
  });
});
