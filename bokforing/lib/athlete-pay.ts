// Ersättning till idrottsutövare i ideell förening (ren logik). Belopp i öre.
// Är årets ersättning lägre än ett halvt prisbasbelopp görs inget skatteavdrag och inga arbetsgivaravgifter betalas.
// Når den gränsen ska skatt dras och arbetsgivaravgifter betalas på hela ersättningen. Ersättning för resor och utrustning mot kvitto räknas inte in.
import { halfPriceBase } from './small-assets';

export const TAX_PCT = 30;          // skatteavdrag vid sidoinkomst utan skattetabell
export const FEE_PCT = 31.42;
export const ACCOUNTS = { fee: 7690, travel: 5800, equipment: 5460, tax: 2710, feeCost: 7510, feeDebt: 2731 } as const;
export type Kind = 'fee' | 'travel' | 'equipment';
export const KIND_LABELS: Record<Kind, string> = { fee: 'Ersättning', travel: 'Resor mot kvitto', equipment: 'Utrustning mot kvitto' };

export const limit = (year: number) => halfPriceBase(year);

/** Årets status för en utövare: under gränsen avgiftsfritt, annars hela ersättningen avgiftspliktig */
export function yearStatus(feesThisYear: number, year: number) {
  const lim = limit(year);
  const over = feesThisYear >= lim;
  return { limit: lim, total: feesThisYear, over, left: Math.max(0, lim - feesThisYear), employerFee: over ? Math.round(feesThisYear * FEE_PCT / 100) : 0 };
}

/** Skatteavdrag på en ny utbetalning: 30 % när årets ersättning (inklusive denna) når gränsen */
export function withholding(previousFees: number, amount: number, year: number) {
  return previousFees + amount >= limit(year) ? Math.floor(amount * TAX_PCT / 100 / 100) * 100 : 0;
}
