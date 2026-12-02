import { describe, expect, it } from 'vitest';
import { nextDue, ROUND_CHECKLIST } from '@/lib/safety-rounds';
import { bookValue, insuranceGaps } from '@/lib/insured-values';
import { breach, unrealized } from '@/lib/fx-alerts';
import { lineFlags } from '@/lib/travel-policy';

describe('Skyddsronder', () => {
  it('nästa rond utifrån intervallet och checklistan', () => {
    expect(nextDue('2026-12-02', 12)).toBe('2027-12-02');
    expect(nextDue('2026-11-30', 3)).toBe('2027-03-02');
    expect(ROUND_CHECKLIST.map((c) => c.key)).toContain('fire');
  });
});

describe('Försäkringsvärden', () => {
  it('bokfört värde och underförsäkring', () => {
    expect(bookValue({ cost: 120000, residual: 0, lifeMonths: 60, depStart: '2026-01-01' }, '2026-12-02')).toBe(96000);
    const g = insuranceGaps([{ covers: 'inventarier', replacement: 500000, book: 300000, insured: 400000 }, { covers: 'varulager', replacement: 200000, book: 200000, insured: null }, { covers: 'bilar', replacement: 100000, book: 50000, insured: 150000 }]);
    expect(g.map((x) => [x.under, x.missing, x.gap])).toEqual([[true, false, 100000], [false, true, 200000], [false, false, 0]]);
  });
});

describe('Valutakurslarm', () => {
  it('kundfordran och leverantörsskuld mot dagens kurs', () => {
    const items = [{ kind: 'receivable' as const, currency: 'EUR', amountCurrency: 100000, bookedSek: 1150000 }, { kind: 'payable' as const, currency: 'USD', amountCurrency: 100000, bookedSek: 1000000 }, { kind: 'bank' as const, currency: 'EUR', amountCurrency: 1, bookedSek: 1 }];
    const u = unrealized(items, { EUR: 11.0, USD: 10.5 });
    expect(u.rows.map((r) => [r.currency, r.result])).toEqual([['EUR', -50000], ['USD', -50000]]);
    expect(u.total).toBe(-100000);
    expect([breach(-100000, 80000), breach(-100000, 120000), breach(50000, 1)]).toEqual([true, false, false]);
  });
});

describe('Resepolicy', () => {
  const p = { rules: [{ account: 5831, max: 150000, label: 'Hotell per natt' }], forbiddenWords: ['vin'], receiptOver: 50000 };
  it('gräns per natt, förbjudna ord och kvittokrav', () => {
    const n = (a: string[]) => a.map((x) => x.replace(/\u00a0/g, ' '));
    expect(n(lineFlags({ id: 1, kind: 'receipt', account: 5831, amount: 360000, description: 'Hotell 2 nätter', hasReceipt: true }, p))).toEqual(['Över gränsen för hotell per natt: 1 800 kr mot 1 500 kr']);
    expect(lineFlags({ id: 2, kind: 'receipt', account: 5831, amount: 280000, description: 'Hotell 2 nätter', hasReceipt: true }, p)).toEqual([]);
    expect(lineFlags({ id: 3, kind: 'receipt', account: 6071, amount: 40000, description: 'Middag med vin', hasReceipt: true }, p)[0]).toContain('vin');
    expect(lineFlags({ id: 4, kind: 'receipt', account: 6071, amount: 40000, description: 'Vinbergs konferens', hasReceipt: true }, p)).toHaveLength(1);
    expect(lineFlags({ id: 5, kind: 'receipt', account: 5800, amount: 60000, description: 'Tåg', hasReceipt: false }, p)[0]).toContain('Kvitto saknas');
  });
});
