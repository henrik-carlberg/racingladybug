import { describe, expect, it } from 'vitest';
import { resaleRight, resaleThreshold, saleLines as artLines, vmbVat } from '@/lib/art-dealer';
import { compensation, deviation, lines as schoolLines, prevMonth } from '@/lib/schools';
import { extraLines, monthAmount, overHours, paidHours, performedPct, activeIn } from '@/lib/home-care';
import { finalLines, misclassified, outlayLines } from '@/lib/funerals';
import { addMonths, auctionLines, forfeitDate, interest, monthsStarted, redeemLines } from '@/lib/pawn';

const sum = (l: { amount: number }[]) => l.reduce((s, x) => s + x.amount, 0);

describe('konsthandel och följerätt', () => {
  it('gräns 1/20 prisbasbelopp', () => { expect(resaleThreshold(2026)).toBe(296000); });
  it('följerätt 5 % under gränsen för trappan, noll under 1/20 pbb eller utan upphovsrätt', () => {
    expect(resaleRight({ priceExVat: 4000000, eurRate: 11, year: 2026, resale: true, protected: true })).toBe(200000);
    expect(resaleRight({ priceExVat: 290000, eurRate: 11, year: 2026, resale: true, protected: true })).toBe(0);
    expect(resaleRight({ priceExVat: 4000000, eurRate: 11, year: 2026, resale: true, protected: false })).toBe(0);
    expect(resaleRight({ priceExVat: 4000000, eurRate: 11, year: 2026, resale: false, protected: true })).toBe(0);
  });
  it('trappan och taket 12 500 euro', () => {
    // 100 000 euro à 10 kr: 5 % av 50 000 + 3 % av 50 000 = 4 000 euro = 40 000 kr
    expect(resaleRight({ priceExVat: 100000000, eurRate: 10, year: 2026, resale: true, protected: true })).toBe(4000000);
    expect(resaleRight({ priceExVat: 10000000000, eurRate: 10, year: 2026, resale: true, protected: true })).toBe(12500000);
  });
  it('eget verk 12 % moms', () => {
    const r = artLines({ mode: 'artist', price: 1120000, purchase: 0, commissionPct: 0, resale: false, protected: true, eurRate: 11, year: 2026, bank: 1930 });
    expect(r.vat).toBe(120000); expect(r.lines).toContainEqual({ account: 3002, amount: -1000000 }); expect(sum(r.lines)).toBe(0);
  });
  it('förmedling: provision med moms, konstnärens del som skuld och följerätt vid vidareförsäljning', () => {
    const r = artLines({ mode: 'commission', price: 5000000, purchase: 0, commissionPct: 40, resale: true, protected: true, eurRate: 11, year: 2026, bank: 1930 });
    expect(r.vat).toBe(400000); expect(r.resaleRight).toBe(250000); expect(r.artistShare).toBe(2750000); expect(sum(r.lines)).toBe(0);
    expect(r.lines).toContainEqual({ account: 3044, amount: -1600000 });
  });
  it('VMB på inköpt verk med följerätt som kostnad', () => {
    expect(vmbVat(3000000, 4000000)).toEqual({ vat: 0, margin: -1000000, base: 0 });
    const r = artLines({ mode: 'own', price: 6000000, purchase: 4000000, commissionPct: 0, resale: true, protected: true, eurRate: 11, year: 2026, bank: 1930 });
    expect(r.vat).toBe(400000); expect(r.resaleRight).toBe(280000); expect(sum(r.lines)).toBe(0);
    expect(r.lines).toContainEqual({ account: 4091, amount: 280000 });
  });
});

describe('friskola och förskola', () => {
  it('6 % momskompensation och bokföring', () => {
    expect(compensation(1000000)).toBe(60000);
    const l = schoolLines({ amount: 1000000, compensation: 60000, bank: 1930 });
    expect(l).toEqual([{ account: 1930, amount: 1060000 }, { account: 3004, amount: -1000000 }, { account: 3986, amount: -60000 }]);
  });
  it('avvikelse mot elevantal och föregående månad', () => {
    expect(deviation({ pupils: 20, rate: 1000000, amount: 19000000 })).toBe(-1000000);
    expect(prevMonth('2026-01')).toBe('2025-12'); expect(prevMonth('2026-11')).toBe('2026-10');
  });
});

