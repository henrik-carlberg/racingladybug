import { describe, expect, it } from 'vitest';
import { breakEven, whatIf } from '@/lib/break-even';
import { expectedMinutes, lastWeek, missing, workdaysLeft } from '@/lib/time-reminders';
import { hrFigures } from '@/lib/hr-figures';
import { project } from '@/lib/multiyear';
import { autoDone } from '@/lib/employee-checklists';

describe('Nollpunktsanalys', () => {
  it('täckningsgrad, nollpunkt och säkerhetsmarginal', () => {
    const b = breakEven({ sales: 1000000, variable: 600000, fixed: 300000 });
    expect(b).toMatchObject({ ratio: 40, breakEven: 750000, breakEvenMonth: 62500, safety: 250000, safetyPct: 25, result: 100000 });
    expect(breakEven({ sales: 0, variable: 0, fixed: 1 }).breakEven).toBeNull();
    expect(whatIf({ sales: 1000000, variable: 600000, fixed: 300000 }, { pricePct: 10, volumePct: 0, fixedChange: 0 })).toMatchObject({ ratio: 45.5, result: 200000 });
  });
});

describe('Tidrapportering', () => {
  it('förra veckan, förväntad tid och saknad tid', () => {
    expect(lastWeek('2026-12-02')).toBe('2026-11-23');
    expect(workdaysLeft('2026-11-23', [{ from: '2026-11-24', to: '2026-11-25' }])).toBe(3);
    expect(expectedMinutes({ scheduledMinutes: 0, hoursPerWeek: 40, week: '2026-11-23', absence: [{ from: '2026-11-24', to: '2026-11-25' }] })).toBe(1440);
    expect(expectedMinutes({ scheduledMinutes: 1200, hoursPerWeek: 40, week: '2026-11-23', absence: [] })).toBe(1200);
    expect([missing(2400, 2380), missing(2400, 1800)]).toEqual([0, 600]);
  });
});

describe('Personalnyckeltal', () => {
  it('omsättning, sjukfrånvaro, anställningstid och kostnad', () => {
    const emps = [{ start: '2020-01-01', end: null, hoursPerWeek: 40 }, { start: '2022-01-01', end: '2026-06-30', hoursPerWeek: 40 }, { start: '2026-07-01', end: null, hoursPerWeek: 20 }];
    const f = hrFigures(emps, [{ from: '2026-03-02', to: '2026-03-06' }], 2026, '2026-12-31', 100000000, 400000000);
    expect(f).toMatchObject({ headcount: 2, leavers: 1, average: 2, fte: 1.8, turnover: 50, costShare: 25 });
    expect(f.sickPct).toBeCloseTo(1.1, 1);
    expect(f.tenure).toBeCloseTo(3.75, 0); // (7 år + ett halvt år) / 2
  });
});

describe('Flerårsplan', () => {
  it('resultat, avskrivningar på investeringar och kassaflöde', () => {
    const base = { revenue: 1000000000, goods: 400000000, personnel: 400000000, other: 100000000, depreciation: 10000000, employees: 10 };
    const y = { growth: 10, grossMargin: 60, employees: 10, monthlySalary: 3000000, otherGrowth: 0, investment: 50000000, depYears: 5 };
    const [r1, r2] = project(base, [y, { ...y, investment: 0 }]);
    expect(r1).toMatchObject({ revenue: 1100000000, goods: 440000000, personnel: 473112000, other: 100000000, depreciation: 20000000 });
    expect(r1.ebit).toBe(66888000); expect(r1.tax).toBe(13778928); expect(r1.cashFlow).toBe(66888000 - 13778928 + 20000000 - 50000000);
    expect(r2.revenue).toBe(1210000000); expect(r2.depreciation).toBe(20000000);
  });
});

describe('Nycklar i slutchecklistan', () => {
  it('nycklar kvar ger öppen punkt', () => {
    const f = { taxSet: true, bankSet: true, equipmentAssigned: 0, hasLogin: false };
    expect(autoDone('end', 'keys_return', { ...f, keysOut: 1 })).toBe(false);
    expect(autoDone('end', 'keys_return', f)).toBe(true);
  });
});
