import { describe, expect, it } from 'vitest';
import { activeIn, invoiceLines, margin, utilization, workHours } from '@/lib/staffing';
import { indexed, noticeDeadline, periodizeLines, vatPct, yearLines, years } from '@/lib/land-lease';
import { costAccount, lotteryStatus, mustReport } from '@/lib/contests';
import { daysInStock, profit, purchaseLines, saleLines, saleVat } from '@/lib/car-dealer';
import { saleLines as careLines, suspicious, yearAdjustment } from '@/lib/healthcare';

const sum = (l: { amount: number }[]) => l.reduce((s, x) => s + x.amount, 0);

describe('personaluthyrning', () => {
  it('täckningsbidrag per uppdrag', () => { expect(margin({ rate: 75000, cost: 45000, hours: 100 })).toEqual({ revenue: 7500000, cost: 4500000, contribution: 3000000, pct: 40 }); });
  it('arbetstid och beläggning', () => { expect(workHours('2026-02')).toBe(160); expect(utilization(120, '2026-02')).toBe(75); });
  it('moms eller omvänd skattskyldighet', () => {
    const n = invoiceLines(1000000, false);
    expect(n.vat).toBe(250000); expect(sum(n.lines)).toBe(0); expect(n.lines).toContainEqual({ account: 3041, amount: -1000000 });
    const b = invoiceLines(1000000, true);
    expect(b.vat).toBe(0); expect(b.lines).toEqual([{ account: 1510, amount: 1000000 }, { account: 3231, amount: -1000000 }]);
  });
  it('aktiv månad', () => { expect(activeIn({ startOn: '2026-03-10', endOn: null }, '2026-02')).toBe(false); expect(activeIn({ startOn: '2026-03-10', endOn: '2026-05-01' }, '2026-05')).toBe(true); });
});

describe('arrende och jakträtt', () => {
  it('moms bara på jakträtt', () => { expect(vatPct('farm')).toBe(0); expect(vatPct('hunting')).toBe(25); });
  it('indexuppräkning till hela kronor', () => { expect(indexed(2000000, 400, 412.5)).toBe(2062500); expect(indexed(2000000, null, 410)).toBe(2000000); });
  it('uppsägning ett år före för jordbruksarrende, annars tre månader', () => { expect(noticeDeadline('farm', '2030-12-31')).toBe('2029-12-31'); expect(noticeDeadline('hunting', '2030-06-30')).toBe('2030-03-30'); expect(noticeDeadline('other', '2030-12-31')).toBe('2030-09-30'); expect(noticeDeadline('farm', '2032-02-29')).toBe('2031-02-28'); expect(noticeDeadline('hunting', '2030-02-15')).toBe('2029-11-15'); });
  it('bokföring av utarrenderad jakträtt och inarrende', () => {
    const j = yearLines({ direction: 'out', kind: 'hunting', net: 1000000, prepaid: false, bank: 1930 });
    expect(j.vat).toBe(250000); expect(j.lines).toContainEqual({ account: 3045, amount: -1000000 }); expect(sum(j.lines)).toBe(0);
    const f = yearLines({ direction: 'in', kind: 'farm', net: 500000, prepaid: true, bank: 1930 });
    expect(f.lines).toEqual([{ account: 1710, amount: 500000 }, { account: 1930, amount: -500000 }]);
  });
  it('periodisering av förskott', () => { expect(periodizeLines('out', 'farm', 100)).toEqual([{ account: 2970, amount: 100 }, { account: 3911, amount: -100 }]); });
  it('avtalsår', () => { expect(years('2026-04-01', '2028-03-31')).toEqual([2026, 2027, 2028]); });
});

describe('tävlingar och priser', () => {
  it('lotteribedömning', () => {
    expect(lotteryStatus({ skill: true, purchaseRequired: true })).toBe('contest');
    expect(lotteryStatus({ skill: false, purchaseRequired: false })).toBe('free_lottery');
    expect(lotteryStatus({ skill: false, purchaseRequired: true })).toBe('license');
  });
  it('redovisning av priser', () => {
    expect(mustReport({ employee: true, yearTotal: 100 })).toBe(true);
    expect(mustReport({ employee: false, yearTotal: 99999 })).toBe(false);
    expect(mustReport({ employee: false, yearTotal: 100000 })).toBe(true);
  });
  it('kostnadskonto', () => { expect(costAccount(true)).toBe(7690); expect(costAccount(false)).toBe(5900); });
});

describe('bilhandel', () => {
  it('inköp av VMB-bil utan moms, momsbil med moms', () => {
    expect(purchaseLines({ scheme: 'vmb', purchase: 10000000, purchaseVat: 0, bank: 1930 })).toEqual([{ account: 1461, amount: 10000000 }, { account: 1930, amount: -10000000 }]);
    expect(purchaseLines({ scheme: 'vat', purchase: 8000000, purchaseVat: 2000000, bank: 1930 })).toContainEqual({ account: 2641, amount: 2000000 });
  });
  it('moms på marginalen', () => {
    expect(saleVat({ scheme: 'vmb', price: 12500000, purchase: 10000000 })).toEqual({ vat: 500000, margin: 2500000, base: 2000000 });
    expect(saleVat({ scheme: 'vmb', price: 9000000, purchase: 10000000 }).vat).toBe(0);
    expect(saleVat({ scheme: 'vat', price: 12500000, purchase: 8000000 }).vat).toBe(2500000);
  });
  it('försäljning balanserar och ruta 07 får underlaget', () => {
    const r = saleLines({ scheme: 'vmb', price: 12500000, purchase: 10000000, bank: 1930 });
    expect(sum(r.lines)).toBe(0); expect(r.lines).toContainEqual({ account: 3213, amount: -2000000 }); expect(r.lines).toContainEqual({ account: 3214, amount: -10000000 });
    expect(sum(saleLines({ scheme: 'vat', price: 12500000, purchase: 8000000, bank: 1930 }).lines)).toBe(0);
    expect(sum(saleLines({ scheme: 'vmb', price: 9000000, purchase: 10000000, bank: 1930 }).lines)).toBe(0);
  });
  it('resultat och lagerdagar', () => { expect(profit({ price: 12500000, saleVat: 500000, purchase: 10000000, costs: 800000 })).toBe(1200000); expect(daysInStock('2026-01-01', '2026-04-01')).toBe(90); });
});

describe('vård och tandvård', () => {
  it('momsfri vård och estetik med moms', () => {
    expect(careLines({ category: 'dental', payer: 'region', amount: 100000, bank: 1930 }).lines).toContainEqual({ account: 3006, amount: -100000 });
    const a = careLines({ category: 'aesthetic', payer: 'patient', amount: 250000, bank: 1930 });
    expect(a.vat).toBe(50000); expect(sum(a.lines)).toBe(0);
  });
  it('varnar för estetiska namn som klassats som vård', () => { expect(suspicious('Botox panna', 'medical')).toBe(true); expect(suspicious('Botox panna', 'aesthetic')).toBe(false); expect(suspicious('Rotfyllning', 'dental')).toBe(false); });
  it('jämkning med avdragsandel avrundad uppåt', () => { expect(yearAdjustment({ taxable: 2510000, exempt: 7490000, commonVat: 1000000 })).toEqual({ share: 26, nonDeductible: 740000, deductible: 260000 }); });
});
