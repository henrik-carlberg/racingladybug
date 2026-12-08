import { describe, expect, it } from 'vitest';
import { OUTSIDE, boxOf } from '@/lib/vat-accounts';
import * as sl from '@/lib/salon';
import * as ev from '@/lib/charging';
import * as dy from '@/lib/distillery';
import * as ms from '@/lib/massage';
import * as fk from '@/lib/foodtruck';
const sum = (l: { amount: number }[]) => l.reduce((s, x) => s + x.amount, 0);
const acc = (l: { account: number; amount: number }[], a: number) => l.filter((x) => x.account === a).reduce((s, x) => s + x.amount, 0);

describe('frisör', () => {
  it('dagskassa med dricks, uteblivet besök utan moms, inventering och stolhyra', () => {
    const d = sl.dayLines({ services: 500000, products: 125000, tips: 20000, bank: 1930 });
    expect(sum(d.lines)).toBe(0); expect(d.vat).toBe(125000); expect(acc(d.lines, 1930)).toBe(645000); expect(acc(d.lines, 2830)).toBe(-20000); expect(acc(d.lines, 3235)).toBe(-400000);
    expect(sl.tipsToPayrollLines(20000)).toEqual([{ account: 2830, amount: 20000 }, { account: 7210, amount: -20000 }]);
    const n = sl.noShowLines(30000, 1930); expect(n.vat).toBe(6000); expect(acc(n.lines, 3237)).toBe(-24000); expect(sum(n.lines)).toBe(0);
    expect(boxOf(3237)).toBe('05'); expect(OUTSIDE[3237]).toBeUndefined(); expect(boxOf(3235)).toBe('05');
    const p = sl.purchaseLines(62500, 1930); expect(p.vat).toBe(12500); expect(sum(p.lines)).toBe(0);
    expect(sl.countLines(100000, 80000)).toEqual([{ account: 1459, amount: -20000 }, { account: 4038, amount: 20000 }]); expect(sl.countLines(5000, 5000)).toEqual([]);
    const c = sl.chairLines(400000); expect(c.gross).toBe(500000); expect(acc(c.lines, 3041)).toBe(-400000); expect(sum(c.lines)).toBe(0);
    expect(sl.prevMonth('2026-01-15')).toBe('2025-12'); expect(sl.ACCOUNTS.stock).not.toBe(dy.ACCOUNTS.wip);
  });
});

describe('laddstationer', () => {
  it('direkt, roaming med avgift, el, bidrag och abonnemang över tolv månader', () => {
    const d = ev.directLines(50000, 1930); expect(d.vat).toBe(10000); expect(sum(d.lines)).toBe(0);
    const r = ev.roamingLines(100000, 12500, 1930); expect(r.payout).toBe(87500); expect(r.vat).toBe(20000); expect(acc(r.lines, 6060)).toBe(10000); expect(acc(r.lines, 2641)).toBe(2500); expect(sum(r.lines)).toBe(0);
    expect(() => ev.roamingLines(100, 200, 1930)).toThrow();
    expect(ev.electricityLines(25000, 1930).net).toBe(20000); expect(ev.investLines(5000000, 1930).net).toBe(4000000);
    expect(ev.grantLines(1000000, 1930)).toEqual([{ account: 1930, amount: 1000000 }, { account: 1220, amount: -1000000 }]);
    const s = ev.subscriptionLines(150000); expect(s.net).toBe(120000); expect(acc(s.lines, 2832)).toBe(-120000);
    expect(ev.earnedThrough(120000, '2026-03-10', '2026-02')).toBe(0); expect(ev.earnedThrough(120000, '2026-03-10', '2026-03')).toBe(10000);
    expect(ev.earnedThrough(120000, '2026-03-10', '2027-02')).toBe(120000); expect(ev.earnedThrough(100000, '2026-01-01', '2026-01')).toBe(8333);
    expect(ev.parseKwh('12,5')).toBe(12.5); expect(ev.parseKwh('0')).toBeNull(); expect(ev.perKwh(40000, 100)).toBe(400); expect(ev.perKwh(1, 0)).toBe(0);
  });
});

