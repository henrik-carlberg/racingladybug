import { describe, expect, it } from 'vitest';
import { vatReport } from '@/lib/vat';
import { boxOf, salesBreakdown } from '@/lib/vat-accounts';

describe('momsruta 05 och 42', () => {
  it('branschkonton 31xx/32xx med moms hamnar i ruta 05, momsfria i 42 och skadestånd utanför', () => {
    for (const n of [3001, 3002, 3003, 3056, 3112, 3150, 3168, 3196, 3200, 3204, 3205, 3208, 3217]) expect(boxOf(n)).toBe('05');
    for (const n of [3004, 3006, 3078, 3082, 3083, 3180, 3216]) expect(boxOf(n)).toBe('42');
    for (const n of [3144, 3171, 3210, 3740, 3795, 3109, 3214, 3211, 3731, 3798]) expect(boxOf(n)).toBeNull();
    expect(boxOf(3153)).toBe('40'); expect(boxOf(3730)).toBe('05'); expect(boxOf(3073)).toBe('05');
    expect(boxOf(3233)).toBe('41'); expect(boxOf(3308)).toBe('39'); expect(boxOf(3213)).toBe('07'); expect(boxOf(3960)).toBeNull();
  });
  it('rutorna summeras från kontokartan', () => {
    const sums = new Map([[3001, -100000], [3200, -400000], [2611, -125000], [3082, -50000], [3171, -9000], [3233, -70000], [3213, -8000]]);
    const r = vatReport(sums); const box = (b: string) => r.boxes.find((x) => x.box === b)?.amount ?? 0;
    expect(box('05')).toBe(500000); expect(box('42')).toBe(50000); expect(box('41')).toBe(70000); expect(box('07')).toBe(8000); expect(box('10')).toBe(125000);
    expect(salesBreakdown(sums).find((s) => s.account === 3171)!.box).toBeNull();
  });
});

import * as tyre from '@/lib/tyre-hotel';
import * as rent from '@/lib/car-rental';
import * as lab from '@/lib/dental-lab';
import * as scrap from '@/lib/scrapyard';
const sum = (l: { amount: number }[]) => l.reduce((s, x) => s + x.amount, 0);
const acc = (l: { account: number; amount: number }[], a: number) => l.filter((x) => x.account === a).reduce((s, x) => s + x.amount, 0);

describe('däckhotell', () => {
  it('förvaring i förskott intäktsförs per dag och skiftesperioder', () => {
    const r = tyre.storageInvoiceLines(80000); expect(sum(r.lines)).toBe(0); expect(acc(r.lines, 2493)).toBe(-80000); expect(r.gross).toBe(100000);
    expect(tyre.earned(36500, '2026-01-01', '2026-12-31', '2026-01-10')).toBe(1000); expect(tyre.earned(36500, '2026-01-01', '2026-12-31', '2027-01-01')).toBe(36500);
    expect(tyre.earned(36500, '2026-01-01', '2026-12-31', '2025-12-31')).toBe(0);
    expect(tyre.changeWindow('2026-12-08')).toEqual({ kind: 'winter', from: '2026-10-01' }); expect(tyre.changeWindow('2026-04-01')!.kind).toBe('summer'); expect(tyre.changeWindow('2026-07-01')).toBeNull();
    expect(tyre.needsReplacing('winter', 3.5)).toBe(true); expect(tyre.needsReplacing('summer', 3.5)).toBe(false); expect(Number.isNaN(tyre.parseTread('abc'))).toBe(true);
    const c = tyre.changeLines(40000, 400000); expect(sum(c.lines)).toBe(0); expect(c.vat).toBe(110000);
  });
});

describe('biluthyrning', () => {
  it('hyra med extra km, deposition och skada mellan kund och försäkringsbolag', () => {
    const s = rent.settle({ days: 3, dayRate: 50000, km: 500, freePerDay: 100, kmRate: 250, fuel: 40000, damage: 1000000, excess: 500000, deposit: 300000, bank: 1930 });
    expect(s.extra).toBe(200); expect(s.rental).toBe(200000); expect(s.vat).toBe(60000); expect(s.damageCustomer).toBe(500000); expect(s.insurer).toBe(500000);
    expect(s.due).toBe(800000); expect(s.receivable).toBe(500000); expect(s.refund).toBe(0); expect(sum(s.lines)).toBe(0);
    const back = rent.settle({ days: 1, dayRate: 50000, km: 10, freePerDay: 100, kmRate: 250, fuel: 0, damage: 0, excess: 0, deposit: 300000, bank: 1930 });
    expect(back.refund).toBe(237500); expect(acc(back.lines, 1930)).toBe(-237500); expect(sum(back.lines)).toBe(0);
    expect(rent.rentalDays('2026-01-01', '2026-01-01')).toBe(1); expect(rent.utilization(45, 90)).toBe(50);
  });
});

describe('tandtekniker och bilskrot', () => {
  it('momsfri månadsfaktura och garantiavsättning', () => {
    expect(lab.statementLines(500000)).toEqual([{ account: 1510, amount: 500000 }, { account: 3216, amount: -500000 }]);
    expect(lab.provisionOf(500000, 3)).toBe(15000); expect(sum(lab.provisionLines(15000))).toBe(0); expect(acc(lab.releaseLines(5000), 2220)).toBe(5000);
    expect(lab.warrantyEnds('2024-02-29')).toBe('2026-02-28');
  });
  it('privat inköp utan moms, skrot med omvänd skattskyldighet, delar 25 %', () => {
    expect(scrap.purchaseLines('private', 100000, 0, 1930).vat).toBe(0); expect(scrap.purchaseLines('company', 125000, 25000, 1930).vat).toBe(25000); expect(scrap.purchaseLines('company', 100000, 0, 1930).vat).toBe(0);
    const rc = scrap.purchaseLines('company_rc', 100000, 0, 1930); expect(sum(rc.lines)).toBe(0); expect(acc(rc.lines, 4415)).toBe(100000); expect(acc(rc.lines, 2614)).toBe(-25000); expect(acc(rc.lines, 2647)).toBe(25000);
    expect(scrap.scrapLines(300000)).toEqual([{ account: 1510, amount: 300000 }, { account: 3233, amount: -300000 }]);
    const p = scrap.partLines(125000); expect(sum(p.lines)).toBe(0); expect(p.vat).toBe(25000);
    expect(scrap.validVatNo('SE 556677-8899 01')).toBe(true); expect(scrap.validVatNo('5566778899')).toBe(false);
  });
});
