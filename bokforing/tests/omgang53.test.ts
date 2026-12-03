import { describe, expect, it } from 'vitest';
import { a1Status, fullMonths, socialSecurity, taxRule, type Assignment } from '@/lib/posted-workers';
import { effectiveLife, leaseMonths, leaseState } from '@/lib/leasehold';
import { computeYear, creditable, limit, MIN_LIMIT } from '@/lib/foreign-tax';
import { artistTax, reportDue } from '@/lib/artist-tax';
import { classifyArt } from '@/lib/artworks';
import { ASSET_CATEGORIES } from '@/lib/assets';

const base: Assignment = { kind: 'posted', country: 'DE', start: '2026-01-01', end: '2026-12-31', daysInSweden: 0, taxedAbroad: false, peAbroad: false, daysAbroad12m: 200, a1From: null, a1To: null };

describe('utsända', () => {
  it('hela månader', () => {
    expect(fullMonths('2026-01-01', '2026-12-31')).toBe(12);
    expect(fullMonths('2026-01-15', '2026-07-14')).toBe(6);
    expect(fullMonths('2026-01-15', '2026-07-13')).toBe(5);
  });
  it('socialförsäkring inom EU högst 24 månader', () => {
    expect(socialSecurity(base)).toMatchObject({ country: 'SE', needsA1: true });
    expect(socialSecurity({ ...base, end: '2028-06-30' }).country).toBe('abroad');
    expect(socialSecurity({ ...base, country: 'US', end: '2026-06-30' }).country).toBe('SE');
    expect(socialSecurity({ ...base, kind: 'cross_border' }).country).toBe('check');
  });
  it('ettårs-, sexmånaders- och 183-dagarsregeln', () => {
    expect(taxRule({ ...base, daysInSweden: 72 }).rule).toBe('one_year');
    expect(taxRule({ ...base, daysInSweden: 73 }).rule).not.toBe('one_year');
    expect(taxRule({ ...base, end: '2026-06-30', taxedAbroad: true, daysInSweden: 36 }).rule).toBe('six_months');
    expect(taxRule({ ...base, end: '2026-06-30', taxedAbroad: false, daysAbroad12m: 150 }).rule).toBe('183_days');
    expect(taxRule({ ...base, end: '2026-03-31', daysAbroad12m: 90, peAbroad: true }).rule).toBe('swedish');
  });
  it('A1-status', () => {
    expect(a1Status(base, '2026-03-01')).toBe('missing');
    expect(a1Status({ ...base, a1From: '2026-01-01', a1To: '2026-12-31' }, '2026-03-01')).toBe('ok');
    expect(a1Status({ ...base, a1From: '2026-01-01', a1To: '2026-04-15' }, '2026-03-01')).toBe('expires_soon');
    expect(a1Status({ ...base, a1From: '2026-01-01', a1To: '2026-02-15' }, '2026-03-01')).toBe('expired');
    expect(a1Status({ ...base, end: '2028-06-30' }, '2026-03-01')).toBe('not_needed');
  });
});

describe('förbättringsutgifter på annans fastighet', () => {
  it('nyttjandeperiod begränsas av hyrestiden', () => {
    expect(ASSET_CATEGORIES.annans_fastighet.life).toBe(240);
    expect(leaseMonths('2026-01-01', '2029-12-31')).toBe(48);
    expect(effectiveLife(240, '2026-01-01', '2029-12-31')).toBe(48);
    expect(effectiveLife(24, '2026-01-01', '2029-12-31')).toBe(24);
  });
  it('status', () => {
    expect(leaseState({ lifeMonths: 48, depStart: '2026-01-01', leaseEnd: '2029-12-31', bookValue: 100, today: '2027-01-01' })).toBe('ok');
    expect(leaseState({ lifeMonths: 48, depStart: '2026-01-01', leaseEnd: '2029-12-31', bookValue: 100, today: '2029-08-01' })).toBe('ends_soon');
    expect(leaseState({ lifeMonths: 48, depStart: '2026-01-01', leaseEnd: '2027-12-31', bookValue: 100, today: '2027-01-01' })).toBe('mismatch');
    expect(leaseState({ lifeMonths: 24, depStart: '2026-01-01', leaseEnd: '2027-12-31', bookValue: 100, today: '2028-02-01' })).toBe('ended');
  });
});

describe('avräkning av utländsk skatt', () => {
  it('högst skatteavtalets nivå', () => {
    expect(creditable({ gross: 100000, withheld: 30000, treatyPct: 15, refunded: 0 })).toEqual({ creditable: 15000, excess: 15000 });
    expect(creditable({ gross: 100000, withheld: 30000, treatyPct: 15, refunded: 15000 })).toEqual({ creditable: 15000, excess: 0 });
    expect(creditable({ gross: 100000, withheld: 10000, treatyPct: null, refunded: 0 }).creditable).toBe(10000);
  });
  it('spärrbelopp proportionellt, lägst 500 kr och högst hela skatten', () => {
    expect(limit(20600000, 10000000, 100000000)).toBe(2060000);
    expect(limit(20600000, 100000, 100000000)).toBe(MIN_LIMIT);
    expect(limit(30000, 100000, 100000000)).toBe(30000);
    expect(limit(0, 100000, 100000)).toBe(0);
  });
  it('sparade belopp i fem år, äldst först', () => {
    const r = computeYear({ year: 2026, creditable: 100, limit: 250, carried: [{ year: 2024, amount: 100 }, { year: 2022, amount: 100 }, { year: 2020, amount: 500 }] });
    expect(r.fromThisYear).toBe(100);
    expect(r.used).toEqual([{ year: 2022, amount: 100 }, { year: 2024, amount: 50 }]);
    expect(r.credited).toBe(250);
    expect(r.carry).toBe(0);
    expect(r.expired).toBe(500);
    expect(computeYear({ year: 2026, creditable: 400, limit: 250, carried: [] }).carry).toBe(150);
  });
});

describe('A-SINK', () => {
  it('15 % med öretal bortfallna och arbetsgivaravgifter utan A1', () => {
    expect(artistTax({ fee: 1000050, kind: 'artist', exempt: false, hasA1: false })).toEqual({ tax: 150000, employerFee: Math.round(1000050 * 0.3142), net: 850050 });
    expect(artistTax({ fee: 1000000, kind: 'artist', exempt: false, hasA1: true }).employerFee).toBe(0);
    expect(artistTax({ fee: 1000000, kind: 'group', exempt: false, hasA1: false }).employerFee).toBe(0);
    expect(artistTax({ fee: 1000000, kind: 'athlete', exempt: true, hasA1: true }).tax).toBe(0);
  });
  it('deklarationsdag', () => {
    expect(reportDue('2026-03')).toBe('2026-04-12');
    expect(reportDue('2026-07')).toBe('2026-08-17');
    expect(reportDue('2026-12')).toBe('2027-01-17');
  });
});

describe('konst', () => {
  it('bestående värde, direktavdrag eller avskrivning', () => {
    expect(classifyArt({ cost: 10000000, lasting: true, year: 2026 }).treatment).toBe('asset');
    expect(classifyArt({ cost: 2000000, lasting: false, year: 2026 }).treatment).toBe('expense');
    expect(classifyArt({ cost: 2960000, lasting: false, year: 2026 }).treatment).toBe('depreciate');
  });
});
