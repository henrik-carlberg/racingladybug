import { describe, expect, it } from 'vitest';
import { boxOf } from '@/lib/vat-accounts';
import * as jw from '@/lib/jeweller';
import * as wn from '@/lib/winery';
import * as np from '@/lib/nursery';
import * as tl from '@/lib/tailor';
import * as bw from '@/lib/bowling';
const sum = (l: { amount: number }[]) => l.reduce((s, x) => s + x.amount, 0);
const acc = (l: { account: number; amount: number }[], a: number) => l.filter((x) => x.account === a).reduce((s, x) => s + x.amount, 0);

describe('guldsmed', () => {
  it('reparation med förskott, inköp utan moms och fyra sorters försäljning', () => {
    const c = jw.collectLines(125000, 25000, 1930); expect(sum(c.lines)).toBe(0); expect(c.vat).toBe(25000); expect(c.due).toBe(100000); expect(acc(c.lines, 2495)).toBe(20000); expect(acc(c.lines, 2611)).toBe(-20000);
    const dep = jw.depositLines(25000, 1930); expect(sum(dep)).toBe(0); expect(acc(dep, 2611)).toBe(-5000);
    expect(() => jw.collectLines(10000, 20000, 1930)).toThrow();
    expect(jw.purchaseLines('resale', 50000, 1930)).toEqual([{ account: 4012, amount: 50000 }, { account: 1930, amount: -50000 }]);
    expect(jw.purchaseAccount('melt')).toBe(4029); expect(jw.purchaseAccount('investment')).toBe(4030);
    const n = jw.saleLines('new', 125000, 1930); expect(n.vat).toBe(25000); expect(sum(n.lines)).toBe(0);
    expect(jw.saleLines('used', 80000, 1930).lines).toEqual([{ account: 1930, amount: 80000 }, { account: 3211, amount: -80000 }]);
    expect(jw.saleLines('investment', 500000, 1930).vat).toBe(0); expect(acc(jw.saleLines('refinery', 300000, 1930).lines, 1510)).toBe(300000);
    expect(boxOf(3221)).toBe('42'); expect(boxOf(3234)).toBe('41'); expect(boxOf(3219)).toBe('05'); expect(boxOf(3211)).toBeNull();
    expect(jw.fineness('18')).toBe(750); expect(jw.fineness('14')).toBe(583); expect(jw.fineness('585')).toBe(585); expect(jw.fineness('abc')).toBeNull(); expect(jw.fineGrams(10, 750)).toBe(7.5);
  });
});

describe('vingård', () => {
  it('skatteklasser, alkoholskatt och kostnad för sålda liter', () => {
    expect(wn.bandOf(22)).toBeNull(); expect(wn.bandOf(23)).toBe('b1'); expect(wn.bandOf(45)).toBe('b1'); expect(wn.bandOf(120)).toBe('b4'); expect(wn.bandOf(190)).toBeNull();
    const r = wn.wineTax([{ liters: 100, abv: 120 }, { liters: 50.5, abv: 125 }, { liters: 10, abv: 20 }], { b4: 2830 });
    expect(r.lines).toHaveLength(1); expect(r.lines[0].liters).toBe(150.5); expect(r.total).toBe(425900);
    expect(wn.parseAbv('12,5')).toBe(125); expect(wn.parseAbv('40')).toBeNull(); expect(wn.parseAbv('19')).toBeNull();
    expect(wn.cogsOf({ cost: 100000, produced: 300, sold: 0, cogsSoFar: 0, liters: 100 })).toBe(33333);
    expect(wn.cogsOf({ cost: 100000, produced: 300, sold: 200, cogsSoFar: 66666, liters: 100 })).toBe(33334);
    const s = wn.saleLines('trade', 100000, 30000, 1930); expect(sum(s.lines)).toBe(0); expect(acc(s.lines, 1510)).toBe(125000);
    expect(acc(wn.saleLines('farm', 100000, 0, 1930).lines, 1930)).toBe(125000); expect(sum(wn.taxLines(425900))).toBe(0);
    expect(wn.yieldPerKg(700, 1000)).toBe(0.7); expect(wn.prevMonthOf('2026-01-15')).toBe('2025-12');
  });
});

