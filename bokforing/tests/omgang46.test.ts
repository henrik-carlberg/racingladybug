import { describe, expect, it } from 'vitest';
import { goalsDueSoon, reviewStatus } from '@/lib/reviews';
import { autoDone, neededKinds } from '@/lib/employee-checklists';
import { cohorts, lifetimeValue, lostValuable, quarterOf } from '@/lib/cohorts';
import { light, monthValue, redTwice, trend } from '@/lib/kpi-targets';
import { priceTrends } from '@/lib/price-trends';

describe('Medarbetarsamtal', () => {
  it('ett samtal om året, nyanställda efter 90 dagar', () => {
    expect(reviewStatus({ lastHeld: '2026-03-01', planned: null, start: '2020-01-01', today: '2026-12-02' })).toBe('ok');
    expect(reviewStatus({ lastHeld: '2025-11-01', planned: null, start: '2020-01-01', today: '2026-12-02' })).toBe('overdue');
    expect(reviewStatus({ lastHeld: '2025-11-01', planned: '2026-12-20', start: '2020-01-01', today: '2026-12-02' })).toBe('due');
    expect(reviewStatus({ lastHeld: null, planned: '2026-11-30', start: '2026-01-01', today: '2026-12-02' })).toBe('overdue');
    expect(reviewStatus({ lastHeld: null, planned: null, start: '2026-11-01', today: '2026-12-02' })).toBe('ok');
  });
  it('mål som snart ska följas upp', () => {
    const g = [{ status: 'open', due_date: '2026-12-20' }, { status: 'open', due_date: '2027-06-01' }, { status: 'met', due_date: '2026-12-01' }, { status: 'open', due_date: null }];
    expect(goalsDueSoon(g, '2026-12-02')).toHaveLength(1);
  });
});

describe('Checklistor för start och slut', () => {
  it('automatiska punkter och vilka listor som behövs', () => {
    const f = { taxSet: true, bankSet: false, equipmentAssigned: 1, hasLogin: true };
    expect([autoDone('start', 'tax', f), autoDone('start', 'bank', f), autoDone('start', 'equipment', f), autoDone('start', 'contract', f)]).toEqual([true, false, true, null]);
    expect([autoDone('end', 'equipment_return', f), autoDone('end', 'access_removed', f)]).toEqual([false, false]);
    expect(neededKinds({ start: '2026-11-15', end: null }, '2026-12-02')).toEqual(['start']);
    expect(neededKinds({ start: '2020-01-01', end: '2026-12-31' }, '2026-12-02')).toEqual(['end']);
    expect(neededKinds({ start: '2020-01-01', end: null }, '2026-12-02')).toEqual([]);
  });
});

describe('Kundkohorter', () => {
  const s = [
    { customer: 1, date: '2026-01-10', net: 100000 }, { customer: 1, date: '2026-04-10', net: 100000 },
    { customer: 2, date: '2026-02-10', net: 50000 }, { customer: 3, date: '2026-04-20', net: 20000 },
  ];
  it('andel som köper igen per kvartal', () => {
    expect(quarterOf('2026-11-30')).toBe('2026-Q4');
    const c = cohorts(s, '2026-12-02');
    expect(c[0]).toEqual({ quarter: '2026-Q1', customers: 2, retention: [50, 0, null, null] });
    expect(c[1].quarter).toBe('2026-Q2');
  });
  it('livstidsvärde och tappade värdefulla kunder', () => {
    expect(lifetimeValue(s, 0.5)).toEqual({ customers: 3, avgRevenue: 90000, clv: 45000 });
    expect(lostValuable(s, '2026-12-02').map((x) => x.customer)).toEqual([1]);
  });
});

describe('Mål för nyckeltal', () => {
  it('trafikljus, trend och röd två månader i rad', () => {
    expect([light('gross', 42, 40), light('gross', 37, 40), light('gross', 30, 40), light('dso', 33, 30), light('dso', 40, 30), light('gross', null, 40)]).toEqual(['green', 'yellow', 'red', 'yellow', 'red', 'none']);
    expect(trend('dso', [40, 40, 40, 30, 30, 30])).toBe('better');
    expect(trend('revenue', [5, 5, 5, 4, 4, 4])).toBe('worse');
    expect(redTwice(['green', 'red', 'red'])).toBe(true);
    expect(redTwice(['red', 'yellow'])).toBe(false);
    const m = { month: '2026-11', sales: 1000000, goods: 600000, operating: 100000, receivables: 500000, sales12: 3650000, cash: 12345600 };
    expect([monthValue('revenue', m), monthValue('gross', m), monthValue('operating', m), monthValue('dso', m), monthValue('cash', m)]).toEqual([10000, 40, 10, 50, 123456]);
  });
});

describe('Prisutveckling hos leverantörer', () => {
  it('snittbelopp per faktura mot året före och inflationen', () => {
    const l = [
      { supplier: 1, account: 5010, date: '2025-02-01', amount: 1000000 }, { supplier: 1, account: 5010, date: '2025-08-01', amount: 1000000 },
      { supplier: 1, account: 5010, date: '2026-02-01', amount: 1100000 }, { supplier: 1, account: 5010, date: '2026-08-01', amount: 1100000 },
      { supplier: 2, account: 6212, date: '2025-03-01', amount: 50000 }, { supplier: 2, account: 6212, date: '2025-09-01', amount: 50000 },
      { supplier: 2, account: 6212, date: '2026-03-01', amount: 50500 }, { supplier: 2, account: 6212, date: '2026-09-01', amount: 50500 },
    ];
    const r = priceTrends(l, '2026-12-02', 2);
    expect(r[0]).toMatchObject({ supplier: 1, change: 10, aboveInflation: true, extra: 160000, invoices: 2 });
    expect(r[1]).toMatchObject({ supplier: 2, change: 1, aboveInflation: false, extra: 0 });
  });
});
