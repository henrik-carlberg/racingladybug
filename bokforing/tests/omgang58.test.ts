import { describe, expect, it } from 'vitest';
import { refundLines, remainingValue, saleLines as lessonSale, slice } from '@/lib/driving-school';
import { earnedBy, invoiceLines as berthInvoice, queueLines, seasonMonths } from '@/lib/marina';
import { dayLines, margin } from '@/lib/pharmacy';
import { contribution, cost, fTaxOk, invoiceLines as interpInvoice, price } from '@/lib/interpreting';
import { saleLines as auctionSale } from '@/lib/auction-house';

const sum = (l: { amount: number }[]) => l.reduce((s, x) => s + x.amount, 0);

describe('trafikskola', () => {
  it('förskott med moms direkt vid betalningen', () => {
    const r = lessonSale(1000000, 1930);
    expect(r.vat).toBe(200000); expect(r.net).toBe(800000); expect(r.lines).toContainEqual({ account: 2422, amount: -800000 }); expect(sum(r.lines)).toBe(0);
  });
  it('intäkt per lektion summerar exakt', () => {
    let tot = 0; for (let i = 0; i < 3; i++) tot += slice(100000, 3, i, 1);
    expect(tot).toBe(100000); expect(slice(100000, 3, 0, 1)).toBe(33333);
  });
  it('återbetalning krediterar moms', () => {
    const r = refundLines({ net: 800000, vat: 200000, lessons: 10, consumed: 6, count: 4, bank: 1930 });
    expect(r.net).toBe(320000); expect(r.vat).toBe(80000); expect(sum(r.lines)).toBe(0);
    expect(remainingValue({ price: 1000000, lessons: 10, consumed: 6 })).toBe(400000);
  });
});

describe('marina och båtplatser', () => {
  it('säsonger', () => { expect(seasonMonths('summer', 2026)).toHaveLength(5); expect(seasonMonths('winter', 2026)[6]).toEqual([2027, 4]); });
  it('faktura med förutbetald intäkt och deposition', () => {
    const r = berthInvoice({ net: 1000000, deposit: 50000 });
    expect(r.vat).toBe(250000); expect(r.total).toBe(1300000); expect(sum(r.lines)).toBe(0); expect(r.lines).toContainEqual({ account: 2972, amount: -1000000 });
  });
  it('periodisering per avslutad säsongsmånad', () => {
    expect(earnedBy({ kind: 'summer', season: 2026, net: 1000000, date: '2026-04-30' })).toBe(0);
    expect(earnedBy({ kind: 'summer', season: 2026, net: 1000000, date: '2026-06-30' })).toBe(400000);
    expect(earnedBy({ kind: 'winter', season: 2026, net: 700000, date: '2026-12-05' })).toBe(200000);
    expect(earnedBy({ kind: 'summer', season: 2026, net: 1000000, date: '2027-01-01' })).toBe(1000000);
  });
  it('köavgift med moms', () => { expect(queueLines(25000, 1930).vat).toBe(5000); });
});

describe('apotek', () => {
  it('dagskassa: recept utan moms, regionens del som fordran', () => {
    const r = dayLines({ rxPatient: 100000, rxRegion: 300000, otc: 50000, goods: 25000, bank: 1930 });
    expect(r.vat).toBe(15000); expect(sum(r.lines)).toBe(0);
    expect(r.lines).toContainEqual({ account: 1518, amount: 300000 }); expect(r.lines).toContainEqual({ account: 3004, amount: -400000 }); expect(r.lines).toContainEqual({ account: 1930, amount: 175000 });
  });
  it('bruttomarginal', () => { expect(margin(400000, 300000)).toEqual({ margin: 100000, pct: 25 }); expect(margin(0, 0).pct).toBe(0); });
});

describe('tolkförmedling', () => {
  it('pris med tidsspillan och resa', () => {
    expect(price({ hours: 2, waiting: 1, rate: 80000, travel: 15000 })).toBe(215000);
    expect(cost({ hours: 2, waiting: 1, hourlyCost: 50000, travel: 15000 })).toBe(140000);
    expect(contribution(215000, 140000)).toEqual({ tb: 75000, pct: 34.9 });
  });
  it('faktura med 25 % moms', () => { const r = interpInvoice(215000); expect(r.vat).toBe(53750); expect(sum(r.lines)).toBe(0); });
  it('F-skatt kontrollerad senaste året', () => {
    expect(fTaxOk('freelance', null, '2026-12-05')).toBe(false); expect(fTaxOk('freelance', '2026-01-10', '2026-12-05')).toBe(true);
    expect(fTaxOk('freelance', '2025-11-01', '2026-12-05')).toBe(false); expect(fTaxOk('employee', null, '2026-12-05')).toBe(true);
  });
});

describe('auktionsfirma', () => {
  it('köpar- och säljarprovision, inlämnarens del', () => {
    const r = auctionSale({ hammer: 1000000, buyerPct: 25, sellerPct: 15, art: false, protected: false, year: 2026, eurRate: 11, bank: 1930 });
    expect(r.buyerPays).toBe(1250000); expect(r.vat).toBe(80000); expect(r.share).toBe(850000); expect(sum(r.lines)).toBe(0);
    expect(r.lines).toContainEqual({ account: 3054, amount: -200000 }); expect(r.lines).toContainEqual({ account: 3055, amount: -120000 });
  });
  it('följerätt dras från inlämnarens del', () => {
    const r = auctionSale({ hammer: 5000000, buyerPct: 25, sellerPct: 15, art: true, protected: true, year: 2026, eurRate: 11, bank: 1930 });
    expect(r.resaleRight).toBe(250000); expect(r.share).toBe(4000000); expect(sum(r.lines)).toBe(0);
  });
});
