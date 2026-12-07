import { describe, expect, it } from 'vitest';
import { deliverLines as photoDeliver, depositLines as photoDeposit, licenceLines, licenceRecognizeLines, periodEnd, saleLines, slice } from '@/lib/photographer';
import { dayLines as golfDay, membershipLines, recognizeLines as golfRecognize, seasonAmount } from '@/lib/golf';
import { costLines, invoiceLines as haulInvoice, settleDamageLines, surchargeOf } from '@/lib/haulage';
import { closeLines, commissionOf, depositLines as realtorDeposit, refundLines } from '@/lib/realtor';
import { deliverLines as printDeliver, printLines, spoilagePct } from '@/lib/print-shop';

const sum = (l: { amount: number }[]) => l.reduce((s, x) => s + x.amount, 0);

describe('fotograf', () => {
  it('uppdrag med handpenning', () => {
    const d = photoDeposit(500000, 1930); expect(d.vat).toBe(100000); expect(sum(d.lines)).toBe(0);
    const r = photoDeliver({ net: 2000000, deposit: 500000 }); expect(r.gross).toBe(2500000); expect(r.due).toBe(2000000); expect(sum(r.lines)).toBe(0);
    expect(r.lines).toContainEqual({ account: 2889, amount: 400000 }); expect(r.lines).toContainEqual({ account: 2611, amount: -400000 });
  });
  it('licens 6 % eller 25 % för reklam, fördelad över månaderna', () => {
    expect(licenceLines(1200000, false).vat).toBe(72000); expect(licenceLines(1200000, true).vat).toBe(300000); expect(sum(licenceLines(1200000, false).lines)).toBe(0);
    expect(licenceRecognizeLines(100000, true)).toContainEqual({ account: 3115, amount: -100000 });
    expect(Array.from({ length: 7 }, (_, i) => slice(100000, 7, i)).reduce((a, b) => a + b, 0)).toBe(100000);
    expect(periodEnd('2026-03-01', 0)).toBe('2026-03-31');
  });
  it('konstfotografi 12 % och uthyrning 25 %', () => {
    expect(saleLines('art', 112000, 1930).vat).toBe(12000); expect(saleLines('rental', 125000, 1930).vat).toBe(25000); expect(sum(saleLines('art', 112000, 1930).lines)).toBe(0);
  });
});

describe('golfanläggning', () => {
  it('årsavgift med 6 % moms och fördelning över säsongen', () => {
    const m = membershipLines(742000); expect(m.vat).toBe(42000); expect(m.net).toBe(700000); expect(sum(m.lines)).toBe(0);
    expect(seasonAmount(700000, 7)).toBe(100000); expect(seasonAmount(0, 0)).toBe(0); expect(sum(golfRecognize(100000))).toBe(0);
  });
  it('dagskassa 6 och 25 %', () => {
    const d = golfDay({ greenfee: 106000, range: 5300, shop: 25000, carts: 12500, bank: 1930 }); expect(d.vat).toBe(6000 + 300 + 5000 + 2500); expect(sum(d.lines)).toBe(0);
  });
});

describe('åkeri', () => {
  it('faktura med bränsletillägg och vägavgifter', () => {
    expect(surchargeOf(1000000, 12.5)).toBe(125000);
    const r = haulInvoice({ freight: 1000000, surcharge: 125000, tolls: 15000 }); expect(r.net).toBe(1140000); expect(r.vat).toBe(285000); expect(sum(r.lines)).toBe(0);
    expect(haulInvoice({ freight: 100000, surcharge: 0, tolls: 0 }).lines).toHaveLength(3);
  });
  it('kostnad per bil och godsskada', () => {
    const c = costLines('fuel', 125000, 1930); expect(c.vat).toBe(25000); expect(c.lines).toContainEqual({ account: 5641, amount: 100000 }); expect(sum(c.lines)).toBe(0);
    const a = settleDamageLines({ reserve: 500000, paid: 650000, bank: 1930 }); expect(a).toContainEqual({ account: 6391, amount: 150000 }); expect(sum(a)).toBe(0);
    const b = settleDamageLines({ reserve: 500000, paid: 300000, bank: 1930 }); expect(b).toContainEqual({ account: 6391, amount: -200000 }); expect(sum(b)).toBe(0);
  });
});

describe('fastighetsmäklare', () => {
  it('provision i procent eller fast', () => {
    expect(commissionOf({ price: 400000000, pct: 2.5, fixed: null })).toBe(10000000); expect(commissionOf({ price: 400000000, pct: null, fixed: 6000000 })).toBe(6000000);
    expect(sum(realtorDeposit(40000000))).toBe(0); expect(sum(refundLines(40000000))).toBe(0);
  });
  it('tillträde med och utan kvittning – handpenningen blir aldrig intäkt', () => {
    const a = closeLines({ commission: 10000000, ads: 1000000, deposit: 40000000, setOff: true, bank: 1930 });
    expect(a.gross).toBe(13750000); expect(a.offset).toBe(13750000); expect(a.toSeller).toBe(26250000); expect(a.due).toBe(0); expect(sum(a.lines)).toBe(0);
    expect(a.lines).toContainEqual({ account: 1946, amount: -40000000 }); expect(a.lines.some((l) => l.account === 1510)).toBe(false);
    const b = closeLines({ commission: 10000000, ads: 0, deposit: 40000000, setOff: false, bank: 1930 }); expect(b.due).toBe(12500000); expect(b.toSeller).toBe(40000000); expect(sum(b.lines)).toBe(0);
    const c = closeLines({ commission: 10000000, ads: 0, deposit: 5000000, setOff: true, bank: 1930 }); expect(c.offset).toBe(5000000); expect(c.due).toBe(7500000); expect(sum(c.lines)).toBe(0);
  });
});

describe('tryckeri', () => {
  it('papper till pågående arbete, makulatur och leverans med 6 eller 25 %', () => {
    expect(printLines({ paper: 90000, spoilage: 10000 })).toEqual([{ account: 1472, amount: 90000 }, { account: 4013, amount: 10000 }, { account: 1460, amount: -100000 }]);
    expect(spoilagePct(90000, 10000)).toBe(10);
    const b = printDeliver({ net: 1000000, kind: 'books', paper: 90000 }); expect(b.vat).toBe(60000); expect(b.lines).toContainEqual({ account: 3128, amount: -1000000 }); expect(sum(b.lines)).toBe(0);
    expect(printDeliver({ net: 1000000, kind: 'print', paper: 0 }).vat).toBe(250000);
  });
});

describe('periodslut vid klampad dag', () => {
  it('start 31 januari slutar sista februari', () => {
    expect(periodEnd('2026-01-31', 0)).toBe('2026-02-28'); expect(periodEnd('2026-01-15', 0)).toBe('2026-02-14');
  });
});
