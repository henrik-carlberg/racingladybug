import { describe, expect, it } from 'vitest';
import { alcoholTax, cogsOf, costLines as brewCost, packageLines, pantSettleLines, parseAbv, parseLiters, saleLines as brewSale, yieldLossPct } from '@/lib/brewery';
import { invoiceLines as instInvoice, totals, wipLines } from '@/lib/installation';
import { feedLines, liveryLines, monthClose, share, termLines, termMonths } from '@/lib/riding';
import { completion, earned, invoiceLines as archInvoice, overBudget, parseHours, recognizeLines as archRecognize } from '@/lib/architect';
import { costLines as caterCost, depositSplit, foodCostPct, invoiceLines as caterInvoice, lossLines, orderTotals } from '@/lib/catering';

const sum = (l: { amount: number }[]) => l.reduce((s, x) => s + x.amount, 0);

describe('bryggeri', () => {
  it('tolkar alkoholhalt och volym', () => {
    expect(parseAbv('5,2')).toBe(52); expect(parseAbv('2.8 %')).toBe(28); expect(parseAbv('x')).toBeNull();
    expect(parseLiters('1 250,5')).toBe(1250.5); expect(parseLiters('0')).toBeNull();
  });
  it('kostnad till pågående tillverkning, tappning och svinn', () => {
    const c = brewCost(125000, 25, 1930); expect(c.vat).toBe(25000); expect(c.lines).toContainEqual({ account: 1473, amount: 100000 }); expect(sum(c.lines)).toBe(0);
    expect(sum(packageLines(500000))).toBe(0);
    expect(yieldLossPct(1000, 800)).toBe(20); expect(yieldLossPct(1000, 1050)).toBe(0);
  });
  it('försäljning med pant och kostnad för sålt', () => {
    expect(cogsOf({ cost: 100000, produced: 300, sold: 0, cogsSoFar: 0, liters: 100 })).toBe(33333);
    expect(cogsOf({ cost: 100000, produced: 300, sold: 200, cogsSoFar: 66666, liters: 100 })).toBe(33334);
    const s = brewSale({ beerNet: 400000, pantNet: 10000, cogs: 30000 });
    expect(s.vat).toBe(102500); expect(s.gross).toBe(512500); expect(sum(s.lines)).toBe(0);
    expect(s.lines).toContainEqual({ account: 2474, amount: -10000 }); expect(s.lines).toContainEqual({ account: 4014, amount: 30000 });
    const p = pantSettleLines(8000, 1930); expect(p.vat).toBe(2000); expect(sum(p.lines)).toBe(0);
  });
  it('alkoholskatt bara över 2,8 %, avrundad till kronor', () => {
    // 100 l × 5,2 % × 2,29 kr = 1 190,80 kr → 1 191 kr; lättöl 2,5 % räknas inte
    const r = alcoholTax([{ liters: 100, abv: 52 }, { liters: 500, abv: 25 }], 229);
    expect(r.basis).toBe(520); expect(r.tax).toBe(119100);
  });
});

describe('installation', () => {
  const lines = [{ kind: 'hours' as const, qty: 4, amount: 0, on_call: false }, { kind: 'hours' as const, qty: 2, amount: 0, on_call: true },
    { kind: 'material' as const, qty: 0, amount: 100000, on_call: false }, { kind: 'travel' as const, qty: 0, amount: 30000, on_call: false }];
  it('summerar arbete med jourpåslag, material med påslag och resor', () => {
    const t = totals(lines, 60000, 20);
    expect(t.labour).toBe(4 * 60000 + 2 * 90000); expect(t.material).toBe(120000); expect(t.travel).toBe(30000); expect(t.net).toBe(570000);
  });
  it('ROT på arbetet för privatperson, med tak', () => {
    const t = totals(lines, 60000, 20);
    const r = instInvoice('private', t, 5_000_000);
    expect(r.vat).toBe(142500); expect(r.rot).toBe(157500); expect(sum(r.lines)).toBe(0);
    expect(r.lines).toContainEqual({ account: 1513, amount: 157500 });
    expect(instInvoice('private', t, 50000).rot).toBe(50000);
    expect(instInvoice('business', t, 5_000_000).rot).toBe(0);
  });
  it('omvänd byggmoms till byggföretag', () => {
    const r = instInvoice('builder', totals(lines, 60000, 20), 0);
    expect(r.vat).toBe(0); expect(r.lines).toEqual([{ account: 1510, amount: 570000 }, { account: 3231, amount: -570000 }]);
  });
  it('pågående arbeten bokar ändringen', () => {
    expect(wipLines(10000)).toEqual([{ account: 1475, amount: 10000 }, { account: 3943, amount: -10000 }]);
    expect(wipLines(0)).toEqual([]);
  });
});

