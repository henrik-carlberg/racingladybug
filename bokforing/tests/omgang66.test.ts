import { describe, expect, it } from 'vitest';
import { nights, nightsInMonth, occupancy, settleLines, stayLines } from '@/lib/cabin';
import { collectLines, rateOf, unclaimedLines } from '@/lib/repair';
import { costLines as beeCost, perHive, saleLines as beeSale } from '@/lib/apiary';
import { costLines as cwCost, meetingLines, parseHours, rentOf, taxedShare } from '@/lib/coworking';
import { feeLines, nextDue, overdue, repairLines } from '@/lib/chimney';

const sum = (l: { amount: number }[]) => l.reduce((s, x) => s + x.amount, 0);
const at = (l: { account: number; amount: number }[], a: number) => l.filter((x) => x.account === a).reduce((s, x) => s + x.amount, 0);

describe('stuguthyrning', () => {
  it('hyra och städning 12 %, deposition som skuld och provision med omvänd moms', () => {
    const r = stayLines({ rent: 336000, cleaning: 56000, deposit: 200000, commission: 40000, bank: 1930 });
    expect(r.vat).toBe(42000); expect(r.rc).toBe(10000); expect(r.payout).toBe(552000); expect(sum(r.lines)).toBe(0);
    expect(at(r.lines, 3170)).toBe(-350000); expect(at(r.lines, 2485)).toBe(-200000); expect(at(r.lines, 4535)).toBe(40000); expect(at(r.lines, 2614)).toBe(-10000); expect(at(r.lines, 2645)).toBe(10000);
    expect(stayLines({ rent: 112000, cleaning: 0, deposit: 0, commission: 0, bank: 1930 }).lines.length).toBe(3);
    const se = stayLines({ rent: 112000, cleaning: 0, deposit: 0, commission: 10000, bank: 1930, platform: 'se' });
    expect(se.rc).toBe(0); expect(se.inVat).toBe(2500); expect(se.payout).toBe(99500); expect(at(se.lines, 6062)).toBe(10000); expect(at(se.lines, 2641)).toBe(2500); expect(at(se.lines, 2614)).toBe(0); expect(sum(se.lines)).toBe(0);
  });
  it('nätter per månad och beläggning', () => {
    expect(nights('2026-11-29', '2026-12-03')).toBe(4); expect(nightsInMonth('2026-11-29', '2026-12-03', '2026-12')).toBe(2);
    expect(nightsInMonth('2026-11-29', '2026-12-03', '2027-01')).toBe(0); expect(occupancy(2, '2026-12')).toBe(6.5);
  });
  it('deposition med skadeersättning utan moms', () => {
    const l = settleLines(200000, 50000, 1930); expect(sum(l)).toBe(0); expect(at(l, 1930)).toBe(-150000); expect(at(l, 3171)).toBe(-50000);
    expect(settleLines(200000, 0, 1930).length).toBe(2);
  });
});

describe('reparationer', () => {
  it('skoreparation 12 % och nya varor 25 %', () => {
    const r = collectLines('shoe', 22400, 12500, 1930); expect(r.total).toBe(34900); expect(r.vat).toBe(4900); expect(sum(r.lines)).toBe(0);
    expect(at(r.lines, 3172)).toBe(-20000); expect(at(r.lines, 3174)).toBe(-10000); expect(at(r.lines, 2621)).toBe(-2400);
    const o = collectLines('other', 12500, 12500, 1930); expect(at(o.lines, 2611)).toBe(-5000); expect(o.lines.filter((l) => l.account === 2611).length).toBe(1);
    expect(rateOf('bike')).toBe(12); expect(rateOf('other')).toBe(25);
  });
  it('försäljning av ej uthämtad sak: överskott är skuld, underskott är förlust', () => {
    const r = unclaimedLines('bike', 56000, 80000, 1930); expect(r.surplus).toBe(24000); expect(at(r.lines, 3172)).toBe(-50000); expect(at(r.lines, 2486)).toBe(-24000); expect(sum(r.lines)).toBe(0);
    const s = unclaimedLines('bike', 56000, 30000, 1930); expect(s.kept).toBe(30000); expect(s.loss).toBe(26000); expect(s.surplus).toBe(0);
  });
});

describe('biodling', () => {
  it('honung 12 %, ljus och pollinering 25 %', () => {
    const r = beeSale({ honey: 11200, candles: 12500, pollination: 25000, bank: 1930 }); expect(r.vat12).toBe(1200); expect(r.vat25).toBe(7500); expect(sum(r.lines)).toBe(0); expect(at(r.lines, 3177)).toBe(-20000);
  });
  it('kostnad med rätt momssats och kostnad per samhälle', () => {
    const f = beeCost('feed', 11200, 1930); expect(f.vat).toBe(1200); expect(at(f.lines, 4023)).toBe(10000);
    expect(at(beeCost('colony', 125000, 1930).lines, 4022)).toBe(100000);
    const h = perHive([{ id: 1, cost: 1000, kg: 10 }, { id: 2, cost: 0, kg: 0 }], 501);
    expect(h[0].total).toBe(1251); expect(h[0].perKg).toBe(125); expect(h[1].total).toBe(250); expect(h[1].perKg).toBeNull();
  });
});

describe('coworking', () => {
  it('momsfritt kontor, frivillig skattskyldighet och plats', () => {
    expect(rentOf('office', false, 1000000)).toMatchObject({ account: 3180, vat: 0 }); expect(rentOf('office', true, 1000000)).toMatchObject({ account: 3179, vat: 250000 });
    expect(rentOf('desk', false, 300000)).toMatchObject({ account: 3178, vat: 75000 }); expect(sum(rentOf('office', false, 1000000).lines)).toBe(0);
  });
  it('mötesrum och avdrag efter omsättning', () => {
    expect(meetingLines(1.5, 40000)).toMatchObject({ net: 60000, vat: 15000 }); expect(parseHours('1,5')).toBe(1.5); expect(parseHours('25')).toBeNull();
    expect(taxedShare(750, 1000)).toBe(75); expect(taxedShare(0, 0)).toBe(0);
    const c = cwCost(10000, 2500, 3, 4, 1930); expect(c.deductible).toBe(1875); expect(at(c.lines, 5090)).toBe(10625); expect(sum(c.lines)).toBe(0);
  });
});

describe('sotning', () => {
  it('frist och försenad kontroll', () => {
    expect(nextDue('2024-02-29', 2)).toBe('2026-02-28'); expect(nextDue('2022-05-10', 4)).toBe('2026-05-10');
    expect(overdue(null, 2, '2026-12-01')).toBe(true); expect(overdue('2022-05-10', 4, '2026-12-01')).toBe(true); expect(overdue('2025-05-10', 2, '2026-12-01')).toBe(false);
  });
  it('taxa 25 % och reparation med ROT inom taket', () => {
    const f = feeLines('inspection', 80000); expect(f.gross).toBe(100000); expect(at(f.lines, 3183)).toBe(-80000);
    const r = repairLines(1000000, 200000, true, 7500000); expect(r.rot).toBe(375000); expect(at(r.lines, 1510)).toBe(1125000); expect(sum(r.lines)).toBe(0);
    expect(repairLines(1000000, 0, true, 100050).rot).toBe(100000); expect(repairLines(1000000, 0, false, 7500000).rot).toBe(0);
  });
});
