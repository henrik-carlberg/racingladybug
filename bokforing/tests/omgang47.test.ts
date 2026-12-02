import { describe, expect, it } from 'vitest';
import { dailyRest, overtime, toMin, weeklyRest } from '@/lib/working-time';
import { signals, spells } from '@/lib/sickness';
import { awayPerWeek, longestSummerRun, summerWeeks } from '@/lib/vacation-planning';
import { parseStatement, reconcile } from '@/lib/supplier-statement';

const iv = (a: string, b: string) => ({ start: toMin(a), end: toMin(b) });

describe('Arbetstid', () => {
  it('dygnsvila under 11 timmar mellan två dagar', () => {
    const r = dailyRest([iv('2026-11-02T14:00', '2026-11-02T23:00'), iv('2026-11-03T06:00', '2026-11-03T14:00'), iv('2026-11-03T15:00', '2026-11-03T17:00')]);
    expect(r).toEqual([{ date: '2026-11-03', restHours: 7 }]);
  });
  it('veckovila under 36 timmar', () => {
    const all = ['02', '03', '04', '05', '06', '07', '08'].map((d) => iv(`2026-11-${d}T08:00`, `2026-11-${d}T17:00`));
    expect(weeklyRest(all)).toEqual([{ week: '2026-11-02', longestRestHours: 15 }]);
    expect(weeklyRest(all.slice(0, 5))).toEqual([]);
  });
  it('övertid per vecka, fyra veckor och år', () => {
    const week = (mon: string, h: number) => ['0', '1', '2', '3', '4'].map((i) => { const d = new Date(Date.parse(mon + 'T00:00:00Z') + Number(i) * 864e5).toISOString().slice(0, 10); return iv(`${d}T07:00`, `${d}T${String(7 + h).padStart(2, '0')}:00`); });
    const o = overtime([...week('2026-11-02', 11), ...week('2026-11-09', 11), ...week('2026-11-16', 10)], 40, 2026);
    expect(o).toMatchObject({ yearHours: 40, max4wHours: 40, over4w: false, overYear: false });
    expect(overtime([...week('2026-11-02', 12), ...week('2026-11-09', 12), ...week('2026-11-16', 11)], 40, 2026).over4w).toBe(true);
  });
});

describe('Sjukfrånvaro', () => {
  it('sjukperioder slås ihop och signaler', () => {
    expect(spells([{ from: '2026-01-01', to: '2026-01-03' }, { from: '2026-01-06', to: '2026-01-07' }])).toHaveLength(1);
    const six = ['01', '02', '03', '04', '05', '06'].map((m) => ({ from: `2026-${m}-10`, to: `2026-${m}-11` }));
    expect(signals(six, '2026-12-02')).toMatchObject({ occasions: 6, repeated: true, long: false });
    const long = signals([{ from: '2026-10-20', to: '2026-12-31' }], '2026-12-02');
    expect(long).toMatchObject({ occasions: 1, currentDays: 44, long: true, planDue: '2026-11-18' });
  });
});

describe('Semesterplanering', () => {
  it('veckor, lediga per vecka och fyra veckor i följd', () => {
    const w = summerWeeks(2027);
    expect(w[0]).toBe('2027-05-31'); expect(w[w.length - 1]).toBe('2027-08-30');
    const leaves = [{ employee: 1, from: '2027-07-05', to: '2027-07-30', status: 'approved' as const }, { employee: 2, from: '2027-07-12', to: '2027-07-23', status: 'requested' as const }];
    const a = awayPerWeek(leaves, w);
    expect(a.find((x) => x.week === '2027-07-12')!.employees).toEqual([1, 2]);
    expect(longestSummerRun(leaves.filter((l) => l.employee === 1), 2027)).toBe(20);
    expect(longestSummerRun(leaves.filter((l) => l.employee === 2), 2027)).toBe(10);
  });
});

describe('Saldobesked', () => {
  it('tolkar rader och stämmer av', () => {
    const rows = parseStatement('Fakturanr;Belopp\n1001;12 500,00\n1002\t3 000\nF-9  450,00 kr\n');
    expect(rows).toEqual([{ number: '1001', amount: 1250000 }, { number: '1002', amount: 300000 }, { number: 'F-9', amount: 45000 }]);
    const r = reconcile(rows, [{ id: 1, number: '1001', open: 1250000 }, { id: 2, number: '1002', open: 250000 }, { id: 3, number: '77', open: 10000 }]);
    expect(r.matched).toHaveLength(1); expect(r.diff).toEqual([{ number: '1002', theirs: 300000, ours: 250000 }]);
    expect(r.missingHere.map((x) => x.number)).toEqual(['F-9']); expect(r.missingThere.map((x) => x.number)).toEqual(['77']); expect(r.ok).toBe(false);
  });
});
