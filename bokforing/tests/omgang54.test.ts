import { describe, expect, it } from 'vitest';
import { groupReturn, issues, memberOn, normOrg } from '@/lib/vat-group';
import { companyChecks, deduction, holdUntil, kuDue, recapture, validPnr, MAX_DEDUCTION } from '@/lib/investor-deduction';
import { lotteryIssues, overStreak, shares, stakeLimit, validPeriod } from '@/lib/fundraising';
import { settleTrip, tripLines } from '@/lib/travel-vmb';
import { commission, missingPasses, reconcile, shiftLines, split } from '@/lib/taxi';

describe('mervärdesskattegrupp', () => {
  it('normaliserar organisationsnummer', () => { expect(normOrg('16556677-8899')).toBe('5566778899'); expect(normOrg('556677-8899')).toBe('5566778899'); });
  it('kräver FI-tillsyn och svenskt etableringsställe', () => {
    expect(issues({ fiSupervised: true, seEstablishment: true })).toEqual([]);
    expect(issues({ fiSupervised: false, seEstablishment: false })).toEqual(['not_fi', 'no_se']);
  });
  it('medlemskap per datum', () => {
    expect(memberOn({ joinedOn: '2026-03-01', leftOn: null }, '2026-02-28')).toBe(false);
    expect(memberOn({ joinedOn: '2026-03-01', leftOn: '2026-06-30' }, '2026-06-30')).toBe(true);
  });
  it('summerar gruppens moms och stryker öre', () => {
    expect(groupReturn([{ output: 100050, input: 20000 }, { output: 50000, input: 0 }])).toEqual({ output: 150050, input: 20000, net: 130050, toPay: 130000 });
  });
});

describe('investeraravdrag', () => {
  const ok = { avgEmployees: 12, turnover: 2000000000, balanceTotal: 1000000000, payrollBase: 50000000, mainBusiness: true, difficulty: false, listed: false };
  it('villkor för företaget', () => {
    expect(companyChecks(ok, 100000000).every((c) => c.ok)).toBe(true);
    const bad = companyChecks({ ...ok, avgEmployees: 50, payrollBase: 29999900 }, 2000000001);
    expect(bad.filter((c) => !c.ok).map((c) => c.key)).toEqual(['employees', 'payroll', 'cap']);
  });
  it('storlek: omsättning eller balansomslutning', () => {
    expect(companyChecks({ ...ok, turnover: 9000000000, balanceTotal: 7000000000 }, 0).find((c) => c.key === 'size')!.ok).toBe(true);
    expect(companyChecks({ ...ok, turnover: 9000000000, balanceTotal: 8100000000 }, 0).find((c) => c.key === 'size')!.ok).toBe(false);
  });
  it('hälften av betalt, högst 650 000 kr', () => { expect(deduction(10000000)).toBe(5000000); expect(deduction(200000000)).toBe(MAX_DEDUCTION); });
  it('datum och återföring', () => {
    expect(kuDue(2026)).toBe('2027-01-31'); expect(holdUntil(2026)).toBe('2031-12-31');
    expect(recapture({ disposedOn: '2031-12-31', valueTransfer: 0 }, 2026)).toBe('disposed');
    expect(recapture({ disposedOn: '2032-01-01', valueTransfer: 0 }, 2026)).toBe(null);
    expect(recapture({ disposedOn: null, valueTransfer: 100 }, 2026)).toBe('value_transfer');
  });
  it('personnummer', () => { expect(validPnr('198112189876')).toBe(true); expect(validPnr('198112189875')).toBe(false); });
});

describe('insamlingar och lotterier', () => {
  it('75/25-kravet', () => {
    expect(shares({ year: 2025, totalIncome: 100000, purposePaid: 80000, fundraisingCosts: 10000, adminCosts: 10000 })).toEqual({ purposePct: 80, costPct: 20, ok: true });
    expect(shares({ year: 2025, totalIncome: 100000, purposePaid: 70000, fundraisingCosts: 20000, adminCosts: 10000 }).ok).toBe(false);
  });
  it('år i följd över 25 %', () => {
    const y = (year: number, cost: number) => ({ year, totalIncome: 100, purposePaid: 100 - cost, fundraisingCosts: cost, adminCosts: 0 });
    expect(overStreak([y(2025, 30), y(2024, 30), y(2023, 30), y(2022, 10)])).toBe(3);
    expect(overStreak([y(2025, 30), y(2023, 30)])).toBe(1);
    expect(overStreak([y(2025, 20), y(2024, 30)])).toBe(0);
  });
  it('lotteriregler', () => {
    expect(stakeLimit(2026)).toBe(Math.round(5920000 * 100 / 3));
    expect(lotteryIssues({ stakes: 1000000, prizeValue: 400000, maxCashPrize: 0, year: 2026 })).toEqual([]);
    expect(lotteryIssues({ stakes: 1000000, prizeValue: 300000, maxCashPrize: 6000000, year: 2026 })).toEqual(['prize_low', 'cash_high']);
    expect(lotteryIssues({ stakes: 1000000, prizeValue: 510000, maxCashPrize: 0, year: 2026 })).toEqual(['prize_high']);
  });
  it('registrering högst fem år', () => { expect(validPeriod('2026-01-01', '2030-12-31')).toBe(true); expect(validPeriod('2026-01-01', '2031-01-01')).toBe(false); });
});

describe('VMB resetjänster', () => {
  it('marginal och moms 20 %', () => {
    const s = settleTrip({ price: 1250000, costs: [{ amount: 1000000, outsideEu: false }] });
    expect(s).toMatchObject({ margin: 250000, vat: 50000, base: 200000, exempt: 0, other: 1000000 });
    const l = tripLines(s, 1250000); expect(l.reduce((a, x) => a + x.amount, 0)).toBe(0);
  });
  it('del utanför EU undantas', () => {
    const s = settleTrip({ price: 1250000, costs: [{ amount: 600000, outsideEu: true }, { amount: 400000, outsideEu: false }] });
    expect(s).toMatchObject({ margin: 250000, exempt: 150000, taxable: 100000, vat: 20000, base: 80000, outsidePct: 60 });
  });
  it('negativ marginal ger ingen moms', () => { expect(settleTrip({ price: 900000, costs: [{ amount: 1000000, outsideEu: false }] })).toMatchObject({ vat: 0, base: 0, other: 900000 }); });
});

describe('taxi', () => {
  it('6 % moms ur bruttot', () => { expect(split(106000)).toEqual({ vat: 6000, net: 100000 }); });
  it('bokföringsrader balanserar', () => { const l = shiftLines({ cash: 50000, card: 106000, invoiced: 20000 }); expect(l.reduce((a, x) => a + x.amount, 0)).toBe(0); });
  it('saknade körpass', () => { expect(missingPasses([101, 102, 105, 103])).toEqual([104]); expect(missingPasses([])).toEqual([]); });
  it('provision och avstämning', () => {
    expect(commission(100000, 37)).toBe(37000);
    expect(reconcile(106000, 106050)).toEqual({ diff: -50, ok: true, missing: false });
    expect(reconcile(106000, 100000).ok).toBe(false);
    expect(reconcile(106000, null).missing).toBe(true);
  });
});