describe('plantskola', () => {
  it('genomsnittskostnad, leverans med förskott och plantering med RUT', () => {
    expect(np.lotCost(100000, 1000, 100)).toBe(10000); expect(np.lotCost(100000, 1000, 1000)).toBe(100000); expect(np.lotCost(5000, 3, 5)).toBe(5000);
    const d = np.deliveryLines(125000, 25000, 40000); expect(sum(d.lines)).toBe(0); expect(d.due).toBe(100000); expect(acc(d.lines, 1454)).toBe(-40000); expect(acc(d.lines, 2611)).toBe(-20000);
    expect(np.rutFor(100000, 7500000)).toBe(50000); expect(np.rutFor(100000, 20000)).toBe(20000);
    const p = np.plantingLines({ labour: 100000, plants: 50000, rut: 50000, cogs: 10000 }); expect(sum(p.lines)).toBe(0); expect(p.customer).toBe(100000); expect(acc(p.lines, 1513)).toBe(50000); expect(p.vat).toBe(30000);
    expect(np.svinnPct(25, 1000)).toBe(2.5); expect(sum(np.wasteLines(1000))).toBe(0);
  });
});

describe('skrädderi', () => {
  it('leverans med tyg, försäljning av ej uthämtat plagg och tre månader efter underrättelse', () => {
    const d = tl.deliveryLines(500000, 200000, 80000, 1930); expect(sum(d.lines)).toBe(0); expect(d.vat).toBe(100000); expect(d.due).toBe(300000); expect(acc(d.lines, 4036)).toBe(80000);
    const over = tl.uncollectedSale(450000, 500000, 200000, 80000, 1930); expect(sum(over.lines)).toBe(0); expect(over.surplus).toBe(150000); expect(acc(over.lines, 2498)).toBe(-150000); expect(over.vat).toBe(100000); expect(acc(over.lines, 2611)).toBe(-60000);
    const under = tl.uncollectedSale(100000, 500000, 200000, 0, 1930); expect(sum(under.lines)).toBe(0); expect(under.surplus).toBe(0); expect(under.revenue).toBe(300000); expect(under.shortfall).toBe(200000);
    expect(tl.sellableFrom('2026-01-15')).toBe('2026-04-15'); expect(tl.sellableFrom('2025-11-30')).toBe('2026-02-28');
    expect(sum(tl.fabricLines(12500, 1930).lines)).toBe(0); expect(sum(tl.surplusPaidLines(150000, 1930))).toBe(0);
  });
});

describe('bowling', () => {
  it('tre momssatser, kalaspaket och seriespel per månad', () => {
    expect(bw.laneGross(2, 1.5, 30000)).toBe(90000);
    const v = bw.visitLines({ lanes: 106000, food: 11200, shop: 12500, bank: 1930 }); expect(sum(v.lines)).toBe(0); expect(acc(v.lines, 2631)).toBe(-6000); expect(acc(v.lines, 2621)).toBe(-1200); expect(acc(v.lines, 2611)).toBe(-2500);
    const p = bw.partySplit(100000, 15000, 10000, 5000); expect(p.lanes + p.food + p.shop).toBe(100000); expect(p.lanes).toBe(50000);
    const l = bw.leagueLines(106000, 10); expect(l.vat).toBe(60000); expect(l.net).toBe(1000000); expect(sum(l.lines)).toBe(0);
    expect(bw.seasonMonths('2026-09-01', '2027-04-30')).toBe(8);
    expect(bw.earnedThrough(800000, '2026-09-01', '2027-04-30', '2026-08')).toBe(0); expect(bw.earnedThrough(800000, '2026-09-01', '2027-04-30', '2026-10')).toBe(200000);
    expect(bw.earnedThrough(800000, '2026-09-01', '2027-04-30', '2027-06')).toBe(800000); expect(bw.prevMonth('2026-12-08')).toBe('2026-11');
    expect(boxOf(3226)).toBe('05');
  });
});
