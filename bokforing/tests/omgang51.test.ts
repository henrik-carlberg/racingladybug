import { describe, expect, it } from 'vitest';
import { monthCoverage, supportForMonth, supportMonths } from '@/lib/employment-support';
import { chargingBenefit, healthBenefit, housingValue, mealRates, mealValue, parkingBenefit, purchaseBenefit, share } from '@/lib/pay-benefits';
import { giftBenefit, giftLimit } from '@/lib/staff-gifts';
import { BENEFITS } from '@/lib/benefits';

describe('Anställningsstöd', () => {
  it('månader och andel av månaden', () => {
    expect(supportMonths('2026-11-15', '2027-02-10')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
    expect(monthCoverage('2026-11', '2026-11-16', '2027-01-01')).toBe(0.5);
    expect(monthCoverage('2026-10', '2026-11-16', '2027-01-01')).toBe(0);
  });
  it('procent av lönekostnaden med tak och maxbelopp', () => {
    const s = { percent: 80, costCap: 2000000, monthlyMax: null, from: '2026-01-01', to: '2026-12-31' };
    expect(supportForMonth(s, '2026-03', 3000000)).toBe(1600000);
    expect(supportForMonth(s, '2026-03', 1000000)).toBe(800000);
    expect(supportForMonth({ ...s, monthlyMax: 1000000 }, '2026-03', 3000000)).toBe(1000000);
    expect(supportForMonth({ ...s, from: '2026-03-16' }, '2026-03', 3000000)).toBe(Math.round(Math.round(2000000 * 16 / 31) * 0.8));
    expect(supportForMonth(s, '2027-01', 3000000)).toBe(0);
  });
});

describe('Kost- och bostadsförmån', () => {
  it('schablon 2026 och 2025, egen betalning minskar', () => {
    expect(mealRates(2026)).toEqual({ full: 31000, lunch: 12400, breakfast: 6200 });
    expect(mealRates(2025).lunch).toBe(12200);
    expect(mealRates(2030).full).toBe(31000);
    expect(mealValue({ fullDays: 2, lunches: 10, breakfasts: 5, ownPayment: 0 }, 2026)).toEqual({ gross: 62000 + 124000 + 31000, value: 217000 });
    expect(mealValue({ fullDays: 0, lunches: 1, breakfasts: 0, ownPayment: 20000 }, 2026).value).toBe(0);
  });
  it('bostad per dag i månaden', () => {
    expect(share('2026-11', '2026-11-16', null)).toBe(0.5);
    expect(housingValue({ monthlyValue: 800000, ownPayment: 200000, from: '2026-01-01', to: null }, '2026-11')).toBe(600000);
    expect(housingValue({ monthlyValue: 800000, ownPayment: 0, from: '2026-11-16', to: null }, '2026-11')).toBe(400000);
    expect(housingValue({ monthlyValue: 800000, ownPayment: 0, from: '2026-01-01', to: '2026-10-31' }, '2026-11')).toBe(0);
  });
});

describe('Personalrabatt', () => {
  it('rabatt utöver kundrabatt är förmån', () => {
    expect(purchaseBenefit({ listPrice: 100000, customerDiscount: 10, costPrice: 50000, paidPrice: 90000 })).toEqual({ customerPrice: 90000, benefit: 0, belowCost: false });
    expect(purchaseBenefit({ listPrice: 100000, customerDiscount: 10, costPrice: 50000, paidPrice: 60000 }).benefit).toBe(30000);
    expect(purchaseBenefit({ listPrice: 100000, customerDiscount: 0, costPrice: 50000, paidPrice: 40000 })).toMatchObject({ benefit: 60000, belowCost: true });
  });
});

describe('Sjukvårdsförsäkring, parkering och laddning', () => {
  it('60 % av premien per månad och dag', () => {
    expect(healthBenefit(600000, '2026-11', '2026-01-01', null, '2026-01-01', null)).toBe(30000);
    expect(healthBenefit(600000, '2026-11', '2026-11-16', null, '2026-01-01', null)).toBe(15000);
    expect(healthBenefit(600000, '2026-11', '2026-01-01', '2026-10-31', '2026-01-01', null)).toBe(0);
  });
  it('parkering till marknadsvärde utom bil i tjänsten', () => {
    expect(parkingBenefit({ marketValue: 120000, ownPayment: 20000, businessNeed: false })).toBe(100000);
    expect(parkingBenefit({ marketValue: 120000, ownPayment: 0, businessNeed: true })).toBe(0);
  });
  it('laddning skattefri till och med 30 juni 2026', () => {
    const s = [{ chargedOn: '2026-06-30', kwh: 20, pricePerKwh: 250 }, { chargedOn: '2026-07-01', kwh: 30.5, pricePerKwh: 200 }, { chargedOn: '2026-08-01', kwh: 10, pricePerKwh: 200 }];
    expect(chargingBenefit(s, '2026-06')).toEqual({ kwh: 0, value: 0, taxFree: 5000 });
    expect(chargingBenefit(s, '2026-07')).toEqual({ kwh: 30.5, value: 6100, taxFree: 0 });
  });
});

describe('Gåvoregler enligt Skatteverket', () => {
  it('julgåva 600 kr 2026, 550 kr 2025 och samma gräns i förmånsmodulen', () => {
    expect(giftLimit('christmas', 2026)).toBe(60000);
    expect(giftLimit('christmas', 2025)).toBe(55000);
    expect(giftBenefit({ kind: 'christmas', givenOn: '2025-12-10', amount: 58000 }, []).benefit).toBe(58000);
    expect(BENEFITS.christmas.cap).toBe(60000);
  });
  it('minnesgåva: sex års anställning och en gång utöver vid anställningens slut', () => {
    expect(giftBenefit({ kind: 'memorial', givenOn: '2026-05-01', amount: 500000 }, [], '2022-01-01').reason).toContain('sex år');
    expect(giftBenefit({ kind: 'memorial', givenOn: '2026-05-01', amount: 500000 }, [], '2010-01-01').benefit).toBe(0);
    const earlier = [{ kind: 'memorial' as const, givenOn: '2020-05-01', amount: 500000 }];
    expect(giftBenefit({ kind: 'memorial', givenOn: '2026-05-01', amount: 500000 }, earlier, '2000-01-01').benefit).toBe(500000);
    expect(giftBenefit({ kind: 'memorial', givenOn: '2026-05-01', amount: 500000, atTermination: true }, earlier, '2000-01-01').benefit).toBe(0);
  });
});
