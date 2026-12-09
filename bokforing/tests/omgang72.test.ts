import { describe, expect, it } from 'vitest';
import { OUTSIDE, boxOf } from '@/lib/vat-accounts';
import * as fs from '@/lib/fuel';
import * as mu from '@/lib/music';
import * as fp from '@/lib/film';
import * as ex from '@/lib/experience';
import * as kn from '@/lib/kennel';
const sum = (l: { amount: number }[]) => l.reduce((s, x) => s + x.amount, 0);
const acc = (l: { account: number; amount: number }[], a: number) => l.filter((x) => x.account === a).reduce((s, x) => s + x.amount, 0);

describe('bensinstation', () => {
  it('drivmedel i kommission, avräkning med provision, tvättkort och mätare', () => {
    const d = fs.dayLines({ fuel: 100000, food: 11200, goods: 2500, wash: 12500, bank: 1930 });
    expect(sum(d.lines)).toBe(0); expect(d.vat).toBe(4200); expect(acc(d.lines, 2835)).toBe(-100000); expect(acc(d.lines, 1930)).toBe(126200); expect(acc(d.lines, 3248)).toBe(-10000);
    const s = fs.settleLines(100000, 4000, 1930); expect(s.payout).toBe(95000); expect(s.vat).toBe(1000); expect(acc(s.lines, 3249)).toBe(-4000); expect(sum(s.lines)).toBe(0);
    expect(() => fs.settleLines(1000, 900, 1930)).toThrow();
    const c = fs.cardLines(50000, 1930); expect(c.net).toBe(40000); expect(fs.washValue(40000, 3, 0)).toBe(13333); expect(fs.washValue(40000, 3, 2)).toBe(13334);
    expect(fs.meterGap(1000.5, 990.2)).toBe(10.3); expect(fs.parseLiters('12,34')).toBe(12.3); expect(fs.parseLiters('-1')).toBeNull();
    expect(boxOf(3249)).toBe('05'); expect(boxOf(3246)).toBe('05');
  });
});

describe('musiker', () => {
  it('gage 6 % med agentprovision, upphovsrätt med eller utan moms och merchandise', () => {
    const g = mu.gigLines(1000000, 150); expect(g.vat).toBe(60000); expect(g.gross).toBe(1060000); expect(g.commission).toBe(150000); expect(acc(g.lines, 2641)).toBe(37500); expect(acc(g.lines, 2440)).toBe(-187500); expect(sum(g.lines)).toBe(0);
    expect(mu.paidLines(1060000, 1930)).toEqual([{ account: 1930, amount: 1060000 }, { account: 1510, amount: -1060000 }]);
    const r6 = mu.royaltyLines(100000, 6, 1930); expect(r6.vat).toBe(6000); expect(acc(r6.lines, 3251)).toBe(-100000);
    const r0 = mu.royaltyLines(100000, 0, 1930); expect(r0.vat).toBe(0); expect(acc(r0.lines, 3253)).toBe(-100000); expect(boxOf(3253)).toBeNull(); expect(OUTSIDE[3253]).toMatch(/Upphovsrätt/);
    const s = mu.merchSaleLines(25000, 8000, 1930); expect(s.vat).toBe(5000); expect(acc(s.lines, 4044)).toBe(8000); expect(sum(s.lines)).toBe(0);
    expect(mu.avgCost(10000, 100, 30)).toBe(3000); expect(mu.avgCost(10000, 100, 100)).toBe(10000);
    expect(mu.parsePct('15')).toBe(150); expect(mu.parsePct('')).toBe(0); expect(mu.parsePct('51')).toBeNull();
    expect(mu.tourCostLines(11200, 12, 1930).net).toBe(10000); expect(boxOf(3250)).toBe('05');
  });
});

