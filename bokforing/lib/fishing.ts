// Yrkesfiske (ren logik). Belopp i öre, vikt i kilo.
// Fångsten säljs till en förstahandsköpare som utfärdar en avräkningsnota; fisk är livsmedel med 12 % moms.
// Kvotleasing och bränsle köps med 25 % moms. Fiskelicensen är en myndighetsavgift utan moms.
export const ACCOUNTS = { sales: 3193, quota: 4024, fuel: 4025, receivable: 1510, vat12: 2621, inVat: 2641 } as const;
export const COSTS = { quota: ['Kvotleasing', 25, 4024], licence: ['Fiskelicens och avgifter', 0, 4024], fuel: ['Bränsle', 25, 4025] } as const;
export type CostKind = keyof typeof COSTS;
export const NOTE_DAYS = 7;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

export function noteLines(net: number) {
  const vat = Math.round(net * 12 / 100);
  return { vat, gross: net + vat, lines: nz([{ account: ACCOUNTS.receivable, amount: net + vat }, { account: ACCOUNTS.sales, amount: -net }, { account: ACCOUNTS.vat12, amount: -vat }]) };
}
export function costLines(kind: CostKind, gross: number, bank: number) {
  const [, rate, account] = COSTS[kind]; const vat = Math.round(gross * rate / (100 + rate));
  return { net: gross - vat, vat, lines: nz([{ account, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }]) };
}
/** Genomsnittspris per kilo (öre) */
export const avgPrice = (net: number, kg: number) => (kg > 0 ? Math.round(net / kg) : 0);
