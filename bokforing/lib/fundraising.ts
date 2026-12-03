// Insamlingar med 90-konto och registreringslotterier (ren logik). Belopp i öre.
import { priceBase } from './small-assets';

export const MIN_PURPOSE_PCT = 75;   // minst 75 % av intäkterna till ändamålet
export const MAX_COST_PCT = 25;      // högst 25 % till insamlings- och administrationskostnader
export const REVOKE_YEARS = 3;       // tre år i följd över 25 % → 90-kontot återkallas (om inte synnerliga skäl)

export interface Year { year: number; totalIncome: number; purposePaid: number; fundraisingCosts: number; adminCosts: number }

export function shares(y: Year) {
  if (y.totalIncome <= 0) return { purposePct: 0, costPct: 0, ok: true };
  const costPct = Math.round(((y.fundraisingCosts + y.adminCosts) / y.totalIncome) * 1000) / 10;
  const purposePct = Math.round((y.purposePaid / y.totalIncome) * 1000) / 10;
  return { purposePct, costPct, ok: costPct <= MAX_COST_PCT && purposePct >= MIN_PURPOSE_PCT };
}

/** Antal år i följd (räknat bakåt från det senaste året) där kostnadsandelen överstiger 25 % */
export function overStreak(years: Year[]): number {
  const sorted = [...years].sort((a, b) => b.year - a.year);
  let n = 0;
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i].year !== sorted[i - 1].year - 1) break;
    if (shares(sorted[i]).costPct > MAX_COST_PCT) n++; else break;
  }
  return n;
}

// Registreringslotteri hos kommunen (spellagen 6 kap 9 §, spelförordningen): registreringen gäller högst fem år
export const STAKE_LIMIT_PBB = 100 / 3;   // insatser högst 33 1/3 prisbasbelopp under registreringen
export const PRIZE_MIN_PCT = 35, PRIZE_MAX_PCT = 50;
export const MAX_REG_YEARS = 5;

export const stakeLimit = (startYear: number) => Math.round(priceBase(startYear) * STAKE_LIMIT_PBB);

export type LotteryIssue = 'prize_low' | 'prize_high' | 'cash_high';
export const LOTTERY_ISSUE_LABELS: Record<LotteryIssue, string> = {
  prize_low: 'Vinstvärdet är under 35 % av insatserna',
  prize_high: 'Vinstvärdet är över 50 % av insatserna',
  cash_high: 'En kontant vinst får vara högst ett prisbasbelopp',
};

export function lotteryIssues(l: { stakes: number; prizeValue: number; maxCashPrize: number; year: number }): LotteryIssue[] {
  const out: LotteryIssue[] = [];
  if (l.stakes > 0) {
    if (l.prizeValue * 100 < l.stakes * PRIZE_MIN_PCT) out.push('prize_low');
    if (l.prizeValue * 100 > l.stakes * PRIZE_MAX_PCT) out.push('prize_high');
  }
  if (l.maxCashPrize > priceBase(l.year)) out.push('cash_high');
  return out;
}

/** Registreringsperiodens längd: högst fem år */
export function validPeriod(from: string, to: string): boolean {
  if (to < from) return false;
  const [y, m, d] = from.split('-').map(Number);
  const max = new Date(Date.UTC(y + MAX_REG_YEARS, m - 1, d - 1)).toISOString().slice(0, 10);
  return to <= max;
}

export const LOTTERY_ACCOUNT = 3990;   // lotteriintäkter, momsfria för allmännyttig ideell förening