describe('hemtjänst enligt LOV', () => {
  it('ersättning för utförd tid upp till beviljad', () => {
    expect(paidHours(42.5, 40)).toBe(40); expect(overHours(42.5, 40)).toBe(2.5);
    expect(monthAmount({ performed: 30.25, granted: 40, rate: 45000 })).toBe(1361250);
    expect(performedPct(30, 40)).toBe(75);
  });
  it('tilläggstjänst med moms och RUT inom taket', () => {
    const r = extraLines({ amount: 100000, rut: true, rutUsed: 0, bank: 1930 });
    expect(r.vat).toBe(20000); expect(r.rut).toBe(50000); expect(sum(r.lines)).toBe(0);
    expect(extraLines({ amount: 100000, rut: true, rutUsed: 7490000, bank: 1930 }).rut).toBe(10000);
  });
  it('beslutet gäller månaden', () => { expect(activeIn({ startOn: '2026-03-15', endOn: null }, '2026-02')).toBe(false); expect(activeIn({ startOn: '2026-03-15', endOn: '2026-04-30' }, '2026-04')).toBe(true); });
});

describe('begravningsbyrå', () => {
  it('utlägg som fordran och varning vid felklassning', () => {
    expect(outlayLines(250000, 1930)).toEqual([{ account: 1686, amount: 250000 }, { account: 1930, amount: -250000 }]);
    expect(misclassified('service', 'Gravöppning Norra kyrkogården')).toBe(true);
    expect(misclassified('outlay', 'Kista furu')).toBe(true);
    expect(misclassified('outlay', 'Dödsannons DN')).toBe(false);
  });
  it('slutfaktura med förskott', () => {
    const r = finalLines({ services: 2500000, outlays: 500000, advance: 1000000 });
    expect(r.vat).toBe(500000); expect(r.due).toBe(2000000); expect(sum(r.lines)).toBe(0);
    expect(() => finalLines({ services: 100, outlays: 0, advance: 200 })).toThrow();
  });
});

describe('pantbank', () => {
  it('ränta per påbörjad månad', () => {
    expect(monthsStarted('2026-01-15', '2026-01-20')).toBe(1); expect(monthsStarted('2026-01-15', '2026-03-15')).toBe(2); expect(monthsStarted('2026-01-15', '2026-03-16')).toBe(3);
    expect(interest({ principal: 1000000, ratePct: 2.5, from: '2026-01-15', to: '2026-03-16' })).toBe(75000);
  });
  it('löptid med dagbegränsning och preskriptionsdatum', () => { expect(addMonths('2026-01-31', 1)).toBe('2026-02-28'); expect(forfeitDate('2028-02-29')).toBe('2031-02-28'); });
  it('inlösen', () => { expect(sum(redeemLines({ principal: 1000000, interest: 75000, bank: 1930 }))).toBe(0); });
  it('auktion med överskott och med underskott', () => {
    const s = auctionLines({ principal: 1000000, interest: 100000, proceeds: 1500000, bank: 1930 });
    expect(s.surplus).toBe(400000); expect(s.loss).toBe(0); expect(sum(s.lines)).toBe(0);
    const u = auctionLines({ principal: 1000000, interest: 100000, proceeds: 800000, bank: 1930 });
    expect(u.loss).toBe(200000); expect(u.interestCovered).toBe(0); expect(sum(u.lines)).toBe(0);
    const p = auctionLines({ principal: 1000000, interest: 100000, proceeds: 1050000, bank: 1930 });
    expect(p.interestCovered).toBe(50000); expect(p.loss).toBe(0); expect(sum(p.lines)).toBe(0);
  });
});

describe('pantbank efter förlängning', () => {
  it('ingen ny ränta samma dag, men en ny månad räknas', () => {
    expect(interest({ principal: 1000000, ratePct: 2.5, from: '2026-03-01', to: '2026-03-01', first: false })).toBe(0);
    expect(interest({ principal: 1000000, ratePct: 2.5, from: '2026-03-01', to: '2026-03-01' })).toBe(25000);
    expect(interest({ principal: 1000000, ratePct: 2.5, from: '2026-03-01', to: '2026-03-06', first: false })).toBe(25000);
  });
});
