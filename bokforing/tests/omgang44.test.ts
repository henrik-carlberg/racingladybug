import { describe, expect, it } from 'vitest';
import { status } from '@/lib/account-specs';

describe('Kontospecifikationer', () => {
  const base = { exists: true, lines: [1000000, 200000], balance: 1200000, preparedAt: null, reviewedAt: null, signedBalance: null };
  it('status och differens', () => {
    expect(status({ ...base, exists: false, lines: [] })).toEqual({ status: 'missing', diff: 1200000 });
    expect(status({ ...base, exists: false, lines: [], balance: 0 }).status).toBe('reviewed');
    expect(status(base)).toEqual({ status: 'draft', diff: 0 });
    expect(status({ ...base, lines: [1000000] })).toEqual({ status: 'diff', diff: 200000 });
    expect(status({ ...base, preparedAt: '2026-12-01', signedBalance: 1200000 }).status).toBe('prepared');
    expect(status({ ...base, preparedAt: '2026-12-01', reviewedAt: '2026-12-02', signedBalance: 1200000 }).status).toBe('reviewed');
    expect(status({ ...base, balance: 1300000, preparedAt: '2026-12-01', reviewedAt: '2026-12-02', signedBalance: 1200000 }).status).toBe('changed');
  });
});

import { allocate, deferralText, order, shortfall } from '@/lib/payment-priority';
describe('Betalningsprioritering', () => {
  const bills = [
    { id: 'a', kind: 'supplier' as const, name: 'Låg', amount: 300, due: '2026-12-05', priority: 'low' as const, overdue: false },
    { id: 'b', kind: 'supplier' as const, name: 'Kritisk', amount: 500, due: '2026-12-20', priority: 'critical' as const, overdue: false },
    { id: 'c', kind: 'tax' as const, name: 'Moms', amount: 400, due: '2026-12-12', priority: 'critical' as const, overdue: false },
    { id: 'd', kind: 'supplier' as const, name: 'Förfallen', amount: 200, due: '2026-11-20', priority: 'normal' as const, overdue: true },
  ];
  it('ordning och fördelning', () => {
    expect(order(bills).map((b) => b.id)).toEqual(['c', 'b', 'd', 'a']);
    const p = allocate(1000, bills, '2026-12-15');
    expect(p.map((x) => [x.id, x.pay])).toEqual([['c', true], ['b', true], ['d', false], ['a', false]]);
    expect(p[2].postponeTo).toBe('2026-12-15');
    expect(shortfall({ cash: 500, inflows: 500, bills: 1400 })).toBe(-400);
    expect(shortfall({ cash: 5000, inflows: 0, bills: 1400 })).toBe(0);
    expect(deferralText({ company: 'Bolaget AB', supplier: 'Lev AB', invoices: [{ number: '1', amount: '100,00', due: '2026-12-01' }], proposed: '2026-12-15' })).toContain('senast 2026-12-15');
  });
});

import { protocolHtml, summary } from '@/lib/asset-count';
describe('Inventering av inventarier', () => {
  it('sammanställning och protokoll', () => {
    expect(summary([{ result: 'found', book: 100 }, { result: 'missing', book: 250 }, { result: null, book: 10 }])).toEqual({ total: 3, found: 1, missing: 1, damaged: 0, unchecked: 1, missingBook: 250 });
    const h = protocolHtml({ company: 'A&B', date: '2026-12-01', items: [{ tag: 'INV-1', name: '<Laptop>', location: '', result: 'missing', note: '', book: '100,00' }] });
    expect(h).toContain('A&amp;B'); expect(h).toContain('&lt;Laptop&gt;'); expect(h).toContain('Saknas');
  });
});

import { effect, notice, raise } from '@/lib/price-increase';
describe('Prishöjning', () => {
  it('nytt pris och effekt', () => {
    expect(raise(10000, 5, true)).toBe(10500);
    expect(raise(9990, 3, true)).toBe(10300);
    expect(raise(9990, 3, false)).toBe(10290);
    expect(effect([{ price: 10000, volume12: 10 }, { price: 20000, volume12: 0 }], 5, true)).toBe(5000);
    expect(notice({ company: 'A AB', customer: 'Kund', pct: 4.5, date: '2027-01-01', message: '' })).toContain('4,5 %');
  });
});
