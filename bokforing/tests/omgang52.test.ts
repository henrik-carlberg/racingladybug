import { describe, expect, it } from 'vitest';
import { capitalChangeLines, proRata, validateChange, MIN_SHARE_CAPITAL } from '@/lib/capital-change';
import { greenReduction, requestDeadline, validPnr, GREEN_MAX_PER_YEAR } from '@/lib/green-tech';
import { homeOfficeDeduction, SCHABLON } from '@/lib/home-office';
import { allocation, distribute, PAYROLL_TAX } from '@/lib/profit-sharing';
import { missingData, reportDeadline, sellerSummary } from '@/lib/platform-reporting';

const sum = (l: { amount: number }[]) => l.reduce((a, x) => a + x.amount, 0);

describe('ändring av aktiekapital', () => {
  it('fondemission från balanserat resultat', () => {
    const l = capitalChangeLines({ kind: 'bonus', amount: 5000000, sourceAccount: 2091 });
    expect(l).toEqual([{ account: 2091, amount: 5000000 }, { account: 2081, amount: -5000000 }]);
  });
  it('minskning till återbetalning och till fritt eget kapital', () => {
    expect(capitalChangeLines({ kind: 'reduction', amount: 100000, purpose: 'repayment' })[1].account).toBe(2893);
    expect(capitalChangeLines({ kind: 'reduction', amount: 100000, purpose: 'free_equity' })[1].account).toBe(2091);
  });
  it('apportemission med överkurs', () => {
    const l = capitalChangeLines({ kind: 'in_kind', amount: 1000000, assetAccount: 1220, assetValue: 1500000 });
    expect(l).toContainEqual({ account: 2097, amount: -500000 });
    expect(sum(l)).toBe(0);
  });
  it('pro rata måste gå jämnt ut', () => {
    expect(proRata([{ name: 'A', shares: 600 }, { name: 'B', shares: 400 }], 1000)).toEqual([{ name: 'A', shares: 600 }, { name: 'B', shares: 400 }]);
    expect(proRata([{ name: 'A', shares: 2 }, { name: 'B', shares: 1 }], 1000)).toBeNull();
  });
  it('kontroller', () => {
    expect(validateChange({ kind: 'bonus', amount: 100, newShares: 0, freeEquity: 50, shareCapital: 2500000, totalShares: 500 })).toHaveLength(1);
    expect(validateChange({ kind: 'reduction', amount: 100, newShares: 0, freeEquity: 0, shareCapital: MIN_SHARE_CAPITAL, totalShares: 500 })).toHaveLength(1);
    expect(validateChange({ kind: 'in_kind', amount: 500000, newShares: 100, freeEquity: 0, shareCapital: 2500000, totalShares: 500, assetValue: 600000 })).toEqual([]);
    expect(validateChange({ kind: 'in_kind', amount: 500000, newShares: 50, freeEquity: 0, shareCapital: 2500000, totalShares: 500, assetValue: 400000 })).toHaveLength(2);
  });
});

describe('grön teknik', () => {
  it('procent per kategori, avrundat till hela kronor', () => {
    expect(greenReduction('solar', 10000050, 0)).toEqual({ reduction: 1500000, capped: false });
    expect(greenReduction('charging', 2000099, 0).reduction).toBe(1000000);
  });
  it('tak 50 000 kr per person och år', () => {
    expect(greenReduction('storage', 20000000, 0)).toEqual({ reduction: GREEN_MAX_PER_YEAR, capped: true });
    expect(greenReduction('storage', 2000000, 4500000)).toEqual({ reduction: 500000, capped: true });
    expect(greenReduction('storage', 2000000, GREEN_MAX_PER_YEAR).reduction).toBe(0);
  });
  it('frist och personnummer', () => {
    expect(requestDeadline('2026-11-15')).toBe('2027-01-31');
    expect(validPnr('19811218-9876')).toBe(true);
    expect(validPnr('198112189877')).toBe(false);
  });
});

