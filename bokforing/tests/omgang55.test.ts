import { describe, expect, it } from 'vitest';
import { monthDays, oceanDays, overlapDays, support, yearDeduction, type Period } from '@/lib/seafarers';
import { activeIn, charge, dueOn, employmentRisk, fTaxStatus } from '@/lib/chair-rental';
import { limit, withholding, yearStatus } from '@/lib/athlete-pay';
import { classify, needsReporting } from '@/lib/scholarships';
import { loanPlan, settlementLines } from '@/lib/crowdfunding';

const sum = (l: { amount: number }[]) => l.reduce((s, x) => s + x.amount, 0);

describe('sjöinkomst', () => {
  const p = (from: string, to: string, o: Partial<Period> = {}): Period => ({ from, to, flag: 'SE', area: 'near', ocean: false, ...o });
  it('räknar överlappande dagar', () => { expect(overlapDays({ from: '2026-01-10', to: '2026-02-05' }, '2026-02-01', '2026-02-28')).toBe(5); expect(overlapDays({ from: '2026-01-01', to: '2026-01-05' }, '2026-02-01', '2026-02-28')).toBe(0); });
  it('ger avdrag per dag och fartområde, bara svenska och EES-fartyg', () => {
    const r = yearDeduction([p('2026-01-01', '2026-03-31'), p('2026-04-01', '2026-04-30', { area: 'far', flag: 'EES' }), p('2026-05-01', '2026-05-31', { flag: 'other' })], 2026);
    expect(r.near).toBe(90); expect(r.far).toBe(30);
    expect(r.deduction).toBe(Math.round(3500000 * 90 / 365) + Math.round(3600000 * 30 / 365));
  });
  it('helt år ger fullt avdrag och taket är 365 dagar', () => {
    expect(yearDeduction([p('2025-06-01', '2027-01-31', { area: 'far' })], 2026).deduction).toBe(3600000);
    expect(yearDeduction([p('2026-01-01', '2026-12-31'), p('2026-01-01', '2026-12-31', { area: 'far', flag: 'EES' })], 2026).days).toBe(365);
  });
  it('oceanfart räknar bara utländska fartyg i oceanfart', () => {
    const ps = [p('2026-01-01', '2026-07-02', { flag: 'other', ocean: true }), p('2026-08-01', '2026-08-31', { flag: 'other' })];
    expect(oceanDays(ps, '2026-12-31')).toBe(183);
  });
  it('dagar per månad för arbetsgivardeklarationen', () => { expect(monthDays([p('2026-02-20', '2026-03-10'), p('2026-02-01', '2026-02-05', { area: 'far' })], '2026-02')).toEqual({ near: 9, far: 5 }); });
  it('stödet är skatt plus avgifter', () => { expect(support({ tax: 100, fees: 50 })).toBe(150); });
});

describe('hyrstol', () => {
  const no = { fixed_hours: false, salon_prices: false, salon_checkout: false, salon_bookings: false, salon_tools: false };
  it('bedömer risk för anställning', () => {
    expect(employmentRisk(no)).toBe('low');
    expect(employmentRisk({ ...no, fixed_hours: true, salon_prices: true })).toBe('medium');
    expect(employmentRisk({ ...no, fixed_hours: true, salon_prices: true, salon_checkout: true })).toBe('high');
  });
  it('moms 25 % och förfallodag månadens sista dag', () => { expect(charge(400000)).toEqual({ net: 400000, vat: 100000, total: 500000 }); expect(dueOn('2026-02')).toBe('2026-02-28'); });
  it('F-skatt kontrolleras årligen', () => {
    expect(fTaxStatus({ fTax: false, checkedOn: null }, '2026-12-01')).toBe('missing');
    expect(fTaxStatus({ fTax: true, checkedOn: '2026-01-01' }, '2026-12-01')).toBe('ok');
    expect(fTaxStatus({ fTax: true, checkedOn: '2025-11-01' }, '2026-12-01')).toBe('recheck');
  });
  it('aktiv under avtalsperioden', () => { const t = { startOn: '2026-03-15', endOn: '2026-06-30' }; expect(activeIn(t, '2026-02')).toBe(false); expect(activeIn(t, '2026-03')).toBe(true); expect(activeIn(t, '2026-07')).toBe(false); });
});

describe('idrottsersättning', () => {
  it('gränsen är ett halvt prisbasbelopp', () => { expect(limit(2026)).toBe(2960000); });
  it('under gränsen inga avgifter, över gränsen på hela beloppet', () => {
    expect(yearStatus(2959900, 2026)).toMatchObject({ over: false, left: 100, employerFee: 0 });
    expect(yearStatus(3000000, 2026)).toMatchObject({ over: true, left: 0, employerFee: 942600 });
  });
  it('skatteavdrag 30 % när gränsen nås, avrundat nedåt till hela kronor', () => {
    expect(withholding(2000000, 500000, 2026)).toBe(0);
    expect(withholding(2500000, 500050, 2026)).toBe(150000);
  });
});

describe('stipendier', () => {
  const f = { forEducation: false, periodic: false, counterPerformance: false, fromEmployer: false };
  it('klassar stipendier', () => {
    expect(classify({ ...f, forEducation: true, periodic: true })).toBe('tax_free');
    expect(classify(f)).toBe('tax_free');
    expect(classify({ ...f, periodic: true })).toBe('taxable');
    expect(classify({ ...f, forEducation: true, counterPerformance: true })).toBe('salary');
    expect(classify({ ...f, forEducation: true, fromEmployer: true })).toBe('salary');
  });
  it('skattefria redovisas inte', () => { expect(needsReporting('tax_free')).toBe(false); expect(needsReporting('taxable')).toBe(true); });
});

describe('gräsrotsfinansiering', () => {
  const base = { raised: 12500000, fee: 625000, feeVat: 125000, vatRate: 25, shares: 0, quotaValue: 0 };
  it('belöning bokförs som försäljning med utgående moms', () => {
    const r = settlementLines({ ...base, kind: 'reward' });
    expect(r.payout).toBe(11875000); expect(r.vat).toBe(2500000); expect(sum(r.lines)).toBe(0);
    expect(r.lines).toContainEqual({ account: 3001, amount: -10000000 }); expect(r.lines).toContainEqual({ account: 2611, amount: -2500000 });
  });
  it('gåva och lån', () => {
    expect(settlementLines({ ...base, kind: 'donation' }).lines).toContainEqual({ account: 3990, amount: -12500000 });
    expect(settlementLines({ ...base, kind: 'loan' }).lines).toContainEqual({ account: 2390, amount: -12500000 });
  });
  it('aktier delas på aktiekapital och överkursfond', () => {
    const r = settlementLines({ ...base, kind: 'equity', shares: 1000, quotaValue: 100 });
    expect(r.lines).toContainEqual({ account: 2081, amount: -100000 }); expect(r.lines).toContainEqual({ account: 2097, amount: -12400000 }); expect(sum(r.lines)).toBe(0);
    expect(() => settlementLines({ ...base, kind: 'equity', shares: 0, quotaValue: 100 })).toThrow();
  });
  it('avgift större än insamlat avvisas', () => { expect(() => settlementLines({ ...base, kind: 'donation', fee: 13000000 })).toThrow(); });
  it('rak amortering', () => {
    const p = loanPlan(1000000, 3, 12);
    expect(p.map((x) => x.amortization)).toEqual([333333, 333333, 333334]); expect(p[0].interest).toBe(10000); expect(p[2].balance).toBe(0);
  });
});
