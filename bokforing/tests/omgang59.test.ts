import { describe, expect, it } from 'vitest';
import { addMonths, cancelPlan, dueMonths, membershipSaleLines, ptSaleLines, slice } from '@/lib/gym';
import { cancelLines, earnedBy as campEarned, overlaps, paymentLines, powerLines, stayPrice } from '@/lib/camping';
import { ownerShare, visitLines } from '@/lib/veterinary';
import { rental, rentalLines, screeningLines, weekEnd, weekStart } from '@/lib/cinema';
import { dayLines as parkDay, permitEarned, prevMonth, rentOf } from '@/lib/parking-operator';

const sum = (l: { amount: number }[]) => l.reduce((s, x) => s + x.amount, 0);

describe('gym', () => {
  it('gymkort med 6 % moms och PT med 25 %', () => {
    const m = membershipSaleLines(530000, 1930);
    expect(m.vat).toBe(30000); expect(m.net).toBe(500000); expect(sum(m.lines)).toBe(0); expect(m.lines).toContainEqual({ account: 2424, amount: -500000 });
    const p = ptSaleLines(500000, 1930); expect(p.vat).toBe(100000); expect(sum(p.lines)).toBe(0);
  });
  it('avslutade månader och uppehåll', () => {
    expect(dueMonths('2026-02-15', '2026-02-14', 12)).toBe(0);
    expect(dueMonths('2026-02-15', '2026-04-20', 12)).toBe(3);
    expect(dueMonths('2026-02-15', '2027-12-31', 2)).toBe(2);
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
  });
  it('uppsägning: pågående månad behålls, resten återbetalas och summan stämmer', () => {
    const p = cancelPlan({ net: 1200000, vat: 72000, months: 12, consumed: 4, started: true });
    expect(p.keep).toBe(1); expect(p.refundMonths).toBe(7); expect(p.recognize).toBe(100000); expect(p.refundNet).toBe(700000); expect(p.refundVat).toBe(42000);
    expect(slice(1200000, 12, 0, 4) + p.recognize + p.refundNet).toBe(1200000);
    expect(cancelPlan({ net: 1200000, vat: 72000, months: 12, consumed: 0, started: false }).refundMonths).toBe(12);
  });
});

describe('camping', () => {
  it('förskott med 12 % moms och intäkt per natt', () => {
    const r = paymentLines(112000, 1930); expect(r.vat).toBe(12000); expect(sum(r.lines)).toBe(0);
    expect(stayPrice('pitch', 30000, 4)).toBe(120000); expect(stayPrice('season', 1500000, 150)).toBe(1500000);
    expect(campEarned({ arrive: '2026-07-01', depart: '2026-07-05', net: 100000, date: '2026-07-03' })).toBe(50000);
    expect(campEarned({ arrive: '2026-07-01', depart: '2026-07-05', net: 100000, date: '2026-08-01' })).toBe(100000);
    expect(campEarned({ arrive: '2026-07-01', depart: '2026-07-05', net: 100000, date: '2026-06-01' })).toBe(0);
  });
  it('avbokning: moms återförs, avgiften är momsfri', () => {
    const r = cancelLines({ net: 100000, vat: 12000, recognized: 0, fee: 20000, bank: 1930 });
    expect(r.refund).toBe(92000); expect(sum(r.lines)).toBe(0); expect(r.lines).toContainEqual({ account: 3995, amount: -20000 }); expect(r.lines).toContainEqual({ account: 2621, amount: 12000 });
  });
  it('el per mätare med 25 % moms och krockkontroll', () => {
    const r = powerLines({ from: 1000, to: 1250, kwhPrice: 200 }); expect(r.kwh).toBe(250); expect(r.net).toBe(50000); expect(r.vat).toBe(12500); expect(sum(r.lines)).toBe(0);
    expect(overlaps('2026-07-01', '2026-07-05', '2026-07-05', '2026-07-08')).toBe(false); expect(overlaps('2026-07-01', '2026-07-05', '2026-07-04', '2026-07-08')).toBe(true);
  });
});

describe('veterinärklinik', () => {
  it('självrisk: fast del plus procent av resten', () => {
    expect(ownerShare(500000, 150000, 25, true)).toBe(237500);
    expect(ownerShare(100000, 150000, 25, true)).toBe(100000);
    expect(ownerShare(500000, 150000, 25, false)).toBe(500000);
  });
  it('besök delas på djurägare och försäkringsbolag', () => {
    const r = visitLines({ services: 300000, drugs: 100000, fixed: 150000, pct: 20, insured: true });
    expect(r.vat).toBe(100000); expect(r.total).toBe(500000); expect(r.owner).toBe(220000); expect(r.insurer).toBe(280000); expect(sum(r.lines)).toBe(0);
    expect(r.lines).toContainEqual({ account: 1521, amount: 280000 });
  });
});

describe('biograf', () => {
  it('biljetter 6 %, kiosk 12 och 25 %', () => {
    const r = screeningLines({ tickets: 106000, kiosk12: 11200, kiosk25: 12500, bank: 1930 });
    expect(r.ticketNet).toBe(100000); expect(r.vat).toBe(6000 + 1200 + 2500); expect(sum(r.lines)).toBe(0);
  });
  it('filmhyra med minimigaranti', () => {
    expect(rental({ ticketNet: 1000000, pct: 45, minGuarantee: 200000, screenings: 5 })).toBe(450000);
    expect(rental({ ticketNet: 300000, pct: 45, minGuarantee: 200000, screenings: 2 })).toBe(200000);
    expect(rental({ ticketNet: 0, pct: 45, minGuarantee: 200000, screenings: 0 })).toBe(0);
    const l = rentalLines(450000); expect(l.vat).toBe(112500); expect(sum(l.lines)).toBe(0);
  });
  it('veckor börjar på måndag', () => { expect(weekStart('2026-12-05')).toBe('2026-11-30'); expect(weekStart('2026-11-30')).toBe('2026-11-30'); expect(weekEnd('2026-11-30')).toBe('2026-12-06'); });
});

describe('parkeringsbolag', () => {
  it('P-avgifter med moms och markhyra i procent', () => {
    const r = parkDay(125000, 1930); expect(r.vat).toBe(25000); expect(r.net).toBe(100000); expect(sum(r.lines)).toBe(0);
    expect(rentOf(100000, 30)).toBe(30000); expect(prevMonth('2026-01-15')).toBe('2025-12');
  });
  it('månadskort per avslutad månad', () => {
    expect(permitEarned({ start: '2026-10-01', months: 3, net: 300000, date: '2026-10-31' })).toBe(0);
    expect(permitEarned({ start: '2026-10-01', months: 3, net: 300000, date: '2026-11-01' })).toBe(100000);
    expect(permitEarned({ start: '2026-10-01', months: 3, net: 300000, date: '2027-06-01' })).toBe(300000);
  });
});