describe('arbetsrum', () => {
  it('schablon efter 800 timmar', () => {
    expect(homeOfficeDeduction({ housing: 'rented', dedicated: false, hours: 800, costs: 0 }).amount).toBe(SCHABLON.rented);
    expect(homeOfficeDeduction({ housing: 'owned', dedicated: false, hours: 900, costs: 0 }).amount).toBe(200000);
    expect(homeOfficeDeduction({ housing: 'owned', dedicated: false, hours: 799, costs: 0 }).method).toBe('none');
  });
  it('särskilt inrättat rum ger ytandel', () => {
    const r = homeOfficeDeduction({ housing: 'rented', dedicated: true, hours: 0, roomArea: 10, totalArea: 80, costs: 12000000 });
    expect(r).toMatchObject({ amount: 1500000, method: 'dedicated' });
    expect(homeOfficeDeduction({ housing: 'rented', dedicated: true, hours: 0, roomArea: 90, totalArea: 80, costs: 1 }).method).toBe('none');
  });
});

describe('vinstandelsstiftelse', () => {
  it('andel över tröskel med tak och särskild löneskatt', () => {
    const a = allocation({ percent: 10, threshold: 100000000, maxPerEmployee: null, distribution: 'equal' }, 300000000, 3);
    expect(a.amount).toBe(20000000);
    expect(a.tax).toBe(Math.round((20000000 * PAYROLL_TAX) / 100));
    expect(allocation({ percent: 10, threshold: 0, maxPerEmployee: 1000000, distribution: 'equal' }, 300000000, 3).amount).toBe(3000000);
    expect(allocation({ percent: 10, threshold: 500, maxPerEmployee: null, distribution: 'equal' }, 400, 3).amount).toBe(0);
  });
  it('fördelning summerar exakt', () => {
    const d = distribute(1000001, [{ id: 1, name: 'A', hours: 0 }, { id: 2, name: 'B', hours: 0 }, { id: 3, name: 'C', hours: 0 }], 'hours');
    expect(sum(d)).toBe(1000001);
    const h = distribute(900000, [{ id: 1, name: 'A', hours: 2000 }, { id: 2, name: 'B', hours: 1000 }], 'hours');
    expect(h.map((x) => x.amount)).toEqual([600000, 300000]);
  });
});

describe('DAC7', () => {
  it('undantag bara för varor under båda gränserna', () => {
    const goods = [{ quarter: 1, activity: 'goods' as const, consideration: 1000000, fees: 0, activities: 10 }];
    expect(sellerSummary(goods, 11).exempt).toBe(true);
    expect(sellerSummary([{ ...goods[0], activities: 30 }], 11).exempt).toBe(false);
    expect(sellerSummary([{ ...goods[0], consideration: 3000000 }], 11).exempt).toBe(false);
    expect(sellerSummary([{ ...goods[0], activity: 'rental' }], 11).exempt).toBe(false);
  });
  it('summerar per kvartal', () => {
    const s = sellerSummary([{ quarter: 2, activity: 'services', consideration: 500, fees: 50, activities: 1 }, { quarter: 2, activity: 'goods', consideration: 300, fees: 0, activities: 2 }], 11);
    expect(s.quarters[1]).toEqual({ quarter: 2, consideration: 800, fees: 50, activities: 3 });
    expect(s.total).toBe(800);
  });
  it('saknade uppgifter och frist', () => {
    expect(missingData({ name: 'X', entity: false, tin: '', vatNo: '', birthDate: null, address: '', iban: '' })).toEqual(['Personnummer/TIN', 'Födelsedatum', 'Adress', 'Bankkonto']);
    expect(missingData({ name: 'X AB', entity: true, tin: '5560000000', vatNo: 'SE556000000001', birthDate: null, address: 'Gatan 1', iban: 'SE12' })).toEqual([]);
    expect(reportDeadline(2026)).toBe('2027-01-31');
  });
});