describe('ridskola', () => {
  it('terminens månader och stängning', () => {
    expect(termMonths('2026-08-20', '2026-12-15')).toEqual(['2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
    expect(termMonths('2026-11-01', '2027-01-31')).toEqual(['2026-11', '2026-12', '2027-01']);
    expect(monthClose('2026-12', '2026-12-15')).toBe('2026-12-15'); expect(monthClose('2026-09', '2026-12-15')).toBe('2026-09-30');
    expect(share(100000, 3)).toBe(33333); expect(share(100, 0)).toBe(0);
  });
  it('terminsavgift 6 % och inackordering 25 %', () => {
    const t = termLines(106000); expect(t.vat).toBe(6000); expect(t.lines).toContainEqual({ account: 2476, amount: -100000 }); expect(sum(t.lines)).toBe(0);
    const l = liveryLines(500000, 62500); expect(l.vat).toBe(112500); expect(l.lines).toContainEqual({ account: 3139, amount: -50000 }); expect(sum(l.lines)).toBe(0);
    expect(sum(feedLines(112000, 12, 1930).lines)).toBe(0); expect(feedLines(112000, 12, 1930).vat).toBe(12000);
  });
});

describe('arkitekt', () => {
  it('färdiggrad och upparbetat', () => {
    expect(completion(50, 200, false)).toBe(250); expect(completion(250, 200, false)).toBe(1000); expect(completion(10, 200, true)).toBe(1000); expect(completion(10, 0, false)).toBe(0);
    expect(earned(10000000, 2000000, 250)).toBe(3000000);
    expect(overBudget(201, 200)).toBe(true); expect(overBudget(5, 0)).toBe(false);
    expect(parseHours('7,5')).toBe(7.5); expect(parseHours('-1')).toBeNull();
  });
  it('faktura minskar pågående på fast fas, intäkt direkt på löpande', () => {
    const f = archInvoice(1000000, true); expect(f.lines).toContainEqual({ account: 1476, amount: -1000000 }); expect(sum(f.lines)).toBe(0);
    expect(archInvoice(1000000, false).lines).toContainEqual({ account: 3130, amount: -1000000 });
    expect(archRecognize(-5000)).toEqual([{ account: 1476, amount: -5000 }, { account: 3130, amount: 5000 }]);
  });
});

describe('catering', () => {
  const o = { food: 1000000, drinks: 200000, equipment: 100000 };
  it('beställning med 12 och 25 % moms', () => {
    const t = orderTotals(o); expect(t.vat12).toBe(120000); expect(t.vat25).toBe(75000); expect(t.gross).toBe(1495000);
  });
  it('handpenning fördelas på momssatserna och dras av på slutfakturan', () => {
    const d = depositSplit(o, 30);
    expect(d.gross).toBe(448500); expect(d.gross).toBe(d.net + d.vat12 + d.vat25);
    expect(d.vat12).toBe(36000); expect(d.vat25).toBe(22500);
    const r = caterInvoice(o, d); expect(r.due).toBe(1495000 - 448500); expect(sum(r.lines)).toBe(0);
    expect(r.lines).toContainEqual({ account: 2621, amount: -(120000 - 36000) });
    const none = caterInvoice(o, { gross: 0, vat12: 0, vat25: 0, net: 0 }); expect(none.due).toBe(1495000); expect(sum(none.lines)).toBe(0);
  });
  it('råvaror, råvarukostnad och förlorad utrustning', () => {
    const c = caterCost(112000, 12, 1930); expect(c.net).toBe(100000); expect(sum(c.lines)).toBe(0);
    expect(foodCostPct(350000, 1000000)).toBe(35); expect(foodCostPct(1, 0)).toBe(0);
    expect(lossLines(50000)).toEqual([{ account: 1510, amount: 50000 }, { account: 3144, amount: -50000 }]);
  });
});