describe('filmproduktion', () => {
  it('stöd mot kostnad vid leverans, förköp med moms och licenser per marknad', () => {
    const p = fp.presaleLines(125000, 1930); expect(p.vat).toBe(25000); expect(acc(p.lines, 2837)).toBe(-100000);
    const d = fp.deliveryLines({ cost: 500000, support: 200000, presale: 300000 }); expect(d.expense).toBe(300000); expect(d.surplus).toBe(0); expect(acc(d.lines, 3254)).toBe(-300000); expect(sum(d.lines)).toBe(0);
    const x = fp.deliveryLines({ cost: 100, support: 300, presale: 0 }); expect(x.expense).toBe(0); expect(x.surplus).toBe(200); expect(sum(x.lines)).toBe(0);
    expect(fp.saleLines('eu', 100000).vat).toBe(0); expect(acc(fp.saleLines('world', 100000).lines, 3256)).toBe(-100000); expect(fp.saleLines('se', 100000).vat).toBe(25000);
    expect(boxOf(3255)).toBe('39'); expect(boxOf(3256)).toBe('40'); expect(boxOf(3257)).toBeNull(); expect(boxOf(3254)).toBe('05');
    expect(fp.foreignVatNo('de 123456789')).toBe('DE123456789'); expect(fp.foreignVatNo('SE556677889901')).toBeNull();
    expect(fp.supportLines(200000, 1930)).toEqual([{ account: 1930, amount: 200000 }, { account: 2836, amount: -200000 }]);
  });
});

describe('upplevelser', () => {
  it('förbetalda bokningar, avbokning med avgift, presentkort och företagspaket', () => {
    const b = ex.bookingLines(100000, 1930); expect(b.vat).toBe(20000); expect(b.net).toBe(80000);
    expect(ex.bookingLines(100000, 1930, 80000).lines).toEqual([{ account: 2839, amount: 80000 }, { account: 2838, amount: -80000 }]);
    const c = ex.cancelLines(100000, 80000, 75000, 1930); expect(c.kept).toBe(20000); expect(acc(c.lines, 2611)).toBe(15000); expect(sum(c.lines)).toBe(0);
    expect(() => ex.cancelLines(100, 80, 200, 1930)).toThrow();
    expect(ex.voucherPart(30000, 100000, 80000)).toBe(24000); expect(ex.voucherPart(100000, 100000, 80000)).toBe(80000);
    const p = ex.packageLines(50000, 11200); expect(p.vat).toBe(11200); expect(p.gross).toBe(61200); expect(sum(p.lines)).toBe(0);
    expect(ex.utilisation(10, 14, 7)).toBe(71); expect(ex.parseSlot('18:30')).toBe('18:30'); expect(ex.parseSlot('25:00')).toBeNull();
    expect(ex.voucherExpires('2026-02-28')).toBe('2027-02-28'); expect(boxOf(3258)).toBe('05');
  });
});

describe('kennel', () => {
  it('valpförsäljning med handpenning, kostnad per valp och avskrivning av avelsdjur', () => {
    const s = kn.saleLines({ price: 1500000, depositGross: 250000, depositNet: 200000, cogs: 100000, bank: 1930 });
    expect(s.vat).toBe(300000); expect(acc(s.lines, 2611)).toBe(-250000); expect(acc(s.lines, 1930)).toBe(1250000); expect(sum(s.lines)).toBe(0);
    expect(() => kn.saleLines({ price: 100, depositGross: 200, depositNet: 160, cogs: 0, bank: 1930 })).toThrow();
    expect(kn.cogsOf(500000, 6, 0, 0)).toBe(83333); expect(kn.cogsOf(500000, 6, 5, 416665)).toBe(83335);
    expect(kn.depreciatedThrough(600000, '2026-01-15', '2026-03')).toBe(30000); expect(kn.depreciatedThrough(600000, '2026-01-15', '2031-01')).toBe(600000); expect(kn.depreciatedThrough(600000, '2026-01-15', '2025-12')).toBe(0);
    const r = kn.retireLines(100000, 62500, 1930); expect(r.diff).toBe(-50000); expect(acc(r.lines, 7973)).toBe(50000); expect(sum(r.lines)).toBe(0);
    expect(sum(kn.refundLines(25000, 20000, 1930))).toBe(0); expect(kn.depositLines(25000, 1930).net).toBe(20000);
  });
});
