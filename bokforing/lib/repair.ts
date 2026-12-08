// Reparationer (ren logik). Belopp i öre.
// Reparation av cyklar, skor, lädervaror, kläder och hushållslinne har 12 % moms. Övriga reparationer och nya varor har 25 %.
// Saker som inte hämtas får säljas tre månader efter att kunden har underrättats (hantverkartjänstlagen). Köpeskillingen
// täcker reparationspriset; överskottet tillhör kunden och bokas som skuld.
export const CATEGORIES = { bike: ['Cykel', 12], shoe: ['Skor', 12], leather: ['Lädervaror', 12], clothes: ['Kläder', 12], linen: ['Hushållslinne', 12], other: ['Övrigt (ur, elektronik m.m.)', 25] } as const;
export type Category = keyof typeof CATEGORIES;
export const ACCOUNTS = { repair12: 3172, repair25: 3173, goods: 3174, surplus: 2486, vat12: 2621, vat25: 2611 } as const;
export const UNCOLLECTED_DAYS = 30;
export const SELL_AFTER_DAYS = 90;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const rateOf = (c: Category) => CATEGORIES[c][1];
export const vatIn = (gross: number, rate: number) => Math.round(gross * rate / (100 + rate));
const repairLines = (c: Category, gross: number): L[] => {
  const r = rateOf(c), v = vatIn(gross, r);
  return [{ account: r === 12 ? ACCOUNTS.repair12 : ACCOUNTS.repair25, amount: -(gross - v) }, { account: r === 12 ? ACCOUNTS.vat12 : ACCOUNTS.vat25, amount: -v }];
};
/** Uthämtning: reparationen med sin momssats och nya varor med 25 % */
export function collectLines(c: Category, repair: number, goods: number, bank: number) {
  const gv = vatIn(goods, 25);
  const lines = nz([{ account: bank, amount: repair + goods }, ...repairLines(c, repair), { account: ACCOUNTS.goods, amount: -(goods - gv) }, { account: ACCOUNTS.vat25, amount: -gv }]);
  const merged = new Map<number, number>(); for (const l of lines) merged.set(l.account, (merged.get(l.account) ?? 0) + l.amount);
  return { total: repair + goods, vat: vatIn(repair, rateOf(c)) + gv, lines: nz([...merged].map(([account, amount]) => ({ account, amount }))) };
}
/** Försäljning av ej uthämtad sak: reparationspriset intäktsförs, överskottet är skuld till kunden */
export function unclaimedLines(c: Category, repair: number, sale: number, bank: number) {
  const kept = Math.min(sale, repair), surplus = sale - kept;
  return { kept, surplus, loss: repair - kept, lines: nz([{ account: bank, amount: sale }, ...repairLines(c, kept), { account: ACCOUNTS.surplus, amount: -surplus }]) };
}
