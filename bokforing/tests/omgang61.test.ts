import { describe, expect, it } from 'vitest';
import { fkPaidLines, friskSaleLines, periodEnd, slice, treatmentLines } from '@/lib/dental';
import { deliverLines, normReg, partsUseLines, validReg } from '@/lib/car-workshop';
import { dayLines as floristDay, incomingLines, outgoingLines, settleLines, wasteLines, wasteShare } from '@/lib/florist';
import { cakePickupLines, dayLines as bakeryDay, depositLines, noShowLines, wholesaleLines } from '@/lib/bakery';
import { RUT_CAP, invoiceLines, materialLines, rutFor, validPnr } from '@/lib/cleaning';

const sum = (l: { amount: number }[]) => l.reduce((s, x) => s + x.amount, 0);

describe('tandvård', () => {
  it('behandling utan moms med tandvårdsstöd som fordran', () => {
    const r = treatmentLines({ fee: 300000, subsidy: 120000, bank: 1930 });
    expect(r.patient).toBe(180000); expect(sum(r.lines)).toBe(0);
    expect(r.lines).toContainEqual({ account: 1525, amount: 120000 }); expect(r.lines).toContainEqual({ account: 3082, amount: -300000 });
    expect(treatmentLines({ fee: 50000, subsidy: 0, bank: 1930 }).lines).toHaveLength(2);
    expect(sum(fkPaidLines(120000, 1930))).toBe(0);
  });
  it('frisktandvård fördelas exakt över månaderna', () => {
    expect(sum(friskSaleLines(100000, 1930))).toBe(0);
    expect(Array.from({ length: 12 }, (_, i) => slice(100000, 12, i)).reduce((a, b) => a + b, 0)).toBe(100000);
    expect(periodEnd('2026-01-15', 0)).toBe('2026-02-14'); expect(periodEnd('2026-11-01', 1)).toBe('2026-12-31');
  });
});

describe('bilverkstad', () => {
  it('reservdelar till pågående arbete och utlämning mot kund', () => {
    expect(partsUseLines(80000)).toEqual([{ account: 1470, amount: 80000 }, { account: 1460, amount: -80000 }]);
    const r = deliverLines({ labour: 200000, parts: 120000, cost: 80000, warranty: false });
    expect(r.vat).toBe(80000); expect(r.total).toBe(400000); expect(sum(r.lines)).toBe(0);
    expect(r.lines).toContainEqual({ account: 1510, amount: 400000 }); expect(r.lines).toContainEqual({ account: 1470, amount: -80000 });
  });
  it('garantiarbete faktureras tillverkaren', () => {
    const r = deliverLines({ labour: 100000, parts: 0, cost: 0, warranty: true });
    expect(r.lines).toContainEqual({ account: 1526, amount: 125000 }); expect(sum(r.lines)).toBe(0);
    expect(validReg(normReg('abc 12a'))).toBe(true); expect(validReg(normReg('x'))).toBe(false);
  });
});

describe('blomsterbutik', () => {
  it('dagskassa och förmedlade ordrar', () => {
    const d = floristDay({ store: 125000, arrangement: 250000, bank: 1930 }); expect(d.vat).toBe(75000); expect(sum(d.lines)).toBe(0);
    const o = outgoingLines({ gross: 62500, commission: 12500, bank: 1930 }); expect(o.debt).toBe(50000); expect(sum(o.lines)).toBe(0);
    expect(o.lines).toContainEqual({ account: 3088, amount: -10000 });
    expect(sum(incomingLines(50000).lines)).toBe(0);
  });
  it('avräkning och svinn', () => {
    const s = settleLines({ debt: 50000, receivable: 80000, fee: 5000, bank: 1930 }); expect(s.net).toBe(25000); expect(sum(s.lines)).toBe(0);
    expect(settleLines({ debt: 90000, receivable: 0, fee: 0, bank: 1930 }).net).toBe(-90000);
    expect(sum(wasteLines(3000))).toBe(0); expect(wasteShare(16000, 100000)).toBe(16); expect(wasteShare(0, 0)).toBe(0);
  });
});

describe('bageri och konditori', () => {
  it('dagskassa 12 och 25 % och grossistfaktura', () => {
    const d = bakeryDay({ shop: 112000, cafe: 56000, other: 12500, bank: 1930 }); expect(d.vat).toBe(12000 + 6000 + 2500); expect(sum(d.lines)).toBe(0);
    const w = wholesaleLines(100000); expect(w.vat).toBe(12000); expect(sum(w.lines)).toBe(0);
  });
  it('handpenning, hämtning och ej hämtad', () => {
    const dep = depositLines(22400, 1930); expect(dep.vat).toBe(2400); expect(sum(dep.lines)).toBe(0);
    const p = cakePickupLines({ gross: 67200, deposit: 22400, bank: 1930 }); expect(p.due).toBe(44800); expect(sum(p.lines)).toBe(0);
    expect(p.lines).toContainEqual({ account: 3094, amount: -60000 }); expect(p.lines).toContainEqual({ account: 2621, amount: -4800 });
    const n = noShowLines(22400); expect(n.net).toBe(20000); expect(sum(n.lines)).toBe(0);
  });
});

describe('städföretag', () => {
  it('RUT 50 % inom årets tak', () => {
    expect(rutFor(125000, 0)).toBe(62500); expect(rutFor(125000, RUT_CAP - 10000)).toBe(10000); expect(rutFor(125000, RUT_CAP)).toBe(0);
    const r = invoiceLines({ net: 100000, rut: 62500 }); expect(r.customer).toBe(62500); expect(sum(r.lines)).toBe(0);
    expect(r.lines).toContainEqual({ account: 1513, amount: 62500 });
    expect(invoiceLines({ net: 100000, rut: 0 }).lines).toHaveLength(3);
  });
  it('material och personnummer', () => {
    const m = materialLines(12500, 1930); expect(m.vat).toBe(2500); expect(sum(m.lines)).toBe(0);
    expect(validPnr('198501011234')).toBe(true); expect(validPnr('8501011234')).toBe(false); expect(validPnr('198513011234')).toBe(false);
  });
});
