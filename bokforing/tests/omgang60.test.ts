import { describe, expect, it } from 'vitest';
import { examLines, glassesLines, lensSaleLines, slice as lensSlice } from '@/lib/optician';
import { prevQuarter, quarterEnd, quarterOf, reserveLeft, returnLines, storeDayLines, tradeLines } from '@/lib/bookstore';
import { pickupLines, prepayLines, recognizeLines, rentalLines } from '@/lib/laundry';
import { agentLines, dayLines as groceryDay, pantLines } from '@/lib/grocery';
import { cardLines, monthlyLines, nights, stayLines, vaccinatedFor } from '@/lib/pet-boarding';

const sum = (l: { amount: number }[]) => l.reduce((s, x) => s + x.amount, 0);

describe('optiker', () => {
  it('synundersökning utan moms', () => { const r = examLines(60000, 1930); expect(r.vat).toBe(0); expect(r.lines).toContainEqual({ account: 3004, amount: -60000 }); });
  it('glasögon med bidrag: moms på hela priset, bidraget som fordran', () => {
    const r = glassesLines({ gross: 250000, subsidy: 80000, bank: 1930 });
    expect(r.vat).toBe(50000); expect(sum(r.lines)).toBe(0); expect(r.lines).toContainEqual({ account: 1523, amount: 80000 }); expect(r.lines).toContainEqual({ account: 1930, amount: 170000 });
  });
  it('linsabonnemang som förskott', () => { const r = lensSaleLines(120000, 1930); expect(r.vat).toBe(24000); expect(sum(r.lines)).toBe(0); expect(lensSlice(96000, 4, 0, 1)).toBe(24000); });
});

describe('bokhandel och förlag', () => {
  it('dagskassa med 6 och 25 %', () => { const r = storeDayLines({ books: 106000, other: 12500, bank: 1930 }); expect(r.vat).toBe(8500); expect(sum(r.lines)).toBe(0); });
  it('förlagsfaktura med returreserv', () => {
    const r = tradeLines({ net: 1000000, returnPct: 20 }); expect(r.vat).toBe(60000); expect(r.reserve).toBe(200000); expect(sum(r.lines)).toBe(0);
    expect(r.lines).toContainEqual({ account: 2991, amount: -200000 });
  });
  it('retur mot reserven och utöver', () => {
    const a = returnLines({ net: 150000, reserveLeft: 200000 }); expect(a.fromReserve).toBe(150000); expect(a.excess).toBe(0); expect(sum(a.lines)).toBe(0);
    const b = returnLines({ net: 100000, reserveLeft: 50000 }); expect(b.excess).toBe(50000); expect(b.lines).toContainEqual({ account: 1510, amount: -106000 }); expect(sum(b.lines)).toBe(0);
    expect(reserveLeft({ reserve: 200000, returned: 250000, released: 0 })).toBe(0);
  });
  it('kvartal', () => { expect(quarterOf('2026-12-06')).toBe('2026-Q4'); expect(prevQuarter('2026-02-01')).toBe('2025-Q4'); expect(quarterEnd('2026-Q1')).toBe('2026-03-31'); });
});

describe('tvätteri', () => {
  it('förskott, uthämtning och hyrtextil', () => {
    const p = prepayLines(25000, 1930); expect(p.vat).toBe(5000); expect(p.net).toBe(20000); expect(sum(p.lines)).toBe(0);
    expect(recognizeLines(20000)).toContainEqual({ account: 3074, amount: -20000 });
    expect(sum(pickupLines(25000, 1930).lines)).toBe(0);
    const r = rentalLines(100000); expect(r.vat).toBe(25000); expect(sum(r.lines)).toBe(0);
  });
});

describe('livsmedelsbutik', () => {
  it('dagskassa med pant och spel', () => {
    const r = groceryDay({ food: 112000, other: 25000, pantIn: 3000, pantOut: 5000, stakes: 20000, payouts: 8000, bank: 1930 });
    expect(r.vat).toBe(12000 + 5000); expect(r.cash).toBe(112000 + 25000 + 3000 - 5000 + 12000); expect(sum(r.lines)).toBe(0);
    expect(r.lines).toContainEqual({ account: 2883, amount: -3000 }); expect(r.lines).toContainEqual({ account: 1524, amount: 5000 });
  });
  it('pantavräkning nettas', () => { const r = pantLines({ pantIn: 3000, pantOut: 5000, bank: 1930 }); expect(r.net).toBe(-2000); expect(sum(r.lines)).toBe(0); });
  it('ombudsredovisning med momsfri spelprovision och paketprovision med moms', () => {
    const r = agentLines({ stakes: 20000, payouts: 8000, commission: 1000, parcel: 2500, bank: 1930 });
    expect(r.pay).toBe(8500); expect(r.parcelVat).toBe(500); expect(sum(r.lines)).toBe(0);
  });
});

describe('hundpensionat och djurdagis', () => {
  it('pension, klippkort och abonnemang', () => {
    expect(nights('2026-07-01', '2026-07-04')).toBe(3);
    expect(stayLines(75000, 1930).vat).toBe(15000); expect(sum(cardLines(250000, 1930).lines)).toBe(0); expect(monthlyLines(200000).vat).toBe(50000);
  });
  it('vaccination gäller hela vistelsen', () => {
    expect(vaccinatedFor(null, '2026-07-04')).toBe(false); expect(vaccinatedFor('2026-07-03', '2026-07-04')).toBe(false); expect(vaccinatedFor('2026-07-04', '2026-07-04')).toBe(true);
  });
});
