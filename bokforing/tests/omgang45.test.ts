import { describe, expect, it } from 'vitest';
import { byMonth, group, nps, surveyText } from '@/lib/nps';
import { forecast, schedule } from '@/lib/depreciation-forecast';
import { duplicateIdeas, feeIdeas, growthIdeas, realised, seatIdeas } from '@/lib/savings';
import { gaps, levels, singles } from '@/lib/competence';

describe('Kundundersökning (NPS)', () => {
  it('NPS och grupper', () => {
    expect(nps([10, 9, 8, 7, 6, 0])).toBe(0);
    expect(nps([10, 10, 9, 8])).toBe(75);
    expect(nps([])).toBeNull();
    expect([group(9), group(7), group(6)]).toEqual(['promoter', 'passive', 'detractor']);
    expect(byMonth([{ month: '2026-11', score: 10 }, { month: '2026-12', score: 3 }, { month: '2026-11', score: 6 }])).toEqual([{ month: '2026-11', answers: 2, nps: 0 }, { month: '2026-12', answers: 1, nps: -100 }]);
    expect(surveyText({ company: 'A', customer: 'B', question: 'Q?', url: 'https://x/enkat/t' })).toContain('https://x/enkat/t');
  });
});

describe('Avskrivningsprognos', () => {
  it('linjär avskrivning och årsrader', () => {
    const s = schedule({ cost: 1200000, residual: 0, lifeMonths: 12, depStart: '2026-11-01', booked: 100000 }, '2026-12', 24);
    expect([...s.values()].reduce((a, v) => a + v, 0)).toBe(1100000);
    expect(s.get('2026-12')).toBe(100000); expect(s.has('2027-11')).toBe(false);
    const f = forecast([{ id: 1, name: 'A', cost: 1200000, residual: 0, lifeMonths: 12, depStart: '2027-01-01', booked: 0, account: 7832 }], [{ id: 2, name: 'P', amount: 600000, residual: 0, lifeYears: 1, start: '2027-07-01' }], '2027-01', 2);
    expect(f.rows[0]).toMatchObject({ year: 2027, existing: 1200000, planned: 300000, acquisitions: 600000 });
    expect(f.rows[1]).toMatchObject({ year: 2028, existing: 0, planned: 300000 });
  });
});

describe('Besparingsprogram', () => {
  it('förslag och faktisk besparing', () => {
    expect(growthIdeas([{ account: 5420, name: 'Programvara', now: 2000000, prev: 1000000 }, { account: 7010, name: 'Lön', now: 9e7, prev: 1e7 }, { account: 6110, name: 'Kontor', now: 1050000, prev: 1000000 }]).map((i) => i.account)).toEqual([5420]);
    expect(feeIdeas([{ account: 8422, now: 50000 }, { account: 5010, now: 1 }]).map((i) => i.potential)).toEqual([50000]);
    expect(seatIdeas([{ id: 1, name: 'CRM', account: 5420, yearly: 1200000, seats: 10, used: 6 }])[0].potential).toBe(480000);
    expect(duplicateIdeas([{ id: 1, name: 'A', account: 5420, yearly: 100, category: '5420' }, { id: 2, name: 'B', account: 5420, yearly: 300, category: '5420' }])[0].potential).toBe(100);
    expect(realised(1200000, 300000, 6)).toBe(600000); expect(realised(1, 1, 0)).toBeNull();
  });
});

describe('Kompetensmatris', () => {
  it('nivåer, luckor och ensamberoenden', () => {
    const lv = levels([{ employee: 1, competency: 10, level: 3, validUntil: null }, { employee: 2, competency: 10, level: 2, validUntil: '2026-01-01' }, { employee: 2, competency: 11, level: 2, validUntil: '2027-01-01' }], '2026-12-02');
    expect(lv.get('2:10')).toBeUndefined(); expect(lv.get('2:11')).toBe(2);
    expect(gaps({ employees: [{ id: 2, roles: [5] }], requirements: [{ role: 5, competency: 10, min: 2 }, { role: 5, competency: 11, min: 3 }], levels: lv })).toEqual([{ employee: 2, competency: 10, need: 2, has: 0 }, { employee: 2, competency: 11, need: 3, has: 2 }]);
    expect(singles({ competencies: [10, 11, 12], required: new Set([10, 11]), levels: lv, employees: [1, 2] }).map((s) => [s.competency, s.holders])).toEqual([[10, [1]], [11, [2]]]);
  });
});
