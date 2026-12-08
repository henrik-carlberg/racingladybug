import { describe, expect, it } from 'vitest';
import { authorized, invoiceLines as lsInvoice, labourOf } from '@/lib/locksmith';
import { insurerPaidLines, invoiceLines as glInvoice } from '@/lib/glazier';
import { feeOf, paymentLines, recognitionLines, termMonths, ticketLines } from '@/lib/arts-school';
import { avgPrice, costLines as fishCost, noteLines } from '@/lib/fishing';
import { amountOf, parseM3, saleLines as swSale, timberLines, yieldPct } from '@/lib/sawmill';

const sum = (l: { amount: number }[]) => l.reduce((s, x) => s + x.amount, 0);
const at = (l: { account: number; amount: number }[], a: number) => l.filter((x) => x.account === a).reduce((s, x) => s + x.amount, 0);

describe('låssmed', () => {
  it('tillägg på arbetet och ROT bara för låsbyte hos privatperson', () => {
    expect(labourOf(2, 60000, 50)).toBe(180000); expect(labourOf(1.5, 60000, 0)).toBe(90000);
    const r = lsInvoice({ kind: 'install', labour: 100000, material: 20000, privateBuyer: true, rotCap: 7500000 });
    expect(r.rot).toBe(37500); expect(at(r.lines, 1510)).toBe(112500); expect(at(r.lines, 3187)).toBe(-100000); expect(sum(r.lines)).toBe(0);
    const o = lsInvoice({ kind: 'lockout', labour: 100000, material: 0, privateBuyer: true, rotCap: 7500000 }); expect(o.rot).toBe(0); expect(at(o.lines, 3186)).toBe(-100000);
  });
  it('behörig beställare', () => { expect(authorized('Anna Ek', ' anna ek ')).toBe(true); expect(authorized('Anna Ek', 'Bo')).toBe(false); expect(authorized('Anna Ek', '')).toBe(false); });
});

describe('glasmästeri', () => {
  it('privatperson med ROT', () => {
    const r = glInvoice({ labour: 100000, material: 60000, privateBuyer: true, insured: false, deductible: 0, rotCap: 7500000 });
    expect(r.gross).toBe(200000); expect(r.rot).toBe(37500); expect(r.customer).toBe(162500); expect(sum(r.lines)).toBe(0);
  });
  it('försäkringsärende: självrisk hos kunden, resten som fordran på försäkringsbolaget', () => {
    const r = glInvoice({ labour: 100000, material: 60000, privateBuyer: true, insured: true, deductible: 50000, rotCap: 7500000 });
    expect(r.rot).toBe(0); expect(r.customer).toBe(50000); expect(r.insurer).toBe(150000); expect(at(r.lines, 1512)).toBe(150000); expect(sum(r.lines)).toBe(0);
    expect(sum(insurerPaidLines(150000, 1930))).toBe(0);
  });
});

describe('dans- och musikskola', () => {
  it('syskonrabatt och terminens månader', () => {
    expect(feeOf(200000, true)).toBe(180000); expect(feeOf(200000, false)).toBe(200000);
    expect(termMonths('2027-01-15', '2027-05-31')).toEqual(['2027-01', '2027-02', '2027-03', '2027-04', '2027-05']);
    expect(termMonths('2026-11-01', '2027-02-28')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
  });
  it('förutbetald avgift, intäktsföring och biljetter 6 %', () => {
    const p = paymentLines(250000, 1930); expect(p.vat).toBe(50000); expect(at(p.lines, 2972)).toBe(-200000); expect(sum(p.lines)).toBe(0);
    expect(sum(recognitionLines(40000))).toBe(0); expect(at(recognitionLines(40000), 3191)).toBe(-40000);
    const t = ticketLines(10600, 1930); expect(t.vat).toBe(600); expect(at(t.lines, 2631)).toBe(-600);
  });
});

describe('yrkesfiske', () => {
  it('avräkningsnota 12 % och kostnader', () => {
    const n = noteLines(100000); expect(n.vat).toBe(12000); expect(n.gross).toBe(112000); expect(sum(n.lines)).toBe(0);
    expect(fishCost('licence', 50000, 1930).vat).toBe(0); const f = fishCost('fuel', 12500, 1930); expect(f.vat).toBe(2500); expect(at(f.lines, 4025)).toBe(10000);
    expect(avgPrice(100000, 40)).toBe(2500); expect(avgPrice(100, 0)).toBe(0);
  });
});

describe('sågverk', () => {
  it('timmer med och utan moms, försäljning och utbyte', () => {
    expect(timberLines(100000, true, 1930).vat).toBe(25000); expect(timberLines(100000, false, 1930).vat).toBe(0); expect(sum(timberLines(100000, true, 1930).lines)).toBe(0);
    expect(at(swSale('chips', 10000).lines, 3195)).toBe(-10000); expect(at(swSale('sawn', 10000).lines, 3194)).toBe(-10000);
    expect(yieldPct(10, 4.8)).toBe(48); expect(parseM3('12,5')).toBe(12.5); expect(parseM3('-1')).toBeNull(); expect(amountOf(12.5, 45000)).toBe(562500);
  });
});
