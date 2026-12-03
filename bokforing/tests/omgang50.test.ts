import { describe, expect, it } from 'vitest';
import { findings, fullTime, groupStats, sexFromPnr } from '@/lib/pay-equity';
import { wellnessStatus } from '@/lib/wellness';
import { birthFromPnr, giftBenefit, upcomingOccasions } from '@/lib/staff-gifts';
import { monthShare, monthsBetween, schedule } from '@/lib/parental-pay';
import { repLines, splitRepresentation } from '@/lib/business-gifts';

describe('Lönekartläggning', () => {
  it('kön ur personnumret och heltidslön', () => {
    expect(sexFromPnr('198001011231')).toBe('M');
    expect(sexFromPnr('19811218-9846')).toBe('F');
    expect(sexFromPnr('123')).toBeNull();
    expect(fullTime(2000000, 20)).toBe(4000000);
  });
  it('skillnad inom grupp och kvinnodominerad grupp mot likvärdig grupp', () => {
    const a = groupStats([{ sex: 'F', salary: 3000000, hours: 40 }, { sex: 'F', salary: 3200000, hours: 40 }, { sex: 'M', salary: 3500000, hours: 40 }]);
    expect(a.avgWomen).toBe(3100000); expect(a.avgMen).toBe(3500000); expect(a.diffPct).toBe(11.4); expect(a.womenDominated).toBe(true);
    const b = groupStats([{ sex: 'M', salary: 3600000, hours: 40 }]);
    const f = findings([{ id: 1, name: 'Ekonomi', level: 4, stat: a }, { id: 2, name: 'Lager', level: 3, stat: b }], 5);
    expect(f.map((x) => x.kind)).toEqual(['gap', 'equivalent']);
    expect(findings([{ id: 1, name: 'Ekonomi', level: 2, stat: a }, { id: 2, name: 'Lager', level: 3, stat: b }], 15)).toEqual([]);
  });
});

describe('Friskvårdsbidrag', () => {
  it('nära taket, över bolagets tak och över Skatteverkets gräns', () => {
    expect(wellnessStatus(400000, 500000)).toMatchObject({ state: 'near', remaining: 100000, benefit: 0 });
    expect(wellnessStatus(350000, 300000)).toMatchObject({ state: 'policy', benefit: 0 });
    expect(wellnessStatus(520000, 500000)).toMatchObject({ state: 'over', benefit: 520000 });
    expect(wellnessStatus(100000, 500000).state).toBe('ok');
  });
});

describe('Personalgåvor', () => {
  it('gränser, en julgåva per år och jubileum högst vart 25:e år', () => {
    expect(giftBenefit({ kind: 'christmas', givenOn: '2026-12-10', amount: 50000 }, []).benefit).toBe(0);
    expect(giftBenefit({ kind: 'christmas', givenOn: '2026-12-10', amount: 60000 }, []).benefit).toBe(0);
    expect(giftBenefit({ kind: 'christmas', givenOn: '2026-12-10', amount: 60100 }, []).benefit).toBe(60100);
    expect(giftBenefit({ kind: 'christmas', givenOn: '2026-12-20', amount: 20000 }, [{ kind: 'christmas', givenOn: '2026-12-10', amount: 20000 }]).benefit).toBe(20000);
    expect(giftBenefit({ kind: 'jubilee', givenOn: '2026-05-01', amount: 150000 }, [{ kind: 'jubilee', givenOn: '2023-05-01', amount: 150000 }]).benefit).toBe(150000);
    expect(giftBenefit({ kind: 'jubilee', givenOn: '2026-05-01', amount: 150000 }, [{ kind: 'jubilee', givenOn: '2001-05-01', amount: 150000 }]).benefit).toBe(0);
    expect(giftBenefit({ kind: 'memorial', givenOn: '2026-05-01', amount: 1500000 }, []).benefit).toBe(0);
  });
  it('födelsedag ur personnummer och kommande jubileum', () => {
    expect(birthFromPnr('197701151234')).toBe('1977-01-15');
    expect(birthFromPnr('197701751234')).toBe('1977-01-15');
    const u = upcomingOccasions([{ id: 1, name: 'A', birth: '1977-01-15', start: '2006-12-20' }], '2026-12-01', '2027-03-01');
    expect(u.map((x) => [x.date, x.reason])).toEqual([['2026-12-20', '20 år i bolaget'], ['2027-01-15', 'Fyller 50 år']]);
  });
});

describe('Föräldralön', () => {
  it('andel av månaden och anställningstid', () => {
    expect(monthShare([{ from: '2026-03-01', to: '2026-03-31', extent: 100 }], '2026-03')).toBe(1);
    expect(monthShare([{ from: '2026-04-01', to: '2026-04-15', extent: 100 }], '2026-04')).toBe(0.5);
    expect(monthShare([{ from: '2026-04-01', to: '2026-04-30', extent: 50 }], '2026-04')).toBe(0.5);
    expect(monthsBetween('2025-03-15', '2026-03-14')).toBe(11);
    expect(monthsBetween('2025-03-15', '2026-03-15')).toBe(12);
  });
  it('utfyllnad per månad upp till taket och krav på anställningstid', () => {
    const rules = { percent: 10, maxMonths: 1.5, minEmploymentMonths: 12, salaryCap: null };
    const s = schedule([{ from: '2026-03-01', to: '2026-05-31', extent: 100 }], 3000000, '2024-01-01', rules);
    expect(s.rows.map((r) => [r.month, r.used, r.amount])).toEqual([['2026-03', 1, 300000], ['2026-04', 0.5, 150000], ['2026-05', 0, 0]]);
    expect(schedule([{ from: '2026-03-01', to: '2026-03-31', extent: 100 }], 3000000, '2025-06-01', rules).eligible).toBe(false);
    expect(schedule([{ from: '2026-03-01', to: '2026-03-31', extent: 100 }], 6000000, '2020-01-01', { ...rules, salaryCap: 4000000 }).rows[0].amount).toBe(400000);
  });
});

describe('Affärsgåvor och representation', () => {
  it('gåva inom och över 300 kr per mottagare', () => {
    expect(splitRepresentation('gift', 50000, 12500, 2)).toEqual({ deductible: 50000, vatDeductible: 12500, overLimit: false, nonDeductible: 0 });
    expect(splitRepresentation('gift', 40000, 10000, 1)).toEqual({ deductible: 0, vatDeductible: 0, overLimit: true, nonDeductible: 50000 });
  });
  it('måltid, evenemang och kontering', () => {
    const m = splitRepresentation('meal', 120000, 14400, 2);
    expect(m).toEqual({ deductible: 0, vatDeductible: 7200, overLimit: true, nonDeductible: 127200 });
    const e = splitRepresentation('event', 40000, 10000, 2);
    expect(e).toEqual({ deductible: 36000, vatDeductible: 9000, overLimit: true, nonDeductible: 5000 });
    const l = repLines(40000, 10000, e, 1930);
    expect(l.reduce((a, x) => a + x.amount, 0)).toBe(0);
    expect(l.find((x) => x.account === 6072)?.amount).toBe(5000);
  });
});