describe('destilleri', () => {
  it('ren alkohol, avdunstning, kostnad för sålt, export utan moms och alkoholskatt', () => {
    expect(dy.parseAbv('63,5')).toBe(635); expect(dy.parseAbv('97')).toBeNull(); expect(dy.parseLiters('200')).toBe(200);
    expect(dy.lpa(200, 635)).toBe(127); expect(dy.lossPct(127, 120.65)).toBe(5); expect(dy.lossPct(100, 110)).toBe(0);
    const c = dy.costLines(125000, 25, 1930); expect(c.vat).toBe(25000); expect(acc(c.lines, 1456)).toBe(100000);
    expect(dy.bottleLines(300000)).toEqual([{ account: 1457, amount: 300000 }, { account: 1456, amount: -300000 }]);
    expect(dy.cogsOf({ cost: 300000, produced: 300, sold: 0, cogsSoFar: 0, liters: 100 })).toBe(100000);
    expect(dy.cogsOf({ cost: 300000, produced: 300, sold: 200, cogsSoFar: 199999, liters: 100 })).toBe(100001);
    const e = dy.saleLines('export', 200000, 50000); expect(e.vat).toBe(0); expect(acc(e.lines, 3241)).toBe(-200000); expect(sum(e.lines)).toBe(0);
    const s = dy.saleLines('systembolaget', 200000, 50000); expect(s.vat).toBe(50000); expect(acc(s.lines, 3240)).toBe(-200000); expect(acc(s.lines, 4040)).toBe(50000);
    expect(boxOf(3241)).toBe('36'); expect(boxOf(3240)).toBe('05');
    expect(dy.spiritTax(10.5, 51610)).toBe(541900); expect(dy.taxLines(541900)).toEqual([{ account: 4041, amount: 541900 }, { account: 2660, amount: -541900 }]);
  });
});

describe('massage', () => {
  it('portal som fordran, klippkort per klipp och avräkning med avgift', () => {
    const t = ms.treatmentLines(80000, true, 1930); expect(acc(t.lines, 1514)).toBe(80000); expect(t.vat).toBe(16000); expect(sum(t.lines)).toBe(0);
    expect(acc(ms.treatmentLines(80000, false, 1930).lines, 1930)).toBe(80000);
    const c = ms.cardLines(100000, false, 1930); expect(c.net).toBe(80000); expect(acc(c.lines, 2833)).toBe(-80000);
    expect(ms.clipValue(80000, 3, 0)).toBe(26667); expect(ms.clipValue(80000, 3, 2)).toBe(26666); expect(26667 * 2 + 26666).toBe(80000);
    const s = ms.settleLines(80000, 5000, 1930); expect(s.payout).toBe(75000); expect(acc(s.lines, 1514)).toBe(-80000); expect(acc(s.lines, 2641)).toBe(1000); expect(sum(s.lines)).toBe(0);
    expect(() => ms.settleLines(100, 200, 1930)).toThrow();
    expect(ms.expiresOn('2026-01-31')).toBe('2027-01-31'); expect(ms.expiresOn('2024-02-29')).toBe('2025-02-28');
    expect(ms.TREATMENTS.classic.wellness).toBe(true); expect(ms.TREATMENTS.spa.wellness).toBe(false);
  });
});

describe('foodtruck', () => {
  it('dagskassa 12/25 %, avgift som andel av netto, lager, svinn och inventering', () => {
    const d = fk.dayLines({ food: 112000, goods: 25000, bank: 1930 }); expect(d.vat).toBe(17000); expect(acc(d.lines, 3243)).toBe(-100000); expect(acc(d.lines, 2621)).toBe(-12000); expect(sum(d.lines)).toBe(0);
    expect(fk.feeNet('share', 0, 125, 1000000)).toBe(125000); expect(fk.feeNet('fixed', 300000, 0, 1000000)).toBe(300000); expect(fk.feeNet('none', 300000, 100, 1000000)).toBe(0);
    const f = fk.feeLines(100000, 1930); expect(f.gross).toBe(125000); expect(acc(f.lines, 5013)).toBe(100000); expect(sum(f.lines)).toBe(0);
    const p = fk.purchaseLines(11200, 12, 1930); expect(p.net).toBe(10000); expect(acc(p.lines, 1458)).toBe(10000);
    expect(fk.wasteLines(2000)).toEqual([{ account: 4043, amount: 2000 }, { account: 1458, amount: -2000 }]);
    expect(fk.countLines(8000, 5000)).toEqual([{ account: 4042, amount: 3000 }, { account: 1458, amount: -3000 }]);
    expect(fk.parseShare('12,5')).toBe(125); expect(fk.parseShare('101')).toBeNull();
  });
});
