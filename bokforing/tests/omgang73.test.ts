import { describe, expect, it } from 'vitest';
import { OUTSIDE, boxOf } from '@/lib/vat-accounts';
import * as sn from '@/lib/joinery';
import * as rs from '@/lib/studio';
import * as ot from '@/lib/translation';
import * as pd from '@/lib/padel';
import * as cy from '@/lib/bike';
const sum = (l: { amount: number }[]) => l.reduce((s, x) => s + x.amount, 0);
const acc = (l: { account: number; amount: number }[], a: number) => l.filter((x) => x.account === a).reduce((s, x) => s + x.amount, 0);

describe('snickeri', () => {
  it('förskott, lager, timmar och leverans med avräkning', () => {
    const a = sn.advanceLines(500000, 1930); expect(a.vat).toBe(100000); expect(a.net).toBe(400000); expect(sum(a.lines)).toBe(0);
    const p = sn.purchaseLines(250000, 25, 1930); expect(p.net).toBe(200000); expect(acc(p.lines, 2641)).toBe(50000); expect(sum(p.lines)).toBe(0);
    expect(sum(sn.issueLines(80000))).toBe(0); expect(acc(sn.workLines(60000), 4050)).toBe(-60000);
    expect(sn.parseHours('7,5')).toBe(7.5); expect(sn.parseHours('0')).toBeNull(); expect(sn.hoursCost(7.5, 40000)).toBe(300000);
    const d = sn.deliveryLines({ price: 1000000, advance: 400000, cost: 380000 });
    expect(d.vat).toBe(150000); expect(d.invoice).toBe(750000); expect(d.margin).toBe(620000); expect(sum(d.lines)).toBe(0); expect(acc(d.lines, 3261)).toBe(-1000000);
    expect(() => sn.deliveryLines({ price: 100, advance: 200, cost: 0 })).toThrow(); expect(boxOf(3261)).toBe('05');
  });
});

describe('studio', () => {
  it('timmar, timpaket, sponsring och kostnader', () => {
    const s = rs.sessionLines(2.5, 80000, 1930); expect(s.net).toBe(200000); expect(s.vat).toBe(50000); expect(sum(s.lines)).toBe(0);
    const p = rs.prepaidLines(500000, 1930, rs.ACCOUNTS.packages); expect(p.net).toBe(400000); expect(sum(p.lines)).toBe(0);
    expect(rs.packageValue(400000, 10, 0, 3)).toBe(120000); expect(rs.packageValue(400000, 10, 3, 7)).toBe(280000); expect(rs.packageValue(100000, 3, 1, 1)).toBe(33334);
    expect(sum(rs.recognizeLines(1, rs.ACCOUNTS.sponsorDeferred, rs.ACCOUNTS.sponsor))).toBe(0);
    expect(rs.parseHours('1,5')).toBe(1.5); expect(rs.parseHours('1,3')).toBeNull(); expect(rs.costLines(11200, 12, 1930).net).toBe(10000); expect(boxOf(3263)).toBe('05');
  });
});

describe('översättning', () => {
  it('pris per ord, moms efter kundens land och marginal', () => {
    expect(ot.jobNet(10000, 120)).toBe(1200000);
    const se = ot.invoiceLines('se', 1000000); expect(se.vat).toBe(250000); expect(sum(se.lines)).toBe(0);
    const eu = ot.invoiceLines('eu', 1000000); expect(eu.vat).toBe(0); expect(acc(eu.lines, 3265)).toBe(-1000000);
    expect(boxOf(3265)).toBe('39'); expect(boxOf(3266)).toBe('40'); expect(boxOf(3264)).toBe('05');
    expect(ot.freelanceLines(500000, 25, 1930).net).toBe(400000); expect(ot.freelanceLines(500000, 0, 1930).vat).toBe(0);
    expect(ot.parsePair('SV - EN')).toBe('sv-en'); expect(ot.parsePair('sv→de')).toBe('sv-de'); expect(ot.parsePair('sv-sv')).toBeNull(); expect(ot.parsePair('svenska')).toBeNull();
    expect(ot.marginPct(1000000, 400000)).toBe(60); expect(ot.foreignVatNo('de 123456789')).toBe('DE123456789');
  });
});

describe('padel', () => {
  it('banhyra 6 %, dagskassa, medlemskap och klippkort', () => {
    const b = pd.bookingLines(42400, 1930); expect(b.vat).toBe(2400); expect(sum(b.lines)).toBe(0);
    const d = pd.dayLines({ course: 10600, shop: 12500, cafe: 11200, bank: 1930 }); expect(d.vat).toBe(600 + 2500 + 1200); expect(sum(d.lines)).toBe(0);
    expect(pd.earnedThrough(120000, '2026-01', 12, '2026-03')).toBe(30000); expect(pd.earnedThrough(120000, '2026-01', 12, '2025-12')).toBe(0); expect(pd.earnedThrough(100000, '2026-01', 3, '2027-01')).toBe(100000);
    expect(pd.clipValue(100000, 3, 0)).toBe(33333); expect(pd.clipValue(100000, 3, 2)).toBe(33333);
    expect(Array.from({ length: 100 }, (_, i) => pd.clipValue(150, 100, i)).every((v) => v >= 0)).toBe(true); expect(Array.from({ length: 100 }, (_, i) => pd.clipValue(150, 100, i)).reduce((a, b) => a + b, 0)).toBe(150);
    expect(pd.utilisation(30, 70, 30)).toBe(10); expect(pd.parseSlot('7:00')).toBeNull(); expect(pd.parseSlot('07.30')).toBe('07:30'); expect(pd.daysInMonth('2026-02')).toBe(28);
    expect(boxOf(3267)).toBe('05'); expect(boxOf(3270)).toBe('05');
  });
});

describe('cykel', () => {
  it('reparation 6 %, uthyrning med deposition och avskrivning', () => {
    const r = cy.repairLines(10600, 1930); expect(r.vat).toBe(600); expect(sum(r.lines)).toBe(0); expect(cy.saleLines(12500, 1930).vat).toBe(2500);
    const u = cy.rentLines(50000, 100000, 1930); expect(u.vat).toBe(10000); expect(acc(u.lines, 2846)).toBe(-100000); expect(sum(u.lines)).toBe(0);
    const b = cy.returnLines(100000, 30000, 1930); expect(b.refund).toBe(70000); expect(acc(b.lines, 3274)).toBe(-30000); expect(sum(b.lines)).toBe(0); expect(() => cy.returnLines(100, 200, 1930)).toThrow();
    expect(cy.depreciatedThrough(360000, '2026-01-15', '2026-02')).toBe(20000); expect(cy.depreciatedThrough(360000, '2026-01-15', '2029-12')).toBe(360000);
    expect(boxOf(3274)).toBeNull(); expect(OUTSIDE[3274]).toMatch(/Skade/); expect(boxOf(3271)).toBe('05');
  });
});
